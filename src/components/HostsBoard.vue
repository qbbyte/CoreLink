<script setup lang="ts">
/**
 * 主机库：没有打开任何标签时，工作区显示这张表。
 *
 * 不是"空状态提示"，而是可操作的主机清单 —— 搜索、按分组过滤、点一行直接连。
 * 列表数据就是 store.sessions，与左侧会话树同源，不存在两套。
 */

import { computed, ref } from "vue";
import { Pencil, Plus, RefreshCw, Trash2, FileDown, Search } from "lucide-vue-next";

import OsIcon from "./common/OsIcon.vue";
import { brandTint, hasBrandGlyph } from "./common/osBadge";
import { deleteSession, openSession, probeOs, store } from "../store";
import type { SessionMeta } from "../types";

const q = ref("");
const filter = ref("*");

/** 已打开的标签才有连接状态，其余一律"未连接" */
function stateOf(s: SessionMeta) {
  const tab = store.tabs.find((t) => t.id === s.id);
  if (!tab) return { text: "未连接", cls: "off" };
  if (tab.status === "online") return { text: "已连接", cls: "on" };
  if (tab.status === "connecting") return { text: "连接中", cls: "busy" };
  return { text: "已断开", cls: "off" };
}

const chips = computed(() => {
  const count = new Map<string, number>();
  for (const s of store.sessions) {
    const g = s.group || "未分组";
    count.set(g, (count.get(g) ?? 0) + 1);
  }
  return [...count.entries()].map(([name, n]) => ({ name, n }));
});

const rows = computed(() => {
  const kw = q.value.trim().toLowerCase();
  return store.sessions.filter((s) => {
    if (filter.value !== "*" && (s.group || "未分组") !== filter.value) return false;
    if (!kw) return true;
    return (
      s.name.toLowerCase().includes(kw) ||
      s.host.toLowerCase().includes(kw) ||
      s.user.toLowerCase().includes(kw) ||
      // 系统列也能搜：想找「哪几台是 CentOS」时不用挨个看
      (s.osName ?? "").toLowerCase().includes(kw) ||
      (s.osDistro ?? "").toLowerCase().includes(kw)
    );
  });
});

/** 分组名决定图标颜色：同一组的主机一眼能归到一起 */
const PALETTE = ["#2f6bff", "#0b7285", "#1a7f37", "#4c5bd4", "#57606a"];
function tintOf(s: SessionMeta) {
  const key = s.group || s.name;
  let h = 0;
  for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) % 997;
  return PALETTE[h % PALETTE.length];
}

/** 深色两套主题（品牌色需要另一档明度区间） */
const darkTheme = computed(() => store.ui.uiTheme === "dark" || store.ui.uiTheme === "night");

/**
 * 色块配色：默认按系统取品牌色（认得出来的橙 / 红 / 蓝），
 * 设置里关掉、或这台机还没探测出系统时，退回分组色。
 */
function tintFor(s: SessionMeta): string {
  if (store.ui.osIconBrand) {
    const brand = brandTint(s.osDistro ?? "", s.os ?? "", darkTheme.value);
    if (brand) return brand;
  }
  return tintOf(s);
}

/** 品牌色自带明度校正，此时不要再让深色主题的 CSS 抬亮二次加工 */
function isBrandRow(s: SessionMeta): boolean {
  return store.ui.osIconBrand && hasBrandGlyph(s.osDistro ?? "", s.os ?? "");
}

/** 系统列：优先 PRETTY_NAME，去掉括号里的代号（`(Blue Onyx)` 这类对认系统没帮助） */
function osLabel(s: SessionMeta): string {
  const name = (s.osName || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (name) return name;
  if (s.osDistro) return s.osDistro;
  if (s.os) return s.os;
  return "未识别";
}

function createNew() {
  store.ui.editing = null;
  store.ui.newSessionOpen = true;
}

function edit(s: SessionMeta) {
  store.ui.editing = { ...s };
  store.ui.newSessionOpen = true;
}

async function remove(s: SessionMeta) {
  if (!confirm(`删除会话「${s.name}」？该操作不可撤销。`)) return;
  await deleteSession(s.id);
}

/** 这一行是否连着：连着才能跑识别（识别走的是已建立会话上的 `exec`） */
function liveId(s: SessionMeta): string {
  const tab = store.tabs.find((t) => t.id === s.id);
  if (!tab || tab.status !== "online") return "";
  return store.conns[s.id]?.sessionId ?? "";
}

/** 正在识别的行：按钮转起来，避免连点 */
const probing = ref("");

async function probeNow(s: SessionMeta) {
  const sid = liveId(s);
  if (!sid || probing.value) return;
  probing.value = s.id;
  try {
    await probeOs(sid, s);
  } finally {
    probing.value = "";
  }
}
</script>

<template>
  <div class="board">
    <div class="bhead">
      <label class="search-wrap">
        <Search :size="13" :stroke-width="1.5" class="search-icon" />
        <input v-model="q" class="search" placeholder="搜索主机或 user@hostname" spellcheck="false" />
      </label>
      <span class="grow"></span>
      <button class="btn-line" @click="store.ui.sshImportOpen = true">
        <FileDown :size="13" :stroke-width="1.5" />
        导入
      </button>
      <button class="btn-fill" @click="createNew">
        <Plus :size="13" :stroke-width="1.5" />
        新建主机
      </button>
    </div>

    <div v-if="chips.length > 1" class="bchips">
      <button class="bchip" :class="{ on: filter === '*' }" @click="filter = '*'">
        全部 <span class="n">{{ store.sessions.length }}</span>
      </button>
      <button
        v-for="c in chips"
        :key="c.name"
        class="bchip"
        :class="{ on: filter === c.name }"
        @click="filter = filter === c.name ? '*' : c.name"
      >
        {{ c.name }} <span class="n">{{ c.n }}</span>
      </button>
    </div>

    <div class="btable-head">
      <span class="col-main">主机</span>
      <span class="col-addr">地址</span>
      <span class="col-os">系统</span>
      <span class="col-group">分组</span>
      <span class="col-state">状态</span>
    </div>

    <div class="btable scroll-y">
      <div
        v-for="s in rows"
        :key="s.id"
        class="brow"
        @click="openSession(s)"
      >
        <span
          class="avatar"
          :class="{ brand: isBrandRow(s) }"
          :style="{ '--tint': tintFor(s), '--tint-soft': `${tintFor(s)}22` }"
        >
          <OsIcon :os="s.os" :distro="s.osDistro" :name="s.osName" :size="15" />
        </span>
        <span class="cell-main">
          <b class="name ellipsis">{{ s.name }}</b>
          <span class="sub ellipsis">{{ s.user }}@{{ s.host }}</span>
        </span>
        <span class="cell-addr tabular">{{ s.host }}<template v-if="s.port !== 22">:{{ s.port }}</template></span>
        <span
          class="cell-os ellipsis"
          :class="{ muted: osLabel(s) === '未识别' }"
          :title="s.osName || osLabel(s)"
        >
          {{ osLabel(s) }}
        </span>
        <span class="cell-group">
          <span v-if="s.group" class="pill">{{ s.group }}</span>
        </span>
        <span class="cell-state">
          <span class="dot" :class="stateOf(s).cls === 'on' ? 'dot-online' : stateOf(s).cls === 'busy' ? 'dot-connecting' : 'dot-offline'"></span>
          {{ stateOf(s).text }}
        </span>
        <span class="acts">
          <button
            v-if="liveId(s)"
            class="mini"
            :class="{ busy: probing === s.id }"
            title="重新识别系统"
            @click.stop="probeNow(s)"
          >
            <RefreshCw :size="11" :stroke-width="1.5" />
          </button>
          <button class="mini" title="编辑" @click.stop="edit(s)">
            <Pencil :size="11" :stroke-width="1.5" />
          </button>
          <button class="mini" title="删除" @click.stop="remove(s)">
            <Trash2 :size="11" :stroke-width="1.5" />
          </button>
        </span>
      </div>

      <p v-if="!rows.length" class="bempty">
        <template v-if="!store.sessionsLoaded">正在读取会话…</template>
        <template v-else-if="q">没有匹配的主机</template>
        <template v-else>还没有主机，点右上角「新建主机」，或从 ~/.ssh/config 导入。</template>
      </p>
    </div>
  </div>
</template>

<style scoped>
.board {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  background: var(--c-bg-surface);
}

.bhead {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  flex: 0 0 auto;
  height: 44px;
  padding: 0 var(--pad-panel-x);
  border-bottom: 1px solid var(--c-border-subtle);
}

.search-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 1 320px;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--c-border-subtle);
  border-radius: var(--r-sm);
  background: var(--c-bg-subtle);
}
.search-wrap:focus-within {
  border-color: var(--c-accent);
  background: var(--c-bg-surface);
}
.search-icon {
  color: var(--c-text-tertiary);
  flex: 0 0 auto;
}
.search {
  flex: 1 1 auto;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  font-size: var(--fs-12);
}
.search::placeholder {
  color: var(--c-text-tertiary);
}

.btn-line,
.btn-fill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: 0 0 auto;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--r-sm);
  font-size: var(--fs-12);
}
.btn-line {
  border: 1px solid var(--c-border-strong);
  color: var(--c-text-secondary);
}
.btn-line:hover {
  border-color: var(--c-accent);
  color: var(--c-accent);
}
.btn-fill {
  background: var(--c-accent);
  color: var(--c-on-accent);
}
.btn-fill:hover {
  background: var(--c-accent-hover);
}

.bchips {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  padding: 8px var(--pad-panel-x) 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.bchips::-webkit-scrollbar {
  display: none;
}
.bchip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--c-border-subtle);
  border-radius: 999px;
  background: var(--c-bg-subtle);
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.bchip:hover {
  border-color: var(--c-border-strong);
  color: var(--c-text-primary);
}
.bchip.on {
  border-color: var(--c-accent);
  background: var(--c-accent-soft);
  color: var(--c-accent);
}
.n {
  opacity: 0.7;
  font-variant-numeric: tabular-nums;
}

/* 表头与数据行共用同一套列宽，保证 IP 一列对得齐 */
.btable-head,
.brow {
  display: grid;
  grid-template-columns:
    28px minmax(0, 1fr) minmax(120px, 200px) minmax(96px, 150px) 96px 82px 78px;
  align-items: center;
  gap: var(--s-2);
}

.btable-head {
  flex: 0 0 auto;
  height: 24px;
  padding: 0 var(--pad-panel-x);
  margin-top: 6px;
  font-size: 10px;
  color: var(--c-text-disabled);
  letter-spacing: 0.04em;
  border-bottom: 1px solid var(--c-border-subtle);
}
.col-main {
  grid-column: 1 / 3;
}

.btable {
  flex: 1 1 auto;
  min-height: 0;
}

.brow {
  height: 44px;
  padding: 0 var(--pad-panel-x);
  border-bottom: 1px solid var(--c-border-subtle);
  cursor: default;
}
.brow:hover {
  background: var(--c-bg-hover);
}

.avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--r-sm);
  background: var(--tint-soft);
  color: var(--tint);
}

/* 深色主题下按分组取的色（`#57606a` 这类）压在深底上会糊掉，
   往文字色里掺一点抬亮，色相不变 */
[data-theme="dark"] .avatar,
[data-theme="night"] .avatar {
  color: color-mix(in srgb, var(--tint) 72%, var(--c-text-primary));
}

/* 品牌色在 JS 里已经按主题夹过明度，这里不要再抬一次，否则橙会变成粉 */
.avatar.brand,
[data-theme="dark"] .avatar.brand,
[data-theme="night"] .avatar.brand {
  color: var(--tint);
}

.cell-main {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.name {
  font-size: var(--fs-13);
  font-weight: 500;
  color: var(--c-text-primary);
}
.sub {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  white-space: nowrap;
}

.cell-addr {
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-os {
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
  white-space: nowrap;
}
.cell-os.muted {
  color: var(--c-text-disabled);
}

.pill {
  display: inline-block;
  max-width: 100%;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--c-bg-subtle);
  border: 1px solid var(--c-border-subtle);
  font-size: 10px;
  color: var(--c-text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-state {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  white-space: nowrap;
}

/* 操作按钮只在悬停行出现，平时让"状态"独占那一格 */
.acts {
  display: none;
  gap: 2px;
  justify-content: flex-end;
}
.brow:hover .acts {
  display: flex;
}
.brow:hover .cell-state {
  display: none;
}
.mini {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: var(--r-xs);
  color: var(--c-text-tertiary);
}
.mini:hover {
  background: var(--c-bg-sunken);
  color: var(--c-text-primary);
}

/* 识别中：图标原地转，宽度不变，行不会抖 */
.mini.busy {
  color: var(--c-accent);
}
.mini.busy :deep(svg) {
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.bempty {
  margin: 0;
  padding: 40px var(--s-3);
  text-align: center;
  font-size: var(--fs-12);
  color: var(--c-text-tertiary);
}

/* 窄一些的工作区按「先分组、后系统」的顺序收列：地址和状态永远留着 */
@media (max-width: 1060px) {
  .btable-head,
  .brow {
    grid-template-columns:
      28px minmax(0, 1fr) minmax(110px, 1fr) minmax(90px, 140px) 82px 78px;
  }
  .cell-group,
  .col-group {
    display: none;
  }
}

@media (max-width: 880px) {
  .btable-head,
  .brow {
    grid-template-columns: 28px minmax(0, 1fr) minmax(110px, 1fr) 82px 78px;
  }
  .cell-os,
  .col-os {
    display: none;
  }
}
</style>
