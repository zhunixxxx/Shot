# 前端记录查询

在原项目根目录运行 `npx @hupu-tech/shaper-legacy@latest skills update⟧，使用 `shaper-health⟧ 及其查询说明。

```sh
npx @hupu-tech/shaper-legacy@latest diagnostics search search.json
npx @hupu-tech/shaper-legacy@latest diagnostics timeline timeline.json
npx @hupu-tech/shaper-legacy@latest diagnostics record record.json
npx @hupu-tech/shaper-legacy@latest diagnostics profile profile.json
```

`search.json⟧ 示例，查耗时超过一秒的资源：

```json
{"dataset":"spans","field":["id","visit.id","span.duration","resource.path"],"query":"has:resource.path AND span.duration:>1s","statsPeriod":"24h","sort":"-span.duration","per_page":5}
```

CLI 使用当前项目绑定。搜索到线索后按访问编号读时间线，详情和采样沿返回的引用查询。
