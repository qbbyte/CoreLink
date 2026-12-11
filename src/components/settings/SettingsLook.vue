<script setup lang="ts">
/**
 * 设置 · 外观：终端配色、字体、字号，附一块等宽预览。
 * 三张卡都在同一个滚动区里，改动即时落到 store 并写入 localStorage。
 */

import { computed } from "vue";
import { ChevronRight, Moon, Sparkles, Sun, Type } from "lucide-vue-next";
import { FONT_CHOICES, setAutoSuggest, setTermFont, setTermTheme, store } from "../../store";

const isDark = computed(() => store.ui.termTheme === "dark");

/** 字号滑杆的填充比例，用于自绘轨道 */
const sizePct = computed(() => {
  const v = store.ui.termFont.size;
  return `${Math.min(100, Math.max(0, ((v - 11) / 9) * 100))}%`;
});

const previewStyle = computed(() => ({
  fontFamily: `"${store.ui.termFont.family}",Consolas,ui-monospace,monospace`,
  fontSize: `${store.ui.termFont.size}px`,
}));

function toggleTheme() {
  setTermTheme(isDark.value ? "light" : "dark");
}
</script>

<template>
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

    <div class="srow">
      <span class="sico">
        <Sparkles :size="12" :stroke-width="1.5" />
      </span>
      <span class="slabel">命令联想</span>
      <span class="sval">按历史补灰字 · → 接受</span>
      <button
        class="switch"
        :class="{ on: store.ui.autoSuggest }"
        role="switch"
        :aria-checked="store.ui.autoSuggest"
        @click="setAutoSuggest(!store.ui.autoSuggest)"
      >
        <i></i>
      </button>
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
