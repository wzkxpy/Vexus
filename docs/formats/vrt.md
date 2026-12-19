# Vexus 线路共享文件（.vrt，暂定第 1 版）

一个 UTF-8 JSON 文件保存一款游戏的一套线路方案。[完整示例](./example.vrt) 中，共通线分出两条个人线，独立的结局要求两条个人线均已完成。树的连线只表达布局和分支，解锁条件由剧情锁单独表达。

| 必填字段 | 含义 |
| --- | --- |
| `format` | 固定为 `"vexus.routes"`，用于识别文件内容 |
| `schemaVersion` | 整数 `1`，共享格式版本，与应用版本、线路树版本独立 |
| `game` | 非空原名 `originalTitle` 和 `externalIds` 对象。后者可为空，可含数字字符串 `bgmId` 和形如 `v123` 的 `vndbId` |
| `routes` | 线路数组，保留未放入树的线路 |
| `tree` | 现有 v4 线路树，含 `version` 和 `roots`，允许空数组和多个根 |

## 线路与引用

每条线路必须包含非空字符串 `id`、非空名称 `name`、字符串或 null 的 `description`、六位十六进制颜色 `color`（含 #）、`type` 和 `lockCondition`。类型为 common、chapter、character、main 或 ending。

无锁时 `lockCondition` 为 null，共通线必须无锁。有锁时用 `mode` 指定 all（全部完成）或 any（任一完成）。`preRouteIds` 是非空的文件内线路 ID 数组，不允许重复、悬空、自引用或循环依赖。

节点字段为 `id`、`type`、`routeId`、`x`、`y`、`children`。根必须是 route 点，route 点引用一条线路，同一线路最多出现一次。fork 点的 routeId 为 null。保留根与子节点的数组顺序。坐标范围 0–100000，最多 5000 个节点，根深度为 0，最大深度为 256。

线路 ID 和节点 ID 分别唯一。导出按线路数组顺序生成 r1、r2…，按树的先序遍历生成 n1、n2…。这些编号只在当前文件中有效，不能跨版本匹配或直接充当数据库主键。

## 读写与演进

[共享模块](../../src/shared/vrt.ts) 的 `serializeVrt(game, routes, tree)` 返回文本，`parseVrt(text)` 返回校验后的方案。两者都不操作磁盘或数据库。仅保留上述字段，忽略未知字段。名称、描述和标题会原样分享，发布前应检查其中的个人信息。

导入新线路时应分配新的本地 ID，同步替换树和前置引用，状态从 NotStarted、零时长及未解锁开始。已有进度的合并策略尚未定义。

不兼容的变更应递增 schemaVersion，保留旧版解析与显式迁移。树升级时也需保留 v4 读取能力。当前只接受共享版本 1 和树版本 4，遇到未知版本直接报错，不自动生成默认树。
