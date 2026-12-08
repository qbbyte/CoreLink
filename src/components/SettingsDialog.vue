<script setup lang="ts">
import { ref, watch, computed } from "vue";
import { X, Copy, Check, KeyRound, Wand2 } from "lucide-vue-next";
import { invoke } from "@tauri-apps/api/core";
import {
  store,
  clearAllCredentials,
  setTermFont,
  setLoginScript,
  setLoginClear,
  pushToActiveSession,
  oneLineScript,
  FONT_CHOICES,
  COLOR_PS1_SCRIPT,
  BT_PS1_SCRIPT,
  DEFAULT_PS1_SCRIPT,
} from "../store";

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

/** 点模板就立刻打到当前会话，否则用户会以为没生效（脚本本来只在连接时跑一次） */
async function useTemplate(script: string) {
  setLoginScript(script);
  await pushToActiveSession(oneLineScript(script));
}

/** 恢复服务器原生提示符：清掉自定义脚本，并把当前会话的 PS1 还原 */
async function resetPs1() {
  setLoginScript("");
  await pushToActiveSession(DEFAULT_PS1_SCRIPT);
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

        <div class="sec-title">终端外观</div>

        <div class="kv">
          <span class="k">字体</span>
          <select
            class="select"
            :value="store.ui.termFont.family"
            @change="setTermFont({ family: ($event.target as HTMLSelectElement).value })"
          >
            <option v-for="f in FONT_CHOICES" :key="f" :value="f">{{ f }}</option>
          </select>
        </div>

        <div class="kv">
          <span class="k">字号</span>
          <input
            class="range"
            type="range"
            min="11"
            max="20"
            step="0.5"
            :value="store.ui.termFont.size"
            @input="setTermFont({ size: Number(($event.target as HTMLInputElement).value) })"
          />
          <span class="v tabular size-val">{{ store.ui.termFont.size }} px</span>
        </div>

        <div class="sec-title">登录后自动执行</div>

        <textarea
          class="area"
          rows="4"
          spellcheck="false"
          placeholder="连接成功后自动执行一次，例如彩色提示符、ls 别名"
          :value="store.ui.loginScript"
          @input="setLoginScript(($event.target as HTMLTextAreaElement).value)"
        ></textarea>

        <div class="row-actions">
          <button class="text-btn" @click="useTemplate(BT_PS1_SCRIPT)">
            <Wand2 :size="12" :stroke-width="1.5" />
            宝塔风格
          </button>
          <button class="text-btn" @click="useTemplate(COLOR_PS1_SCRIPT)">
            <Wand2 :size="12" :stroke-width="1.5" />
            冒号风格
          </button>
          <button class="text-btn" :disabled="!store.ui.loginScript" @click="resetPs1">
            恢复默认
          </button>
        </div>

        <label class="check">
          <input
            type="checkbox"
            :checked="store.ui.loginScriptClear"
            @change="setLoginClear(($event.target as HTMLInputElement).checked)"
          />
          <span>执行后清屏（回显的命令行会被擦掉）</span>
        </label>

        <p class="note">
          只对当前会话生效，不改服务器文件；<strong>模板改动需重新连接才生效</strong>，已在线的终端不会变。
          想永久生效请写进 <span class="mono">~/.bashrc</span>。
        </p>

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
          <button class="text-btn danger" :disabled="!savedCount" @click="clearCreds">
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
  border-color: var(--c-accent);
  color: var(--c-accent);
  background: var(--c-accent-soft);
}
.text-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.text-btn.danger:hover:not(:disabled) {
  border-color: var(--c-danger);
  color: var(--c-danger);
  background: var(--c-danger-soft);
}

.select {
  flex: 1 1 auto;
  height: 24px;
  padding: 0 6px;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-xs);
  background: var(--c-bg-subtle);
  font-size: var(--fs-12);
  color: var(--c-text-primary);
  outline: none;
}
.select:focus {
  border-color: var(--c-accent);
}
.range {
  flex: 1 1 auto;
  accent-color: var(--c-accent);
  height: 18px;
}
.size-val {
  flex: 0 0 44px;
  text-align: right;
  font-size: var(--fs-11);
}
.area {
  width: 100%;
  min-height: 62px;
  padding: 6px 8px;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-sm);
  background: var(--c-bg-subtle);
  font-family: var(--f-mono);
  font-size: var(--fs-11);
  line-height: 1.6;
  color: var(--c-text-primary);
  outline: none;
  resize: vertical;
}
.area:focus {
  border-color: var(--c-accent);
}
.row-actions {
  display: flex;
  gap: var(--s-2);
}
.mono {
  font-family: var(--f-mono);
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
