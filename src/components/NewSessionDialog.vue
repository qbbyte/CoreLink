<script setup lang="ts">
import { ref, watch, computed } from "vue";
import { X, FolderOpen } from "lucide-vue-next";
import { open } from "@tauri-apps/plugin-dialog";
import { store, upsertSession, type SessionMeta } from "../store";
import { errText } from "../utils/error";

const form = ref({
  name: "",
  group: "",
  host: "",
  port: 22,
  user: "root",
  savePassword: false,
  authType: "password" as "password" | "key",
  keyPath: "",
});
const err = ref("");
const busy = ref(false);

/** 选私钥文件：用系统文件选择器，避免手打路径出错 */
async function pickKey() {
  const picked = await open({
    multiple: false,
    directory: false,
    title: "选择私钥文件",
  });
  if (typeof picked === "string") form.value.keyPath = picked;
}

const isEdit = computed(() => !!store.ui.editing);

watch(
  () => store.ui.newSessionOpen,
  (open) => {
    if (!open) return;
    err.value = "";
    const e = store.ui.editing;
    form.value = e
      ? {
          name: e.name,
          group: e.group,
          host: e.host,
          port: e.port,
          user: e.user,
          savePassword: !!e.savePassword,
          authType: e.authType === "key" ? "key" : "password",
          keyPath: e.keyPath ?? "",
        }
      : {
          name: "",
          group: "",
          host: "",
          port: 22,
          user: "root",
          savePassword: false,
          authType: "password",
          keyPath: "",
        };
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
  busy.value = true;
  err.value = "";
  const payload: SessionMeta = {
    id: store.ui.editing?.id ?? crypto.randomUUID(),
    name: form.value.name,
    group: form.value.group,
    host: form.value.host,
    port: Number(form.value.port) || 22,
    user: form.value.user,
    savePassword: form.value.authType === "password" && form.value.savePassword,
    authType: form.value.authType,
    keyPath: form.value.authType === "key" ? form.value.keyPath.trim() : "",
  };
  try {
    await upsertSession(payload);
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
        <label class="field">
          <span class="label">名称</span>
          <input v-model="form.name" class="input" placeholder="例如 web-server-01" spellcheck="false" />
        </label>
        <label class="field">
          <span class="label">分组</span>
          <input v-model="form.group" class="input" placeholder="例如 生产环境（可留空）" spellcheck="false" />
        </label>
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
          </div>
        </div>

        <label v-if="form.authType === 'key'" class="field">
          <span class="label">私钥文件</span>
          <div class="key-row">
            <input
              v-model="form.keyPath"
              class="input"
              placeholder="C:\Users\you\.ssh\id_ed25519"
              spellcheck="false"
            />
            <button class="pick" title="选择私钥文件" @click="pickKey">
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
          <template v-else>
            私钥口令（如果有）在连接时输入，不落盘。若服务器禁用了密码登录，用这种方式才能进。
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
  background: rgba(28, 36, 48, 0.18);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
  z-index: 100;
}

.dlg {
  width: 460px;
  max-width: calc(100vw - 48px);
  /* 显式声明纵向排列：这个类名和设置面板的弹窗外壳曾经撞过名，
     当时被那份全局 `display:flex` 摆成了横向三栏，别再依赖默认值 */
  display: flex;
  flex-direction: column;
  background: var(--glass-bg-elevated);
  -webkit-backdrop-filter: var(--glass-blur-strong);
  backdrop-filter: var(--glass-blur-strong);
  border-radius: var(--r-lg);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 0 0 1px var(--glass-border),
    0 8px 32px rgba(28, 42, 66, 0.16);
  overflow: hidden;
}

.dlg-head {
  display: flex;
  align-items: center;
  height: 44px;
  padding: 0 var(--pad-dialog-x);
  border-bottom: 1px solid var(--c-border-subtle);
}
.dlg-title {
  flex: 1 1 auto;
  font-size: var(--fs-15);
  font-weight: 600;
}
.close {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
  color: var(--c-text-tertiary);
}
.close:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}

.dlg-body {
  padding: var(--pad-dialog-y) var(--pad-dialog-x);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.row {
  display: flex;
  gap: var(--s-2);
}
.grow {
  flex: 1 1 auto;
}
.port {
  flex: 0 0 92px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.label {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.input {
  height: 30px;
  width: 100%;
  padding: 0 var(--s-2);
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-sm);
  background: var(--c-bg-subtle);
  font-size: var(--fs-13);
  outline: none;
  transition: border-color var(--dur-fast), background var(--dur-fast);
}
.input:focus {
  border-color: var(--c-accent);
  background: var(--c-bg-surface);
}
.err {
  margin: 0;
  font-size: var(--fs-12);
  color: var(--c-danger);
}
.note {
  margin: 2px 0 0;
  font-size: var(--fs-11);
  line-height: 1.6;
  color: var(--c-text-tertiary);
}
.check {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
  cursor: pointer;
}
.check input {
  width: 13px;
  height: 13px;
  accent-color: var(--c-accent);
  cursor: pointer;
}

/* 认证方式分段控件：与新建连接弹窗里的形态保持一致 */
.seg {
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: var(--r-sm);
  background: var(--c-bg-subtle);
  border: 1px solid var(--c-border-subtle);
}
.seg button {
  flex: 1 1 0;
  height: 24px;
  border-radius: var(--r-xs);
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
}
.seg button.on {
  background: var(--c-bg-surface);
  color: var(--c-accent);
  box-shadow: 0 1px 2px rgba(28, 42, 66, 0.08);
}
.key-row {
  display: flex;
  gap: 4px;
}
.pick {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-sm);
  color: var(--c-text-secondary);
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
  padding: 10px var(--pad-dialog-x);
  border-top: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
}
.btn-ghost,
.btn-primary {
  height: 28px;
  padding: 0 var(--s-4);
  border-radius: var(--r-sm);
  font-size: var(--fs-12);
}
.btn-ghost {
  border: 1px solid var(--c-border-strong);
  color: var(--c-text-secondary);
  background: transparent;
}
.btn-ghost:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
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
</style>
