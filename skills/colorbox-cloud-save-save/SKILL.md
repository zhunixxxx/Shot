---
name: cloudSave-save
description: 将用户进度、草稿、选择或个人设置保存到指定云存档位；编号为 1–5，同编号完整覆盖。
---

# Usage

- JS Path: `window.ColorboxAI.cloudSave.save(params)`

# Constraints

- 新接入按 cloud-save/SKILL.md 完成实现、核心测试与平台预览验收；已有项目升级或排查故障再按 cloud-save/references/upgrade-check.md 检查。本地工作区先用 preview-session.mjs check 核验登录态：已有登录态则 open 实测，未登录时先征得用户确认再 login，或直接交付 appPreviewUrl 二维码供虎扑 App 扫码验收
- 严禁在 cloudSave 前置调用 auth.getUserInfo() 拦截；业务遇到 401 仅保留编辑并文字提示请先登录，禁止把登录链接或登录脚本写进业务代码
- 使用固定的 1–5 号存档位，读写编号一致；同编号完整覆盖，提交恢复必需的完整数据字符串
- 到达保存时机立即调用，使用当前确定的存档位和数据快照，无需外层延迟、防抖或节流；无需自行实现重试、备份或同步控制器，不要只依赖关闭页面时保存
- 离开当前进度前若需保存，等待成功后再清空状态或切换档位；失败时保留内容并提示用户
- 先判断 code，只有 200 表示成功；读取成功后按业务处理空内容，非空JSON才解析；不强行区分null和空字符串，读取失败不能当空内容
- 恢复页面先读取并校验业务数据再保存，不能把读取或解析失败当成无存档写回默认值；失败保留用户编辑
- 按白名单只存必要内容，不存整个 state、资源二进制、Base64 或敏感凭证；对象 JSON.stringify，最多 2MiB UTF-8 bytes
- 禁止使用 setInterval 无条件定时全量 JSON.stringify 保存，避免游玩中周期性卡顿；高频轻量进度与低频大块历史应分 slot 存储，日志/历史数组必须限制条数，单档尽量控制在 200KB 内
- 使用场景、调用示例与旧接口迁移见 cloud-save/SKILL.md；已有 getValue/setValue 无需强制迁移

# Parameters

| 参数名 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| slot | integer | 是 | 存档编号，只接受 1–5 的整数；固定用途，建议每个应用最多使用三个存档位 |
| value | string | 是 | 恢复必需的数据字符串；对象按需 JSON.stringify，最多 2MiB UTF-8 bytes |

# Returns

- Type: `Promise<Response>`

### Response Properties

| 属性名 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| code | number | 是 | 成功为 200，失败时为错误码 |
| message | string | 是 | 结果说明 |

# Examples

```javascript
window.ColorboxAI.cloudSave.save({ slot: 1, value: JSON.stringify({ levelId: 3 }) }).then(res => { if (res.code !== 200) throw new Error(res.message || "保存失败"); console.log("保存成功"); }).catch(error => console.warn(error.message));
```