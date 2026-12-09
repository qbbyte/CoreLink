/**
 * 虚拟滚动的可视区间计算。
 *
 * 抽成纯函数有两个原因：这类下标运算最容易在边界上出错（空列表、滚到底、
 * 不足一屏、超大 overscan），而脱离 DOM 才能把这些情况逐条测掉。
 */

export interface Range {
  /** 第一个要渲染的行下标（含） */
  start: number;
  /** 最后一个要渲染的行下标（不含） */
  end: number;
}

/**
 * @param scrollTop   容器已滚动的像素
 * @param viewportH   容器可视高度
 * @param rowH        单行高度
 * @param total       总行数
 * @param overscan    上下各多渲染几行，抵消快速滚动时的白屏
 */
export function visibleRange(
  scrollTop: number,
  viewportH: number,
  rowH: number,
  total: number,
  overscan = 6
): Range {
  if (total <= 0 || rowH <= 0) return { start: 0, end: 0 };

  const top = Math.max(0, scrollTop);
  const first = Math.floor(top / rowH) - overscan;
  // 底部按"视口最后一行"算，再补 overscan；ceil 保证半行也渲染出来
  const last = Math.ceil((top + Math.max(0, viewportH)) / rowH) + overscan;

  const start = Math.min(Math.max(0, first), total);
  const end = Math.min(Math.max(start, last), total);
  return { start, end };
}
