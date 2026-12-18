---
name: openHupuApp
description: 在非虎扑 App（站外）环境下弹出引导弹窗，点击确认后直接唤起或下载虎扑 App 打开当前页面。在虎扑 App 内调用时 SDK 会静默忽略，不弹窗也不跳转。当业务代码主动使用了 window.ColorboxAI.openHupuApp()，SDK 的每分钟站外自动弹窗定时任务会被取消。
---

# Usage

- JS Path: `window.ColorboxAI.openHupuApp()`

# Constraints

- 必须使用 window.ColorboxAI.openHupuApp() 唤起站外引导弹窗，不要自行拼装站外中转链接或强制整页跳转
- 判断是否在虎扑 App 内/外统一调用同步方法 window.ColorboxAI.isInHupuApp()（返回 true 表示在虎扑 App 内，false 表示在虎扑 App 外），禁止自行手写 UA 正则（如 /hupu/i）判断
- 如果页面需要按环境控制「打开虎扑 App」按钮或引导条显隐，请使用 !window.ColorboxAI.isInHupuApp() 判断仅在站外渲染；如果在游戏结算等时机直接调用 window.ColorboxAI.openHupuApp()，若当前已在虎扑 App 内，SDK 会静默忽略该调用（不弹窗、不跳转、不报错）
- SDK 在站外移动端正式页默认每 1 分钟自动弹出一次引导弹窗；如果业务代码主动使用了 ColorboxAI.openHupuApp()，SDK 会取消每分钟自动弹窗，交由业务自行决定触发时机
- 若业务代码通过动态属性拼接方式调用（如 ColorboxAI['open' + 'HupuApp']()），请在页面初始化时额外调用 ColorboxAI.configure({ autoOpenHupuApp: false }) 以确保自动定时被取消
- SDK 会在弹窗曝光与点击「立即打开」时自动上报埋点（blk=BMC020, pos=T1, ext.pi=activity_<活动ID>, eid=-1, ext.label 为弹窗/按钮名称），业务侧无需重复上报
- 必须根据返回的 code 判断是否成功，若 code 不等于 200，必须使用返回的 message 对用户进行友好提示（如 Toast 或弹窗）。

# Parameters

| 参数名 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |

# Returns

- Type: `Promise<Response>`

### Response Properties

| 属性名 | 类型 | 是否必填 | 说明 |
| --- | --- | --- | --- |
| code | number | 是 | 状态码，200 表示执行完成 |
| message | string | 是 | 调用结果说明 |
| data | object | 否 | 执行结果详情 |
| data.inApp | boolean | 否 | 当前是否已在虎扑 App 内 |
| data.triggered | boolean | 否 | 是否实际触发了站外引导弹窗 |
| data.channel | string | 否 | 执行通道：shell 或 standalone |

# Examples

```javascript
// 1. 仅在虎扑 App 外渲染入口按钮，点击后唤起引导弹窗
const isOutsideHupu = !window.ColorboxAI.isInHupuApp();
if (isOutsideHupu) {
  openAppBtn.style.display = 'block';
  openAppBtn.addEventListener('click', () => {
    window.ColorboxAI.openHupuApp();
  });
}
```

```javascript
// 2. 在游戏结算等时机直接调用；若已在虎扑 App 内打开，SDK 会静默忽略（不弹窗、不跳转）
window.ColorboxAI.openHupuApp()
```