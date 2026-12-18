# 诊断查询

在原项目根目录用 `npx @hupu-tech/shaper-legacy@latest auth status` 核对应用 ID 和诊断只读权限。授权失效时，用同一命令前缀运行 `auth login`，按提示恢复原应用授权后再查 `auth status`。

用同一命令前缀运行 `skills check` 检查健康技能与诊断组件。缺失或不兼容时运行 `skills update`，重新加载技能并复查。将查询参数保存为 JSON 文件，在项目根目录执行：

```sh
npx @hupu-tech/shaper-legacy@latest diagnostics search search.json
npx @hupu-tech/shaper-legacy@latest diagnostics timeline timeline.json
npx @hupu-tech/shaper-legacy@latest diagnostics record record.json
npx @hupu-tech/shaper-legacy@latest diagnostics profile profile.json
npx @hupu-tech/shaper-legacy@latest diagnostics versions versions.json
npx @hupu-tech/shaper-legacy@latest diagnostics version version.json
```

CLI 读取当前项目的服务地址、绑定和授权。可加 `--workspace <项目绝对路径>`。

## 选择第一条查询

| 要找什么 | dataset | query |
| --- | --- | --- |
| 浏览器长动画帧 | `spans` | `span.op:ui.long_animation_frame AND span.duration:>250ms` |
| 主线程长任务 | `spans` | `span.op:ui.long_task AND span.duration:>250ms` |
| HTTP 失败状态 | `spans` | `span.op:http.client AND http.response.status_code:>=400` |
| 晚更新的画面 | `events` | `event.type:frame_interval AND event.value:>250` |
| 确认白屏 | `events` | `event.type:blank_screen AND event.state:confirmed` |
| 首屏或交互观测 | `events` | `event.type:measurement AND event.name:[FCP,LCP,INP]` |
| 运行错误 | `events` | `event.type:js_error` |

任务已给查询示例时优先用它。有明确起止时间时，用带时区的 `start` 和 `end` 替换示例中的 `statsPeriod`。只有日期时先确认问题时段。后续时间线和采样也使用覆盖该现场的时间范围。

```json
{"dataset":"spans","query":"span.op:ui.long_animation_frame AND span.duration:>250ms","statsPeriod":"24h","sort":"-span.duration","per_page":10}
```

- `query` 支持 `字段:值`、`字段:[值1,值2]`、数字比较、`AND`、`OR`、括号、`!字段:值` 和 `has:字段`。相邻条件默认 AND。含空格的字符串用双引号。
- 已知现场版本时加 `release:<发布ID>`。需要区分同一版本的不同构建时，再加 `build:<构建ID>`。
- `span.duration` 用毫秒，可在比较值后写 `ms`、`s`、`m` 或 `h`。数字观测 `event.value` 的单位见 `event.unit`。处理 FCP、LCP、INP 和 rAF 时用毫秒数。
- `field` 省略时返回默认字段，包括 `id`、`timestamp`、`visit.id` 和 `profile.id`。可指定 1–20 列。排序列必须在返回字段中，`-` 表示降序。收到 `UNKNOWN_FIELD` 时按返回建议调整。
- `field` 可以选 `count()`、`count_unique(visit.id)`、`p95(span.duration)` 等聚合，普通字段就是分组键。统计只覆盖采集记录。看板指标使用看板的统计口径。

## 查这次访问

把搜索结果的 `visit.id` 作为 `visitId` 传给时间线。时间线按发生时间排序，可以筛同一个 `document.id`，以及所需的 `event.type` 或 `span.op`。

```json
{"visitId":"从搜索结果复制 visit.id","query":"event.type:[frame_interval,visibility_change] OR span.op:[ui.long_task,ui.long_animation_frame]","statsPeriod":"24h","per_page":30}
```

页面相对时间 `start_offset` 和 `end_offset` 只在同一文档内比较。看 `meta.coverage`、页面可见性和数据缺口，再判断记录能否解释同一次异常。

打开详情时，将响应的 `links[id]` 原样保存到 `record.json`，运行 `npx @hupu-tech/shaper-legacy@latest diagnostics record record.json`。

### 读取长帧脚本归因

打开长帧记录后，从 `detail.data.scripts` 读取脚本路径 `source_url`、入口函数 `function_name`、字符偏移 `source_char_position` 和脚本耗时 `duration_ms`。用 `detail.data.blocking_duration_ms` 核对主线程阻塞。[从长帧定位代码](#从长帧定位代码)时使用同一条记录的发布与构建信息。脚本列表缺失时，记录已有的时间和入口线索，标明缺少脚本归因。

长帧明细是保留下来的代表帧。`count()` 可统计查到的明细条数，访问中卡顿的总次数和影响率沿用看板或已有汇总。没有明细时保留采集缺口。

### 读取历史调用采样

现场记录带有 `profile.id` 时可打开历史采样。输入 `{"id":"真实采样 ID","statsPeriod":"24h"}`，窗口覆盖采样的实际时间。核对采样与异常来自同一文档、同一版本且时间重叠，沿 `trace.samples` 的 `stackId` 查 `trace.stacks` 和 `trace.frames`。只用异常窗内的采样归因。

## 核对现场版本

1. 取选中日志的 `release`，例如用 `{"release":"appv_example"}` 查该版本的正式发布记录。搜索行缺少版本时，按 `links[id]` 打开详情查看 `attributes.release`。仍缺失就记为版本未知。
2. `version` 给出版本号及该版本最近一次正式发布记录。若 `version.isLive` 为真，可打开 `production.runUrl` 核对线上表现。若线上已更新，按现场版本的发布记录和上传包分析。
3. 需要对照代码时，将 `uploadedPackage.downloadUrl` 的 ZIP 下载到独立目录，用 `uploadedPackage.sha256` 校验。包里只有构建产物时，注明能定位到的脚本和仍缺的源码。

### 从长帧定位代码

1. 从同一条记录取 `attributes.release` 和 `attributes.build`。按这两个 ID 和 `source_url` 的资源路径查当时的发布文件，能读取发布归档时用归档哈希校验。仅能取得上传 ZIP 时，校验 ZIP，再按资源路径取脚本。无法与发布文件核对时，将结果标为「上传包中的位置，线上文件一致性待确认」。找不到对应文件时，保留日志中的路径和偏移。
2. 在取得的文件原文中，把 `source_char_position` 当作 JavaScript 字符串的零基索引，用偏移前的文本计算从 1 开始的行列。函数匿名时，检查附近的事件绑定或定时器，能确认按钮或回调就给出名字。偏移缺失、为 `-1` 或越界时，保留可确认的文件、入口类型和耗时。
3. 输出能确认的复现动作、回调入口、文件和行列、长帧与脚本各自的耗时，并附发布 ID、构建 ID 和记录引用。例如「开始联盟」→ `btnStart.onclick` → `app.js:44:211`，长帧 311.4 ms，脚本归因 302.5 ms。回调内部的耗时热点用同一入口的性能轨迹确认。

## 时间与翻页

用 `start` 和 `end` 指定绝对时间，或用 `statsPeriod` 指定相对时间，最长 7 天。收到 `meta.nextCursor` 时保留原参数并传 `cursor`。超时就缩小时间范围。空结果和 `meta.complete` 只说明查询结果，采集有无缺口见覆盖信息。
