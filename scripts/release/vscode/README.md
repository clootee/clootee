# Clootee: Make Claude Code / Codex Easy To Use

**开源的 Claude Code + Codex 可视化工作台，在 VS Code 里点一下就能用。**
**Open-source visual workbench for Claude Code & Codex — one click inside VS Code.**

[官网 clootee.com](https://clootee.com) · [GitHub 开源仓库](https://github.com/clootee/clootee) · [问题反馈](https://github.com/clootee/clootee/issues) · [English](#english)

---

## 为什么用 Clootee

Claude Code 和 Codex 很强，但想发出第一条消息，通常要先装 Node、`npm install -g`、修 PATH、开终端、在终端里登录，还常常"发了没反应"。**Clootee 把这些全部变成界面上的一次点击。**

| 原本你要…… | 在 Clootee 里 |
|---|---|
| 安装 Node.js、修 PATH | 自动下载便携版到独立目录，不污染系统 |
| `npm install -g @anthropic-ai/claude-code` / Codex | 一键安装，实时进度条 |
| 安装 Git | 一键安装（Windows 无需管理员） |
| 在终端运行 `claude` 并登录 | **在界面里完成授权**，粘贴验证码即可 |
| 猜"为什么没反应" | **网络检测**直接告诉你问题和解决办法 |
| 自己找能用的模型 | 只列出**当前网络可达**的供应商 |

## 集成了什么

- **Claude Code 与 Codex 双引擎**：同一套界面并列使用，每个会话可选默认引擎
- **国内模型一键切换**：网络不通时可改用 MiniMax / Kimi / 小米 MiMo，不必折腾代理
- **便携运行时**：内置工作台与本地后端，Node、Git、引擎按需安装
- **定时唤醒（MCP）**：Claude / Codex 可自行预约稍后继续的任务，到点自动投递到会话
- **内置更新**：新版本在界面中提示

## 核心功能

- **多会话任务队列**：每个会话排队下任务，按序执行，随时暂停或插话
- **全程透明**：思考过程、每次工具调用的完整输入输出、耗时、token 用量都看得见
- **文件管理器**：在每个工作区里浏览、编辑、搜索、收藏文件
- **失败永不静默**：引擎崩溃、零输出、长时间无响应，都会给出原因和处理办法
- **整个工作台就在侧边栏**：点左侧 CLT 图标，工作台以手机版布局直接嵌在侧边栏里，边写代码边对话；需要时一键展开大窗口或在浏览器中打开
- **默认就是当前项目**：自动把 VS Code 打开的项目目录登记为工作目录并选中，多根工作区全部登记；也可在工作台里随时添加更多目录
- **中英双语**：侧边栏可直接切换 中文 / English，默认跟随 VS Code 显示语言

## 快速开始

1. 安装本扩展（插件市场，或 扩展视图 → ⋯ → Install from VSIX…）
2. 点击左侧 **CLT** 图标，或在命令面板运行 **Clootee: 打开工作台**
3. 选择 Claude Code 或 Codex，按提示一键安装并完成授权，开始对话

## 安全与隐私

- 全部在你的电脑本地运行，服务只监听 `127.0.0.1`（端口 18970 / 18972）
- API Key 与会话只保存在本地，Clootee 不会上传
- 项目、会话配置和已安装的引擎跨扩展版本保留
- 需要 VS Code 1.96+ 桌面版（Windows / macOS / Linux）；引擎使用你自己的 Anthropic / OpenAI 账号或 API Key

## 开源

Clootee **免费开源**，采用 [Apache License 2.0](https://github.com/clootee/clootee/blob/main/LICENSE)。源码在 [github.com/clootee/clootee](https://github.com/clootee/clootee)，欢迎 Star、提 Issue 和贡献代码。

Clootee 是独立社区项目，与 Anthropic、OpenAI 无隶属关系；Claude、Codex 为其各自所有者的商标。

---

## English

Claude Code and Codex are powerful, but getting started usually means installing Node, `npm install -g`, fixing PATH, living in a terminal and signing in there. **Clootee turns all of that into one click inside VS Code.**

**What's integrated**
- **Claude Code and Codex** side by side in one interface, with a per-session default engine
- **One-click fallback to China-based models** (MiniMax / Kimi / Xiaomi MiMo) when your network can't reach the defaults
- **Portable runtime** — workbench and local backend ship inside the extension; Node, Git and engines install on demand with a progress bar
- **In-UI sign-in** and a **network check** that tells you what's wrong before "it just doesn't respond"
- **Scheduled wakeups over MCP** — agents can schedule follow-up work that is delivered back to the session
- **Built-in update notices**

**Features**
- **Multi-session task queues** — queue, pause and interject anytime
- **Full transparency** — reasoning, every tool call with inputs/outputs, timings, token counts
- **File manager** — browse, edit, search and bookmark in each workspace
- **Failures are never silent** — every crash, empty output or stall comes with a reason and a fix
- **Activity bar entry** — click the CLT icon, or open in a separate browser tab
- **The whole workbench lives in the sidebar** — click the CLT icon and the mobile-style workbench runs right next to your code; expand to a full tab or browser any time
- **Your open project by default** — the folder(s) open in VS Code are registered and selected automatically; add more directories inside the workbench whenever you like
- **Bilingual sidebar** — switch between English and 中文 right in the sidebar; defaults to your VS Code language

**Get started:** click the **CLT** icon in the activity bar (or run *Clootee: 打开工作台*), pick an engine, install and sign in.

**Privacy:** runs locally on `127.0.0.1` (ports 18970/18972); keys and sessions never leave your machine. Requires VS Code 1.96+ desktop.

**Open source:** free under [Apache 2.0](https://github.com/clootee/clootee/blob/main/LICENSE) — [github.com/clootee/clootee](https://github.com/clootee/clootee). Not affiliated with Anthropic or OpenAI.
