import { defineConfig, mergeConfig } from "vitest/config";

import viteConfig from "./vite.config";

/**
 * 单测只覆盖纯逻辑，不需要 DOM，跑在 node 下最快。
 * 复用 vite.config 是为了拿到 Vue 插件与 UnoCSS 的解析规则 —— 以后如果
 * 需要测组件，直接加 `environment: "jsdom"` 就能接上，不用再复制一份配置。
 */
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ["src/**/*.test.ts"],
      environment: "node",
    },
  })
);
