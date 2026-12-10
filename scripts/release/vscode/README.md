# Clootee: Make Claude Code / Codex Easy To Use

**An open-source visual workbench for Claude Code and Codex, right inside VS Code.**

Claude Code and Codex are powerful, but getting to your first message usually means installing Node, running `npm install -g`, fixing your PATH, living in a terminal, and signing in through it. Clootee removes all of that: open the command palette, run **Clootee: Open Workbench**, and a friendly UI installs whatever is missing — with a progress bar, not a blank screen.

[Website](https://clootee.com) · [Source code (GitHub)](https://github.com/clootee/clootee) · [Report an issue](https://github.com/clootee/clootee/issues) · [中文说明](#中文说明)

---

## Why Clootee

- **Zero setup** — no Node, no npm, no terminal. The backend ships inside the extension; engines are installed from the UI on first use.
- **Both engines, one interface** — Claude Code and Codex side by side. Pick a default engine per session.
- **Sign-in made obvious** — guided authorization, plus a connectivity check *before* you hit "it just doesn't respond".
- **Multi-session task queues** — queue tasks per session, run them in order, pause or interject anytime.
- **Full transparency** — reasoning, every tool call with inputs and outputs, timings and token counts.
- **Built-in file manager** — browse, edit, search and bookmark inside each workspace.
- **Failures are never silent** — a crashed engine, empty output or long silence always surfaces with a reason and a fix.

## Getting started

1. Install the extension (Marketplace, or **Extensions → ⋯ → Install from VSIX…**).
2. Open the command palette (`Ctrl/Cmd+Shift+P`) and run **Clootee: 打开工作台** (Open Workbench).
3. Choose Claude Code or Codex, let Clootee install it, and finish sign-in in the workbench.

Prefer a full browser tab? Run **Clootee: 在浏览器中打开** (Open in Browser).

## Requirements & notes

- VS Code **1.96+**, desktop (Windows, macOS, Linux). Runs as a local UI extension; not supported in untrusted workspaces.
- On first launch the runtime unpacks into VS Code's user storage. The local service uses ports **18970** and **18972**, bound to `127.0.0.1` only.
- Projects, session settings and installed engines persist across extension updates.
- Closing the **Clootee 服务** terminal stops the service.
- You need your own Anthropic / OpenAI account or API key for the engines.

## Privacy & security

Everything runs on your machine. API keys and sessions stay in local storage and are never uploaded by Clootee. Keep the service on `127.0.0.1` and never expose it to the internet.

## Open source

Clootee is **free and open source** under the [Apache License 2.0](https://github.com/clootee/clootee/blob/main/LICENSE). Contributions, issues and stars are welcome at [github.com/clootee/clootee](https://github.com/clootee/clootee).

Clootee is an independent community project and is not affiliated with or endorsed by Anthropic or OpenAI. "Claude" and "Codex" are trademarks of their respective owners.

---

## 中文说明

**Clootee：让 Claude Code / Codex 变得好用 —— 开源的可视化工作台，直接在 VS Code 里用。**

不用装 Node、不用 npm、不用敲终端。打开命令面板运行 **Clootee: 打开工作台**，界面会带进度条自动安装缺少的引擎，并引导完成授权。

- 零配置：后端随插件提供，引擎在首次使用时从界面安装
- Claude Code 与 Codex 双引擎，同一界面切换
- 多会话任务队列，可排队、暂停、插话
- 推理过程、每次工具调用、耗时和 token 全部可见
- 内置文件管理；出错不会静默，总会给出原因和解决办法

服务只监听本机 `127.0.0.1`（端口 18970 / 18972），密钥和会话只保存在本地。

本项目基于 [Apache 2.0](https://github.com/clootee/clootee/blob/main/LICENSE) **开源免费**，源码见 [GitHub](https://github.com/clootee/clootee)，欢迎提 Issue 和贡献。
