/**
 * 路径条：面包屑、直接输入跳转、最近访问历史。
 *
 * 校验放在 `normalizeRemote` 里：本地盘符、`~`、相对路径都先整理成绝对路径再发请求，
 * 免得白跑一次必然失败的 list。
 */

import { computed, nextTick, ref, watch } from "vue";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import { listDir, store } from "../../store";

// key 保留旧前缀，改名不让用户的历史路径清空，理由见 stores/persist.ts
const PATH_HISTORY_KEY = "corelink.pathHistory";
const PATH_HISTORY_MAX = 12;

function readPathHistory(): string[] {
  try {
    const raw = localStorage.getItem(PATH_HISTORY_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x): x is string => typeof x === "string" && x.startsWith("/"))
      .slice(0, PATH_HISTORY_MAX);
  } catch {
    return [];
  }
}

export function usePathBar() {
  /** null = 未编辑；字符串 = 正在编辑的路径草稿 */
  const pathEdit = ref<string | null>(null);
  const pathInput = ref<HTMLInputElement>();
  /** 路径输入的一行提示（本地盘符、非法输入），3.2s 自动消失 */
  const pathErr = ref("");

  let pathErrTimer: number | null = null;
  /** 上一次没通过校验的输入，重开输入框时带回，省得重新粘贴 */
  let pathDraft = "";

  const pathHistory = ref<string[]>(readPathHistory());
  const histOpen = ref(false);
  const histIdx = ref(-1);

  const crumbs = computed(() => {
    const p = store.sftp.remotePath;
    if (!p) return [];
    const parts = p.split("/").filter(Boolean);
    return [
      { label: "/", path: "/" },
      ...parts.map((s, i) => ({
        label: s,
        path: "/" + parts.slice(0, i + 1).join("/"),
      })),
    ];
  });

  /** 只记真正打开成功过的目录：remotePath 变化即入栈 */
  watch(
    () => store.sftp.remotePath,
    (p) => {
      if (!p) return;
      const next = [p, ...pathHistory.value.filter((x) => x !== p)].slice(0, PATH_HISTORY_MAX);
      pathHistory.value = next;
      try {
        localStorage.setItem(PATH_HISTORY_KEY, JSON.stringify(next));
      } catch {
        // 存不下不影响跳转
      }
    }
  );

  const histList = computed(() => {
    const q = (pathEdit.value ?? "").trim().toLowerCase();
    const list = pathHistory.value;
    if (!q) return list.slice(0, 8);
    return list.filter((p) => p.toLowerCase().includes(q)).slice(0, 8);
  });

  function flashPathErr(msg: string) {
    pathErr.value = msg;
    if (pathErrTimer !== null) window.clearTimeout(pathErrTimer);
    pathErrTimer = window.setTimeout(() => (pathErr.value = ""), 3200);
  }

  function startPathEdit() {
    pathEdit.value = pathDraft || store.sftp.remotePath || "/";
    pathErr.value = "";
    histOpen.value = pathHistory.value.length > 0;
    histIdx.value = -1;
    nextTick(() => {
      pathInput.value?.focus();
      pathInput.value?.select();
    });
  }

  /** 路径条空白/斜杠处点击进入编辑；点在具体层级按钮上仍交给 listDir 跳级 */
  function onPathAreaClick(e: MouseEvent) {
    const el = e.target as HTMLElement | null;
    if (el?.closest(".crumb")) return;
    startPathEdit();
  }

  /** 把用户输入整理成绝对路径：支持相对路径与 .. / . 折叠 */
  function normalizeRemote(raw: string): string | null {
    let p = raw.trim();
    if (!p) return null;
    // Windows 盘符 / 反斜杠路径是本地路径，远端一定不存在，直接提示避免白跑一次请求
    if (/^[A-Za-z]:[\\/]/.test(p) || /^\\\\/.test(p)) {
      flashPathErr("这是本地路径，请输入服务器上的绝对路径（如 /www/wwwroot）");
      return null;
    }
    if (p === "~" || p.startsWith("~/")) {
      flashPathErr("不支持 ~，请直接写绝对路径（如 /root/www）");
      return null;
    }
    if (!p.startsWith("/")) {
      const base = (store.sftp.remotePath || "/").replace(/\/+$/, "");
      p = `${base}/${p}`;
    }
    const stack: string[] = [];
    for (const seg of p.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") {
        stack.pop();
        continue;
      }
      stack.push(seg);
    }
    return "/" + stack.join("/");
  }

  async function commitPath() {
    const raw = pathEdit.value;
    pathEdit.value = null;
    histOpen.value = false;
    histIdx.value = -1;
    if (raw === null) return;
    const target = normalizeRemote(raw);
    if (!target) {
      // 校验没过（本地路径 / ~）：记住草稿，下次点开可直接改
      if (raw.trim()) pathDraft = raw.trim();
      return;
    }
    pathDraft = "";
    if (target === store.sftp.remotePath) return;
    await listDir(target);
  }

  function cancelPath() {
    pathEdit.value = null;
    histOpen.value = false;
    histIdx.value = -1;
  }

  function pickHistory(p: string) {
    pathDraft = "";
    pathEdit.value = p;
    histOpen.value = false;
    histIdx.value = -1;
    commitPath();
  }

  function onPathEnter() {
    const item = histList.value[histIdx.value];
    if (histOpen.value && histIdx.value >= 0 && item) {
      pickHistory(item);
      return;
    }
    commitPath();
  }

  function moveHist(d: number) {
    const n = histList.value.length;
    if (!histOpen.value || !n) return;
    histIdx.value = (histIdx.value + d + n) % n;
  }

  /** 显式接管 Ctrl+V：不依赖 WebView2 的默认粘贴行为，粘贴即整体替换整条路径 */
  async function pasteIntoPath() {
    if (pathEdit.value === null) return;
    const text = await readText().catch(() => "");
    if (!text) return;
    pathEdit.value = text.trim();
  }

  return {
    crumbs,
    pathEdit,
    pathInput,
    pathErr,
    histOpen,
    histIdx,
    histList,
    startPathEdit,
    onPathAreaClick,
    commitPath,
    cancelPath,
    pickHistory,
    onPathEnter,
    moveHist,
    pasteIntoPath,
  };
}
