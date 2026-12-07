<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from "vue";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { Plug } from "lucide-vue-next";
import "@xterm/xterm/css/xterm.css";
import { store, syncSftp, resetSftp, type SessionMeta } from "../store";

const hostRef = ref<HTMLDivElement>();
const form = ref({ host: "", port: 22, user: "", password: "" });
const busy = ref(false);
const errMsg = ref("");

interface PendingKey {
  host: string;
  port: number;
  fingerprint: string;
  keyType: string;
}
interface MismatchInfo {
  host: string;
  port: number;
  fingerprint: string;
  storedFingerprint: string;
}
const pendingKey = ref<PendingKey | null>(null);
const mismatch = ref<MismatchInfo | null>(null);

let term: Terminal | null = null;
let fit: FitAddon | null = null;
let sessionId = "";
let unlistenData: UnlistenFn | null = null;
let unlistenExit: UnlistenFn | null = null;
// 有状态增量解码：跨包截断的多字节 UTF-8 字符不会乱码
let decoder = new TextDecoder("utf-8", { fatal: false });

const activeMeta = computed<SessionMeta | undefined>(() =>
  store.sessions.find((s) => s.id === store.activeId)
);

watch(
  () => store.activeId,
  () => {
    const m = activeMeta.value;
    if (m) {
      form.value.host = m.host;
      form.value.port = m.port;
      form.value.user = m.user;
    } else {
      form.value.host = "";
      form.value.user = "";
      form.value.port = 22;
    }
    form.value.password = "";
    errMsg.value = "";
  }
);

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function initTerm() {
  if (!hostRef.value) return;
  term = new Terminal({
    fontFamily: '"JetBrains Mono","Maple Mono","Cascadia Code",ui-monospace,monospace',
    fontSize: 13,
    lineHeight: 1.4,
    letterSpacing: 0,
    cursorBlink: true,
    cursorStyle: "bar",
    scrollback: 10000,
    allowProposedApi: true,
    theme: {
      background: "#fcfdff",
      foreground: "#24292f",
      cursor: "#2f6bff",
      cursorAccent: "#fcfdff",
      selectionBackground: "#d6e4ff",
      black: "#24292f",
      red: "#cf222e",
      green: "#1a7f37",
      yellow: "#9a6700",
      blue: "#2f6bff",
      magenta: "#8250df",
      cyan: "#0b7285",
      white: "#6b7a8f",
      brightBlack: "#57606a",
      brightRed: "#a40e26",
      brightGreen: "#116329",
      brightYellow: "#7d4e00",
      brightBlue: "#1f5bef",
      brightMagenta: "#6639ba",
      brightCyan: "#0a5f6e",
      brightWhite: "#8e9aab",
    },
  });

  fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new WebLinksAddon());
  term.open(hostRef.value);
  fit.fit();

  term.onData((data) => {
    if (!sessionId) return;
    invoke("pty_input", { id: sessionId, data }).catch(() => {});
  });

  term.onResize(({ cols, rows }) => {
    if (!sessionId) return;
    invoke("pty_resize", { id: sessionId, cols, rows }).catch(() => {});
  });

  const ro = new ResizeObserver(() => fit?.fit());
  ro.observe(hostRef.value);
}

async function connect(acceptFingerprint?: string) {
  if (busy.value) return;
  if (!form.value.host.trim()) {
    errMsg.value = "请先选择或新建会话";
    return;
  }
  busy.value = true;
  errMsg.value = "";
  try {
    const res = await invoke<{ session_id: string; banner: string; fingerprint: string }>("ssh_connect", {
      opts: {
        host: form.value.host,
        port: Number(form.value.port) || 22,
        user: form.value.user,
        password: form.value.password,
        acceptFingerprint: acceptFingerprint ?? null,
      },
    });
    sessionId = res.session_id;
    store.conn.status = "online";
    store.conn.sessionId = sessionId;
    store.conn.banner = res.banner;
    const tab = store.tabs.find((t) => t.id === store.activeTab);
    if (tab) tab.status = "online";

    if (unlistenData) unlistenData();
    if (unlistenExit) unlistenExit();

    unlistenData = await listen<{ id: string; data: string }>("pty:data", (e) => {
      if (e.payload.id !== sessionId) return;
      term?.write(decoder.decode(b64ToBytes(e.payload.data), { stream: true }));
    });
    unlistenExit = await listen<{ id: string }>("pty:exit", (e) => {
      if (e.payload.id !== sessionId) return;
      sessionId = "";
      store.conn.status = "offline";
      store.conn.sessionId = "";
      resetSftp();
      term?.writeln("\r\n\x1b[90m[连接已关闭]\x1b[0m");
    });

    await nextTick();
    fit?.fit();
    term?.focus();
    // 同一条连接上的 sftp 通道已在 Rust 侧打开，这里同步目录
    syncSftp();
  } catch (e: any) {
    store.conn.status = "error";
    const err = e as { kind?: string; message?: string } & Record<string, any>;
    if (err?.kind === "hostKeyUnknown") {
      pendingKey.value = {
        host: err.host,
        port: err.port,
        fingerprint: err.fingerprint,
        keyType: err.keyType,
      };
    } else if (err?.kind === "hostKeyMismatch") {
      mismatch.value = {
        host: err.host,
        port: err.port,
        fingerprint: err.fingerprint,
        storedFingerprint: err.storedFingerprint,
      };
    } else {
      errMsg.value = err?.message ?? String(e);
    }
  } finally {
    busy.value = false;
  }
}

async function trustAndConnect() {
  const p = pendingKey.value;
  if (!p) return;
  pendingKey.value = null;
  await connect(p.fingerprint);
}

async function forgetAndRetry() {
  const m = mismatch.value;
  if (!m) return;
  await invoke("forget_host", { host: m.host, port: m.port }).catch(() => {});
  mismatch.value = null;
  await connect();
}

function disconnect() {
  if (!sessionId) return;
  invoke("ssh_disconnect", { id: sessionId }).catch(() => {});
  sessionId = "";
  store.conn.status = "offline";
  store.conn.sessionId = "";
  resetSftp();
}

onMounted(() => {
  initTerm();
});

onBeforeUnmount(() => {
  unlistenData?.();
  unlistenExit?.();
  term?.dispose();
});
</script>

<template>
  <section class="panel work">
    <div class="panel-toolbar">
      <span class="panel-title">终端 · {{ activeMeta?.name ?? "未选择会话" }}</span>
      <span class="sep"></span>
      <button class="btn-ghost btn-tiny" :disabled="!sessionId" @click="disconnect">断开</button>
      <span class="grow"></span>
      <span class="enc">{{ store.conn.encoding }}</span>
    </div>

    <div class="connect-bar" :class="{ 'connect-bar-hidden': !!sessionId }">
      <input v-model="form.user" class="f f-user" placeholder="用户名" spellcheck="false" />
      <span class="at">@</span>
      <input v-model="form.host" class="f f-host" placeholder="主机地址" spellcheck="false" />
      <span class="colon">:</span>
      <input v-model.number="form.port" class="f f-port tabular" placeholder="22" spellcheck="false" />
      <input
        v-model="form.password"
        type="password"
        class="f f-pwd"
        placeholder="密码"
        @keyup.enter="connect()"
      />
      <button class="btn-primary btn-tiny" :disabled="busy" @click="connect()">
        {{ busy ? "连接中…" : "连接" }}
      </button>
      <span v-if="errMsg" class="err ellipsis">{{ errMsg }}</span>
    </div>

    <div ref="hostRef" class="term-host"></div>

    <!-- 空状态：没有任何会话 -->
    <div v-if="!activeMeta && !sessionId" class="empty-mask">
      <div class="empty-card">
        <Plug :size="20" :stroke-width="1.5" class="empty-icon" />
        <p class="empty-title">还没有选择会话</p>
        <p class="empty-note">在左侧新建或选择一个会话，然后输入密码连接。</p>
      </div>
    </div>

    <!-- 首次连接：TOFU 确认 -->
    <div v-if="pendingKey" class="hk-mask">
      <div class="hk-card">
        <div class="hk-head">
          <span class="hk-dot warn"></span>
          <span class="hk-title">首次连接该主机</span>
        </div>
        <div class="hk-body">
          <div class="hk-row">
            <span class="hk-k">主机</span>
            <span class="hk-v mono">{{ pendingKey.host }}:{{ pendingKey.port }}</span>
          </div>
          <div class="hk-row">
            <span class="hk-k">密钥类型</span>
            <span class="hk-v mono">{{ pendingKey.keyType }}</span>
          </div>
          <div class="hk-row">
            <span class="hk-k">指纹</span>
            <span class="hk-v mono fp">{{ pendingKey.fingerprint }}</span>
          </div>
          <p class="hk-note">
            请与服务器管理员核对指纹。信任后写入 known_hosts，后续指纹变化将被直接阻断。
          </p>
        </div>
        <div class="hk-foot">
          <button class="btn-ghost btn-tiny" @click="pendingKey = null">取消</button>
          <button class="btn-primary btn-tiny" @click="trustAndConnect">信任并连接</button>
        </div>
      </div>
    </div>

    <!-- 指纹变化：强制阻断 -->
    <div v-else-if="mismatch" class="hk-mask">
      <div class="hk-card">
        <div class="hk-head">
          <span class="hk-dot danger"></span>
          <span class="hk-title danger-text">主机密钥已变化，连接已阻断</span>
        </div>
        <div class="hk-body">
          <div class="hk-row">
            <span class="hk-k">主机</span>
            <span class="hk-v mono">{{ mismatch.host }}:{{ mismatch.port }}</span>
          </div>
          <div class="hk-row">
            <span class="hk-k">已保存</span>
            <span class="hk-v mono fp">{{ mismatch.storedFingerprint }}</span>
          </div>
          <div class="hk-row">
            <span class="hk-k">本次提供</span>
            <span class="hk-v mono fp">{{ mismatch.fingerprint }}</span>
          </div>
          <p class="hk-note">
            可能原因：服务器重装、密钥轮换，或中间人攻击。确认无误后才能移除旧记录重新信任。
          </p>
        </div>
        <div class="hk-foot">
          <button class="btn-ghost btn-tiny" @click="mismatch = null">取消</button>
          <button class="btn-danger btn-tiny" @click="forgetAndRetry">移除旧记录并重连</button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.work {
  position: relative;
  min-width: 0;
}
.sep {
  width: 1px;
  height: 12px;
  background: var(--c-border-subtle);
}
.enc {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}

.btn-tiny {
  height: 22px;
  padding: 0 var(--s-2);
  border-radius: var(--r-xs);
  font-size: var(--fs-11);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  flex: 0 0 auto;
}
.btn-ghost {
  border: 1px solid var(--c-border-strong);
  color: var(--c-text-secondary);
  background: transparent;
}
.btn-ghost:hover:not(:disabled) {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.btn-ghost:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn-primary {
  background: var(--c-accent);
  color: #fff;
}
.btn-primary:hover:not(:disabled) {
  background: var(--c-accent-hover);
}
.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.connect-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 var(--pad-panel-x);
  border-bottom: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
  flex: 0 0 auto;
  overflow: hidden;
}
.connect-bar-hidden {
  display: none;
}
.f {
  height: 24px;
  min-width: 44px;
  padding: 0 6px;
  border: 1px solid var(--c-border-subtle);
  border-radius: var(--r-xs);
  background: var(--c-bg-surface);
  font-size: var(--fs-12);
  outline: none;
}
.f:focus {
  border-color: var(--c-accent);
}
.f-user {
  flex: 0 1 84px;
}
.f-host {
  flex: 1 1 130px;
}
.f-port {
  flex: 0 0 48px;
  text-align: right;
}
.f-pwd {
  flex: 1 1 110px;
}
.at,
.colon {
  color: var(--c-text-tertiary);
  font-size: var(--fs-12);
}
.err {
  font-size: var(--fs-11);
  color: var(--c-danger);
  min-width: 0;
}

.term-host {
  flex: 1 1 auto;
  min-height: 0;
  padding: 4px 0 0 8px;
  overflow: hidden;
}

/* ---------------- 空状态 ---------------- */
.empty-mask {
  position: absolute;
  inset: 0;
  top: 40px;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 20px;
  pointer-events: none;
}
.empty-card {
  text-align: center;
  color: var(--c-text-tertiary);
}
.empty-icon {
  color: var(--c-text-disabled);
}
.empty-title {
  margin: 8px 0 4px;
  font-size: var(--fs-13);
  color: var(--c-text-secondary);
}
.empty-note {
  margin: 0;
  font-size: var(--fs-11);
}

/* ---------------- 主机密钥确认层 ---------------- */
.hk-mask {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(238, 242, 248, 0.6);
  -webkit-backdrop-filter: blur(6px);
  backdrop-filter: blur(6px);
  z-index: 5;
}
.hk-card {
  width: 420px;
  max-width: calc(100% - 48px);
  background: var(--glass-bg-elevated);
  -webkit-backdrop-filter: var(--glass-blur-strong);
  backdrop-filter: var(--glass-blur-strong);
  border-radius: var(--r-lg);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 0 0 1px var(--glass-border),
    0 8px 32px rgba(28, 42, 66, 0.14);
  overflow: hidden;
}
.hk-head {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 var(--pad-dialog-x);
  border-bottom: 1px solid var(--c-border-subtle);
}
.hk-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.hk-dot.warn {
  background: var(--c-warning);
}
.hk-dot.danger {
  background: var(--c-danger);
}
.hk-title {
  font-size: var(--fs-13);
  font-weight: 600;
}
.danger-text {
  color: var(--c-danger);
}
.hk-body {
  padding: var(--pad-dialog-y) var(--pad-dialog-x);
}
.hk-row {
  display: flex;
  align-items: baseline;
  gap: var(--s-3);
  padding: 3px 0;
}
.hk-k {
  flex: 0 0 60px;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.hk-v {
  font-size: var(--fs-12);
  color: var(--c-text-primary);
  word-break: break-all;
}
.mono {
  font-family: var(--f-mono);
}
.fp {
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
}
.hk-note {
  margin: var(--s-3) 0 0;
  font-size: var(--fs-11);
  line-height: 1.6;
  color: var(--c-text-tertiary);
}
.hk-foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--s-2);
  padding: 10px var(--pad-dialog-x);
  border-top: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
}
.btn-danger {
  border: 1px solid rgba(207, 34, 46, 0.4);
  color: var(--c-danger);
  background: transparent;
}
.btn-danger:hover {
  background: var(--c-danger-soft);
}
</style>
