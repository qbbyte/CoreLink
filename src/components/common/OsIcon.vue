<script setup lang="ts">
/**
 * 系统图标：按远端系统族画一个 24 格线性字形，尺寸与线宽跟 Lucide 对齐。
 *
 * 为什么不用各家的官方 logo：那套是彩色填充图，塞进 22px 的淡色方块里会碎成一团，
 * 也跟界面「单色线性 + 1.5px」的语言打架。这里按族做几何字形：
 * Ubuntu 的圈、Debian 的旋、红帽系的帽子、Arch 的 A、Alpine 的山、Apple 的果，
 * 认得出族就够用，具体版本留在悬浮提示里。
 */

import { Server } from "lucide-vue-next";

withDefaults(defineProps<{ os?: string; size?: number; name?: string }>(), {
  os: "",
  size: 14,
  name: "",
});
</script>

<template>
  <!-- 还没探测过（或探测失败）：退回通用服务器图标 -->
  <span v-if="!os || os === 'unknown'" class="osicon" :title="name || '系统未知'">
    <Server :size="size" :stroke-width="1.5" />
  </span>

  <span v-else class="osicon" :title="name || os">
    <svg
      :width="size"
      :height="size"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <!-- Ubuntu：三个朋友的圈 -->
      <g v-if="os === 'ubuntu'">
        <circle cx="12" cy="12" r="6.1" />
        <circle cx="12" cy="4.6" r="1.8" fill="currentColor" stroke="none" />
        <circle cx="5.8" cy="15.7" r="1.8" fill="currentColor" stroke="none" />
        <circle cx="18.2" cy="15.7" r="1.8" fill="currentColor" stroke="none" />
      </g>

      <!-- Debian：螺旋 -->
      <path
        v-else-if="os === 'debian'"
        d="M17.4 5.3c-2.7-2-6.8-1.9-9.4.2-2.6 2.1-3.2 5.8-1.5 8.6 1.6 2.6 4.9 3.7 7.5 2.6 2.3-1 3.4-3.7 2.5-6-.8-2-3.1-3-5-2.1-1.6.8-2.2 2.8-1.2 4.3.7 1.1 2.2 1.4 3.3.7"
      />

      <!-- 红帽系（RHEL / CentOS / Rocky / Alma / Fedora / Amazon）：一顶帽子 -->
      <g v-else-if="os === 'redhat'">
        <path d="M8.4 14.1c0-3.4 1.6-6 3.6-6s3.6 2.6 3.6 6" />
        <path d="M3.6 14.6c3.2 1.3 13.2 1.3 16.8 0" />
      </g>

      <!-- Arch：带缺口的人字形 -->
      <path v-else-if="os === 'arch'" d="M3.4 19.6 12 4.4l8.6 15.2h-5.2L12 13.6l-3.4 6z" />

      <!-- Alpine：双峰 -->
      <g v-else-if="os === 'alpine'">
        <path d="M2.6 19.2 8.7 8.6l6.1 10.6z" />
        <path d="M13.6 19.2l3.5-6.1 4.3 6.1z" />
      </g>

      <!-- SUSE / Gentoo 等小众发行版：企鹅，等同通用 Linux -->
      <g v-else-if="os === 'linux' || os === 'suse' || os === 'gentoo'">
        <circle cx="12" cy="6.6" r="2.7" />
        <path
          d="M7.9 17.1c0-3.3 1-4.9 2.2-5.8.6-.5 1.2-.7 1.9-.7s1.3.2 1.9.7c1.2.9 2.2 2.5 2.2 5.8 0 1.4-1.2 2.2-4.1 2.2s-4.1-.8-4.1-2.2z"
        />
        <circle cx="11" cy="6.3" r=".55" fill="currentColor" stroke="none" />
        <circle cx="13" cy="6.3" r=".55" fill="currentColor" stroke="none" />
        <path d="M11.2 7.7h1.6L12 8.8z" fill="currentColor" stroke="none" />
        <path d="M9.6 19.3l-.8 1.5M14.4 19.3l.8 1.5" />
      </g>

      <!-- macOS：一只苹果 -->
      <g v-else-if="os === 'macos'">
        <path
          d="M15.6 12.9c0-1.9 1.5-2.8 1.6-2.9-.9-1.3-2.2-1.5-2.7-1.5-1.1-.1-2.2.7-2.8.7-.6 0-1.5-.7-2.4-.6-1.2 0-2.4.7-3 1.8-1.3 2.3-.4 5.7.9 7.5.6.9 1.4 1.9 2.4 1.8 1-.1 1.3-.6 2.5-.6s1.5.6 2.5.6c1 0 1.7-.9 2.3-1.9.7-1 1-2.1 1-2.2-.1 0-2.3-.9-2.3-2.7z"
        />
        <path d="M13.7 6.4c.5-.6.9-1.5.8-2.4-.8 0-1.7.5-2.2 1.2-.5.5-.9 1.5-.8 2.3.9.1 1.8-.5 2.2-1.1z" />
      </g>

      <!-- BSD 系：三角小恶魔 -->
      <g v-else-if="os === 'bsd'">
        <path d="M5.5 18.5c0-3.4 2.9-6.2 6.5-6.2s6.5 2.8 6.5 6.2" />
        <path d="M7.4 9.4 6.2 5.6l3.1 2M16.6 9.4l1.2-3.8-3.1 2" />
        <circle cx="10" cy="15.4" r=".6" fill="currentColor" stroke="none" />
        <circle cx="14" cy="15.4" r=".6" fill="currentColor" stroke="none" />
      </g>

      <!-- Windows：四格 -->
      <g v-else-if="os === 'windows'">
        <rect x="4" y="4" width="7" height="7" rx="1" />
        <rect x="13" y="4" width="7" height="7" rx="1" />
        <rect x="4" y="13" width="7" height="7" rx="1" />
        <rect x="13" y="13" width="7" height="7" rx="1" />
      </g>

      <!-- 兜底：通用服务器 -->
      <g v-else>
        <rect x="3.5" y="4" width="17" height="7" rx="1.6" />
        <rect x="3.5" y="13" width="17" height="7" rx="1.6" />
        <path d="M7 7.5h.01M7 16.5h.01" />
      </g>
    </svg>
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
