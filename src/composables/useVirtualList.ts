import { computed, onBeforeUnmount, onMounted, ref, type Ref } from "vue";

import { visibleRange } from "../utils/virtual";

/**
 * 定高行的虚拟滚动：只渲染可视区（含上下 overscan）内的行。
 *
 * 尺寸全部用内联样式表达（总高撑开滚动条、窗口整体 translateY 定位），
 * 这样行高变化不会引起逐行 reflow，滚动时只有 transform 在动。
 * 不依赖 store，方便以后别的长列表复用。
 */
export function useVirtualList<T>(items: Ref<T[]>, rowHeight: number, overscan = 6) {
  const el = ref<HTMLElement | null>(null);
  const scrollTop = ref(0);
  const viewportH = ref(0);
  let ro: ResizeObserver | null = null;

  const total = computed(() => items.value.length);
  const range = computed(() =>
    visibleRange(scrollTop.value, viewportH.value, rowHeight, total.value, overscan)
  );
  /** 当前应该渲染的行 */
  const slice = computed(() => items.value.slice(range.value.start, range.value.end));
  /** 窗口相对滚动内容顶部的偏移 */
  const offsetY = computed(() => range.value.start * rowHeight);
  /** 撑开滚动条用的总高度 */
  const bodyH = computed(() => total.value * rowHeight);

  function onScroll() {
    scrollTop.value = el.value?.scrollTop ?? 0;
  }

  /** 换目录时回到顶部 —— 否则会停在上一目录的位置上，看着像丢了文件夹 */
  function resetScroll() {
    if (el.value) el.value.scrollTop = 0;
    scrollTop.value = 0;
  }

  function measure() {
    viewportH.value = el.value?.clientHeight ?? 0;
  }

  onMounted(() => {
    if (!el.value) return;
    measure();
    ro = new ResizeObserver(measure);
    ro.observe(el.value);
  });

  onBeforeUnmount(() => {
    ro?.disconnect();
    ro = null;
  });

  return { el, total, range, slice, offsetY, bodyH, onScroll, resetScroll };
}
