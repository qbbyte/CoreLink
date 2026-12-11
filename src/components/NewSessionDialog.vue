<script setup lang="ts">
import { ref, watch, computed } from "vue";
import { X, FolderOpen, ChevronRight } from "lucide-vue-next";
import { open } from "@tauri-apps/plugin-dialog";
import {
  store,
  saveCredential,
  upsertSession,
  type ProxyConfig,
  type SessionMeta,
} from "../store";
import { errText } from "../utils/error";
import { allGroupPaths, normalizeGroup } from "../utils/groups";

type ProxyKind = "direct" | "socks5" | "jump";

const form = ref({
  name: "",
  group: "",
  host: "",
  port: 22,
  user: "root",
  savePassword: false,
  authType: "password" as "password" | "key" | "agent",
  keyPath: "",
  proxyKind: "direct" as ProxyKind,
  proxyHost: "",
  proxyPort: 1080,
  proxyUser: "root",
  proxyPassword: "",
  proxyKeyPath: "",
  proxySavePassword: false,
});
const err = ref("");
const busy = ref(false);

const proxyOpen = ref(false);

/** 已有分组路径，作为输入建议：想放进「生产/华东」不必手打一遍 */
const groupHints = computed(() => allGroupPaths(store.sessions));

/** 切换途径时给出该类型惯用端口，省得用户手改 */
function setProxyKind(kind: ProxyKind) {
  form.value.proxyKind = kind;
  form.value.proxyPort = kind === "jump" ? 22 : 1080;
}

/** 选私钥文件：用系统文件选择器，避免手打路径出错 */
async function pickKey(target: "host" | "proxy" = "host") {
  const picked = await open({
    multiple: false,
    directory: false,
    title: target === "proxy" ? "选择跳板机私钥" : "选择私钥文件",
  });
  if (typeof picked !== "string") return;
  if (target === "proxy") form.value.proxyKeyPath = picked;
  else form.value.keyPath = picked;
}

/** 存盘用的 proxy：不含密码，密码走系统凭据库 */
function buildProxy(): ProxyConfig | null {
  const kind = form.value.proxyKind;
  if (kind === "direct") return null;
  const host = form.value.proxyHost.trim();
  if (kind === "socks5") {
    return { kind: "socks5", host, port: Number(form.value.proxyPort) || 1080 };
  }
  return {
    kind: "jump",
    host,
    port: Number(form.value.proxyPort) || 22,
    user: form.value.proxyUser.trim() || "root",
    keyPath: form.value.proxyKeyPath.trim() || undefined,
    savePassword: form.value.proxySavePassword,
  };
}

const isEdit = computed(() => !!store.ui.editing);

watch(
  () => store.ui.newSessionOpen,
  (open) => {
    if (!open) return;
    err.value = "";
    const e = store.ui.editing;
    if (!e) {
      form.value = {
        name: "",
        group: "",
        host: "",
        port: 22,
        user: "root",
        savePassword: false,
        authType: "password",
        keyPath: "",
        proxyKind: "direct",
        proxyHost: "",
        proxyPort: 1080,
        proxyUser: "root",
        proxyPassword: "",
        proxyKeyPath: "",
        proxySavePassword: false,
      };
      proxyOpen.value = false;
      return;
    }
    const proxy = e.proxy;
    form.value = {
      name: e.name,
      group: e.group,
      host: e.host,
      port: e.port,
      user: e.user,
      savePassword: !!e.savePassword,
      authType: e.authType ?? "password",
      keyPath: e.keyPath ?? "",
      proxyKind: proxy?.kind === "socks5" ? "socks5" : proxy?.kind === "jump" ? "jump" : "direct",
      proxyHost: proxy && proxy.kind !== "direct" ? proxy.host : "",
      proxyPort:
        proxy?.kind === "socks5"
          ? proxy.port
          : proxy?.kind === "jump"
            ? proxy.port
            : 1080,
      proxyUser: proxy?.kind === "jump" ? proxy.user : "root",
      proxyPassword: "",
      proxyKeyPath: proxy?.kind === "jump" ? proxy.keyPath ?? "" : "",
      proxySavePassword: proxy?.kind === "jump" ? !!proxy.savePassword : false,
    };
    proxyOpen.value = !!proxy && proxy.kind !== "direct";
  }
);

function close() {
  store.ui.newSessionOpen = false;
  store.ui.editing = null;
}

async function submit() {
  if (busy.value) return;
  if (form.value.authType === "key" && !form.value.keyPath.trim()) {
    err.value = "私钥认证需要选择私钥文件";
    return;
  }
  if (form.value.proxyKind !== "direct" && !form.value.proxyHost.trim()) {
    err.value =
      form.value.proxyKind === "socks5" ? "请填写 SOCKS5 代理地址" : "请填写跳板机地址";
    return;
  }
  busy.value = true;
  err.value = "";
  const proxy = buildProxy();
  const payload: SessionMeta = {
    id: store.ui.editing?.id ?? crypto.randomUUID(),
    name: form.value.name,
    group: normalizeGroup(form.value.group),
    host: form.value.host,
    port: Number(form.value.port) || 22,
    user: form.value.user,
    savePassword: form.value.authType === "password" && form.value.savePassword,
    authType: form.value.authType,
    keyPath: form.value.authType === "key" ? form.value.keyPath.trim() : "",
    proxy,
  };
  try {
    await upsertSession(payload);
    // 跳板机密码不落 sessions.json，勾了记住就写进系统凭据库
    if (
      proxy?.kind === "jump" &&
      form.value.proxySavePassword &&
      form.value.proxyPassword
    ) {
      await saveCredential(
        { host: proxy.host, port: proxy.port, user: proxy.user },
        form.value.proxyPassword
      ).catch(() => {});
    }
  } catch (e) {
    err.value = errText(e, "保存失败");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="store.ui.newSessionOpen" class="dlg-mask" @click.self="close">
    <div class="dlg">
      <div class="dlg-head">
        <span class="dlg-title">{{ isEdit ? "编辑会话" : "新建会话" }}</span>
        <button class="close" @click="close"><X :size="14" :stroke-width="1.5" /></button>
      </div>

      <div class="dlg-body">
        <!-- 名称与分组并排：设计稿里对话框是两列栅格，不把每项都占满一行 -->
        <div class="row">
          <label class="field grow">
            <span class="label">名称</span>
            <input v-model="form.name" class="input" placeholder="例如 web-server-01" spellcheck="false" />
          </label>
          <label class="field grow">
            <span class="label">分组</span>
            <input
              v-model="form.group"
              class="input"
              list="group-hints"
              placeholder="生产/华东/Web（可留空）"
              spellcheck="false"
            />
            <datalist id="group-hints">
              <option v-for="g in groupHints" :key="g" :value="g" />
            </datalist>
          </label>
        </div>
        <div class="row">
          <label class="field grow">
            <span class="label">主机</span>
            <input v-model="form.host" class="input" placeholder="10.0.0.11" spellcheck="false" />
          </label>
          <label class="field port">
            <span class="label">端口</span>
            <input v-model.number="form.port" class="input tabular" placeholder="22" spellcheck="false" />
          </label>
        </div>
        <label class="field">
          <span class="label">用户名</span>
          <input v-model="form.user" class="input" placeholder="root" spellcheck="false" />
        </label>

        <!-- 连接途径：默认收起，只有需要时才占版面 -->
        <details class="adv" :open="proxyOpen" @toggle="proxyOpen = ($event.target as HTMLDetailsElement).open">
          <summary>
            <ChevronRight :size="12" :stroke-width="2" class="adv-arrow" />
            <span>经由代理 / 跳板机</span>
            <span class="adv-state">{{
              form.proxyKind === "direct"
                ? "直连"
                : form.proxyKind === "socks5"
                  ? "SOCKS5"
                  : "跳板机"
            }}</span>
          </summary>
          <div class="adv-body">
            <div class="seg">
              <button
                :class="{ on: form.proxyKind === 'direct' }"
                @click="setProxyKind('direct')"
              >
                直连
              </button>
              <button
                :class="{ on: form.proxyKind === 'socks5' }"
                @click="setProxyKind('socks5')"
              >
                SOCKS5
              </button>
              <button
                :class="{ on: form.proxyKind === 'jump' }"
                @click="setProxyKind('jump')"
              >
                跳板机
              </button>
            </div>

            <template v-if="form.proxyKind !== 'direct'">
              <div class="row">
                <label class="field grow">
                  <span class="label">{{
                    form.proxyKind === "socks5" ? "代理地址" : "跳板机地址"
                  }}</span>
                  <input
                    v-model="form.proxyHost"
                    class="input"
                    placeholder="10.0.0.9"
                    spellcheck="false"
                  />
                </label>
                <label class="field port">
                  <span class="label">端口</span>
                  <input
                    v-model.number="form.proxyPort"
                    class="input tabular"
                    spellcheck="false"
                  />
                </label>
              </div>
            </template>

            <template v-if="form.proxyKind === 'jump'">
              <div class="row">
                <label class="field grow">
                  <span class="label">跳板机用户名</span>
                  <input v-model="form.proxyUser" class="input" spellcheck="false" />
                </label>
                <label class="field grow">
                  <span class="label">跳板机密码</span>
                  <input
                    v-model="form.proxyPassword"
                    class="input"
                    type="password"
                    placeholder="私钥认证可留空"
                    spellcheck="false"
                  />
                </label>
              </div>
              <label class="field">
                <span class="label">跳板机私钥（填了就走公钥认证）</span>
                <div class="key-row">
                  <input
                    v-model="form.proxyKeyPath"
                    class="input"
                    placeholder="C:\Users\you\.ssh\id_ed25519"
                    spellcheck="false"
                  />
                  <button class="pick" title="选择跳板机私钥" @click="pickKey('proxy')">
                    <FolderOpen :size="13" :stroke-width="1.5" />
                  </button>
                </div>
              </label>
              <label class="check">
                <input v-model="form.proxySavePassword" type="checkbox" />
                <span>记住跳板机密码（存入系统凭据库，不写进会话文件）</span>
              </label>
            </template>

            <p class="note">
              <template v-if="form.proxyKind === 'socks5'">
                先连代理再由它连目标；只支持无认证的 SOCKS5。
              </template>
              <template v-else>
                先登录跳板机，再从它连目标机；目标机的指纹仍按它自己的记录校验。
              </template>
            </p>
          </div>
        </details>

        <div class="field">
          <span class="label">认证方式</span>
          <div class="seg">
            <button
              :class="{ on: form.authType === 'password' }"
              @click="form.authType = 'password'"
            >
              密码
            </button>
            <button :class="{ on: form.authType === 'key' }" @click="form.authType = 'key'">
              私钥
            </button>
            <button :class="{ on: form.authType === 'agent' }" @click="form.authType = 'agent'">
              ssh-agent
            </button>
          </div>
        </div>

        <p v-if="form.authType === 'agent'" class="note">
          由系统 ssh-agent 提供密钥，连接时依次尝试它里面的身份。Windows 需先启动「OpenSSH
          Authentication Agent」服务并 <code>ssh-add</code>；macOS / Linux 用 ssh-agent 或
          1Password 这类兼容 agent。
        </p>

        <label v-if="form.authType === 'key'" class="field">
          <span class="label">私钥文件</span>
          <div class="key-row">
            <input
              v-model="form.keyPath"
              class="input"
              placeholder="C:\Users\you\.ssh\id_ed25519"
              spellcheck="false"
            />
            <button class="pick" title="选择私钥文件" @click="pickKey('host')">
              <FolderOpen :size="13" :stroke-width="1.5" />
            </button>
          </div>
        </label>

        <label v-if="form.authType === 'password'" class="check">
          <input v-model="form.savePassword" type="checkbox" />
          <span>记住密码（存入系统凭据库，连接成功后写入）</span>
        </label>

        <p v-if="err" class="err">{{ err }}</p>
        <p class="note">
          <template v-if="form.authType === 'password'">
            不勾选则每次连接都要输入密码。勾选后密码交给 Windows 凭据管理器托管，不会写进
            sessions.json。
          </template>
          <template v-else-if="form.authType === 'key'">
            私钥口令（如果有）在连接时输入，不落盘。若服务器禁用了密码登录，用这种方式才能进。
          </template>
          <template v-else>
            私钥和口令都由 agent 保管，应用里不留任何私钥副本。
          </template>
        </p>
      </div>

      <div class="dlg-foot">
        <button class="btn-ghost" @click="close">取消</button>
        <button class="btn-primary" :disabled="busy" @click="submit">
          {{ busy ? "保存中…" : "保存" }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dlg-mask {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--c-overlay);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  z-index: 100;
}

.dlg {
  width: 480px;
  max-width: calc(100vw - 48px);
  /* 显式声明纵向排列：这个类名和设置面板的弹窗外壳曾经撞过名，
     当时被那份全局 `display:flex` 摆成了横向三栏，别再依赖默认值 */
  display: flex;
  flex-direction: column;
  background: var(--glass-bg-elevated);
  -webkit-backdrop-filter: var(--glass-blur-strong);
  backdrop-filter: var(--glass-blur-strong);
  border-radius: var(--r-xl);
  box-shadow: var(--rim-inset), 0 0 0 1px var(--glass-border),
    var(--shadow-float);
  overflow: hidden;
}

.dlg-head {
  display: flex;
  align-items: center;
  height: 48px;
  padding: 0 14px 0 var(--pad-dialog-x);
  border-bottom: 1px solid var(--c-border-subtle);
}
.dlg-title {
  flex: 1 1 auto;
  font-size: var(--fs-15);
  font-weight: 600;
  letter-spacing: 0.01em;
}
.close {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
  color: var(--c-text-tertiary);
  transition:
    background var(--dur-fast),
    color var(--dur-fast);
}
.close:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}

/* 字段之间的纵向节奏：12px 的行距 + 6px 的标签间距，四个主题完全一致，
   变的只有颜色，所以来回切主题不会出现"某套看着更挤"的感觉 */
.dlg-body {
  padding: 18px var(--pad-dialog-x) 20px;
  display: flex;
  flex-direction: column;
  gap: var(--s-3);
}
.row {
  display: flex;
  gap: var(--s-2);
}
.grow {
  flex: 1 1 auto;
}
.port {
  flex: 0 0 96px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.label {
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
}
.input {
  height: 32px;
  width: 100%;
  padding: 0 10px;
  border: 1px solid var(--c-field-border);
  border-radius: var(--r-md);
  background: var(--c-field-bg);
  font-size: var(--fs-13);
  outline: none;
  transition:
    border-color var(--dur-fast),
    background var(--dur-fast),
    box-shadow var(--dur-fast);
}
.input::placeholder {
  color: var(--c-text-tertiary);
  opacity: 0.75;
}
.input:hover {
  border-color: var(--c-text-disabled);
}
.input:focus {
  border-color: var(--c-accent);
  background: var(--c-field-bg-focus);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--c-accent) 16%, transparent);
}
.err {
  margin: 0;
  padding: 6px 10px;
  border-radius: var(--r-sm);
  background: var(--c-danger-soft);
  font-size: var(--fs-12);
  color: var(--c-danger);
}
.note {
  margin: 2px 0 0;
  font-size: var(--fs-11);
  line-height: 1.65;
  color: var(--c-text-tertiary);
}
.check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
  cursor: pointer;
  user-select: none;
}
.check input {
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--c-accent);
  cursor: pointer;
}

/* 认证方式分段控件：与新建连接弹窗里的形态保持一致 */
.seg {
  display: flex;
  gap: 3px;
  padding: 3px;
  border-radius: var(--r-md);
  background: var(--c-field-bg);
  border: 1px solid var(--c-field-border);
}
.seg button {
  flex: 1 1 0;
  height: 26px;
  border-radius: var(--r-sm);
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
  transition:
    background var(--dur-fast),
    color var(--dur-fast);
}
.seg button:hover {
  color: var(--c-text-primary);
}
/* 选中态用强调色淡底 + 强调色字：深色主题下比"白底+投影"更清楚，也不抢输入框的注意力 */
.seg button.on {
  background: var(--c-accent-soft);
  color: var(--c-accent);
  font-weight: 500;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c-accent) 22%, transparent);
}
.key-row {
  display: flex;
  gap: 6px;
}

/* 连接途径：默认收起，展开后与其它字段同宽 */
.adv {
  border: 1px solid var(--c-field-border);
  border-radius: var(--r-md);
  background: var(--c-field-bg);
  padding: 0 10px;
  transition: border-color var(--dur-fast);
}
.adv:hover {
  border-color: var(--c-text-disabled);
}
.adv summary {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
  cursor: pointer;
  list-style: none;
}
.adv summary::-webkit-details-marker {
  display: none;
}
.adv-arrow {
  color: var(--c-text-tertiary);
  transition: transform var(--dur-fast);
}
.adv[open] .adv-arrow {
  transform: rotate(90deg);
}
.adv-state {
  margin-left: auto;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.adv-body {
  display: flex;
  flex-direction: column;
  gap: var(--s-3);
  padding: 2px 0 12px;
}
.pick {
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--c-field-border);
  border-radius: var(--r-md);
  background: var(--c-field-bg);
  color: var(--c-text-secondary);
  transition:
    border-color var(--dur-fast),
    color var(--dur-fast),
    background var(--dur-fast);
}
.pick:hover {
  border-color: var(--c-accent);
  color: var(--c-accent);
  background: var(--c-accent-soft);
}

.dlg-foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--s-2);
  padding: 12px var(--pad-dialog-x);
  border-top: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
}
.btn-ghost,
.btn-primary {
  height: 32px;
  min-width: 76px;
  padding: 0 16px;
  border-radius: var(--r-md);
  font-size: var(--fs-13);
  transition:
    background var(--dur-fast),
    border-color var(--dur-fast),
    color var(--dur-fast);
}
.btn-ghost {
  border: 1px solid var(--c-field-border);
  color: var(--c-text-secondary);
  background: transparent;
}
.btn-ghost:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.btn-primary {
  background: var(--c-accent);
  color: var(--c-on-accent);
  font-weight: 500;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.18);
}
.btn-primary:hover:not(:disabled) {
  background: var(--c-accent-hover);
}
.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
