# 科目突击包

本目录存放「期末突击」的科目包（`*.json`）与词库（`vocab/`）。
服务启动时由 `lib/sprint.js` 只读加载，`/api/meta` 的 `features.sprint`
按「包数 > 0」动态返回，前端导航据此显示或隐藏入口。

## 当前状态（v3.13.29）

- 现存 **9 个包**：微积分(B)、习近平新时代中国特色社会主义思想概论、C 语言、C++ 程序设计、
  综合英语、CET-4、CET-6、大学物理(上)（另有 1 个包限指定账号可见，`/api/sprint/packs` 里按账号过滤）；
- **北师大三个包已下线**（2026-12-02）：`bnu-mechanics-2026`（专业力学）、`bnu-physics-lab-2026`
  （普通物理实验）已移出本目录（归档在 `_archive/subjects-bnu-2026-12-02/`），
  天文入门包 `bnu-astro-intro-2026` 此前因天文题下架未恢复；
- 词库在 `vocab/`（CET-4/6 用到），因此 `features.vocab` 也是 `true`。

## 两条硬约定

1. 包里的 `ref` 引用题库编号，**删题/合并题时不能碰被引用的题**。
   `tools/ops/prune-vault.mjs dedupe` 已把这类编号列为保护项，不会合并掉。
2. 包文件合计约 1MB，**随仓库一起提交**（`data/subjects/*.json` 与 `vocab/` 都在推送白名单里），
   这样 clone 下来就能复现线上的「期末突击」，换机器不必另找数据。

## 下线 / 恢复

- 下线：把本目录的 `*.json` 移走再重启，`features.sprint` 自动变 `false`，导航隐藏入口。
- 恢复：放回 json 再重启，入口自动出现。全程不改代码。
