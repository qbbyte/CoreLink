import { describe, expect, it } from "vitest";

import {
  bestSuggestion,
  clearHistory,
  createLineTracker,
  matchSuggestions,
  recordCommand,
} from "./history";
import { store } from "./state";

/** 把按键流喂进去，收下所有提交的行 */
function collect(keys: string[]) {
  const got: string[] = [];
  const tracker = createLineTracker((cmd) => got.push(cmd));
  for (const k of keys) tracker.feed(k);
  return got;
}

/** 走真实记录路径：tracker → recordCommand → store.ui.cmdHistory */
function recorded(keys: string[]) {
  clearHistory();
  const tracker = createLineTracker(recordCommand);
  for (const k of keys) tracker.feed(k);
  return store.ui.cmdHistory.slice();
}

describe("createLineTracker", () => {
  it("回车提交一整行", () => {
    expect(collect(["ls", " -al", "\r"])).toEqual(["ls -al"]);
  });

  it("退格删掉最后一个字符", () => {
    expect(collect(["ls -all", "\x7f", "\r"])).toEqual(["ls -al"]);
  });

  it("空行不提交", () => {
    expect(collect(["\r", "   ", "\r"])).toEqual([]);
  });

  it("行首空格的行不记录", () => {
    // 与 shell 的 HISTCONTROL=ignorespace 同一习惯：` mysql -uroot -p` 这种不该进历史
    expect(recorded([" mysql -uroot -psecret\r"])).toEqual([]);
  });

  it("重复的命令提到最前，不留两份", () => {
    expect(recorded(["ls\r", "pwd\r", "ls\r"])).toEqual(["ls", "pwd"]);
  });

  it("Ctrl+C 作废当前行", () => {
    expect(collect(["rm -rf /tmp/x", "\x03", "ls\r"])).toEqual(["ls"]);
  });

  it("出现方向键后整行丢弃，不猜", () => {
    // 上箭头召回的历史命令我们看不到原文，宁可漏记也不记半截
    expect(collect(["\x1b[A", "\r"])).toEqual([]);
    expect(collect(["echo a", "\x1b[D", "\r"])).toEqual([]);
  });

  it("Tab 补全后整行丢弃", () => {
    expect(collect(["cd /var/lo", "\t", "\r"])).toEqual([]);
  });

  it("一次粘贴多行时逐条提交", () => {
    expect(collect(["uptime\rdf -h\rfree -m\r"])).toEqual(["uptime", "df -h", "free -m"]);
  });

  it("连在一起的按键流也能正确断行", () => {
    expect(collect(["echo hi\r", "whoami\r"])).toEqual(["echo hi", "whoami"]);
  });

  it("当前行会实时回报给联想逻辑", () => {
    const lines: string[] = [];
    const tracker = createLineTracker(
      () => {},
      (line) => lines.push(line)
    );
    tracker.feed("ls");
    tracker.feed(" -");
    tracker.feed("\x7f");
    tracker.feed("\r");
    // 退格删掉的是 `-`，剩下的是 `ls `（空格还在）
    expect(lines).toEqual(["ls", "ls -", "ls ", ""]);
  });

  it("方向键之后这一行标记为不可信", () => {
    const seen: { line: string; dirty: boolean }[] = [];
    const tracker = createLineTracker(
      () => {},
      (line, dirty) => seen.push({ line, dirty })
    );
    tracker.feed("ec");
    tracker.feed("\x1b[A");
    expect(seen[seen.length - 1]).toEqual({ line: "ec", dirty: true });
  });
});

describe("bestSuggestion", () => {
  const history = ["git status", "git commit -m 'x'", "ls -al", "docker ps"];

  it("取第一条以当前输入开头的历史，返回要补的尾巴", () => {
    expect(bestSuggestion(history, "git s")).toBe("tatus");
    expect(bestSuggestion(history, "ls")).toBe(" -al");
  });

  it("只敲一个字符不猜，噪音太大", () => {
    expect(bestSuggestion(history, "g")).toBe("");
  });

  it("行首空格的行不联想", () => {
    expect(bestSuggestion(history, " ls")).toBe("");
  });

  it("已经在敲参数（行尾空格）时不补命令名", () => {
    expect(bestSuggestion(history, "git ")).toBe("");
  });

  it("没有匹配的历史就没有建议", () => {
    expect(bestSuggestion(history, "vim")).toBe("");
    expect(bestSuggestion(history, "docker ps")).toBe(" -a");
  });

  it("候选太长直接放弃，免得糊满半屏", () => {
    const long = `echo ${"x".repeat(200)}`;
    expect(bestSuggestion([long], "echo x")).toBe("");
  });
});

describe("matchSuggestions", () => {
  it("带参数的命令排在纯命令名前面：只剩一个 cker 没意义", () => {
    const h = ["docker", "docker ps -a", "docker compose up -d"];
    expect(matchSuggestions(h, "do")[0]).toBe("docker ps -a");
  });

  it("同组内保持最近用过的在前", () => {
    const h = ["git status", "git stash", "git"];
    expect(matchSuggestions(h, "git")).toEqual(["git status", "git stash"]);
  });

  it("去重，并最多给 5 条", () => {
    const h = ["dd e", "dd e", "dd 2", "dd 3", "dd 4", "dd 5", "dd 6"];
    expect(matchSuggestions(h, "dd")).toEqual(["dd e", "dd 2", "dd 3", "dd 4", "dd 5"]);
  });

  it("规则不满足时返回空数组", () => {
    const h = ["git status"];
    expect(matchSuggestions(h, "g")).toEqual([]);
    expect(matchSuggestions(h, " git")).toEqual([]);
    expect(matchSuggestions(h, "git ")).toEqual([]);
    expect(matchSuggestions(h, "git status")).toEqual([]);
  });
});
