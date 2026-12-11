import { describe, expect, it } from "vitest";

import { dictSuggestions, explain } from "./cmdDict";
import { mergeCandidates } from "./history";

describe("dictSuggestions", () => {
  it("补命令名本身", () => {
    expect(dictSuggestions("sys")).toContain("systemctl");
    expect(dictSuggestions("dock")).toContain("docker");
  });

  it("补子命令，返回整行而不是光秃秃一个词", () => {
    expect(dictSuggestions("docker com")[0]).toBe("docker compose up -d");
    expect(dictSuggestions("git com")).toContain("git commit -m ''");
  });

  it("多级子命令按已敲的部分继续往上接", () => {
    expect(dictSuggestions("docker compose u")).toEqual(["docker compose up -d"]);
  });

  it("行尾空格不猜：该让 shell 的 Tab 接手", () => {
    expect(dictSuggestions("docker ")).toEqual([]);
  });

  it("未知命令不瞎补", () => {
    expect(dictSuggestions("xyzzy ab")).toEqual([]);
  });

  it("行首空格、单字符不补", () => {
    expect(dictSuggestions(" gi")).toEqual([]);
    expect(dictSuggestions("g")).toEqual([]);
  });
});

describe("explain", () => {
  it("精确命中最具体的条目", () => {
    expect(explain("docker compose up -d")).toContain("后台启动");
    expect(explain("docker ps")).toBe("列出正在运行的容器");
  });

  it("带额外参数也能命中前缀条目", () => {
    expect(explain("docker logs -f my-app")).toContain("容器日志");
    expect(explain("systemctl restart nginx")).toBe("重启服务");
  });

  it("没有子命令条目就退回命令级说明", () => {
    expect(explain("git")).toBe("版本控制");
  });

  it("sudo 前缀剥掉再查", () => {
    expect(explain("sudo systemctl status nginx")).toBe("看服务当前状态与最近日志");
  });

  it("词典外的命令给空串，界面不显示", () => {
    expect(explain("mybin --foo")).toBe("");
    expect(explain("")).toBe("");
  });
});

describe("mergeCandidates", () => {
  it("历史优先于词典", () => {
    const h = ["docker compose down"];
    expect(mergeCandidates(h, "docker com")[0]).toBe("docker compose down");
  });

  it("历史没有时用词典兜底", () => {
    expect(mergeCandidates([], "docker com")).toContain("docker compose up -d");
  });

  it("结果去重且不超过 5 条", () => {
    const got = mergeCandidates(["docker compose up -d"], "docker com");
    expect(got.filter((c) => c === "docker compose up -d")).toHaveLength(1);
    expect(mergeCandidates([], "git ").length).toBe(0);
    expect(got.length).toBeLessThanOrEqual(5);
  });
});
