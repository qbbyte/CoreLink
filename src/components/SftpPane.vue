<script setup lang="ts">
import { computed } from "vue";
import {
  ArrowUpToLine,
  FolderPlus,
  RefreshCw,
  Folder,
  FileImage,
  FileCode,
  FileArchive,
  File,
  FolderOpen,
} from "lucide-vue-next";
import { store, fmtSize } from "../store";

const connected = computed(() => store.sftp.connected);

const crumbs = computed(() => {
  const p = store.sftp.remotePath;
  if (!p) return [];
  const parts = p.split("/").filter(Boolean);
  return [{ label: "/", path: "/" }, ...parts.map((s, i) => ({
    label: s,
    path: "/" + parts.slice(0, i + 1).join("/"),
  }))];
});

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
  <aside class="panel sftp">
    <div class="panel-toolbar">
      <span class="panel-title">SFTP</span>
      <span class="dot" :class="connected ? 'dot-online' : 'dot-offline'"></span>
      <span class="grow"></span>
      <button class="icon-btn" title="上传（SFTP 未接入）" disabled>
        <ArrowUpToLine :size="13" :stroke-width="1.5" />
      </button>
      <button class="icon-btn" title="新建文件夹（SFTP 未接入）" disabled>
        <FolderPlus :size="13" :stroke-width="1.5" />
      </button>
      <button class="icon-btn" title="刷新（SFTP 未接入）" disabled>
        <RefreshCw :size="13" :stroke-width="1.5" />
      </button>
    </div>

    <template v-if="connected && crumbs.length">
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
        <div v-for="e in store.sftp.entries" :key="e.name" class="row-file">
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
          <span class="c-mtime tabular dim">{{ e.mtime }}</span>
        </div>
        <div v-if="!store.sftp.entries.length" class="empty">空目录</div>
      </div>

      <div class="sftp-foot">
        <span class="dim">{{ store.sftp.entries.length }} 项</span>
      </div>
    </template>

    <div v-else class="empty-state">
      <FolderOpen :size="18" :stroke-width="1.5" class="empty-icon" />
      <p class="empty-title">SFTP 通道尚未接入</p>
      <p class="empty-note">
        接入后会与当前终端共享同一条 SSH 连接，<br />这里显示远端目录并支持拖拽传输。
      </p>
    </div>
  </aside>
</template>

<style scoped>
.sftp {
  border-left: 1px solid var(--c-border-subtle);
  container-type: inline-size;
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
.slash {
  color: var(--c-text-disabled);
  margin: 0 2px;
  font-size: var(--fs-12);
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
.ficon {
  flex: 0 0 auto;
  stroke: currentColor;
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

@container (max-width: 320px) {
  .col-head,
  .row-file {
    grid-template-columns: minmax(0, 1fr) 64px;
  }
  .c-mtime {
    display: none;
  }
}
</style>
