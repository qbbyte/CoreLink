<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted, onBeforeUnmount } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import {
  ArrowUpToLine,
  ArrowDownToLine,
  FolderPlus,
  PencilLine,
  Trash2,
  RefreshCw,
  Folder,
  FileImage,
  FileCode,
  FileArchive,
  File,
  FolderOpen,
  LoaderCircle,
  CornerLeftUp,
  SquareTerminal,
  Copy,
  Download,
} from "lucide-vue-next";
import {
  store,
  fmtSize,
  fmtTime,
  listDir,
  refreshDir,
  makeDir,
  renameEntry,
  removeEntry,
  pickAndUpload,
  pickAndDownload,
  uploadPaths,
  insertToTerminal,
  resolveUpload,
  type RemoteEntry,
} from "../store";

const connected = computed(() => store.conn.status === "online");
const ready = computed(() => store.sftp.status === "ready");

/* ---------------- 拖拽上传 ---------------- */

interface LocalFileInfo {
  path: string;
  name: string;
  size: number;
  dir: boolean;
  exists: boolean;
}

const rootRef = ref<HTMLElement>();
/** 拖拽悬停在本面板上时高亮 */
const dropHot = ref(false);
/** 松手后待确认的批次：目标目录在松手那一刻定格，避免用户中途切目录导致上传到别处 */
const pendingDrop = ref<null | { dir: string; items: LocalFileInfo[] }>(null);

const dropFiles = computed(() => (pendingDrop.value?.items ?? []).filter((i) => !i.dir));
const dropDirs = computed(() => (pendingDrop.value?.items ?? []).filter((i) => i.dir));
const dropTotal = computed(() => dropFiles.value.reduce((s, i) => s + i.size, 0));

/** 拖拽坐标是物理像素，换算成 CSS 像素再和面板矩形比 */
function insidePanel(pos?: { x: number; y: number }) {
  const el = rootRef.value;
  if (!pos || !el) return false;
  const r = el.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const x = pos.x / dpr;
  const y = pos.y / dpr;
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

let unlistenDrag: UnlistenFn | null = null;

onMounted(async () => {
  try {
    unlistenDrag = await getCurrentWebview().onDragDropEvent(async (e) => {
      const p = e.payload;
      if (p.type === "leave") {
        dropHot.value = false;
        return;
      }
      if (!ready.value) {
        dropHot.value = false;
        return;
      }
      const inside = insidePanel(p.position);
      if (p.type === "enter" || p.type === "over") {
        dropHot.value = inside;
        return;
      }
      if (p.type === "drop") {
        dropHot.value = false;
        if (!inside || !p.paths.length) return;
        try {
          const items = await invoke<LocalFileInfo[]>("local_stat", { paths: p.paths });
          pendingDrop.value = { dir: store.sftp.remotePath, items };
        } catch {
          // 取不到本地信息就不弹，避免上传到错误假设
        }
      }
    });
  } catch {
    // 浏览器预览环境没有 Tauri 拖拽事件，忽略
  }
});

onBeforeUnmount(() => {
  unlistenDrag?.();
});

async function confirmDrop() {
  const p = pendingDrop.value;
  pendingDrop.value = null;
  if (!p) return;
  const paths = p.items.filter((i) => !i.dir && i.exists).map((i) => i.path);
  if (!paths.length) return;
  await uploadPaths(paths);
}

const crumbs = computed(() => {
  const p = store.sftp.remotePath;
  if (!p) return [];
  const parts = p.split("/").filter(Boolean);
  return [
    { label: "/", path: "/" },
    ...parts.map((s, i) => ({
      label: s,
      path: "/" + parts.slice(0, i + 1).join("/"),
    })),
  ];
});

const selectedEntry = computed<RemoteEntry | null>(() => {
  const p = store.sftp.selected[0];
  if (!p) return null;
  return store.sftp.entries.find((e) => e.path === p) ?? null;
});

/** 内联输入：新建文件夹 / 重命名共用一行 */
const editing = ref<null | { mode: "mkdir" | "rename"; value: string; base?: RemoteEntry }>(null);const editInput = ref<HTMLInputElement>();
const busy = ref(false);

/* ---------------- 路径直达 ---------------- */

/** null = 未编辑；字符串 = 正在编辑的路径草稿 */
const pathEdit = ref<string | null>(null);
const pathInput = ref<HTMLInputElement>();
/** 路径输入的一行提示（本地盘符、非法输入），2.5s 自动消失 */
const pathErr = ref("");

let pathErrTimer: number | null = null;
/** 上一次没通过校验的输入，重开输入框时带回，省得重新粘贴 */
let pathDraft = "";
function flashPathErr(msg: string) {
  pathErr.value = msg;
  if (pathErrTimer !== null) window.clearTimeout(pathErrTimer);
  pathErrTimer = window.setTimeout(() => (pathErr.value = ""), 3200);
}

function startPathEdit() {
  pathEdit.value = pathDraft || store.sftp.remotePath || "/";
  pathErr.value = "";
  histOpen.value = pathHistory.value.length > 0;
  histIdx.value = -1;
  nextTick(() => {
    pathInput.value?.focus();
    pathInput.value?.select();
  });
}

/** 路径条空白/斜杠处点击进入编辑；点在具体层级按钮上仍交给 listDir 跳级 */
function onPathAreaClick(e: MouseEvent) {
  const el = e.target as HTMLElement | null;
  if (el?.closest(".crumb")) return;
  startPathEdit();
}

/** 把用户输入整理成绝对路径：支持相对路径与 .. / . 折叠 */
function normalizeRemote(raw: string): string | null {
  let p = raw.trim();
  if (!p) return null;
  // Windows 盘符 / 反斜杠路径是本地路径，远端一定不存在，直接提示避免白跑一次请求
  if (/^[A-Za-z]:[\\/]/.test(p) || /^\\\\/.test(p)) {
    flashPathErr("这是本地路径，请输入服务器上的绝对路径（如 /www/wwwroot）");
    return null;
  }
  if (p === "~" || p.startsWith("~/")) {
    flashPathErr("不支持 ~，请直接写绝对路径（如 /root/www）");
    return null;
  }
  if (!p.startsWith("/")) {
    const base = (store.sftp.remotePath || "/").replace(/\/+$/, "");
    p = `${base}/${p}`;
  }
  const stack: string[] = [];
  for (const seg of p.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      stack.pop();
      continue;
    }
    stack.push(seg);
  }
  return "/" + stack.join("/");
}

async function commitPath() {
  const raw = pathEdit.value;
  pathEdit.value = null;
  histOpen.value = false;
  histIdx.value = -1;
  if (raw === null) return;
  const target = normalizeRemote(raw);
  if (!target) {
    // 校验没过（本地路径 / ~）：记住草稿，下次点开可直接改
    if (raw.trim()) pathDraft = raw.trim();
    return;
  }
  pathDraft = "";
  if (target === store.sftp.remotePath) return;
  await listDir(target);
}

function cancelPath() {
  pathEdit.value = null;
  histOpen.value = false;
  histIdx.value = -1;
}

/* ---------------- 路径历史 ---------------- */

const PATH_HISTORY_KEY = "corelink.pathHistory";
const PATH_HISTORY_MAX = 12;

function readPathHistory(): string[] {
  try {
    const raw = localStorage.getItem(PATH_HISTORY_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x): x is string => typeof x === "string" && x.startsWith("/"))
      .slice(0, PATH_HISTORY_MAX);
  } catch {
    return [];
  }
}

const pathHistory = ref<string[]>(readPathHistory());
const histOpen = ref(false);
const histIdx = ref(-1);

/** 只记真正打开成功过的目录：remotePath 变化即入栈 */
watch(
  () => store.sftp.remotePath,
  (p) => {
    if (!p) return;
    const next = [p, ...pathHistory.value.filter((x) => x !== p)].slice(0, PATH_HISTORY_MAX);
    pathHistory.value = next;
    try {
      localStorage.setItem(PATH_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // 存不下不影响跳转
    }
  }
);

const histList = computed(() => {
  const q = (pathEdit.value ?? "").trim().toLowerCase();
  const list = pathHistory.value;
  if (!q) return list.slice(0, 8);
  return list.filter((p) => p.toLowerCase().includes(q)).slice(0, 8);
});

function pickHistory(p: string) {
  pathDraft = "";
  pathEdit.value = p;
  histOpen.value = false;
  histIdx.value = -1;
  commitPath();
}

function onPathEnter() {
  const item = histList.value[histIdx.value];
  if (histOpen.value && histIdx.value >= 0 && item) {
    pickHistory(item);
    return;
  }
  commitPath();
}

function moveHist(d: number) {
  const n = histList.value.length;
  if (!histOpen.value || !n) return;
  histIdx.value = (histIdx.value + d + n) % n;
}

/** 显式接管 Ctrl+V：不依赖 WebView2 的默认粘贴行为，粘贴即整体替换整条路径 */
async function pasteIntoPath() {
  if (pathEdit.value === null) return;
  const text = await readText().catch(() => "");
  if (!text) return;
  pathEdit.value = text.trim();
}

function startMkdir() {
  editing.value = { mode: "mkdir", value: "" };
  nextTick(() => editInput.value?.focus());
}

function startRename() {
  const e = selectedEntry.value;
  if (!e) return;
  editing.value = { mode: "rename", value: e.name, base: e };
  nextTick(() => {
    editInput.value?.focus();
    editInput.value?.select();
  });
}

function cancelEdit() {
  editing.value = null;
}

async function commitEdit() {
  const ed = editing.value;
  if (!ed) return;
  const name = ed.value.trim();
  if (!name) return;
  const dup = store.sftp.entries.some(
    (e) => e.name === name && e.path !== ed.base?.path
  );
  if (dup) {
    store.sftp.error = `已存在同名项目：${name}`;
    return;
  }
  busy.value = true;
  try {
    if (ed.mode === "mkdir") await makeDir(name);
    else if (ed.base) await renameEntry(ed.base.path, name);
    editing.value = null;
  } catch (e: any) {
    store.sftp.error = typeof e === "string" ? e : (e?.message ?? "操作失败");
  } finally {
    busy.value = false;
  }
}

function selectRow(e: RemoteEntry) {
  store.sftp.selected = [e.path];
}

function openDir(e: RemoteEntry) {
  if (e.dir) listDir(e.path);
}

async function up() {
  const p = store.sftp.remotePath;
  if (!p || p === "/") return;
  const parent = p.slice(0, p.lastIndexOf("/")) || "/";
  await listDir(parent);
}

async function doDelete() {
  const e = selectedEntry.value;
  if (!e) return;
  busy.value = true;
  try {
    await removeEntry(e);
  } catch (err: any) {
    store.sftp.error = typeof err === "string" ? err : (err?.message ?? "删除失败");
  } finally {
    busy.value = false;
  }
}

async function doDownload() {
  const e = selectedEntry.value;
  if (!e) return;
  if (e.dir) {
    store.sftp.error = "暂不支持下载目录，请进入目录逐个选择文件";
    return;
  }
  await pickAndDownload([e]);
}

async function doUpload() {
  await pickAndUpload();
}

/* ---------------- 右键菜单 ---------------- */

const ctx = ref<null | { x: number; y: number; entry: RemoteEntry }>(null);

function openCtx(ev: MouseEvent, e: RemoteEntry) {
  ev.preventDefault();
  // 右键先选中，菜单里的重命名/删除才有的放矢
  selectRow(e);
  const w = 196;
  const h = 5 * 28 + 14;
  ctx.value = {
    x: Math.min(ev.clientX, window.innerWidth - w - 8),
    y: Math.min(ev.clientY, window.innerHeight - h - 8),
    entry: e,
  };
}

/** POSIX 单引号转义：远端路径里的空格、$、括号不会被 shell 解释 */
function quotePath(p: string) {
  return `'${p.replace(/'/g, `'\\''`)}'`;
}

async function ctxAction(a: "insert" | "copy" | "download" | "rename" | "delete") {
  const it = ctx.value;
  ctx.value = null;
  if (!it) return;
  const e = it.entry;
  if (a === "insert") {
    insertToTerminal(quotePath(e.path) + " ");
  } else if (a === "copy") {
    try {
      await writeText(e.path);
    } catch {
      store.sftp.error = "写入剪贴板失败";
    }
  } else if (a === "download") {
    await doDownload();
  } else if (a === "rename") {
    startRename();
  } else if (a === "delete") {
    await doDelete();
  }
}

/** 统一 14px / 1.5px 线宽，仅颜色按类型区分 */
function iconOf(e: { dir: boolean; name: string }) {
  if (e.dir) return { icon: Folder, color: "var(--c-accent)" };
  if (/\.(png|jpg|jpeg|gif|svg|webp)$/i.test(e.name))
    return { icon: FileImage, color: "#8250df" };
  if (/\.(js|ts|vue|java|rs|py|go|css|html|json|yml|yaml|sh)$/i.test(e.name))
    return { icon: FileCode, color: "#0b7285" };
  if (/\.(gz|zip|tar|7z|rar)$/i.test(e.name))
    return { icon: FileArchive, color: "var(--c-text-secondary)" };
  return { icon: File, color: "var(--c-text-tertiary)" };
}
</script>

<template>
  <aside ref="rootRef" class="panel sftp">
    <div class="panel-toolbar">
      <span class="panel-title">SFTP</span>
      <span class="dot" :class="ready ? 'dot-online' : 'dot-offline'"></span>
      <span class="grow"></span>
      <button class="icon-btn" title="上传文件" :disabled="!ready" @click="doUpload">
        <ArrowUpToLine :size="13" :stroke-width="1.5" />
      </button>
      <button class="icon-btn" title="下载所选" :disabled="!ready || !selectedEntry" @click="doDownload">
        <ArrowDownToLine :size="13" :stroke-width="1.5" />
      </button>
      <button class="icon-btn" title="新建文件夹" :disabled="!ready" @click="startMkdir">
        <FolderPlus :size="13" :stroke-width="1.5" />
      </button>
      <button class="icon-btn" title="重命名" :disabled="!ready || !selectedEntry" @click="startRename">
        <PencilLine :size="13" :stroke-width="1.5" />
      </button>
      <button class="icon-btn" title="删除" :disabled="!ready || !selectedEntry" @click="doDelete">
        <Trash2 :size="13" :stroke-width="1.5" />
      </button>
      <button class="icon-btn" title="刷新" :disabled="!ready" @click="refreshDir">
        <RefreshCw :size="13" :stroke-width="1.5" />
      </button>
    </div>

    <template v-if="ready">
      <div class="crumbs">
        <button
          class="crumb"
          :disabled="!store.sftp.remotePath || store.sftp.remotePath === '/'"
          title="上一级"
          @click="up"
        >
          <CornerLeftUp :size="12" :stroke-width="1.5" />
        </button>
        <span class="vsep"></span>
        <input
          v-if="pathEdit !== null"
          ref="pathInput"
          v-model="pathEdit"
          class="path-input"
          spellcheck="false"
          placeholder="/var/log"
          @keydown.enter.prevent="onPathEnter"
          @keydown.esc.prevent="cancelPath"
          @keydown.down.prevent="moveHist(1)"
          @keydown.up.prevent="moveHist(-1)"
          @keydown.ctrl.v.prevent="pasteIntoPath"
          @keydown.meta.v.prevent="pasteIntoPath"
          @focus="histOpen = histList.length > 0"
          @blur="commitPath"
        />
        <template v-else>
          <div class="crumb-box">
            <div
              class="crumb-path"
              title="点击空白处可输入或粘贴路径，回车跳转"
              @click="onPathAreaClick"
            >
              <template v-for="(c, i) in crumbs" :key="c.path">
                <span v-if="i > 1" class="slash">/</span>
                <button class="crumb ellipsis" @click="listDir(c.path)">{{ c.label }}</button>
              </template>
            </div>
            <button
              class="icon-btn jump"
              title="输入或粘贴路径，回车跳转"
              @click="startPathEdit"
            >
              <PencilLine :size="12" :stroke-width="1.5" />
            </button>
          </div>
        </template>
      </div>

      <!-- 最近跳转过的目录，点一下直达；上下键选择，回车确认 -->
      <div v-if="pathEdit !== null && histOpen && histList.length" class="path-hist">
        <button
          v-for="(h, i) in histList"
          :key="h"
          class="path-hist-i"
          :class="{ on: i === histIdx }"
          @mousedown.prevent="pickHistory(h)"
          @mouseenter="histIdx = i"
        >
          <Folder :size="11" :stroke-width="1.5" />
          <span class="ellipsis">{{ h }}</span>
        </button>
      </div>

      <div v-if="pathErr && pathEdit === null" class="path-err">{{ pathErr }}</div>

      <div v-if="editing" class="edit-row">
        <span class="edit-label">{{ editing.mode === "mkdir" ? "新文件夹" : "重命名" }}</span>
        <input
          ref="editInput"
          v-model="editing.value"
          class="edit-input"
          spellcheck="false"
          @keyup.enter="commitEdit"
          @keyup.esc="cancelEdit"
        />
        <button class="mini-btn primary" :disabled="busy || !editing.value.trim()" @click="commitEdit">
          确定
        </button>
        <button class="mini-btn" @click="cancelEdit">取消</button>
      </div>

      <div class="col-head">
        <span class="c-name">名称</span>
        <span class="c-size">大小</span>
        <span class="c-mtime">修改时间</span>
      </div>

      <div class="scroll-y rows">
        <div
          v-for="e in store.sftp.entries"
          :key="e.path"
          class="row-file"
          :class="{ 'row-on': store.sftp.selected[0] === e.path }"
          @click="selectRow(e)"
          @dblclick="openDir(e)"
          @contextmenu="openCtx($event, e)"
        >
          <span class="c-name namecell">
            <component
              :is="iconOf(e).icon"
              :size="14"
              :stroke-width="1.5"
              class="ficon"
              :style="{ color: iconOf(e).color }"
            />
            <span class="ellipsis">{{ e.name }}</span>
          </span>
          <span class="c-size tabular dim">{{ e.dir ? "—" : fmtSize(e.size) }}</span>
          <span class="c-mtime tabular dim">{{ fmtTime(e.mtime) }}</span>
        </div>

        <div v-if="store.sftp.loading" class="hint">
          <LoaderCircle :size="13" :stroke-width="1.5" class="spin" />
          <span>读取中…</span>
        </div>
        <div v-else-if="!store.sftp.entries.length" class="hint">空目录</div>

        <div v-if="store.sftp.error" class="err-row">
          <span class="ellipsis">{{ store.sftp.error }}</span>
          <button class="mini-btn" @click="store.sftp.error = ''">知道了</button>
        </div>
      </div>

      <div class="sftp-foot">
        <span class="dim">{{ store.sftp.entries.length }} 项</span>
      </div>
    </template>

    <div v-else-if="store.sftp.status === 'loading'" class="empty-state">
      <LoaderCircle :size="18" :stroke-width="1.5" class="empty-icon spin" />
      <p class="empty-title">正在打开 SFTP 通道</p>
      <p class="empty-note">与终端复用同一条 SSH 连接，不需要二次认证。</p>
    </div>

    <div v-else-if="store.sftp.status === 'error'" class="empty-state">
      <FolderOpen :size="18" :stroke-width="1.5" class="empty-icon" />
      <p class="empty-title">SFTP 不可用</p>
      <p class="empty-note">{{ store.sftp.error }}</p>
    </div>

    <div v-else class="empty-state">
      <FolderOpen :size="18" :stroke-width="1.5" class="empty-icon" />
      <p class="empty-title">{{ connected ? "SFTP 通道未就绪" : "SFTP 通道尚未接入" }}</p>
      <p class="empty-note">
        {{ connected ? "重新连接一次即可自动打开文件面板。" : "连接会话后自动打开，显示远端目录并支持上传下载。" }}
      </p>
    </div>

    <!-- 文件右键：插入路径到终端是主入口，避免手敲长路径 -->
    <Teleport to="body">
      <div v-if="ctx" class="ctx-mask" @mousedown.self="ctx = null" @contextmenu.prevent>
        <div class="ctx" :style="{ left: ctx.x + 'px', top: ctx.y + 'px' }">
          <button
            class="ctx-i"
            :disabled="!connected"
            :title="connected ? '粘贴到当前命令后面，不自动回车' : '终端尚未连接'"
            @click="ctxAction('insert')"
          >
            <SquareTerminal :size="12" :stroke-width="1.5" />
            <span>插入路径到终端</span>
          </button>
          <button class="ctx-i" @click="ctxAction('copy')">
            <Copy :size="12" :stroke-width="1.5" />
            <span>复制路径</span>
          </button>
          <button class="ctx-i" :disabled="!ready || ctx.entry.dir" @click="ctxAction('download')">
            <Download :size="12" :stroke-width="1.5" />
            <span>下载</span>
          </button>
          <button class="ctx-i" :disabled="!ready" @click="ctxAction('rename')">
            <PencilLine :size="12" :stroke-width="1.5" />
            <span>重命名</span>
          </button>
          <button class="ctx-i danger" :disabled="!ready" @click="ctxAction('delete')">
            <Trash2 :size="12" :stroke-width="1.5" />
            <span>删除</span>
          </button>
        </div>
      </div>
    </Teleport>

    <!-- 拖拽悬停提示：只在真正落在面板上时出现 -->
    <div v-if="dropHot" class="drop-hot">
      <ArrowDownToLine :size="20" :stroke-width="1.5" class="drop-ico" />
      <p class="drop-title">松手即上传到</p>
      <p class="drop-path mono">{{ store.sftp.remotePath || "/" }}</p>
    </div>

    <!-- 拖拽落点确认：目标目录在松手时定格，确认后才真正写远端 -->
    <Teleport to="body">
      <div v-if="pendingDrop" class="cf-mask" @click.self="pendingDrop = null">
        <div class="cf">
          <div class="cf-head">
            <span class="cf-title">确认上传到远端</span>
          </div>
          <div class="cf-body">
            <div class="drop-target">
              <span class="drop-target-k">目标目录</span>
              <span class="drop-target-v mono">{{ pendingDrop.dir || "/" }}</span>
            </div>

            <ul class="cf-list">
              <li v-for="f in pendingDrop.items.slice(0, 8)" :key="f.path" class="drop-item">
                <span class="ellipsis drop-nm">{{ f.name }}</span>
                <span class="drop-sz tabular">
                  {{ f.dir ? "文件夹" : f.exists ? fmtSize(f.size) : "不存在" }}
                </span>
              </li>
              <li v-if="pendingDrop.items.length > 8" class="cf-more">
                等 {{ pendingDrop.items.length }} 项
              </li>
            </ul>

            <p class="cf-note drop-sum">
              共 {{ dropFiles.length }} 个文件 · {{ fmtSize(dropTotal) }}
            </p>
            <p v-if="dropDirs.length" class="cf-note drop-warn">
              {{ dropDirs.length }} 个文件夹暂不支持上传，会被跳过（可先压缩成 zip）。
            </p>
            <p v-if="!dropFiles.length" class="cf-note drop-warn">没有可上传的文件。</p>
          </div>
          <div class="cf-foot">
            <button class="mini-btn" @click="pendingDrop = null">取消</button>
            <button class="mini-btn primary" :disabled="!dropFiles.length" @click="confirmDrop">
              上传 {{ dropFiles.length }} 个文件
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 同名覆盖确认：覆盖会丢原文件，必须显式点头 -->
    <Teleport to="body">
      <div v-if="store.sftp.pendingUpload" class="cf-mask" @click.self="store.sftp.pendingUpload = null">
        <div class="cf">
          <div class="cf-head">
            <span class="cf-title">远端已存在同名文件</span>
          </div>
          <div class="cf-body">
            <p class="cf-note">以下 {{ store.sftp.pendingUpload.conflicts.length }} 个文件会被覆盖，原内容不可恢复。</p>
            <ul class="cf-list">
              <li v-for="n in store.sftp.pendingUpload.conflicts.slice(0, 6)" :key="n" class="ellipsis">
                {{ n }}
              </li>
              <li v-if="store.sftp.pendingUpload.conflicts.length > 6" class="cf-more">
                等 {{ store.sftp.pendingUpload.conflicts.length }} 个
              </li>
            </ul>
          </div>
          <div class="cf-foot">
            <button class="mini-btn" @click="store.sftp.pendingUpload = null">取消</button>
            <button class="mini-btn" @click="resolveUpload('skip')">跳过同名</button>
            <button class="mini-btn danger" @click="resolveUpload('overwrite')">全部覆盖</button>
          </div>
        </div>
      </div>
    </Teleport>
  </aside>
</template>

<style scoped>
.sftp {
  border-left: 1px solid var(--c-border-subtle);
  container-type: inline-size;
  position: relative;
}

/* ---------------- 右键菜单 ---------------- */
.ctx-mask {
  position: fixed;
  inset: 0;
  z-index: 110;
}
.ctx {
  position: fixed;
  width: 196px;
  padding: 4px;
  background: var(--glass-bg-elevated);
  -webkit-backdrop-filter: var(--glass-blur-strong);
  backdrop-filter: var(--glass-blur-strong);
  border-radius: var(--r-md);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 0 0 1px var(--glass-border),
    0 8px 24px rgba(28, 42, 66, 0.16);
}
.ctx-i {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--r-xs);
  font-size: var(--fs-12);
  color: var(--c-text-primary);
  text-align: left;
}
.ctx-i:hover:not(:disabled) {
  background: var(--c-accent-soft);
  color: var(--c-accent);
}
.ctx-i:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.ctx-i.danger:hover:not(:disabled) {
  background: var(--c-danger-soft);
  color: var(--c-danger);
}

/* ---------------- 拖拽上传 ---------------- */
.drop-hot {
  position: absolute;
  inset: 6px;
  z-index: 30;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 14px;
  border-radius: var(--r-md);
  border: 1px dashed var(--c-accent);
  background: var(--c-accent-soft);
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
  pointer-events: none;
  text-align: center;
}
.drop-ico {
  color: var(--c-accent);
}
.drop-title {
  margin: 0;
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
}
.drop-path {
  margin: 0;
  font-size: var(--fs-11);
  color: var(--c-accent);
  word-break: break-all;
  line-height: 1.5;
}

.drop-target {
  display: flex;
  align-items: baseline;
  gap: var(--s-3);
  padding: 6px 8px;
  margin-bottom: var(--s-2);
  border-radius: var(--r-sm);
  background: var(--c-bg-subtle);
}
.drop-target-k {
  flex: 0 0 auto;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.drop-target-v {
  font-size: var(--fs-12);
  color: var(--c-text-primary);
  word-break: break-all;
}
.drop-item {
  display: flex;
  align-items: center;
  gap: var(--s-3);
  font-family: inherit;
}
.drop-nm {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--c-text-secondary);
}
.drop-sz {
  flex: 0 0 auto;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.drop-sum {
  margin-top: var(--s-2);
  color: var(--c-text-secondary);
}
.drop-warn {
  color: var(--c-warning);
}
.mono {
  font-family: var(--f-mono);
}
.icon-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: var(--r-xs);
  color: var(--c-text-tertiary);
}
.icon-btn:hover:not(:disabled) {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.icon-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.crumbs {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 var(--pad-panel-x);
  border-bottom: 1px solid var(--c-border-subtle);
  overflow: hidden;
  flex: 0 0 auto;
}
/* 路径条整体做成地址栏的样子：浅底 + 描边，点空白即可编辑——之前只有一枚小图标，用户找不到入口 */
.crumb-box {
  display: flex;
  align-items: center;
  flex: 1 1 auto;
  min-width: 0;
  height: 20px;
  padding: 0 2px 0 6px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: var(--c-bg-hover);
  transition:
    background 0.12s,
    border-color 0.12s;
  cursor: text;
}
.crumb-box:hover {
  background: var(--c-bg-surface);
  border-color: var(--c-border-strong);
}
.crumbs .jump {
  width: 20px;
  height: 18px;
  flex: 0 0 auto;
  border-radius: 4px;
  color: var(--c-text-disabled);
}
.crumbs .jump:hover {
  background: var(--c-accent-soft);
  color: var(--c-accent);
}
.path-err {
  flex: 0 0 auto;
  padding: 5px var(--pad-panel-x);
  font-size: var(--fs-12);
  line-height: 1.45;
  color: var(--c-danger);
  background: var(--c-danger-soft);
  border-bottom: 1px solid var(--c-border-subtle);
}

/* 路径历史：浮在列表上方，不挤占行高。32px 工具栏 + 26px 路径条 */
.sftp {
  position: relative;
}
.path-hist {
  position: absolute;
  top: 58px;
  left: var(--pad-panel-x);
  right: var(--pad-panel-x);
  z-index: 20;
  padding: 4px;
  max-height: 236px;
  overflow-y: auto;
  background: var(--c-bg-surface);
  border: 1px solid var(--c-border-subtle);
  border-radius: 8px;
  box-shadow:
    0 12px 28px rgba(18, 28, 45, 0.14),
    0 2px 6px rgba(18, 28, 45, 0.06);
}
.path-hist-i {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 28px;
  padding: 0 7px;
  border-radius: 5px;
  font-size: var(--fs-12);
  font-family: var(--font-mono, ui-monospace, Consolas, monospace);
  color: var(--c-text-secondary);
  text-align: left;
}
.path-hist-i.on {
  background: var(--c-accent-soft);
  color: var(--c-text-primary);
}
.path-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 20px;
  padding: 0 6px;
  font-size: var(--fs-12);
  font-family: var(--font-mono, ui-monospace, monospace);
  color: var(--c-text-primary);
  background: var(--c-bg-app);
  border: 1px solid var(--c-accent);
  border-radius: 4px;
  outline: none;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--c-accent) 16%, transparent);
}
.vsep {
  width: 1px;
  height: 12px;
  background: var(--c-border-subtle);
  flex: 0 0 auto;
}
.crumb-path {
  display: flex;
  align-items: center;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  cursor: text;
}
.crumb {
  display: inline-flex;
  align-items: center;
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
  white-space: nowrap;
  min-width: 0;
}
.crumb:hover:not(:disabled) {
  color: var(--c-accent);
}
.crumb:disabled {
  opacity: 0.35;
}
.slash {
  color: var(--c-text-disabled);
  margin: 0 2px;
  font-size: var(--fs-12);
  flex: 0 0 auto;
}

.edit-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 var(--pad-panel-x);
  border-bottom: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
  flex: 0 0 auto;
}
.edit-label {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  flex: 0 0 auto;
}
.edit-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--c-accent);
  border-radius: var(--r-xs);
  background: var(--c-bg-surface);
  font-size: var(--fs-12);
  outline: none;
}
.mini-btn {
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-xs);
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
  flex: 0 0 auto;
}
.mini-btn:hover:not(:disabled) {
  background: var(--c-bg-hover);
}
.mini-btn.primary {
  border-color: var(--c-accent);
  color: var(--c-accent);
}
.mini-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.col-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(56px, 6vw, 80px) clamp(112px, 9vw, 132px);
  height: 24px;
  align-items: center;
  padding: 0 var(--pad-row-x);
  border-bottom: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  flex: 0 0 auto;
}
.c-size,
.c-mtime {
  text-align: right;
}

.rows {
  flex: 1 1 auto;
}
.row-file {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(56px, 6vw, 80px) clamp(112px, 9vw, 132px);
  align-items: center;
  height: var(--h-row-file);
  padding: 0 var(--pad-row-x);
  cursor: default;
  user-select: none;
}
.row-file:hover {
  background: var(--c-bg-hover);
}
.row-on {
  background: var(--c-bg-active);
}
.namecell {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: var(--fs-13);
}
/* 名字必须能真正收缩，否则窄面板下只挤出"名…" */
.namecell .ellipsis {
  min-width: 0;
  flex: 1 1 auto;
}
.ficon {
  flex: 0 0 auto;
  stroke: currentColor;
}
.dim {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}

.hint {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: var(--s-3);
  font-size: var(--fs-12);
  color: var(--c-text-tertiary);
}
.err-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px var(--pad-row-x);
  font-size: var(--fs-11);
  color: var(--c-danger);
}

.spin {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.empty-state {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--s-6) var(--s-4) 0;
  text-align: center;
}
.empty-icon {
  color: var(--c-text-disabled);
}
.empty-title {
  margin: 8px 0 4px;
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
}
.empty-note {
  margin: 0;
  font-size: var(--fs-11);
  line-height: 1.7;
  color: var(--c-text-tertiary);
}

.sftp-foot {
  display: flex;
  align-items: center;
  height: 24px;
  padding: 0 var(--pad-panel-x);
  border-top: 1px solid var(--c-border-subtle);
  font-size: var(--fs-11);
  flex: 0 0 auto;
}

/* 面板变窄时逐级让位：先丢时间、再丢大小、最后连标题一起收起来，名字列始终优先 */
@container (max-width: 320px) {
  .col-head,
  .row-file {
    grid-template-columns: minmax(0, 1fr) 64px;
  }
  .c-mtime {
    display: none;
  }
}

@container (max-width: 220px) {
  .col-head,
  .row-file {
    grid-template-columns: minmax(0, 1fr);
  }
  .c-size {
    display: none;
  }
  .panel-title {
    display: none;
  }
}

/* ---------------- 同名覆盖确认 ---------------- */
.cf-mask {
  position: fixed;
  inset: 0;
  z-index: 120;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(28, 36, 48, 0.18);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}
.cf {
  width: 420px;
  max-width: calc(100vw - 48px);
  background: var(--glass-bg-elevated);
  -webkit-backdrop-filter: var(--glass-blur-strong);
  backdrop-filter: var(--glass-blur-strong);
  border-radius: var(--r-lg);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 0 0 1px var(--glass-border),
    0 8px 32px rgba(28, 42, 66, 0.16);
  overflow: hidden;
}
.cf-head {
  display: flex;
  align-items: center;
  height: 40px;
  padding: 0 var(--pad-dialog-x);
  border-bottom: 1px solid var(--c-border-subtle);
}
.cf-title {
  font-size: var(--fs-13);
  font-weight: 600;
}
.cf-body {
  padding: var(--pad-dialog-y) var(--pad-dialog-x);
}
.cf-note {
  margin: 0 0 var(--s-2);
  font-size: var(--fs-11);
  line-height: 1.6;
  color: var(--c-text-secondary);
}
.cf-list {
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 120px;
  overflow-y: auto;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  font-family: var(--f-mono);
}
.cf-list li {
  line-height: 1.8;
}
.cf-more {
  color: var(--c-text-disabled);
}
.cf-foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--s-2);
  padding: 10px var(--pad-dialog-x);
  border-top: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
}
.mini-btn.danger {
  border-color: rgba(207, 34, 46, 0.4);
  color: var(--c-danger);
}
.mini-btn.danger:hover {
  background: var(--c-danger-soft);
}
</style>
