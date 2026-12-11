<script setup lang="ts">
/**
 * 系统图标：按远端系统显示对应品牌字形（Simple Icons 的单色 path）。
 *
 * 三层查找：`osDistro` 精确命中（rocky / opensuse-leap / kalilinux…）→ 族名兜底
 * （`redhat` / `debian`…）→ 通用服务器图标。没连过、或远端把 `os-release` 删了的
 * 机器都落在最后一层。
 *
 * 字形用 `currentColor` 填充，颜色继续由行内色块决定，跟界面其余部分同一套色系；
 * 不用各家彩色 logo 是因为 28px 方块里多色 logo 会糊成一块。
 */

import { computed } from "vue";
import { Server } from "lucide-vue-next";

import { DISTRO_SLUG, FAMILY_SLUG, OS_GLYPHS } from "./osGlyphs";

const props = withDefaults(
  defineProps<{ os?: string; distro?: string; size?: number; name?: string }>(),
  { os: "", distro: "", size: 14, name: "" }
);

/** 命中不到品牌字形时返回空串，模板退回手绘字形 */
const slug = computed(() => {
  const d = props.distro.toLowerCase();
  const f = props.os.toLowerCase();
  return DISTRO_SLUG[d] ?? FAMILY_SLUG[f] ?? "";
});

const glyph = computed(() => OS_GLYPHS[slug.value] ?? "");
const title = computed(() => props.name || props.distro || props.os || "系统未知");
</script>

<template>
  <span class="osicon" :title="title">
    <svg
      v-if="glyph"
      :width="size"
      :height="size"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path :d="glyph" />
    </svg>

    <!-- Simple Icons 里没有 Windows（商标原因），四个方块自己画 -->
    <svg
      v-else-if="os === 'windows'"
      :width="size"
      :height="size"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <rect x="3.4" y="3.4" width="8" height="8" rx="1.4" />
      <rect x="12.6" y="3.4" width="8" height="8" rx="1.4" />
      <rect x="3.4" y="12.6" width="8" height="8" rx="1.4" />
      <rect x="12.6" y="12.6" width="8" height="8" rx="1.4" />
    </svg>

    <Server v-else :size="size" :stroke-width="1.5" />
  </span>
</template>

<style scoped>
.osicon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
}
</style>
