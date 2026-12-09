# CoreTerm

[![CI](https://github.com/qbbyte/CoreLink/actions/workflows/ci.yml/badge.svg)](https://github.com/qbbyte/CoreLink/actions/workflows/ci.yml)

一体化 SSH 终端 + SFTP 文件管理桌面客户端。Tauri 2 + Rust(russh) + Vue 3 + xterm.js。

## 界面

四列布局：会话树 / 多标签终端 / SFTP 文件面板 / 底部抽屉。侧栏、文件栏、抽屉这三条边界都能拖，尺寸会记住。

![主界面](docs/screenshots/01-main.png)

抽屉里还有两页——资源监控直接读远端 `/proc`，传输队列按任务聚合（传整个目录也只占一条，名字旁边显示文件计数）：

![资源监控](docs/screenshots/02-sys.png)

![传输队列](docs/screenshots/03-transfer.png)

窗口宽度降到 1100px 以下时，文件面板不再挤第四列，改成从右侧滑出的浮层，终端拿回整块宽度：

![窄窗浮层](docs/screenshots/04-narrow.png)

## 快速开始

```bash
npm install
npm run tauri:dev     # 开发（自动拉起 vite + tauri 窗口）
npm run tauri:build   # 打包
```

仅调前端、不起 Rust 时：`npm run dev` 后访问 http://localhost:1420（此时终端无法真正连接，属预期）。

## 目录结构

前端分四层，依赖方向单一：`components` → `stores` / `api` → `types`，没有反向 import。

```
design-system/          设计令牌（tokens.css / glass.css）
src/
  main.ts               挂载入口，按顺序引入设计令牌与全局样式
  App.vue               主网格（48 / 260 / 1fr / 380，行 36 / 1fr / 200 / 24）
  types/index.ts        前后端共享类型（SessionMeta / RemoteEntry / TransferTask / ForwardRule…）
  api/                  28 个 Tauri 命令的薄封装，命令名与参数名只出现在这里
    ssh.ts sftp.ts forward.ts sysmon.ts ports.ts session.ts credential.ts local.ts
  stores/               状态与行为，全部单向依赖 state.ts
    state.ts            唯一的 reactive 单例
    persist.ts          localStorage 读写（主题 / 字体 / 脚本）
    ui.ts               主题、字体、登录脚本
    session.ts          会话列表与标签，连接状态按标签镜像到 store.conn
    sftp.ts             远端目录浏览与上传下载发起
    forward.ts          端口转发规则（-L / -D）的镜像与操作
    sysmon.ts           资源采样轮询，仅在资源页可见时运行
    ports.ts            端口占用扫描，进面板拉一次、之后 10 秒一轮
    transfer.ts         sftp:progress 事件与传输队列
    credential.ts       系统凭据库
    format.ts           大小 / 速度 / 时间格式化
  store.ts              兼容层，仅 `export * from "./stores"`
  utils/error.ts        统一错误文案（AppError → 可读消息）
  utils/bytes.ts        base64 → 字节、按编码标签建 TextDecoder
  utils/transfer.ts     传输进度与状态标签（抽成纯函数，便于脱离组件单测）
  utils/virtual.ts      虚拟滚动的可视区间计算（空表、滚到底、不足一屏都有用例）
  composables/
    useResizer.ts       分隔条拖拽：pointer + rAF 节流，尺寸写 CSS 变量并记到 localStorage
    useVirtualList.ts   定高行虚拟滚动：只渲染可视区，滚动时只改 transform
  styles/app.css        全局布局、原子类、状态圆点
  components/
    TitleBar.vue        自绘标题栏 + 标签条 + 窗控
    ActivityBar.vue     左侧 48px 图标栏
    SessionSidebar.vue  会话树
    TerminalPane.vue    多标签容器：每标签一份 TerminalView，切标签只改可见性
    TerminalView.vue    单个标签的终端外壳，只做装配与会话→表单回填
    SftpPane.vue        SFTP 面板外壳，只做装配
    TransferDrawer.vue  传输队列（由 DrawerShell 托管，隐藏自己的标题）
    DrawerShell.vue     底部抽屉外壳：传输队列 / 资源监控 / 端口占用三个页签
    StatusBar.vue       状态栏（含 CPU / 内存缩略指标）
    NewSessionDialog.vue 新建 / 编辑会话
    SettingsDialog.vue  设置外壳（左栏导航 + 切页）
    settings/           设置三页（外观 / 登录 / 数据）与共用样式
    sftp/               SFTP 子组件与三个 composable（路径条、文件操作、拖拽）、文本预览、端口转发面板
    sys/                资源卡片、SVG 圆环、监控页
    ports/              端口占用列表
    terminal/           终端子组件与五个 composable（xterm 实例、连接、菜单、搜索、拖拽）
src-tauri/
  src/main.rs           二进制入口，调用 lib::run
  src/lib.rs            应用装配与命令注册
  src/config.rs         超时、分块大小、PTY 默认值等常量
  src/error.rs          AppError（thiserror 派生）+ 手写序列化契约
  src/events.rs         EventSink 端口与事件负载
  src/adapters/         EventSink 的 Tauri 实现，唯一接触 AppHandle 的地方
  src/commands/         28 个命令的薄壳，按领域拆成十个文件
  src/domain/           ssh（含 forward / proxy / sftp）/ sysmon / ports / sessions / creds / localfs，纯逻辑、可单测
```

Rust 侧分层的关键约束：`domain/` 里不允许出现 `tauri::`，事件通过 `EventSink` 端口回调，
由 `adapters/tauri_sink.rs` 注入。这样领域逻辑能脱离 Tauri 单测（`cargo test --lib`）。

## 已实现

- 三区 + 抽屉 + 状态栏的完整布局，严格贴边、1px 分割线、无外边距；抽屉里三页共存（传输队列 / 资源监控 / 端口占用），共用同一个 `Ctrl+J` 与行高。会话侧栏、文件面板、抽屉这三条边界都能拖：平时是 7px 的隐形热区，悬停才透出一条强调色细线，拖完把尺寸记进 localStorage，双击回到默认。默认尺寸按视口比例算（`clamp(180px,18vw,260px)` 这类），所以没拖过的时候窗口缩放仍然自适应。
- **窄窗降级**：窗口宽度 ≤1100px 时文件面板脱离第四列，改成从右侧滑出的覆盖层（入口在活动栏的「文件面板」图标，点遮罩或按 Esc 收起），终端拿回整块宽度。之前四列硬撑，1024px 下终端只剩 526px，80 列字符要 640px，命令直接折行。
- **标签溢出**：标签多到放不下时标题栏可以横向滚动（滚轮直接滚，滚动条隐藏），切到哪个标签就自动把它滚进可视区；「+」固定在滚动区外面，不会跟着滚走。
- 浅色液态玻璃：标题栏、图标栏、状态栏使用 `.glass-bar` / 玻璃底。
- SSH 连接 → 密码认证 → PTY → shell，输出经 **base64 + 流式 TextDecoder** 送到 xterm，跨包截断的多字节字符不乱码。
- 终端输入转发、窗口尺寸同步（`pty_resize`）、断开连接。
- **会话持久化**：会话存于 `%APPDATA%\CoreTerm\sessions.json`，支持新建 / 编辑 / 删除，重启保留。
- **密码托管（可选）**：默认不保存，每次连接输入；勾选「记住密码」后写入系统凭据库（Windows 凭据管理器 / macOS 钥匙串 / Linux Secret Service），由系统按当前登录用户加密，`sessions.json` 里只留一个 `savePassword` 布尔。删除会话会连带清理凭据，设置面板可一键全部清除。
- **主机密钥校验（known_hosts + TOFU）**：首次连接弹出指纹确认，确认后写入 `%APPDATA%\CoreTerm\known_hosts`（OpenSSH 兼容格式）；指纹变化直接阻断并给出已保存/本次提供两个指纹，需手动移除旧记录（`forget_host`）。
- **SFTP 通道（与终端同一连接）**：认证完成即在同一条 SSH 连接上开 `sftp` subsystem 通道，共用一次认证；目录浏览、进入/返回上级、新建文件夹、重命名、删除、上传（多选文件或整个文件夹）、下载（选本地目录，文件与文件夹都行）。
- **真实传输队列**：Rust 侧 64 KB 分块读写，进度事件 `sftp:progress` → 抽屉实时进度/速度，可单个取消或全部取消；完成后自动刷新目录。整个文件夹按一棵树传，只占一条任务（名字旁边显示 `48/126` 文件计数），不会刷出几百行进度条。
- **目录递归传输**：上传/下载都支持整个文件夹，先建好目录骨架（空目录也保留）再逐文件传，远端用 `try_exists` 跳过已存在目录，重传不会因为根目录还在就失败。符号链接不跟随（避免环，也避免把链接目标当普通文件多复制一份）；单次超过 20000 个文件直接中止并提示打包，误拖 `node_modules` 不会卡半小时。
- **上传防覆盖**：上传前先探测远端同名条目，命中则弹确认（全部覆盖 / 跳过同名 / 取消），不做静默截断。
- **多标签独立连接**：每个标签一份 xterm 实例与一条 SSH 会话，切换标签只改可见性不重连，关标签必然 `ssh_disconnect`，不再串线或泄漏。
- **连接保活**：30s keepalive，连续 3 次无回应才判定断线，挂机不再被空闲超时踢掉。
- **快捷键**：`Ctrl+T` 新建会话、`Ctrl+W` 关闭当前标签、`Ctrl+J` 折叠/展开底部抽屉。
- **终端外观**：深色（`#0f1419`/`#d6dde6`）与 Solarized Light 两套配色一键切换并记忆；字体、字号可调（设置面板）。
- **终端操作**：`Ctrl+Shift+C/V` 复制粘贴（有选区时 `Ctrl+C` 也复制）、右键菜单（复制/粘贴/全选/查找/清屏）、`Ctrl+F` 在回滚缓冲里查找。
- **终端里的链接**：输出里的 URL 带下划线，单击直接用系统默认浏览器打开（`tauri-plugin-opener`，权限只放行 `http` / `https`）。此前用 addon 默认的 `window.open`，在 Tauri webview 里点了没反应。
- **渲染**：优先 WebGL（不可用时自动回退），Unicode 11 宽度表，中文与 emoji 列宽准确。
- **拖拽上传**：把本地文件或文件夹拖到右侧 SFTP 面板，松手先弹确认（显示目标目录、项数、文件合计大小），点「上传」才真正写入；目标目录在松手那一刻定格，避免中途切目录传错地方。文件夹会连同子目录一起上传。
- **拖拽插入路径**：把文件拖到终端画布，松手把本地绝对路径以 POSIX 单引号转义后粘到当前命令后（不自动回车执行）；未连接时不响应。
- **右键远端文件**：SFTP 列表右键可「查看内容」（只读预览）、「插入路径到终端」（远端绝对路径，同样单引号转义）、复制路径、下载、重命名、删除。
- **远端文本预览**：双击文件（或右键「查看内容」）直接看内容，只读、不落盘。内容按 256 KB 分块增量加载，滚到底部自动取下一块，直到文件末尾，多大的文件都能完整读完；累计超过 2 MB 后改为手动点「继续加载」，避免单个 `<pre>` 塞太多文本把界面拖卡。首块头部含 NUL 或控制字符占比过高判定为二进制，只提示不渲染；`Esc` 或点遮罩关闭，可复制已加载内容或下载到本地。
- **编码自适应**：预览取的是原始字节（base64 过桥），编码由后端探测 —— BOM 优先，纯合法 UTF-8 直接判 UTF-8，否则交给字符统计模型在 GBK / Big5 / Shift_JIS 等之间裁决；前端按该标签用 `TextDecoder` 流式解码，跨块截断的双字节/三字节字符由解码器自己缓冲，GBK 日志、Windows 下生成的中文脚本都不再是乱码，弹层上会显示实际使用的编码。
- **认证**：密码或私钥（支持带口令的加密私钥，RSA 自动协商 `server-sig-algs`）；连接超时 15 秒，不会无限等待。
- **登录后自动执行**：可配置一段命令，连接成功后自动执行一次，典型用途是彩色提示符与 `ls` 别名；只影响当前会话，不改服务器文件。
- **SFTP 路径直达**：面包屑右侧按钮切换成输入框，回车直接跳到任意绝对路径，支持相对路径与 `.` / `..` 折叠；非法路径只报错，不清空当前列表。
- **首连尺寸准确**：连接前按终端容器算出真实行列随首包 PTY 申请一起下发，打开 `vim` / `htop` 不再先按 32 行画一次再跳。
- **断线自动重连**：非主动断开时每 3 秒重试、最多 3 次，终端内逐次提示进度，连上即清零；重连前若无密码会从凭据库补取；主机密钥未知或变更属于安全事件，立即停止重连交由用户处理。
- **端口转发（`-L` / `-D`）**：SFTP 工具栏的箭头按钮打开转发面板。本地转发把 `127.0.0.1:8080` 映射到远端视角的 `db:3306`，动态转发在本地开一个 SOCKS5 端口，浏览器/数据库客户端配上去就能访问远端内网。默认只绑 `127.0.0.1`，绑 `0.0.0.0` 会提示暴露风险；规则跑在 Rust 侧，断开连接时自动停掉、端口立即释放，重复开同一端口会明确报「已被占用」。
- **经由代理 / 跳板机**：会话编辑里可指定连接途径 —— ① SOCKS5 前置代理（无认证）；② 跳板机（先登一台，再从它 `direct-tcpip` 到目标）。三者共用同一套握手、认证与 TOFU 校验，目标机指纹仍按它自己的 `known_hosts` 记录校验；跳板机密码不写进 `sessions.json`，勾「记住」后同一套系统凭据库存取。
- **远端资源监控**：底部抽屉的「资源监控」页显示负载 / CPU / 内存 / 磁盘四张卡片，右侧 SVG 圆环按 80% / 92% 分档变色（绿 → 黄 → 红），下方一行给出前三个吃 CPU 的进程、实时收发速率与开机时长。数据全部来自远端 `/proc`，一条 `exec` 复合命令读完，不需要在服务器装 agent；只在面板打开时每 2 秒采一次，关掉即停。CPU 与网卡是累计量，靠相邻两次做差算占比，首次采样用开机平均值、速率为 0。仅支持 Linux，非 Linux 明确显示"不支持"而不填零值；容器内的 `/proc/meminfo` 是宿主机视图，暂不校正。
- **端口占用**：抽屉的「端口占用」页列出远端正在监听的端口，按端口号排序，可按 TCP / UDP 过滤，支持手动刷新（默认 10 秒一轮）。优先用 `ss -tulnp`，没有 `ss` 退回 `netstat -tulnp`，两者都没有时明确提示，不返回空列表冒充"没有端口"。IPv4 与 IPv6 的同一条监听合并成一行，通配地址统一显示 `*`。进程名需要 root 才能看全，普通用户下工具条会提示「进程名需 root」，而不是把 `—` 当成没有进程。

本版本**不含任何演示数据**：会话、文件列表、传输队列初始均为空，全部由真实操作产生。

## 质量校验

每次推送到 `main` 或提 PR 都会跑 GitHub Actions（`.github/workflows/ci.yml`），两个作业并行：

| 作业 | 平台 | 内容 |
| --- | --- | --- |
| 前端 | Ubuntu | `npm ci` → `vue-tsc --noEmit` → `vitest run` → `vite build` |
| Rust | Windows | 先构建前端（`generate_context!` 编译期要求 `dist` 存在）→ `cargo clippy --all-targets -- -D warnings` → `cargo test --lib` |

clippy 在 `Cargo.toml` 的 `[lints]` 里开了 pedantic 全档，CI 再加 `-D warnings`，所以警告直接算失败。
Rust 侧 21 项单测覆盖分段解析、目录遍历、编码探测、SOCKS5 握手、凭据读写等纯逻辑 —— 领域层不出现 `tauri::`，因此能脱离窗口运行。
前端 20 项单测跑在 node 下（`vitest.config.ts` 复用 `vite.config`），覆盖大小/速度/时间格式化、错误文案兜底、base64 解码与非法编码回退、传输进度的边界（0 字节、传完但对不齐、超量）。有业务价值的计算都尽量留在 `utils/` 里，组件只做装配。

## 尚未接入（对应 PRD）

- ssh-agent 认证、远程转发 `-R`、端口转发的规则持久化与开机自启、断点续传、拖拽移动（面板内换个目录）、命令广播。
