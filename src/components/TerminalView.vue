<script setup lang="ts">
/**
 * 终端标签的装配层。
 *
 * 这里只负责「把几块拼起来 + 会话配置与表单的双向同步」，具体分四块：
 * - useTerminalInstance：xterm 实例、addon、主题/字体、尺寸
 * - useConnection：连接、断线重连、主机密钥确认
 * - useTerminalMenu / useTerminalSearch：剪贴板、右键菜单、查找
 * - useTerminalDrop：把本地文件拖进来插路径
 *
 * term / fit / search / sessionId / errMsg 是多块共用的可变引用，统一由本组件持有，
 * 各 composable 只拿 ref，避免互相 import 形成环。
 */
import { computed, ref, shallowRef, watch } from "vue";
import { Moon, Sun } from "lucide-vue-next";
import type { SearchAddon } from "@xterm/addon-search";
import type { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";
import {
  type SessionMeta,
  deleteCredential,
  loadCredential,
  saveCredential,
  store,
  upsertSession,
} from "../store";
import { errText } from "../utils/error";
import { type ConnectForm, useConnection } from "./terminal/useConnection";
import { useTerminalDrop } from "./terminal/useTerminalDrop";
import { useTerminalInstance } from "./terminal/useTerminalInstance";
import { useTerminalMenu } from "./terminal/useTerminalMenu";
import { useTerminalSearch } from "./terminal/useTerminalSearch";
import TerminalConnectBar from "./terminal/TerminalConnectBar.vue";
import TerminalContextMenu from "./terminal/TerminalContextMenu.vue";
import TerminalDropHint from "./terminal/TerminalDropHint.vue";
import TerminalEmptyState from "./terminal/TerminalEmptyState.vue";
import TerminalFindBar from "./terminal/TerminalFindBar.vue";
import HostKeyDialogs from "./terminal/HostKeyDialogs.vue";

const props = defineProps<{ tabId: string; active: boolean }>();

const paneRef = ref<HTMLElement>();
const hostRef = ref<HTMLDivElement>();

const term = shallowRef<Terminal | null>(null);
const fit = shallowRef<FitAddon | null>(null);
const search = shallowRef<SearchAddon | null>(null);
/** 当前会话 id，空串表示未连接 */
const sessionId = ref("");
const errMsg = ref("");

const form = ref<ConnectForm>({
  host: "",
  port: 22,
  user: "",
  password: "",
  keyPath: "",
  passphrase: "",
});
/** 是否记住本次密码（写入系统凭据库） */
const remember = ref(false);

const meta = computed<SessionMeta | undefined>(() =>
  store.sessions.find((s) => s.id === props.tabId)
);

/** 会话配的是私钥认证就切到私钥形态，否则走密码 */
const authType = computed<"password" | "key">(() =>
  meta.value?.authType === "key" ? "key" : "password"
);

// 连接逻辑先建：它的 onBeforeUnmount 要早于终端 dispose 注册，
// 这样销毁时还能先断开、再往画布写"连接已关闭"
const { busy, pendingKey, mismatch, connect, disconnect, trustAndConnect, forgetAndRetry } =
  useConnection({
    tabId: props.tabId,
    active: () => props.active,
    form,
    authType,
    meta,
    remember,
    term,
    fit,
    sessionId,
    errMsg,
  });

const { termHot, hotBox, hotCount } = useTerminalDrop({
  hostRef,
  paneRef,
  term,
  isConnected: () => !!sessionId.value,
});

const { searchOpen, searchText, openSearch, closeSearch, findNext, findPrevious } =
  useTerminalSearch({
    search,
    focusTerm: () => term.value?.focus(),
  });

const { menu, openMenu, menuAction, copySelection, pasteFromClipboard } = useTerminalMenu({
  term,
  onError: (msg) => {
    errMsg.value = msg;
  },
  openSearch,
});

const { isDark, toggleTheme, refit } = useTerminalInstance({
  hostRef,
  refs: { term, fit, search },
  isActive: () => props.active,
  getSessionId: () => sessionId.value,
  onCopy: () => void copySelection(),
  onPaste: () => void pasteFromClipboard(),
  onOpenSearch: openSearch,
  onError: (msg) => {
    errMsg.value = msg;
  },
});

// 会话配置变了就回填表单；已连上的会话不能被覆盖
watch(
  () => meta.value,
  async (m) => {
    if (sessionId.value) return;
    form.value.host = m?.host ?? "";
    form.value.user = m?.user ?? "";
    form.value.port = m?.port ?? 22;
    form.value.keyPath = m?.keyPath ?? "";
    remember.value = !!m?.savePassword;
    // 已托管的密码直接回填，省得每次手输
    form.value.password = "";
    if (m?.savePassword && (m?.authType ?? "password") !== "key") {
      const saved = await loadCredential(m);
      if (saved && !sessionId.value) form.value.password = saved;
    }
  },
  { immediate: true }
);

/** 点钥匙：切换"记住密码"，并同步到会话配置（重启仍生效） */
async function toggleRemember() {
  const m = meta.value;
  if (!m) return;
  const next = !remember.value;
  remember.value = next;
  try {
    if (next) {
      if (form.value.password) await saveCredential(m, form.value.password);
    } else {
      await deleteCredential(m);
    }
    await upsertSession({ ...m, savePassword: next });
  } catch (e) {
    errMsg.value = errText(e, "保存失败");
  }
}

// 切回该标签时容器才有真实尺寸，必须等 DOM 更新完再 fit
watch(
  () => props.active,
  async (on) => {
    if (!on) return;
    await refit();
    term.value?.focus();
  }
);
</script>

<template>
  <section ref="paneRef" class="pane" :class="{ 'theme-dark': isDark }">
    <div class="panel-toolbar">
      <span class="panel-title">终端 · {{ meta?.name ?? "会话已删除" }}</span>
      <span class="sep"></span>
      <button class="btn-ghost btn-tiny" :disabled="!sessionId" @click="disconnect">断开</button>
      <span class="grow"></span>
      <button
        class="icon-btn"
        :title="isDark ? '切换为浅色终端' : '切换为深色终端'"
        @click="toggleTheme"
      >
        <component :is="isDark ? Sun : Moon" :size="13" :stroke-width="1.5" />
      </button>
      <span v-if="sessionId" class="enc">已连接</span>
      <span v-else class="enc">{{ store.conn.encoding }}</span>
    </div>

    <TerminalConnectBar
      :form="form"
      :auth-type="authType"
      :remember="remember"
      :busy="busy"
      :hidden="!!sessionId"
      @connect="connect()"
      @toggle-remember="toggleRemember"
    />

    <div v-if="errMsg" class="err-bar">
      <span class="ellipsis">{{ errMsg }}</span>
      <button class="err-close" title="关闭" @click="errMsg = ''">×</button>
    </div>

    <TerminalFindBar
      v-if="searchOpen"
      v-model="searchText"
      @next="findNext"
      @prev="findPrevious"
      @close="closeSearch"
    />

    <div ref="hostRef" class="term-host" @contextmenu="openMenu"></div>

    <!-- 拖文件到终端：松手把本地绝对路径粘到提示符后 -->
    <TerminalDropHint v-if="termHot" :top="hotBox.top" :height="hotBox.height" :count="hotCount" />

    <!-- 右键菜单：复制走系统剪贴板，粘贴尊重远端 bracketed paste -->
    <TerminalContextMenu
      v-if="menu"
      :menu="menu"
      :connected="!!sessionId"
      @close="menu = null"
      @action="menuAction"
    />

    <!-- 空状态：本标签尚未连接 -->
    <TerminalEmptyState v-if="!sessionId" :has-meta="!!meta" />

    <!-- 首次连接 TOFU 确认 / 指纹变化阻断 -->
    <HostKeyDialogs
      :pending-key="pendingKey"
      :mismatch="mismatch"
      @dismiss-key="pendingKey = null"
      @trust="trustAndConnect"
      @dismiss-mismatch="mismatch = null"
      @forget="forgetAndRetry"
    />
  </section>
</template>
