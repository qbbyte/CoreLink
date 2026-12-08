import { createApp } from "vue";
import App from "./App.vue";

import "../design-system/tokens.css";
import "../design-system/glass.css";
import "virtual:uno.css";
import "./styles/app.css";
import "./components/settings/settings.css";
import "./components/sftp/sftp.css";
import "./components/terminal/terminal.css";

createApp(App).mount("#app");
