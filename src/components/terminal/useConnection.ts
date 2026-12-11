/**
 * 一个终端标签的连接生命周期：连接、断线自动重连、主机密钥确认、主动断开。
 *
 * `connect` 与 `scheduleRetry` 互相调用（重连失败还要再排下一轮），所以必须
 * 放在同一个模块里，不能按「连接」「重连」再往下切。
 *
 * 终端实例本身不归这里管，只通过 `term` / `fit` 两个 getter 取用 ——
 * 这样 xterm 什么时候 build、什么时候 dispose 都不会牵扯连接逻辑。
 */

import type { ComputedRef, Ref } from "vue";
import { nextTick, onBeforeUnmount, ref } from "vue";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { listen } from "@tauri-apps/api/event";
import type { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";
import {
  type SessionMeta,
  clearTabSession,
  loadCredential,
  oneLineScript,
  openBookmarkedForwards,
  refreshForwards,
  rememberOs,
  probeOs,
  resetSftp,
  resetSysmon,
  saveCredential,
  setTabSession,
  setTabStatus,
  startForward,
  store,
  syncSftp,
} from "../../store";
import type { ErrorPayload, ProxyConfig } from "../../types";
import { b64ToBytes } from "../../utils/bytes";
import { forgetHost, ptyInput, sshConnect, sshDisconnect } from "../../api/ssh";

export interface ConnectForm {
  host: string;
  port: number;
  user: string;
  password: string;
  /** 私钥认证时的文件路径与口令 */
  keyPath: string;
  passphrase: string;
}

export interface PendingKey {
  host: string;
  port: number;
  fingerprint: string;
  keyType: string;
}

export interface MismatchInfo {
  host: string;
  port: number;
  fingerprint: string;
  storedFingerprint: string;
}

/** 断线自动重连的次数上限与间隔 */
const MAX_RETRY = 3;
const RETRY_DELAY_MS = 3000;
/** 登录脚本下发延迟：等远端 shell 先把提示符画出来再输入 */
const LOGIN_SCRIPT_DELAY_MS = 400;
/** 系统识别失败后的重试间隔：刚连上时通道偶有未就绪，隔一会儿再来一次就成 */
const OS_PROBE_RETRY_MS = 2500;

export function useConnection(opts: {
  tabId: string;
  active: () => boolean;
  form: Ref<ConnectForm>;
  authType: ComputedRef<"password" | "key" | "agent">;
  meta: ComputedRef<SessionMeta | undefined>;
  remember: Ref<boolean>;
  term: Ref<Terminal | null>;
  fit: Ref<FitAddon | null>;
  sessionId: Ref<string>;
  errMsg: Ref<string>;
}) {
  const busy = ref(false);
  const pendingKey = ref<PendingKey | null>(null);
  const mismatch = ref<MismatchInfo | null>(null);
  /** 上一次点「信任并连接」带出去的指纹，用于识别"确认了却写不进去"的死循环 */
  const lastTriedFp = ref("");

  let retryCount = 0;
  let retryTimer: number | null = null;
  /** 用户主动断开或组件已卸载：此时绝不再自动重连 */
  let manualClose = false;
  let unmounted = false;
  let unlistenData: UnlistenFn | null = null;
  let unlistenExit: UnlistenFn | null = null;
  // 有状态增量解码：跨包截断的多字节 UTF-8 字符不会乱码
  const decoder = new TextDecoder("utf-8", { fatal: false });

  function clearRetryTimer() {
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  /** 已经失败到上限时的收尾提示（终端里留一行灰字，不让用户以为卡住） */
  function giveUpRetry(reason: string) {
    retryCount = 0;
    opts.term.value?.writeln(
      `\r\n\x1b[90m[${reason}，已重试 ${MAX_RETRY} 次仍失败，请手动连接]\x1b[0m`
    );
  }

  function scheduleRetry(reason: string) {
    if (unmounted || manualClose) return;
    if (retryTimer !== null) return;
    if (retryCount >= MAX_RETRY) {
      giveUpRetry(reason);
      return;
    }
    retryCount += 1;
    const n = retryCount;
    opts.term.value?.writeln(
      `\r\n\x1b[90m[${reason}，${RETRY_DELAY_MS / 1000}s 后自动重连（${n}/${MAX_RETRY}）]\x1b[0m`
    );
    retryTimer = window.setTimeout(async () => {
      retryTimer = null;
      if (unmounted || manualClose) return;
      await connect(undefined, { auto: true });
    }, RETRY_DELAY_MS);
  }

  /** 订阅 PTY 数据与退出事件；每次重连都要重订，先解旧的 */
  async function initSessionEvents() {
    unlistenData?.();
    unlistenExit?.();

    unlistenData = await listen<{ id: string; data: string }>("pty:data", (e) => {
      if (e.payload.id !== opts.sessionId.value) return;
      opts.term.value?.write(decoder.decode(b64ToBytes(e.payload.data), { stream: true }));
    });
    unlistenExit = await listen<{ id: string }>("pty:exit", (e) => {
      if (e.payload.id !== opts.sessionId.value) return;
      const deadId = opts.sessionId.value;
      opts.sessionId.value = "";
      clearTabSession(opts.tabId);
      // 通道关闭后 Rust 侧不会自己摘会话，这里补一刀：
      // 顺带把该会话的端口转发停掉，不然本地端口会一直被占着
      resetSftp();
      resetSysmon();
      void sshDisconnect(deadId).catch(() => {});
      if (unmounted || manualClose) {
        opts.term.value?.writeln("\r\n\x1b[90m[连接已关闭]\x1b[0m");
        return;
      }
      // 非用户主动断开（网络抖动、服务器踢人、超时）才走自动重连
      scheduleRetry("连接已断开");
    });
  }

  /**
   * 跳板机密码不落 sessions.json：内存里没有就按跳板机自己的 host/port/user
   * 去系统凭据库取一次，取不到就让后端报认证失败。
   */
  async function resolveProxy(): Promise<ProxyConfig | null> {
    const base = opts.meta.value?.proxy;
    if (!base || base.kind === "direct") return base ?? null;
    if (base.kind === "socks5") return base;
    if (base.kind === "chain") {
      // 每一跳各按自己的 host/port/user 取一次密码，取不到就交后端报认证失败
      const hops = await Promise.all(
        base.hops.map(async (h) => {
          if (h.password || h.keyPath) return h;
          const saved = await loadCredential({
            host: h.host,
            port: h.port,
            user: h.user,
          }).catch(() => null);
          return saved ? { ...h, password: saved } : h;
        })
      );
      return { kind: "chain", hops };
    }
    if (base.password || base.keyPath) return base;
    const saved = await loadCredential({
      host: base.host,
      port: base.port,
      user: base.user,
    });
    return saved ? { ...base, password: saved } : base;
  }

  async function connect(acceptFingerprint?: string, connOpts?: { auto?: boolean }) {
    if (busy.value) return;
    const form = opts.form.value;
    if (!form.host.trim()) {
      opts.errMsg.value = "请填写主机地址";
      return;
    }
    // 手动发起的新连接要清掉上一次"主动断开"的标记，否则新会话断线不会自动重连
    if (!connOpts?.auto) manualClose = false;
    // 自动重连时若内存里没有密码，再从凭据库取一次，避免"记住了密码却重连失败"
    if (
      connOpts?.auto &&
      opts.authType.value === "password" &&
      !form.password &&
      opts.remember.value &&
      opts.meta.value
    ) {
      const saved = await loadCredential(opts.meta.value).catch(() => null);
      if (saved) form.password = saved;
    }
    busy.value = true;
    if (!connOpts?.auto) opts.errMsg.value = "";
    setTabStatus(opts.tabId, "connecting");

    // 连接前先按容器算出真实行列，随首包 PTY 申请一起下发，
    // 避免后端先按 32 行建 PTY、fit 完再 resize 造成 vim/htop 首屏闪一下
    let cols = 0;
    let rows = 0;
    try {
      opts.fit.value?.fit();
      const dim = opts.fit.value?.proposeDimensions();
      cols = dim?.cols ?? opts.term.value?.cols ?? 0;
      rows = dim?.rows ?? opts.term.value?.rows ?? 0;
    } catch {
      // 容器尚不可测时交给后端缺省值
    }

    try {
      const proxy = await resolveProxy();
      const useAgent = opts.authType.value === "agent";
      const res = await sshConnect({
        host: form.host,
        port: Number(form.port) || 22,
        user: form.user,
        password: opts.authType.value === "password" ? form.password : "",
        keyPath: opts.authType.value === "key" ? form.keyPath : null,
        keyPassphrase: opts.authType.value === "key" ? form.passphrase || null : null,
        useAgent,
        acceptFingerprint: acceptFingerprint ?? null,
        cols: cols || undefined,
        rows: rows || undefined,
        proxy,
      });
      opts.sessionId.value = res.session_id;
      setTabSession(opts.tabId, res.session_id, res.banner);
      // 连上就清零计数，下次断线重新给满 3 次机会
      retryCount = 0;
      manualClose = false;
      clearRetryTimer();

      // 勾了"记住密码"才写凭据库，且只写成功连上的密码（私钥认证不需要）
      if (opts.remember.value && opts.authType.value === "password" && form.password) {
        saveCredential(
          {
            host: form.host,
            port: Number(form.port) || 22,
            user: form.user,
          },
          form.password
        ).catch(() => {});
      }

      await initSessionEvents();

      // 顺带认一下远端是什么系统：只跑一次、结果写回会话，失败完全不影响连接。
      // 放在转发之前是因为它更快（一条 `cat`），早一点回填图标用户能立刻看到。
      // 失败再来一次：刚连上时偶尔会撞上 sshd 还在初始化通道，第二次基本都成。
      if (opts.sessionId.value) {
        const sid = opts.sessionId.value;
        const meta = opts.meta.value ? { ...opts.meta.value } : undefined;
        void probeOs(sid, meta, true).then((ok) => {
          if (!ok) setTimeout(() => void probeOs(sid, meta), OS_PROBE_RETRY_MS);
        });
      }

      // 会话里存过转发规则就连上自动开：单条失败只跳过这一条，不打断终端
      const plan = opts.meta.value?.forwards ?? [];
      if (plan.length && opts.sessionId.value) {
        for (const rule of plan) {
          const { id: _drop, ...rest } = rule;
          await startForward(rest, opts.sessionId.value || undefined).catch(() => {});
        }
        if (opts.active()) void refreshForwards();
      }

      // 全局收藏里勾了「连上就开」的规则同样补一遍：跨会话也能用同一条本地端口映射
      if (opts.sessionId.value) {
        await openBookmarkedForwards(opts.sessionId.value).catch(() => {});
      }

      await nextTick();
      if (opts.active()) {
        opts.fit.value?.fit();
        opts.term.value?.focus();
        syncSftp();
      }

      // 登录后自动执行（典型用途：彩色提示符、ls 别名），只作用于当前会话
      const cmd = oneLineScript(store.ui.loginScript);
      if (cmd && opts.sessionId.value) {
        const sid = opts.sessionId.value;
        // 压成一行只回显一次；再 clear 一次把回显擦掉，屏幕上只留新的彩色提示符
        const text = store.ui.loginScriptClear ? `${cmd}; clear` : cmd;
        setTimeout(() => {
          if (opts.sessionId.value === sid) ptyInput(sid, text + "\n").catch(() => {});
        }, LOGIN_SCRIPT_DELAY_MS);
      }
    } catch (e) {
      // hostKey 类错误必然带 host / port / fingerprint，但 ErrorPayload 里它们是
      // 可选的；这里收窄成必填，省去下游一堆非空判断
      const err = e as ErrorPayload & { host: string; port: number; fingerprint: string };
      const keyIssue = err?.kind === "hostKeyUnknown" || err?.kind === "hostKeyMismatch";
      // 自动重连的中途失败：不弹错误、不刷状态，直接安排下一轮；
      // 主机密钥问题属于安全事件，必须停下来让用户处理
      if (connOpts?.auto && !keyIssue) {
        if (retryCount < MAX_RETRY) {
          scheduleRetry("重连失败");
        } else {
          setTabStatus(opts.tabId, "error");
          opts.errMsg.value = err?.message ?? String(e);
          giveUpRetry("重连失败");
        }
        return;
      }
      setTabStatus(opts.tabId, "error");
      if (err?.kind === "hostKeyUnknown") {
        if (lastTriedFp.value && err.fingerprint === lastTriedFp.value) {
          // 已确认过同一指纹却又回到未知状态，说明 known_hosts 没写成功
          opts.errMsg.value = "已确认指纹，但 known_hosts 写入失败（检查目录权限后重试）";
          lastTriedFp.value = "";
        }
        pendingKey.value = {
          host: err.host,
          port: err.port,
          fingerprint: err.fingerprint,
          keyType: err.keyType ?? "未知",
        };
      } else if (err?.kind === "hostKeyMismatch") {
        mismatch.value = {
          host: err.host,
          port: err.port,
          fingerprint: err.fingerprint,
          storedFingerprint: err.storedFingerprint ?? "未知",
        };
      } else {
        opts.errMsg.value = err?.message ?? String(e);
      }
    } finally {
      busy.value = false;
    }
  }

  async function trustAndConnect() {
    const p = pendingKey.value;
    if (!p) return;
    lastTriedFp.value = p.fingerprint;
    pendingKey.value = null;
    await connect(p.fingerprint);
  }

  async function forgetAndRetry() {
    const m = mismatch.value;
    if (!m) return;
    await forgetHost(m.host, m.port).catch(() => {});
    mismatch.value = null;
    await connect();
  }

  function disconnect() {
    const sid = opts.sessionId.value;
    if (!sid) return;
    manualClose = true;
    clearRetryTimer();
    retryCount = 0;
    sshDisconnect(sid).catch(() => {});
    opts.sessionId.value = "";
    clearTabSession(opts.tabId);
    opts.term.value?.writeln("\r\n\x1b[90m[连接已关闭]\x1b[0m");
  }

  onBeforeUnmount(() => {
    // 组件销毁（关标签 / 删会话）时兜底断连，避免连接泄漏
    unmounted = true;
    clearRetryTimer();
    const sid = opts.sessionId.value;
    if (sid) sshDisconnect(sid).catch(() => {});
    unlistenData?.();
    unlistenExit?.();
    opts.sessionId.value = "";
    if (store.activeTab === opts.tabId) {
      resetSftp();
      resetSysmon();
    }
  });

  return { busy, pendingKey, mismatch, connect, disconnect, trustAndConnect, forgetAndRetry };
}
