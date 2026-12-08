<script setup lang="ts">
import { ref, watch, computed } from "vue";
import {
  X,
  Copy,
  Check,
  KeyRound,
  Wand2,
  Type,
  SquareTerminal,
  HardDrive,
} from "lucide-vue-next";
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
  BT_PS1_SCRIPT,
  DEFAULT_PS1_SCRIPT,
} from "../store";

type TabId = "look" | "login" | "data";

const TABS: { id: TabId; label: string; icon: unknown }[] = [
  { id: "look", label: "外观", icon: Type },
  { id: "login", label: "登录", icon: SquareTerminal },
  { id: "data", label: "数据", icon: HardDrive },
];

const tab = ref<TabId>("look");
const sessionsPath = ref("—");
const knownPath = ref("—");
const copied = ref("");
const cleared = ref(false);

const savedCount = computed(() => store.sessions.filter((s) => s.savePassword).length);

/** 字号滑杆的填充比例，用于自绘轨道 */
const sizePct = computed(() => {
  const v = store.ui.termFont.size;
  return `${Math.min(100, Math.max(0, ((v - 11) / 9) * 100))}%`;
});

const previewStyle = computed(() => ({
  fontFamily: `"${store.ui.termFont.family}",Consolas,ui-monospace,monospace`,
  fontSize: `${store.ui.termFont.size}px`,
}));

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
      <header class="dlg-head">
        <span class="dlg-title">设置</span>
        <span class="dlg-ver tabular">coreLink 0.1.0</span>
        <button class="close" title="关闭（Esc）" @click="close">
          <X :size="14" :stroke-width="1.5" />
        </button>
      </header>

      <div class="dlg-body">
        <nav class="nav">
          <button
            v-for="t in TABS"
            :key="t.id"
            class="nav-i"
            :class="{ 'nav-on': tab === t.id }"
            @click="tab = t.id"
          >
            <component :is="t.icon" :size="13" :stroke-width="1.5" />
            <span>{{ t.label }}</span>
          </button>
        </nav>

        <div class="pane">
          <!-- ---------------- 外观 ---------------- -->
          <template v-if="tab === 'look'">
            <div class="row">
              <span class="label">字体</span>
              <select
                class="select"
                :value="store.ui.termFont.family"
                @change="setTermFont({ family: ($event.target as HTMLSelectElement).value })"
              >
                <option v-for="f in FONT_CHOICES" :key="f" :value="f">{{ f }}</option>
              </select>
            </div>

            <div class="row">
              <span class="label">字号</span>
              <input
                class="range"
                type="range"
                min="11"
                max="20"
                step="0.5"
                :style="{ '--p': sizePct }"
                :value="store.ui.termFont.size"
                @input="setTermFont({ size: Number(($event.target as HTMLInputElement).value) })"
              />
              <span class="val tabular size-val">{{ store.ui.termFont.size }} px</span>
            </div>

            <div class="preview" :class="{ 'preview-dark': store.ui.termTheme === 'dark' }">
              <div class="pv-line" :style="previewStyle">
                <span class="pv-host">root@VM-0-4-centos</span><span class="pv-dim">:~# </span
                ><span>ls -al</span>
              </div>
              <div class="pv-line pv-dim" :style="previewStyle">
                drwxr-xr-x  2 root root 4096 Dec  8 10:24 www
              </div>
              <div class="pv-line pv-dim" :style="previewStyle">
                -rw-r--r--  1 root root 1256 Dec  8 09:51 app.log
              </div>
            </div>

            <p class="hint">
              本机实测只有 Cascadia Mono / Cascadia Code / Consolas，选其他字体会回退到系统等宽字体。
              字号改动会立即生效，并重新计算列数。
            </p>
          </template>

          <!-- ---------------- 登录 ---------------- -->
          <template v-else-if="tab === 'login'">
            <div class="group-title">连接成功后自动执行一次</div>
            <textarea
              class="area"
              rows="5"
              spellcheck="false"
              placeholder="例如：export PS1=... ; alias ls='ls --color=auto'"
              :value="store.ui.loginScript"
              @input="setLoginScript(($event.target as HTMLTextAreaElement).value)"
            ></textarea>

            <div class="row-actions">
              <button class="text-btn" @click="useTemplate(BT_PS1_SCRIPT)">
                <Wand2 :size="12" :stroke-width="1.5" />
                宝塔风格
              </button>
              <button class="text-btn" :disabled="!store.ui.loginScript" @click="resetPs1">
                恢复默认
              </button>
              <span class="grow"></span>
              <span class="mini-note">点击即应用到当前会话</span>
            </div>

            <label class="check">
              <input
                type="checkbox"
                :checked="store.ui.loginScriptClear"
                @change="setLoginClear(($event.target as HTMLInputElement).checked)"
              />
              <span>执行后清屏（把命令回显和登录 banner 一起擦掉）</span>
            </label>

            <p class="hint">
              多行会合并成一条命令执行，`#` 注释行会被忽略。只影响当前会话，不改服务器文件；
              想永久生效请写进 <span class="mono">~/.bashrc</span>。
            </p>
          </template>

          <!-- ---------------- 数据 ---------------- -->
          <template v-else>
            <div class="group-title">本地文件</div>

            <div class="path-item">
              <div class="path-head">
                <span class="label">会话文件</span>
                <button class="copy" title="复制路径" @click="copy('sessions', sessionsPath)">
                  <component
                    :is="copied === 'sessions' ? Check : Copy"
                    :size="12"
                    :stroke-width="1.5"
                  />
                </button>
              </div>
              <div class="path-val mono">{{ sessionsPath }}</div>
            </div>

            <div class="path-item">
              <div class="path-head">
                <span class="label">主机密钥</span>
                <button class="copy" title="复制路径" @click="copy('known', knownPath)">
                  <component :is="copied === 'known' ? Check : Copy" :size="12" :stroke-width="1.5" />
                </button>
              </div>
              <div class="path-val mono">{{ knownPath }}</div>
            </div>

            <div class="group-title">已保存的密码</div>

            <div class="row">
              <span class="label">数量</span>
              <span class="val tabular">{{ savedCount }} 个会话</span>
              <span class="grow"></span>
              <button class="text-btn danger" :disabled="!savedCount" @click="clearCreds">
                <KeyRound :size="12" :stroke-width="1.5" />
                {{ cleared ? "已清除" : "全部清除" }}
              </button>
            </div>

            <p class="hint">
              密码默认不落盘，每次连接时输入。勾选过「记住密码」的会话，密码存放在系统凭据库
              （Windows 凭据管理器 / macOS 钥匙串 / Linux Secret Service），按当前登录用户加密，
              不写进应用自己的文件。
            </p>
          </template>
        </div>
      </div>

      <footer class="dlg-foot">
        <span class="foot-hint">设置即时保存，无需确认</span>
        <button class="btn-primary" @click="close">完成</button>
      </footer>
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
  display: flex;
  flex-direction: column;
  width: 660px;
  height: 540px;
  max-width: calc(100vw - 48px);
  max-height: calc(100vh - 96px);
  background: var(--glass-bg-elevated);
  -webkit-backdrop-filter: var(--glass-blur-strong);
  backdrop-filter: var(--glass-blur-strong);
  border-radius: var(--r-lg);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 0 0 1px var(--glass-border),
    0 12px 40px rgba(28, 42, 66, 0.18);
  overflow: hidden;
}

.dlg-head {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  height: 46px;
  padding: 0 var(--pad-dialog-x);
  border-bottom: 1px solid var(--c-border-subtle);
  flex: 0 0 auto;
}
.dlg-title {
  font-size: var(--fs-15);
  font-weight: 600;
}
.dlg-ver {
  margin-left: auto;
  margin-right: var(--s-2);
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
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
  flex: 1 1 auto;
  display: flex;
  min-height: 0;
}

/* 左侧分组导航：一屏只放一个分区，不用整页滚动 */
.nav {
  flex: 0 0 148px;
  width: 148px;
  padding: 8px;
  border-right: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.nav-i {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 10px;
  border-radius: var(--r-sm);
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
  text-align: left;
}
.nav-i:hover {
  background: rgba(28, 42, 66, 0.05);
  color: var(--c-text-primary);
}
.nav-on {
  background: var(--c-bg-surface);
  color: var(--c-text-primary);
  box-shadow: inset 0 0 0 1px var(--glass-border), 0 1px 2px rgba(28, 42, 66, 0.06);
}
.nav-on :deep(svg) {
  color: var(--c-accent);
}

.pane {
  flex: 1 1 auto;
  min-width: 0;
  padding: 16px 20px 20px;
  overflow-y: auto;
}

.group-title {
  margin: 2px 0 8px;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  letter-spacing: 0.02em;
}
.group-title:not(:first-child) {
  margin-top: 20px;
}

.row {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  min-height: 32px;
}
.row + .row {
  margin-top: 6px;
}
.label {
  flex: 0 0 76px;
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
}
.val {
  flex: 1 1 auto;
  min-width: 0;
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
}
.grow {
  flex: 1 1 auto;
}

.select {
  flex: 1 1 auto;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-sm);
  background: var(--c-bg-subtle);
  font-size: var(--fs-12);
  color: var(--c-text-primary);
  outline: none;
}
.select:focus {
  border-color: var(--c-accent);
  background: var(--c-bg-surface);
}

/* 自绘滑杆：原生控件在这套界面里太粗糙 */
.range {
  flex: 1 1 auto;
  height: 16px;
  -webkit-appearance: none;
  background: transparent;
  cursor: pointer;
}
.range::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 2px;
  background: linear-gradient(
    to right,
    var(--c-accent) var(--p),
    var(--c-border-strong) var(--p)
  );
}
.range::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 12px;
  height: 12px;
  margin-top: -4px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 0 1px rgba(28, 42, 66, 0.22), 0 1px 2px rgba(28, 42, 66, 0.2);
}
.size-val {
  flex: 0 0 48px;
  text-align: right;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}

/* 字体预览：跟着当前字体/字号/终端配色走，选完立刻能判断 */
.preview {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--c-border-subtle);
  background: #fdf6e3;
  color: #586e75;
  overflow: hidden;
}
.preview-dark {
  background: #0f1419;
  color: #d6dde6;
  border-color: rgba(255, 255, 255, 0.08);
}
.pv-line {
  white-space: nowrap;
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pv-host {
  color: #859900;
}
.preview-dark .pv-host {
  color: #8bd49c;
}
.pv-dim {
  color: #93a1a1;
}
.preview-dark .pv-dim {
  color: #6b7785;
}

.area {
  width: 100%;
  min-height: 110px;
  padding: 8px 10px;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-sm);
  background: var(--c-bg-subtle);
  font-family: var(--f-mono);
  font-size: var(--fs-11);
  line-height: 1.7;
  color: var(--c-text-primary);
  outline: none;
  resize: vertical;
}
.area:focus {
  border-color: var(--c-accent);
  background: var(--c-bg-surface);
}

.row-actions {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  margin-top: 10px;
}
.mini-note {
  font-size: var(--fs-11);
  color: var(--c-text-disabled);
}

.check {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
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

.hint {
  margin: 10px 0 0;
  font-size: var(--fs-11);
  line-height: 1.75;
  color: var(--c-text-tertiary);
}

.text-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-sm);
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
  background: var(--c-bg-surface);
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

.path-item + .path-item {
  margin-top: 10px;
}
.path-head {
  display: flex;
  align-items: center;
  gap: var(--s-2);
}
.path-val {
  margin-top: 4px;
  padding: 6px 8px;
  border-radius: var(--r-xs);
  background: var(--c-bg-subtle);
  font-size: var(--fs-11);
  line-height: 1.6;
  color: var(--c-text-secondary);
  word-break: break-all;
  user-select: text;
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

.mono {
  font-family: var(--f-mono);
}

.dlg-foot {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  padding: 10px var(--pad-dialog-x);
  border-top: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
  flex: 0 0 auto;
}
.foot-hint {
  flex: 1 1 auto;
  font-size: var(--fs-11);
  color: var(--c-text-disabled);
}
.btn-primary {
  height: 28px;
  padding: 0 18px;
  border-radius: var(--r-sm);
  background: var(--c-accent);
  color: #fff;
  font-size: var(--fs-12);
}
.btn-primary:hover {
  background: var(--c-accent-hover);
}
</style>
