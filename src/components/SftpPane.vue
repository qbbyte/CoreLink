<script setup lang="ts">
import { computed } from "vue";
import { store, fmtSize } from "../store";

const crumbs = computed(() => {
  const p = store.sftp.remotePath;
  const parts = p.split("/").filter(Boolean);
  return [{ label: "/", path: "/" }, ...parts.map((s, i) => ({
    label: s,
    path: "/" + parts.slice(0, i + 1).join("/"),
  }))];
});

function enter(name: string) {
  const base = store.sftp.remotePath === "/" ? "" : store.sftp.remotePath;
  store.sftp.remotePath = `${base}/${name}`;
}

function iconOf(e: { dir: boolean; name: string }) {
  if (e.dir) return { color: "#2f6bff", d: "M2 4.5h4l1.5 2H14v8H2z" };
  if (/\.(png|jpg|jpeg|gif|svg|webp)$/i.test(e.name))
    return { color: "#8250df", d: "M2 13l3.5-4 2.5 3 2-2.5L14 13zM2 4h12v9H2z" };
  if (/\.(js|ts|vue|java|rs|py|go|css|html)$/i.test(e.name))
    return { color: "#0b7285", d: "M6 4l-3 4 3 4M10 4l3 4-3 4" };
  if (/\.(gz|zip|tar|7z)$/i.test(e.name))
    return { color: "#6b7a8f", d: "M3 2h10v12H3zM7 2v3M9 6v3M7 10v3" };
  return { color: "#6b7a8f", d: "M3 2h6l4 4v8H3zM9 2v4h4" };
}
</script>

<template>
  <aside class="panel sftp">
    <div class="panel-toolbar">
      <span class="panel-title">SFTP</span>
      <span class="dot dot-online"></span>
      <span class="grow"></span>
      <button class="icon-btn" title="上传">
        <svg width="12" height="12" viewBox="0 0 12 12"><path d="M6 9V3m0 0L3.5 5.5M6 3l2.5 2.5M2 10.5h8" stroke="currentColor" stroke-width="1.2" fill="none" /></svg>
      </button>
      <button class="icon-btn" title="新建文件夹">
        <svg width="12" height="12" viewBox="0 0 12 12"><path d="M1.5 3h3.2l1 1.4h4.8v6H1.5z" stroke="currentColor" stroke-width="1.1" fill="none" /></svg>
      </button>
      <button class="icon-btn" title="刷新">
        <svg width="12" height="12" viewBox="0 0 12 12"><path d="M10 6a4 4 0 11-1.2-2.8M10 2v2.5H7.5" stroke="currentColor" stroke-width="1.2" fill="none" /></svg>
      </button>
    </div>

    <div class="crumbs">
      <template v-for="(c, i) in crumbs" :key="c.path">
        <span v-if="i > 0" class="slash">/</span>
        <button class="crumb">{{ c.label }}</button>
      </template>
    </div>

    <div class="col-head">
      <span class="c-name">名称</span>
      <span class="c-size">大小</span>
      <span class="c-mtime">修改时间</span>
    </div>

    <div class="scroll-y rows">
      <div
        v-for="e in store.sftp.entries"
        :key="e.name"
        class="row-file"
        @dblclick="e.dir && enter(e.name)"
      >
        <span class="c-name namecell">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" :stroke="iconOf(e).color" stroke-width="1.2" stroke-linejoin="round">
            <path :d="iconOf(e).d" />
          </svg>
          <span class="ellipsis">{{ e.name }}</span>
        </span>
        <span class="c-size tabular dim">{{ e.dir ? "—" : fmtSize(e.size) }}</span>
        <span class="c-mtime tabular dim">{{ e.mtime }}</span>
      </div>
      <div v-if="!store.sftp.entries.length" class="empty">空目录</div>
    </div>

    <div class="sftp-foot">
      <span class="dim">{{ store.sftp.entries.length }} 项</span>
      <span class="grow"></span>
      <span class="dim">M2 接入 SFTP 通道</span>
    </div>
  </aside>
</template>

<style scoped>
.sftp {
  border-left: 1px solid var(--c-border-subtle);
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
.icon-btn:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}

.crumbs {
  display: flex;
  align-items: center;
  height: 26px;
  padding: 0 var(--pad-panel-x);
  border-bottom: 1px solid var(--c-border-subtle);
  overflow: hidden;
  flex: 0 0 auto;
}
.crumb {
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
  white-space: nowrap;
}
.crumb:hover {
  color: var(--c-accent);
}
.slash {
  color: var(--c-text-disabled);
  margin: 0 2px;
  font-size: var(--fs-12);
}

.col-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--col-size) var(--col-mtime);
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
  grid-template-columns: minmax(0, 1fr) var(--col-size) var(--col-mtime);
  align-items: center;
  height: var(--h-row-file);
  padding: 0 var(--pad-row-x);
}
.row-file:hover {
  background: var(--c-bg-hover);
}
.namecell {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: var(--fs-13);
}
.dim {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}

.empty {
  padding: var(--s-6) var(--s-3);
  text-align: center;
  font-size: var(--fs-12);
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
</style>
