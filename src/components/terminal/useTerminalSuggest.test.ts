import { describe, expect, it } from "vitest";

import { stripPrompt } from "./useTerminalSuggest";

describe("stripPrompt", () => {
  it("切掉 bash 默认提示符", () => {
    expect(stripPrompt("root@VM-0-4-centos:~# docker ps")).toBe("docker ps");
  });

  it("普通用户 $ 提示符也认", () => {
    expect(stripPrompt("qb@host:/var/www$ systemctl restart nginx")).toBe(
      "systemctl restart nginx"
    );
  });

  it("zsh 风格的 ❯ 提示符也能认", () => {
    expect(stripPrompt("❯ ls -al")).toBe("ls -al");
    expect(stripPrompt("❯ git status")).toBe("git status");
  });

  it("回到提示符还没敲字时返回空串，而不是 null", () => {
    expect(stripPrompt("root@host:~# ")).toBe("");
  });

  it("命令里带 # 时不能把自己的内容切掉", () => {
    expect(stripPrompt('root@host:~# echo "a# b"')).toBe('echo "a# b"');
  });

  it("提示符很长（超过 80 字符）时放弃，不乱切", () => {
    const long = `root@${"x".repeat(90)}:~# ls`;
    expect(stripPrompt(long)).toBeNull();
  });

  it("普通输出行认不出提示符", () => {
    expect(stripPrompt("total 48")).toBeNull();
  });
});
