<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, computed, nextTick } from "vue";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import "@xterm/xterm/css/xterm.css";
import { store, type SessionMeta } from "../store";

const hostRef = ref<HTMLDivElement>();
const form = ref({ host: "", port: 22, user: "root", password: "" });
const busy = ref(false);
const errMsg = ref("");

let term: Terminal | null = null;
let fit: FitAddon | null = null;
let sessionId = "";
let unlistenData: UnlistenFn | null = null;
let unlistenExit: UnlistenFn | null = null;
// 有状态增量解码：跨包截断的多字节 UTF-8 字符不会乱码
let decoder = new TextDecoder("utf-8", { fatal: false });

const activeMeta = computed<SessionMeta | undefined>(() => {
  for (const g of store.groups) {
    const hit = g.sessions.find((s) => s.id === store.activeId);
    if (hit) return hit;
  }
  return undefined;
});

function syncForm() {
  const m = activeMeta.value;
  if (m) {
    form.value.host = m.host;
    form.value.port = m.port;
    form.value.user = m.user;
  }
}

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

async function connect() {
  if (busy.value) return;
  busy.value = true;
  errMsg.value = "";
  try {
    const res = await invoke<{ session_id: string; banner: string }>("ssh_connect", {
      opts: {
        host: form.value.host,
        port: Number(form.value.port) || 22,
        user: form.value.user,
        password: form.value.password,
      },
    });
    sessionId = res.session_id;
    store.conn.status = "online";
    store.conn.sessionId = sessionId;
    store.conn.message = res.banner;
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
      term?.writeln("\r\n\x1b[90m[连接已关闭]\x1b[0m");
    });

    await nextTick();
    fit?.fit();
    term?.focus();
  } catch (e: any) {
    errMsg.value = String(e ?? "连接失败");
    store.conn.status = "error";
  } finally {
    busy.value = false;
  }
}

function disconnect() {
  if (!sessionId) return;
  invoke("ssh_disconnect", { id: sessionId }).catch(() => {});
  sessionId = "";
  store.conn.status = "offline";
}

onMounted(() => {
  initTerm();
  syncForm();
  term?.writeln("\x1b[90mcoreLink · 终端就绪，填写上方信息后连接\x1b[0m");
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
      <span class="panel-title">终端 · {{ activeMeta?.name ?? "未选择" }}</span>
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
      <input v-model="form.password" type="password" class="f f-pwd" placeholder="密码" />
      <button class="btn-primary btn-tiny" :disabled="busy" @click="connect">
        {{ busy ? "连接中…" : "连接" }}
      </button>
      <span v-if="errMsg" class="err ellipsis">{{ errMsg }}</span>
    </div>

    <div ref="hostRef" class="term-host"></div>
  </section>
</template>

<style scoped>
.work {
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
}
.connect-bar-hidden {
  display: none;
}
.f {
  height: 24px;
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
  width: 90px;
}
.f-host {
  width: 150px;
}
.f-port {
  width: 52px;
  text-align: right;
}
.f-pwd {
  width: 130px;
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
</style>
