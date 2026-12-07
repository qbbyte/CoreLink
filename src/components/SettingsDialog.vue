<script setup lang="ts">
import { ref, watch, computed } from "vue";
import { X, Copy, Check, KeyRound } from "lucide-vue-next";
import { invoke } from "@tauri-apps/api/core";
import { store, clearAllCredentials } from "../store";

const sessionsPath = ref("—");
const knownPath = ref("—");
const copied = ref("");
const cleared = ref(false);

const savedCount = computed(() => store.sessions.filter((s) => s.savePassword).length);

async function clearCreds() {
  await clearAllCredentials();
  cleared.value = true;
  setTimeout(() => (cleared.value = false), 1500);
}

watch(
  () => store.ui.settingsOpen,
  async (open) => {
    if (!open) return;
    copied.value = "";
    try {
      sessionsPath.value = await invoke<string>("sessions_path");
    } catch {
      sessionsPath.value = "不可用";
    }
    try {
      knownPath.value = await invoke<string>("known_hosts_path");
    } catch {
      knownPath.value = "不可用";
    }
  }
);

async function copy(label: string, text: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = label;
    setTimeout(() => (copied.value = ""), 1200);
  } catch {
    copied.value = "";
  }
}

function close() {
  store.ui.settingsOpen = false;
}
</script>

<template>
  <div v-if="store.ui.settingsOpen" class="dlg-mask" @click.self="close">
    <div class="dlg">
      <div class="dlg-head">
        <span class="dlg-title">设置与信息</span>
        <button class="close" @click="close"><X :size="14" :stroke-width="1.5" /></button>
      </div>

      <div class="dlg-body">
        <div class="kv">
          <span class="k">版本</span>
          <span class="v tabular">coreLink 0.1.0</span>
        </div>

        <div class="sec-title">本地数据</div>

        <div class="kv">
          <span class="k">会话文件</span>
          <span class="v mono ellipsis" :title="sessionsPath">{{ sessionsPath }}</span>
          <button class="copy" title="复制路径" @click="copy('sessions', sessionsPath)">
            <component :is="copied === 'sessions' ? Check : Copy" :size="12" :stroke-width="1.5" />
          </button>
        </div>

        <div class="kv">
          <span class="k">主机密钥</span>
          <span class="v mono ellipsis" :title="knownPath">{{ knownPath }}</span>
          <button class="copy" title="复制路径" @click="copy('known', knownPath)">
            <component :is="copied === 'known' ? Check : Copy" :size="12" :stroke-width="1.5" />
          </button>
        </div>

        <p class="note">
          密码默认不落盘，每次连接时输入。勾选过「记住密码」的会话，密码存放在 Windows
          凭据管理器（macOS 钥匙串 / Linux Secret Service），由系统按当前登录用户加密，
          不写进应用自己的文件。
        </p>

        <div class="sec-title">已保存的密码</div>
        <div class="kv">
          <span class="k">数量</span>
          <span class="v tabular">{{ savedCount }} 个会话</span>
          <button class="text-btn" :disabled="!savedCount" @click="clearCreds">
            <KeyRound :size="12" :stroke-width="1.5" />
            {{ cleared ? "已清除" : "全部清除" }}
          </button>
        </div>
      </div>

      <div class="dlg-foot">
        <button class="btn-primary" @click="close">知道了</button>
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
  width: 480px;
  max-width: calc(100vw - 48px);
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
  gap: 8px;
}
.sec-title {
  margin-top: 4px;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.kv {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  min-width: 0;
  height: 26px;
}
.k {
  flex: 0 0 62px;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.v {
  flex: 1 1 auto;
  min-width: 0;
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
}
.mono {
  font-family: var(--f-mono);
}
.copy {
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--c-text-tertiary);
}
.copy:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.note {
  margin: 2px 0 0;
  font-size: var(--fs-11);
  line-height: 1.7;
  color: var(--c-text-tertiary);
}
.text-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-xs);
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
}
.text-btn:hover:not(:disabled) {
  border-color: var(--c-danger);
  color: var(--c-danger);
  background: var(--c-danger-soft);
}
.text-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.dlg-foot {
  display: flex;
  justify-content: flex-end;
  padding: 10px var(--pad-dialog-x);
  border-top: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
}
.btn-primary {
  height: 26px;
  padding: 0 14px;
  border-radius: var(--r-sm);
  background: var(--c-accent);
  color: #fff;
  font-size: var(--fs-12);
}
.btn-primary:hover {
  background: var(--c-accent-hover);
}
</style>
