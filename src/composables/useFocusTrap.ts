/**
 * 弹窗焦点圈定。
 *
 * `role="dialog" aria-modal="true"` 只是告诉读屏软件这是模态，浏览器不会因此
 * 把 Tab 关在弹窗里 —— 不加这个，Tab 会一路走到弹窗背后的终端与主机库，
 * 键盘用户看不出焦点去了哪。
 *
 * 只做两件事：Tab 在弹窗内循环；关闭时把焦点还给打开前的那个元素。
 * 打开时的初始焦点由各弹窗自己决定：标了 `data-autofocus` 的元素优先
 * （确认框把它标在「取消」上，危险操作不该一个回车就执行），没有就聚焦
 * 第一个可聚焦元素。
 */

import { nextTick, onBeforeUnmount, watch, type Ref } from "vue";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function useFocusTrap(
  root: Ref<HTMLElement | null>,
  isOpen: () => boolean,
  opts: { focusFirst?: boolean } = {}
) {
  let previous: HTMLElement | null = null;

  /** 真正渲染出来的可聚焦元素：隐藏分支不该进循环 */
  function focusables(): HTMLElement[] {
    const box = root.value;
    if (!box) return [];
    return [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.offsetParent !== null
    );
  }

  function onKey(e: KeyboardEvent) {
    if (e.key !== "Tab" || !isOpen()) return;
    const list = focusables();
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  watch(
    isOpen,
    (open) => {
      if (open) {
        previous = document.activeElement as HTMLElement | null;
        window.addEventListener("keydown", onKey, true);
        // 焦点必须先落进弹窗：留在触发按钮上时，第一次 Tab 会走向弹窗背后
        if (opts.focusFirst !== false) {
          nextTick(() => {
            if (!isOpen()) return;
            const preferred = root.value?.querySelector<HTMLElement>("[data-autofocus]");
            (preferred ?? focusables()[0])?.focus();
          });
        }
        return;
      }
      window.removeEventListener("keydown", onKey, true);
      if (previous?.isConnected) previous.focus();
      previous = null;
    },
    { immediate: true }
  );

  onBeforeUnmount(() => {
    window.removeEventListener("keydown", onKey, true);
    // 只在打开期间挂载的弹窗（预览、快捷命令）不会收到 open=false，卸载时补一次归还
    if (previous?.isConnected) previous.focus();
    previous = null;
  });
}
