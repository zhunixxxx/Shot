---
name: hupu-login
description: 本地虎扑玩家登录态与预览健康探活工具（零依赖 Node 22+ 单文件脚本）：检查本机玩家 Cookie、征得确认后拉起独立 Chrome 登录、或带登录态打开预览页并自动探测 SDK 与只读 cloudSave.load。
---

# 虎扑测试会话与预览探活

仅供 AI 本地验收使用的内部工具（不加入编辑器 `skills.json`，不暴露 Cookie 给页面代码或用户）。以本 `SKILL.md` 所在目录作为 `<tool-dir>`：

| 命令 | 用途 | 退出码 / 返回 |
| --- | --- | --- |
| `node "<tool-dir>/scripts/preview-session.mjs" check` | 只读检查 `~/.hupu-login/cookies.json` 并向虎扑接口核验（绝不弹窗） | `0` 有效复用；`2` 未登录（`needsLogin: true`）；`1` 网络/环境异常 |
| `node "<tool-dir>/scripts/preview-session.mjs" open --url "<previewUrl>"` | 在独立浏览器窗口**新开标签页**注入登录态（兼容本地 `http://` SameSite）并探活 SDK/只读 `cloudSave.load`，返回 `targetId`、`wsUrl`、`debugPort` 与 `probe` | `0` 成功；`2` 需登录；`1` 失败 |
| `node "<tool-dir>/scripts/preview-session.mjs" login [--force] [--open-url "<previewUrl>"] [--timeout 300]` | **须先征得用户明确确认后调用**：拉起独立 Chrome 登录虎扑并保存凭证（可顺带打开预览并探活） | `0` 成功；`1` 失败或超时 |
| `node "<tool-dir>/scripts/preview-session.mjs" clear` | 清除本地凭证和独立 `chrome-profile` | `0` |

## 约束

- **永远先 `check`**：`needsLogin: true`（退出码 `2`）且未获用户明确同意前**禁止**调 `login` 弹窗。
- **直接使用返回的 CDP 目标**：`open` 会新开独立标签页并返回 `wsUrl` / `targetId` / `debugPort`，需要页面交互时直接连该 CDP 会话，不要再用桌面 GUI 工具（如 `cua`）操作用户日常 Chrome 窗口。
- 凭证默认存于 `~/.hupu-login/cookies.json`（`0600`，可用 `HUPU_LOGIN_DIR` 覆盖；支持 `HUPU_CHROME_BIN` 指定浏览器）。脚本从不输出原始 Cookie，也绝不读取用户密码或表单输入。
