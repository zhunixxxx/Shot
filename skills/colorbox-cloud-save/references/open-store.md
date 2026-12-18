# 大存档按字段读写与迁移（openStore）

绝大多数业务直接使用主 Skill 的 `cloudSave.save` / `cloudSave.load` + **裁剪历史数组上限** + **冷热分槽**（`slot 1` 存高频轻量核心进度，`slot 2` 按需存低频大块历史/图鉴）即可满足性能与同步要求，无需迁移。

仅当**同时满足以下条件**时，再按本文使用 `window.ColorboxAI.cloudSave.openStore`：
- 单档总数据较大（通常 >200KB）且包含多个独立大模块；
- 高频只更新其中一个小模块字段，而大块冷数据又不适合通过 1–3 个 `slot` 拆分。

小存档或运行正常的老项目，保持 `save/load`（或既有 `getValue/setValue`）即可，不强制迁移。

## 存储空间完全独立（严禁混读写）

`openStore({ slot })` 底层使用独立槽位键（`${appId}_store_${slot}`），与 `save/load({ slot })`（`${appId}_slot_${slot}`）和 `getValue/setValue`（业务 `key`）**互不相通**：
- 同一份业务数据一旦切到 `openStore({ slot })`，不能再用 `load({ slot })` 或 `save({ slot, value })` 读写同一个档位；
- 如果把一个已有 `save/load` 的线上应用直接改写成调用 `openStore({ slot })` 而不做数据迁移，老用户打开后将读到空档。

## 接口与方法语义

打开前先确认当前加载的 SDK 支持该方法：

```javascript
if (typeof window.ColorboxAI?.cloudSave?.openStore !== "function") {
  throw new Error("当前运行环境 SDK 暂不支持 openStore，请先升级 SDK 或继续使用 save/load");
}
```

打开托管槽位：

```javascript
const res = await window.ColorboxAI.cloudSave.openStore({ slot: 1 });
// 成功：res.code === 200，res.data 为 CloudSaveStore 实例（含 res.source?: 'local' | 'cloud'）
```

`CloudSaveStore` 实例方法：

| 方法 | 返回 | 说明 |
| --- | --- | --- |
| `store.get(key, defaultValue)` | `T`（同步） | 按需懒解析并缓存该 `key`；不存在时返回 `defaultValue` |
| `store.has(key)` | `boolean`（同步） | 判断当前槽位是否存在该 `key` |
| `store.keys()` | `string[]`（同步） | 返回当前槽位所有已存键名 |
| `store.set(key, value)` | `Promise<SaveResult>` | 序列化单个 `key` 并增量持久化（`value` 不能是 `undefined`/函数/Symbol，全槽总计上限 2MiB UTF-8 bytes） |
| `store.delete(key)` | `Promise<SaveResult>` | 删除单个 `key` |
| `store.clear()` | `Promise<SaveResult>` | 清空当前 `openStore` 槽位内所有键 |
| `store.flush()` | `Promise<SaveResult>` | 等待并强制触发当前待同步改动上云确认；普通保存无需每次 `set` 后调用 |

## 四个必避坑点

1. **不要原地修改 `store.get(key)` 的返回对象后忘记 `store.set`**
   - `store.get(key)` 返回的是内部解析缓存对象的引用。若直接写 `const p = store.get("player"); p.gold += 10;` 却未调用 `store.set("player", nextPlayer)`，同页内存看似变化，刷新后不会落盘也不会上云。
   - **正确写法**：构造新对象或浅/深拷贝后，再调用 `await store.set("player", nextPlayer)`。
2. **跨 `key` 多次 `set` 不保证强原子性**
   - 必须同时生效的联动字段（例如“扣除金币 + 发放道具”），放在同一个 `key` 下一次 `store.set` 提交，不要拆成两个 `key` 分别写。
3. **不要在每次 `store.set` 后都调用 `store.flush()`**
   - `store.set` 返回 `code === 200` 即已完成本机持久化并交给 SDK 合并后台上云；每步都调用 `flush()` 会抵消增量合并收益。仅在需要明确确认上云的节点（如一次性迁移结束、关键结算提交）按需调用 `await store.flush()`。
4. **不要用 `store.keys().length === 0` 判断“老用户是否需要迁移”**
   - 如果迁移后用户调用了 `store.clear()` 清空或重开存档，槽位变空；若只靠 `keys().length === 0` 判定，下次重进会把旧 `save/load` 存档重新搬回来（旧档复活）。必须写入显式迁移标记键（例如 `__migratedFromSlot`），或在清空时只删除业务键而不清迁移标记。

## 从 `save/load`（或 `getValue/setValue`）安全迁移步骤

1. 先停止旧保存入口与定时器；在初始化恢复阶段先完成一次迁移判断，再开放用户编辑与保存。
2. 先检查 `typeof window.ColorboxAI?.cloudSave?.openStore === "function"`，再调用 `openStore({ slot: TARGET_SLOT })`；失败（`code !== 200`）即停止并提示，不得覆盖或写默认值。
3. 读取迁移标记键（如 `store.get(MIGRATION_MARK_KEY, null)`）或确认已有业务键：
   - **已标记迁移**（无论当前业务键是否被清空）：直接走新 `openStore` 恢复逻辑，不再回读旧接口；
   - **未标记但 `store` 内已有业务键**：直接视为已进入新存储并补写迁移标记，不能用旧存档覆盖已有新数据。
4. 仅在**未标记且无业务键**时，读取旧接口：`load({ slot: LEGACY_SLOT })`（或从 `getValue/setValue` 迁移时读 `getValue({ key: LEGACY_KEY })`）：
   - 读取失败（`code !== 200`）即停止并提示；
   - 读取成功且 `data === null`：写入迁移标记 `await store.set(MIGRATION_MARK_KEY, { from: "slot:" + LEGACY_SLOT, migratedAt: Date.now() })`，按首次使用处理，不为迁移写业务默认值；
   - 读取成功且非空：校验并按模块白名单拆键逐个 `await store.set(moduleKey, moduleValue)`（旧空字符串或不可识别格式按业务兼容处理；格式错误停止迁移并保留原旧档）。
5. 全部业务模块 `set` 返回 `code === 200` 后，写入迁移标记并按需 `await store.flush()`。**保留原 `save/load`（或 `getValue/setValue`）旧档作为只读备份，不清空、不删除、不持续双写**。用户后续点击“清空/重新开始”时，只删/重置业务键（或 `clear()` 后立即重新写入迁移标记并 `flush()`）。

```javascript
const STORE_SLOT = 1;
const LEGACY_SLOT = 1;
const MIGRATION_KEY = "__migrated_from_slot";
const MODULE_KEYS = ["player", "settings", "history"];

async function openAndMigrateIfNeeded() {
  const cloudSave = window.ColorboxAI?.cloudSave;
  if (typeof cloudSave?.openStore !== "function") {
    throw new Error("当前 SDK 版本不支持 openStore");
  }

  const opened = await cloudSave.openStore({ slot: STORE_SLOT });
  if (opened.code !== 200 || !opened.data) {
    throw new Error(opened.message || "打开云存档失败");
  }
  const store = opened.data;

  // 已迁移（含用户主动清空过）直接结束，防止旧档复活
  if (store.has(MIGRATION_KEY)) {
    return store;
  }

  // 新槽位已有业务键，不回盖
  if (MODULE_KEYS.some((key) => store.has(key))) {
    const markRes = await store.set(MIGRATION_KEY, { version: 1, at: Date.now() });
    if (markRes.code !== 200) throw new Error(markRes.message || "写入迁移标记失败");
    return store;
  }

  // 仅当新槽位未迁移且无业务数据时，才回读旧 save/load
  const legacyRes = await cloudSave.load({ slot: LEGACY_SLOT });
  if (legacyRes.code !== 200) {
    throw new Error(legacyRes.message || "读取旧存档失败");
  }

  if (legacyRes.data !== null) {
    let parsed = null;
    if (legacyRes.data !== "") {
      parsed = JSON.parse(legacyRes.data); // 调用方按需校验字段合法性
      if (!parsed || typeof parsed !== "object") {
        throw new Error("旧存档格式无效");
      }
    }
    if (parsed) {
      for (const key of MODULE_KEYS) {
        if (parsed[key] !== undefined) {
          const writeRes = await store.set(key, parsed[key]);
          if (writeRes.code !== 200) throw new Error(writeRes.message || "迁移字段失败");
        }
      }
    }
  }

  const markRes = await store.set(MIGRATION_KEY, { version: 1, at: Date.now() });
  if (markRes.code !== 200) throw new Error(markRes.message || "写入迁移标记失败");
  const flushRes = await store.flush();
  if (flushRes.code !== 200) throw new Error(flushRes.message || "迁移同步确认失败");
  return store;
}
```

## 迁移与 `openStore` 必测回归

- 仅旧 `save/load` 有有效数据时：首次进入完整迁入对应模块字段，随后重进不再重复搬运；
- `openStore` 已有数据时：不读取或不覆盖已有新数据；
- 用户清空/重置后：重进不会把旧 `save/load` 数据重新复活；
- 旧档读取失败或 `JSON.parse` 失败时：停止并提示，不写入新槽位，也不破坏原旧档；
- 正常修改某个模块字段（传入新对象调用 `store.set`）：刷新/重进后能准确恢复且不丢失其他未修改字段。
