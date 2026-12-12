import { createApp } from "vue";
import App from "./App.vue";

import "../design-system/tokens.css";
import "../design-system/glass.css";
import "virtual:uno.css";
import "./styles/app.css";
import "./styles/modal.css";
import "./components/settings/settings.css";
import "./components/sftp/sftp.css";
import "./components/terminal/terminal.css";

import { applyUiTheme, store } from "./store";

// 主题在挂载前写进 <html>，避免首帧先画浅色再跳成深色
applyUiTheme(store.ui.uiTheme);

createApp(App).mount("#app");

/**
 * 开发期句柄：截图和布局调试时可以直接往 store 里塞数据，看真实渲染效果。
 * 生产构建里 `import.meta.env.DEV` 恒为 false，这一块会被整段摇掉。
 */
if (import.meta.env.DEV) {
  (window as unknown as { __coreterm?: unknown }).__coreterm = { store };
}
