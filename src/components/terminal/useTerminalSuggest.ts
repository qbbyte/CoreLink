/**
 * 命令联想：按历史补出灰色尾巴，→ 键接受。
 *
 * 候选的"当前行"优先从终端屏幕读，而不是只信自己拼的按键流：
 * 上箭头召回、Tab 补全、粘贴都会让按键流失真，屏幕上的字符才是真实的。
 * 屏幕读不出来（提示符不认识、光标不在行尾）才退回按键流，且只信没被
 * 方向键污染过的那一份。
 *
 * 位置直接用 xterm 自己的 `.xterm-helper-textarea`：它就停在光标格上，
 * 宽高就是一个单元格，比"屏幕宽 ÷ 列数"少一层累加误差，中文字符也准。
 */

import type { Ref, ShallowRef } from "vue";
import { computed, ref } from "vue";
import type { Terminal } from "@xterm/xterm";
import { mergeCandidates, store } from "../../store";

/**
 * 提示符尾部：`#`/`$`/`%`/`❯` 后面跟一个空格，取**第一个**出现的位置。
 *
 * 必须是第一个：`root@host:~# echo "a# b"` 里第二个 `# ` 是命令内容，
 * 用贪婪匹配会把命令切掉一半。提示符本身只会出现在行首那一小段。
 */
const PROMPT_END = /^.*?(?:[#$%❯])\s/;

/**
 * 从整行屏幕文本里切出用户正在敲的命令。
 *
 * 只在头 80 个字符里找，提示符不可能比这更长；找不到返回 null，
 * 由调用方退回按键流。
 */
export function stripPrompt(text: string): string | null {
  const head = text.slice(0, 80).match(PROMPT_END);
  if (!head) return null;
  return text.slice(head[0].length);
}

export function useTerminalSuggest(opts: {
  hostRef: Ref<HTMLDivElement | undefined>;
  term: ShallowRef<Terminal | null>;
  isActive: () => boolean;
  sessionId: () => string;
}) {
  const suffix = ref("");
  const left = ref(0);
  const top = ref(0);
  const cellH = ref(18);
  /** 当前行命中的全部候选，以及正在显示第几个（0 起） */
  const candidates = ref<string[]>([]);
  const index = ref(0);

  /** 按键流拼出的行，仅在屏幕读不出来时作为退路 */
  let tracked = "";
  let trackedDirty = false;
  /** 输出很密时 onWriteParsed 会疯掉，按帧合并 */
  let queued = false;
  /** 上一次算候选时的行，用来判断要不要把轮换位置重置 */
  let lastLine = "";

  function clear() {
    suffix.value = "";
    candidates.value = [];
    index.value = 0;
  }

  /** 把第 i 个候选的尾巴挂上去 */
  function show(i: number, line: string) {
    const hit = candidates.value[i];
    if (!hit) {
      clear();
      return;
    }
    index.value = i;
    suffix.value = hit.slice(line.length);
    refreshPos();
  }

  /** 读光标所在行：只认"光标在行尾"的行，行中间编辑时一律不给建议 */
  function readLine(term: Terminal): string | null {
    const buf = term.buffer.active;
    if (buf.type === "alternate") return null;
    const y = buf.baseY + buf.cursorY;
    const row = buf.getLine(y);
    if (!row) return null;
    for (let x = buf.cursorX; x < row.length; x += 1) {
      const ch = row.getCell(x)?.getChars();
      if (ch && ch.trim()) return null;
    }
    // 命令超长会折行：光标只在最后一截，要往上把 isWrapped 的续行接回来
    let start = y;
    while (start > 0) {
      const prev = buf.getLine(start);
      if (!prev || !prev.isWrapped) break;
      start -= 1;
    }
    let text = "";
    for (let i = start; i <= y; i += 1) {
      text += buf.getLine(i)?.translateToString(true) ?? "";
    }
    if (!text) return null;
    const stripped = stripPrompt(text);
    if (stripped !== null) return stripped;
    // 认不出提示符：只接受"屏幕行以我们拼出的行结尾"的情况
    if (!trackedDirty && tracked && text.endsWith(tracked)) return tracked;
    return null;
  }

  function refreshPos() {
    const host = opts.hostRef.value;
    const term = opts.term.value;
    if (!host || !term) return;
    const hostRect = host.getBoundingClientRect();
    const ta = host.querySelector(".xterm-helper-textarea") as HTMLElement | null;
    if (ta) {
      const r = ta.getBoundingClientRect();
      if (r.height > 1) {
        left.value = r.left - hostRect.left;
        top.value = r.top - hostRect.top;
        cellH.value = r.height;
        return;
      }
    }
    // 退化路径：用网格元算，牺牲一点精度换「至少有位置」
    const screen = host.querySelector(".xterm-screen") as HTMLElement | null;
    if (!screen || !term.cols || !term.rows) return;
    const sr = screen.getBoundingClientRect();
    if (!sr.width || !sr.height) return;
    const buf = term.buffer.active;
    left.value = sr.left - hostRect.left + (buf.cursorX * sr.width) / term.cols;
    top.value = sr.top - hostRect.top + (buf.cursorY * sr.height) / term.rows;
    cellH.value = sr.height / term.rows;
  }

  function compute() {
    const term = opts.term.value;
    if (!store.ui.autoSuggest || !opts.isActive() || !opts.sessionId() || !term) {
      clear();
      return;
    }
    const line = readLine(term);
    const list = line ? mergeCandidates(store.ui.cmdHistory, line) : [];
    if (!list.length) {
      clear();
      lastLine = line ?? "";
      return;
    }
    // 同一个前缀内保留用户用 Ctrl+→ 轮到的位置；敲了新字符就回到首选
    if (line !== lastLine) index.value = 0;
    lastLine = line ?? "";
    candidates.value = list;
    show(index.value < list.length ? index.value : 0, line ?? "");
  }

  /** Ctrl+→：在候选之间轮换。没有候选就不消费这个键 */
  function cycle(): boolean {
    if (candidates.value.length < 2) return false;
    const term = opts.term.value;
    const line = term ? readLine(term) : null;
    if (!line) return false;
    show((index.value + 1) % candidates.value.length, line);
    return true;
  }

  /** 输出、回车、按键之后都调它：按帧合并，避免一屏日志触发几百次重算 */
  function refresh() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      compute();
    });
  }

  /** 按键拼行的回调：记住退路，同时触发一次重算 */
  function handleKeyLine(line: string, dirty: boolean) {
    tracked = line;
    trackedDirty = dirty;
    refresh();
  }

  /** 接受建议：把尾巴交回去（发送与记账由终端实例负责），自身立即收起 */
  function take(): string {
    const s = suffix.value;
    clear();
    return s;
  }

  return {
    suffix,
    left,
    top,
    cellH,
    count: computed(() => candidates.value.length),
    current: computed(() => candidates.value[index.value] ?? ""),
    index,
    refresh,
    handleKeyLine,
    cycle,
    take,
    clear,
    refreshPos,
  };
}
