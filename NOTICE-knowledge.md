# 第三方数据声明：内嵌知识库

本文件声明 `src/domain/knowledge/data/` 下 8 条纪律/机制知识条目的来源、许可与边界。

## 来源与快照

| 条目 id | 正本 | 快照 |
|---|---|---|
| `interpreter-encoding-discipline` | 上游知识库 `knowledge/lazyloading/encoding-discipline.md` | 2026-10-20 |
| `update-merge-gates` | 上游知识库 `knowledge/eratw/import-merge-gates.md` | 2026-10-20 |
| `kojo-structure-contracts` | 上游知识库 `knowledge/eratw/kojo-naming-rules.md` 等 | 2026-10-20 |
| `project-structure-discipline` | 上游知识库 `knowledge/eratw/project-structure.md` 等 | 2026-10-21 |
| `main-flow-pipeline` | 上游知识库 `knowledge/eratw/game-flow-command-pipeline.md` 等 | 2026-10-21 |
| `obj-qol-conventions` | 上游知识库 `knowledge/eratw/obj-system.md` 等 | 2026-10-21 |
| `version-up-and-save-migration` | 上游知识库 `knowledge/eratw/kojo-script-index-system.md` 等 | 2026-10-21 |
| `erabasic-syntax-directives` | emuera.sk.doc `docs/Emuera/function.zh.md`（改写，非逐字） | 2026-10-28 |

## 许可与边界

- 代码（含本模块的 TypeScript）为 **MITNC-1.1**（MIT + No Capture，见仓库根 `LICENSE`）。
- 条目内容是**机制与纪律的事实性提炼**：不复制任何游戏脚本正文、长台词或带路径/行号的工程状态。
- `erabasic-syntax-directives` 随上游走 **CC BY-NC 4.0**，与代码许可分开管理，不得按 MITNC-1.1 再分发或商用。
- 与指令数据（`src/domain/reference/data/`，见 `NOTICE-reference.md`）分开管理，两者许可不同。

## 边界

内嵌副本只收「跨整合包版本稳定」的机制与纪律，**不是全量文档**；语法/预处理器/API 签名请查
`era_reference`（指令手册快照）。

