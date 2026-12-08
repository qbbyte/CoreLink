<script setup lang="ts">
import { ref, watch, computed, onMounted, onBeforeUnmount } from "vue";
import {
  X,
  Copy,
  Check,
  KeyRound,
  Wand2,
  Type,
  SquareTerminal,
  HardDrive,
  ChevronRight,
  Moon,
  Sun,
  RotateCcw,
  Eraser,
  FileText,
  Trash2,
} from "lucide-vue-next";
import {
  store,
  clearAllCredentials,
  setTermFont,
  setTermTheme,
  setLoginScript,
  setLoginClear,
  pushToActiveSession,
  oneLineScript,
  FONT_CHOICES,
  BT_PS1_SCRIPT,
  DEFAULT_PS1_SCRIPT,
} from "../store";
import { sessionsPath as sessionsPathApi } from "../api/session";
import { knownHostsPath } from "../api/ssh";

type TabId = "look" | "login" | "data";

const TABS: { id: TabId; label: string; icon: unknown }[] = [
  { id: "look", label: "外观", icon: Type },
  { id: "login", label: "登录", icon: SquareTerminal },
  { id: "data", label: "数据", icon: HardDrive },
];

const TITLES: Record<TabId, string> = {
  look: "外观",
  login: "登录",
  data: "数据",
};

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

const isDark = computed(() => store.ui.termTheme === "dark");

function toggleTheme() {
  setTermTheme(isDark.value ? "light" : "dark");
}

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
      sessionsPath.value = await sessionsPathApi();
    } catch {
      sessionsPath.value = "不可用";
    }
    try {
      knownPath.value = await knownHostsPath();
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

function onKey(e: KeyboardEvent) {
  if (e.key === "Escape" && store.ui.settingsOpen) {
    e.stopPropagation();
    close();
  }
}

onMounted(() => window.addEventListener("keydown", onKey, true));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey, true));
</script>

<template>
  <div v-if="store.ui.settingsOpen" class="dlg-mask" @click.self="close">
    <div class="dlg" role="dialog" aria-modal="true">
      <!-- 左栏：分组导航 -->
      <aside class="side">
        <div class="side-brand">设置</div>
        <nav class="side-list">
          <button
            v-for="t in TABS"
            :key="t.id"
            class="side-i"
            :class="[`tone-${t.id}`, { on: tab === t.id }]"
            @click="tab = t.id"
          >
            <span class="side-ico">
              <component :is="t.icon" :size="13" :stroke-width="1.5" />
            </span>
            <span class="side-label">{{ t.label }}</span>
          </button>
        </nav>
        <div class="side-foot tabular">coreLink 0.1.0</div>
      </aside>

      <!-- 右栏：当前分组内容 -->
      <div class="main">
        <header class="main-head">
          <span class="main-title">{{ TITLES[tab] }}</span>
          <button class="close" title="关闭（Esc）" @click="close">
            <X :size="15" :stroke-width="1.5" />
          </button>
        </header>

        <div class="main-body">
          <!-- ---------------- 外观 ---------------- -->
          <template v-if="tab === 'look'">
            <div class="sec">终端</div>
            <div class="card">
              <button class="srow" @click="toggleTheme">
                <span class="sico">
                  <component :is="isDark ? Moon : Sun" :size="12" :stroke-width="1.5" />
                </span>
                <span class="slabel">配色方案</span>
                <span class="sval">{{ isDark ? "深色" : "浅色 · Solarized" }}</span>
                <ChevronRight class="chev" :size="14" :stroke-width="1.5" />
              </button>

              <label class="srow">
                <span class="sico">
                  <Type :size="12" :stroke-width="1.5" />
                </span>
                <span class="slabel">字体</span>
                <select
                  class="select"
                  :value="store.ui.termFont.family"
                  @change="setTermFont({ family: ($event.target as HTMLSelectElement).value })"
                >
                  <option v-for="f in FONT_CHOICES" :key="f" :value="f">{{ f }}</option>
                </select>
              </label>

              <div class="srow srow-stack">
                <div class="srow-main">
                  <span class="sico">
                    <span class="size-glyph">A</span>
                  </span>
                  <span class="slabel">字号</span>
                  <span class="sval tabular">{{ store.ui.termFont.size }} px</span>
                </div>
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
              </div>
            </div>

            <div class="sec">预览</div>
            <div class="card">
              <div class="preview" :class="{ 'preview-dark': isDark }">
                <div class="pv-line" :style="previewStyle">
                  <span class="pv-host">root@VM-0-4-centos</span><span class="pv-dim">:~# </span
                  ><span>ls -al</span>
                </div>
                <div class="pv-line pv-dim" :style="previewStyle">
                  drwxr-xr-x&nbsp;&nbsp;2 root root 4096 Dec&nbsp;&nbsp;8 10:24 www
                </div>
                <div class="pv-line pv-dim" :style="previewStyle">
                  -rw-r--r--&nbsp;&nbsp;1 root root 1256 Dec&nbsp;&nbsp;8 09:51 app.log
                </div>
              </div>
            </div>

            <p class="note">
              本机实测只有 Cascadia Mono / Cascadia Code / Consolas，选其他字体会回退到系统等宽字体。
              字号改动立即生效，并重新计算终端列数。
            </p>
          </template>

          <!-- ---------------- 登录 ---------------- -->
          <template v-else-if="tab === 'login'">
            <div class="sec">提示符</div>
            <div class="card">
              <button class="srow" @click="useTemplate(BT_PS1_SCRIPT)">
                <span class="sico">
                  <Wand2 :size="12" :stroke-width="1.5" />
                </span>
                <span class="slabel">宝塔风格</span>
                <span class="sval">橙色主机名 · 方括号</span>
                <ChevronRight class="chev" :size="14" :stroke-width="1.5" />
              </button>

              <button class="srow" :disabled="!store.ui.loginScript" @click="resetPs1">
                <span class="sico">
                  <RotateCcw :size="12" :stroke-width="1.5" />
                </span>
                <span class="slabel">恢复默认</span>
                <span class="sval">服务器原生提示符</span>
              </button>

              <div class="srow">
                <span class="sico">
                  <Eraser :size="12" :stroke-width="1.5" />
                </span>
                <span class="slabel">执行后清屏</span>
                <span class="sval">擦掉命令回显</span>
                <button
                  class="switch"
                  :class="{ on: store.ui.loginScriptClear }"
                  role="switch"
                  :aria-checked="store.ui.loginScriptClear"
                  @click="setLoginClear(!store.ui.loginScriptClear)"
                >
                  <i></i>
                </button>
              </div>
            </div>

            <div class="sec">自定义脚本</div>
            <div class="card">
              <textarea
                class="area"
                rows="6"
                spellcheck="false"
                placeholder="例如：export PS1=... ; alias ls='ls --color=auto'"
                :value="store.ui.loginScript"
                @input="setLoginScript(($event.target as HTMLTextAreaElement).value)"
              ></textarea>
              <div class="area-foot">连接成功后自动执行一次 · 上方按钮点击即应用到当前会话</div>
            </div>

            <p class="note">
              多行会合并成一条命令执行，<span class="mono">#</span> 注释行会被忽略。只影响当前会话，
              不改服务器文件；想永久生效请写进 <span class="mono">~/.bashrc</span>。
            </p>
          </template>

          <!-- ---------------- 数据 ---------------- -->
          <template v-else>
            <div class="sec">本地文件</div>
            <div class="card">
              <div class="pblock">
                <div class="pblock-head">
                  <span class="sico">
                    <FileText :size="12" :stroke-width="1.5" />
                  </span>
                  <span class="slabel">会话文件</span>
                  <button class="mini-copy" title="复制路径" @click="copy('sessions', sessionsPath)">
                    <component
                      :is="copied === 'sessions' ? Check : Copy"
                      :size="12"
                      :stroke-width="1.5"
                    />
                  </button>
                </div>
                <div class="pval mono">{{ sessionsPath }}</div>
              </div>

              <div class="pblock">
                <div class="pblock-head">
                  <span class="sico">
                    <KeyRound :size="12" :stroke-width="1.5" />
                  </span>
                  <span class="slabel">主机密钥</span>
                  <button class="mini-copy" title="复制路径" @click="copy('known', knownPath)">
                    <component
                      :is="copied === 'known' ? Check : Copy"
                      :size="12"
                      :stroke-width="1.5"
                    />
                  </button>
                </div>
                <div class="pval mono">{{ knownPath }}</div>
              </div>
            </div>

            <div class="sec">凭据</div>
            <div class="card">
              <div class="srow">
                <span class="sico">
                  <KeyRound :size="12" :stroke-width="1.5" />
                </span>
                <span class="slabel">已保存的密码</span>
                <span class="sval tabular">{{ savedCount }} 个会话</span>
              </div>

              <button class="srow" :disabled="!savedCount" @click="clearCreds">
                <span class="sico sico-danger">
                  <Trash2 :size="12" :stroke-width="1.5" />
                </span>
                <span class="slabel sico-danger-text">{{ cleared ? "已清除" : "全部清除" }}</span>
              </button>
            </div>

            <p class="note">
              密码默认不落盘，每次连接时输入。勾选过「记住密码」的会话存放在系统凭据库
              （Windows 凭据管理器 / macOS 钥匙串 / Linux Secret Service），按当前登录用户加密，
              不写进应用自己的文件。
            </p>
          </template>

          <div class="foot-note">设置即时保存，无需确认</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dlg-mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  background: rgba(15, 23, 38, 0.26);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}

.dlg {
  width: 760px;
  height: 600px;
  display: flex;
  overflow: hidden;
  background: var(--c-bg-surface);
  border-radius: 14px;
  box-shadow:
    0 24px 64px rgba(18, 28, 45, 0.22),
    0 2px 8px rgba(18, 28, 45, 0.08);
}

/* ---------------- 左栏 ---------------- */
.side {
  width: 208px;
  flex: 0 0 208px;
  display: flex;
  flex-direction: column;
  padding: 14px 10px 10px;
  background: var(--c-bg-subtle);
  border-right: 1px solid var(--c-border-subtle);
}
.side-brand {
  padding: 2px 10px 14px;
  font-size: 13px;
  font-weight: 600;
  color: var(--c-text-primary);
  letter-spacing: 0.2px;
}
.side-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.side-i {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 38px;
  padding: 0 10px;
  border-radius: 8px;
  color: var(--c-text-secondary);
  text-align: left;
  transition:
    background 0.12s,
    color 0.12s;
}
.side-i:hover {
  background: var(--c-bg-hover);
}
.side-i.on {
  background: var(--c-bg-surface);
  color: var(--c-text-primary);
  box-shadow:
    inset 0 0 0 1px var(--c-border-subtle),
    0 1px 2px rgba(18, 28, 45, 0.04);
}
.side-ico {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
  border-radius: 6px;
  background: var(--c-accent-soft);
  color: var(--c-accent);
}
.tone-login .side-ico {
  background: var(--c-success-soft);
  color: var(--c-success);
}
.tone-data .side-ico {
  background: var(--c-bg-sunken);
  color: var(--c-text-secondary);
}
.side-label {
  font-size: 13px;
}
.side-foot {
  margin-top: auto;
  padding: 0 10px 4px;
  font-size: 11px;
  color: var(--c-text-disabled);
}

/* ---------------- 右栏 ---------------- */
.main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.main-head {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 46px;
  flex: 0 0 46px;
}
.main-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--c-text-primary);
}
.close {
  position: absolute;
  top: 50%;
  right: 10px;
  transform: translateY(-50%);
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 7px;
  color: var(--c-text-tertiary);
}
.close:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.main-body {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 2px 22px 18px;
}

.sec {
  margin: 16px 0 8px;
  padding-left: 2px;
  font-size: 12px;
  color: var(--c-text-tertiary);
}
.card {
  background: var(--c-bg-surface);
  border: 1px solid var(--c-border-subtle);
  border-radius: 10px;
  overflow: hidden;
}

/* ---------------- 行 ---------------- */
.srow {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 48px;
  padding: 0 12px;
  text-align: left;
}
button.srow {
  transition: background 0.1s;
}
button.srow:hover:not(:disabled) {
  background: var(--c-bg-hover);
}
button.srow:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.sico {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
  border-radius: 6px;
  background: var(--c-accent-soft);
  color: var(--c-accent);
}
.sico-danger {
  background: var(--c-danger-soft);
  color: var(--c-danger);
}
.sico-danger-text {
  color: var(--c-danger);
}
.size-glyph {
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}
.slabel {
  font-size: 13px;
  color: var(--c-text-primary);
  white-space: nowrap;
}
.sval {
  margin-left: auto;
  max-width: 46%;
  overflow: hidden;
  font-size: 12.5px;
  color: var(--c-text-tertiary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chev {
  flex: 0 0 auto;
  color: var(--c-text-disabled);
}
.select {
  margin-left: auto;
  max-width: 62%;
  padding: 2px 0;
  border: none;
  background: transparent;
  font-size: 12.5px;
  color: var(--c-text-secondary);
  text-align: right;
  outline: none;
  cursor: pointer;
}

.srow-stack {
  display: block;
  padding: 10px 12px 14px;
}
.srow-main {
  display: flex;
  align-items: center;
  gap: 10px;
}

/* 自绘滑杆：4px 轨道 + 按 --p 填充 + 白滑块 */
.range {
  width: 100%;
  height: 4px;
  margin-top: 12px;
  appearance: none;
  border-radius: 2px;
  outline: none;
  background: linear-gradient(
    to right,
    var(--c-accent) 0,
    var(--c-accent) var(--p),
    var(--c-border-subtle) var(--p),
    var(--c-border-subtle) 100%
  );
  cursor: pointer;
}
.range::-webkit-slider-thumb {
  appearance: none;
  width: 12px;
  height: 12px;
  border: 1px solid var(--c-border-strong);
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(18, 28, 45, 0.18);
}

/* ---------------- 开关 ---------------- */
.switch {
  position: relative;
  margin-left: 10px;
  width: 36px;
  height: 20px;
  flex: 0 0 auto;
  border-radius: 999px;
  background: var(--c-border-strong);
  transition: background 0.16s;
  cursor: pointer;
}
.switch i {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(18, 28, 45, 0.24);
  transition: transform 0.16s;
}
.switch.on {
  background: var(--c-accent);
}
.switch.on i {
  transform: translateX(16px);
}

/* ---------------- 预览块 ---------------- */
.preview {
  padding: 14px 14px 16px;
  background: var(--c-bg-subtle);
  border-radius: 9px;
  margin: 10px;
  overflow: hidden;
}
.preview-dark {
  background: #0f1419;
}
.pv-line {
  line-height: 1.75;
  white-space: pre;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--c-text-primary);
}
.pv-host {
  color: var(--c-accent);
}
.preview-dark .pv-line {
  color: #d6dde6;
}
.preview-dark .pv-host {
  color: #6cb6ff;
}
.pv-dim {
  color: var(--c-text-tertiary);
}
.preview-dark .pv-dim {
  color: #6b7785;
}

/* ---------------- 路径块 ---------------- */
.pblock {
  padding: 10px 12px 12px;
}
.pblock + .pblock {
  border-top: 1px solid var(--c-bg-hover);
}
.pblock-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.mini-copy {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  margin-left: auto;
  border-radius: 5px;
  color: var(--c-text-tertiary);
}
.mini-copy:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.pval {
  margin-top: 8px;
  padding: 7px 9px;
  border-radius: 6px;
  background: var(--c-bg-subtle);
  font-size: 12px;
  line-height: 1.55;
  color: var(--c-text-secondary);
  word-break: break-all;
  user-select: text;
}

/* ---------------- 脚本输入 ---------------- */
.area {
  display: block;
  width: 100%;
  min-height: 108px;
  padding: 12px;
  border: none;
  background: transparent;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12px;
  line-height: 1.65;
  color: var(--c-text-primary);
  resize: none;
  outline: none;
}
.area::placeholder {
  color: var(--c-text-disabled);
}
.area-foot {
  padding: 8px 12px;
  border-top: 1px solid var(--c-bg-hover);
  font-size: 11.5px;
  color: var(--c-text-tertiary);
}

/* ---------------- 说明与底部 ---------------- */
.note {
  margin: 10px 2px 0;
  font-size: 11.5px;
  line-height: 1.65;
  color: var(--c-text-tertiary);
}
.mono {
  font-family: var(--font-mono, ui-monospace, Consolas, monospace);
}
.foot-note {
  margin-top: auto;
  padding-top: 14px;
  border-top: 1px solid var(--c-border-subtle);
  font-size: 11px;
  color: var(--c-text-disabled);
  text-align: center;
}
</style>
