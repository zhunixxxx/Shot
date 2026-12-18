---
name: cloudSave-load
description: 从指定云存档位恢复用户进度、草稿、选择或个人设置；编号为 1–5，成功时返回字符串，无存档时返回 null。
---

# Usage

- JS Path: `window.ColorboxAI.cloudSave.load(params)`

# Constraints

- 新接入按 cloud-save/SKILL.md 完成实现、核心测试与平台预览验收；已有项目升级或排查故障再按 cloud-save/references/upgrade-check.md 检查。本地工作区先用 preview-session.mjs check 核验登录态，已有登录态则 open 实测，未登录时先征得用户确认再 login，或直接交付 appPreviewUrl 二维码供虎扑 App 扫码验收
- 严禁在 cloudSave 前置调用 auth.getUserInfo() 拦截；业务遇到 401 仅保留编辑并文字提示请先登录，禁止把登录链接或登录脚本写进业务代码
- 使用固定的 1–5 号存档位，读写编号一致；同编号完整覆盖，提交恢复必需的完整数据字符串
- 按实际业务需要读取和保存，无需自行实现节流、重试、备份或同步控制器；不要只依赖关闭页面时保存
- 先判断 code，只有 200 表示成功；读取成功后按业务处理空内容，非空JSON才解析；不强行区分null和空字符串，读取失败不能当空内容
- 恢复页面先读取并校验业务数据再保存，不能把读取或解析失败当成无存档写回默认值；失败保留用户编辑
- 按白名单只存必要内容，不存整个 state、资源二进制、Base64 或敏感凭证；对象 JSON.stringify，最多 2MiB UTF-8 bytes
- 使用场景、调用示例与旧接口迁移见 cloud-save/SKILL.md；已有 getValue/setValue 无需强制迁移

# Parameters

| 参数名 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| slot | integer | 是 | 存档编号，与保存时保持一致，只接受 1–5 的整数 |

# Returns

- Type: `Promise<Response>`

### Response Properties

| 属性名 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| code | number | 是 | SDK 状态码，成功为 200；参数或网络失败时为错误码 |
| message | string | 是 | 结果说明 |
| data | string / null | 是 | 存档字符串；没有记录时为 null |

# Examples

```javascript
window.ColorboxAI.cloudSave.load({ slot: 1 }).then(res => { if (res.code !== 200) throw new Error(res.message || "读取失败"); if (res.data === null) console.log("暂无存档"); else console.log(res.data); }).catch(error => console.warn(error.message));
```