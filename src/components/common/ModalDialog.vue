<script setup lang="ts">
/**
 * 统一弹窗外壳。
 *
 * 原先每个弹窗都自己写一遍遮罩、卡片、Esc 监听与焦点圈定：圆角、模糊、层级
 * 分散在所有文件里，改一次要改十处，也容易越改越不像同一套。这里把共同部分
 * 收成一个组件，各弹窗只保留内部布局与差异：
 *
 *   - 遮罩 + 卡片（玻璃 / 实心两种表皮，见 styles/modal.css）
 *   - Esc 关闭：捕获阶段拦下并 stopPropagation —— App 也监听 Esc 收工具浮层，
 *     不拦的话一次 Esc 会同时关掉弹窗和浮层
 *   - 焦点圈定：Tab 只在弹窗内循环，打开时优先聚焦 `[data-autofocus]`（没有就
 *     聚焦第一个可聚焦元素），关闭后焦点回到打开前的元素
 *
 * 差异全部走 props：宽高、层级、变体、遮罩上的关闭手势、可关闭性、作用范围
 * （整窗 / 终端面板内），以及是否由组件画卡片（端口转发浮窗要自己画，见下）。
 * 写在组件上的 class / style 会落到卡片上 —— `.cf`、`.sd` 这些既有类名仍是
 * 各自 CSS 的祖先选择器（它们由 main.ts 全局引入，不受 scoped 限制）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useFocusTrap } from "../../composables/useFocusTrap";

/** 根节点是 Teleport，属性不能自动继承，显式落到卡片上 */
defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    open: boolean;
    /** glass：主机库/终端上的轻量弹窗；solid：内容多的整页级弹窗（配更深的遮罩） */
    variant?: "glass" | "solid";
    width?: string;
    height?: string;
    maxHeight?: string;
    /** 层级：确认框 120、会话包/权限 110、预览 70、设置 60，其余默认 100 */
    zIndex?: number;
    /** 遮罩内边距：预览要占满视野，比默认 24px 再大一点 */
    maskPadding?: string;
    role?: "dialog" | "alertdialog";
    /** 遮罩上的关闭手势：带输入框的弹窗用 mousedown，划选文字松手时不会误关 */
    maskTrigger?: "click" | "mousedown";
    /** 是否由组件画卡片：false 时只提供遮罩 / Esc / 焦点，卡片由插槽自己给 */
    card?: boolean;
    /** window：盖住整个窗口；pane：只盖住所在容器（终端面板里的阻断层） */
    scope?: "window" | "pane";
    /** 指纹变化这类必须显式表态的阻断层，不许点遮罩或按 Esc 关掉 */
    closeOnMask?: boolean;
    closeOnEsc?: boolean;
    /** 是否 Teleport 到 body：SFTP 的弹层都要挂到面板外 */
    teleport?: boolean;
    /** 遮住右键菜单：文件预览里右键没有可用操作，弹系统菜单只是打扰 */
    noContextMenu?: boolean;
  }>(),
  {
    variant: "glass",
    width: "",
    height: "",
    maxHeight: "",
    zIndex: 100,
    maskPadding: "",
    role: "dialog",
    maskTrigger: "click",
    card: true,
    scope: "window",
    closeOnMask: true,
    closeOnEsc: true,
    teleport: false,
    noContextMenu: false,
  }
);

const emit = defineEmits<{ close: [] }>();

/** 焦点圈在遮罩里：卡片就是遮罩的子节点，圈遮罩等于圈弹窗 */
const rootEl = ref<HTMLElement | null>(null);
useFocusTrap(rootEl, () => props.open);

const maskStyle = computed(() => ({
  zIndex: props.zIndex,
  padding: props.maskPadding || undefined,
}));

const cardStyle = computed(() => ({
  width: props.width || undefined,
  height: props.height || undefined,
  maxHeight: props.maxHeight || undefined,
}));

function onMask() {
  if (!props.closeOnMask) return;
  emit("close");
}

function onKey(e: KeyboardEvent) {
  if (!props.open || !props.closeOnEsc || e.key !== "Escape") return;
  e.stopPropagation();
  emit("close");
}

onMounted(() => window.addEventListener("keydown", onKey, true));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey, true));
</script>

<template>
  <Teleport to="body" :disabled="!teleport">
    <div
      v-if="open"
      ref="rootEl"
      class="modal-mask"
      :class="{
        'modal-mask-scrim': variant === 'solid',
        'modal-mask-pane': scope === 'pane',
      }"
      :style="maskStyle"
      v-bind="card ? undefined : $attrs"
      @click.self="maskTrigger === 'click' && onMask()"
      @mousedown.self="maskTrigger === 'mousedown' && onMask()"
      @contextmenu="noContextMenu && $event.preventDefault()"
    >
      <div
        v-if="card"
        class="modal-card"
        :class="variant === 'solid' ? 'modal-card-solid' : 'modal-card-glass'"
        :style="cardStyle"
        :role="role"
        aria-modal="true"
        v-bind="$attrs"
      >
        <slot />
      </div>
      <slot v-else />
    </div>
  </Teleport>
</template>
