/**
 * 终端内查找：查找条的开合、正文输入、上一个/下一个、Esc 关闭。
 *
 * `SearchAddon` 的生命周期归 useTerminalInstance 管，这里只拿它的 ref，
 * 所以查找条能在终端还没 build 完时先渲染出来，点击也不会炸。
 */

import type { ShallowRef } from "vue";
import { ref, watch } from "vue";
import type { SearchAddon } from "@xterm/addon-search";
import { store } from "../../store";

/** 搜索结果高亮：跟随终端明暗，避免在米黄底上用深色块糊住文字 */
function decorations() {
  return store.ui.termTheme === "dark"
    ? {
        matchBackground: "#2a4463",
        matchBorder: "#4a7bb0",
        activeMatchBackground: "#e5b567",
        activeMatchBorder: "#f5cd7c",
        activeMatchColorOverviewRuler: "#e5b567",
        matchOverviewRuler: "#4a7bb0",
      }
    : {
        matchBackground: "#e8dfc4",
        matchBorder: "#b58900",
        activeMatchBackground: "#f7d68a",
        activeMatchBorder: "#cb4b16",
        activeMatchColorOverviewRuler: "#cb4b16",
        matchOverviewRuler: "#b58900",
      };
}

export function useTerminalSearch(opts: {
  search: ShallowRef<SearchAddon | null>;
  focusTerm: () => void;
}) {
  const searchOpen = ref(false);
  const searchText = ref("");

  // 查找条挂载时自己抢焦点，这里只管开合
  function openSearch() {
    searchOpen.value = true;
  }

  function closeSearch() {
    searchOpen.value = false;
    opts.focusTerm();
  }

  function findNext() {
    if (!opts.search.value || !searchText.value) return;
    opts.search.value.findNext(searchText.value, { decorations: decorations() });
  }

  function findPrevious() {
    if (!opts.search.value || !searchText.value) return;
    opts.search.value.findPrevious(searchText.value, { decorations: decorations() });
  }

  // 输入即搜：省掉一次回车，改字时就跟着跳
  watch(searchText, () => findNext());

  return { searchOpen, searchText, openSearch, closeSearch, findNext, findPrevious };
}
