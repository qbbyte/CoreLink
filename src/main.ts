import { createApp } from "vue";
import App from "./App.vue";

import "../design-system/tokens.css";
import "../design-system/glass.css";
import "virtual:uno.css";
import "./styles/app.css";
import "./components/settings/settings.css";
import "./components/sftp/sftp.css";
import "./components/terminal/terminal.css";

import { store } from "./store";

createApp(App).mount("#app");

/**
 * 开发期句柄：截图和布局调试时可以直接往 store 里塞数据，看真实渲染效果。
 * 生产构建里 `import.meta.env.DEV` 恒为 false，这一块会被整段摇掉。
 * 旧名 `__corelink` 保留一份别名，改名前的诊断脚本不用改就能跑。
 */
if (import.meta.env.DEV) {
  const handle = { store };
  Object.assign(window, { __coreterm: handle, __corelink: handle });
}
