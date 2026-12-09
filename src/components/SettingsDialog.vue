<script setup lang="ts">
/**
 * 设置弹窗外壳：左栏分组导航 + 右栏内容。
 *
 * 三个分组各自是独立组件（settings/ 目录），这里只管开关、切页和 Esc 关闭。
 * 面板样式全部在 settings/settings.css，根类名用 `.sd` 而不是 `.dlg`：
 * NewSessionDialog 的弹窗根类就叫 `.dlg`，同名会让两套尺寸规则互相串。
 */

import { onBeforeUnmount, onMounted, ref } from "vue";
import { HardDrive, SquareTerminal, Type, X } from "lucide-vue-next";
import { store } from "../store";
import SettingsData from "./settings/SettingsData.vue";
import SettingsLogin from "./settings/SettingsLogin.vue";
import SettingsLook from "./settings/SettingsLook.vue";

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
  <div v-if="store.ui.settingsOpen" class="sd-mask" @click.self="close">
    <div class="sd" role="dialog" aria-modal="true">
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
        <div class="side-foot tabular">CoreTerm 0.1.0</div>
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
          <SettingsLook v-if="tab === 'look'" />
          <SettingsLogin v-else-if="tab === 'login'" />
          <SettingsData v-else />

          <div class="foot-note">设置即时保存，无需确认</div>
        </div>
      </div>
    </div>
  </div>
</template>
