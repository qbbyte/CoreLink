# coreLink

一体化 SSH 终端 + SFTP 文件管理桌面客户端。Tauri 2 + Rust(russh) + Vue 3 + xterm.js。

## 快速开始

```bash
npm install
npm run tauri:dev     # 开发（自动拉起 vite + tauri 窗口）
npm run tauri:build   # 打包
```

仅调前端、不起 Rust 时：`npm run dev` 后访问 http://localhost:1420（此时终端无法真正连接，属预期）。

## 目录结构

```
design-system/          设计令牌（tokens.css / glass.css / unocss 配置）
src/
  App.vue               主网格（48 / 260 / 1fr / 380，行 36 / 1fr / 200 / 24）
  store.ts              会话、SFTP、传输队列的前端状态
  components/
    TitleBar.vue        自绘标题栏 + 标签条 + 窗控
    ActivityBar.vue     左侧 48px 图标栏
    SessionSidebar.vue  会话树（28px 行高）
    TerminalPane.vue    xterm + SSH 数据泵 + 连接栏
    SftpPane.vue       SFTP 面板（26px 行高，固定列宽）
    TransferDrawer.vue 传输队列（44px 行，2px 进度条）
    StatusBar.vue      24px 状态栏
src-tauri/
  src/lib.rs            应用入口与命令注册
  src/ssh/mod.rs        russh 连接、认证、PTY 泵送
```

## 已实现（骨架范围）

- 三区 + 抽屉 + 状态栏的完整布局，严格贴边、1px 分割线、无外边距。
- 浅色液态玻璃：标题栏、图标栏、状态栏使用 `.glass-bar` / 玻璃底。
- SSH 连接 → 密码认证 → PTY → shell，输出经 **base64 + 流式 TextDecoder** 送到 xterm，跨包截断的多字节字符不乱码。
- 终端输入转发、窗口尺寸同步（`pty_resize`）、断开连接。
- **会话持久化**：会话存于 `%APPDATA%\coreLink\sessions.json`，支持新建 / 编辑 / 删除，重启保留。
- **密码托管（可选）**：默认不保存，每次连接输入；勾选「记住密码」后写入系统凭据库（Windows 凭据管理器 / macOS 钥匙串 / Linux Secret Service），由系统按当前登录用户加密，`sessions.json` 里只留一个 `savePassword` 布尔。删除会话会连带清理凭据，设置面板可一键全部清除。
- **主机密钥校验（known_hosts + TOFU）**：首次连接弹出指纹确认，确认后写入 `%APPDATA%\coreLink\known_hosts`（OpenSSH 兼容格式）；指纹变化直接阻断并给出已保存/本次提供两个指纹，需手动移除旧记录（`forget_host`）。
- **SFTP 通道（与终端同一连接）**：认证完成即在同一条 SSH 连接上开 `sftp` subsystem 通道，共用一次认证；目录浏览、进入/返回上级、新建文件夹、重命名、删除、上传（多选文件）、下载（选择本地目录）。
- **真实传输队列**：Rust 侧 64 KB 分块读写，进度事件 `sftp:progress` → 抽屉实时进度/速度，可单个取消或全部取消；完成后自动刷新目录。
- **上传防覆盖**：上传前先探测远端同名条目，命中则弹确认（全部覆盖 / 跳过同名 / 取消），不做静默截断。
- **多标签独立连接**：每个标签一份 xterm 实例与一条 SSH 会话，切换标签只改可见性不重连，关标签必然 `ssh_disconnect`，不再串线或泄漏。
- **连接保活**：30s keepalive，连续 3 次无回应才判定断线，挂机不再被空闲超时踢掉。
- **快捷键**：`Ctrl+T` 新建会话、`Ctrl+W` 关闭当前标签、`Ctrl+J` 折叠/展开传输抽屉。
- **终端外观**：深色（`#0f1419`/`#d6dde6`）与 Solarized Light 两套配色一键切换并记忆；字体、字号可调（设置面板）。
- **终端操作**：`Ctrl+Shift+C/V` 复制粘贴（有选区时 `Ctrl+C` 也复制）、右键菜单（复制/粘贴/全选/查找/清屏）、`Ctrl+F` 在回滚缓冲里查找。
- **渲染**：优先 WebGL（不可用时自动回退），Unicode 11 宽度表，中文与 emoji 列宽准确。
- **拖拽上传**：把本地文件拖到右侧 SFTP 面板，松手先弹确认（显示目标目录、文件大小与合计），点「上传」才真正写入；目标目录在松手那一刻定格，避免中途切目录传错地方。文件夹暂不支持（会提示先压缩）。
- **拖拽插入路径**：把文件拖到终端画布，松手把本地绝对路径以 POSIX 单引号转义后粘到当前命令后（不自动回车执行）；未连接时不响应。
- **右键远端文件**：SFTP 列表右键可「插入路径到终端」（远端绝对路径，同样单引号转义）、复制路径、下载、重命名、删除。
- **认证**：密码或私钥（支持带口令的加密私钥，RSA 自动协商 `server-sig-algs`）；连接超时 15 秒，不会无限等待。
- **登录后自动执行**：可配置一段命令，连接成功后自动执行一次，典型用途是彩色提示符与 `ls` 别名；只影响当前会话，不改服务器文件。

本版本**不含任何演示数据**：会话、文件列表、传输队列初始均为空，全部由真实操作产生。

## 尚未接入（对应 PRD）

- 私钥与 ssh-agent 认证、跳板机、端口转发、断点续传、目录递归上传下载、拖拽传输、命令广播。
