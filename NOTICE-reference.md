# 第三方数据声明：Emuera 指令手册快照

本文件声明 `src/domain/reference/data/` 下内置指令数据的来源、许可与边界。
**这份数据不是本仓库代码的一部分，许可与代码不同。**

## 来源

| 项 | 内容 |
|---|---|
| 上游仓库 | <https://github.com/qirchen421/emuera.sk.doc> |
| 抓取版本 | `41451be6091363e37ed066aaf04416decbf0127f` |
| 抓取时间 | `2026-10-27T16:57:06.893Z` |
| 抓取范围 | `docs/Reference/*.zh.md`（312 页）、`docs/Emuera/*.zh.md`（20 页 → 65 段）、`docs/tutorial/*.zh.md`（27 页） |
| 规模 | 404 条 / 725 个可检索名字 |
| 本地形态 | 编译进 `lib/domain/reference/data/`，运行时完全离线，不发起网络请求 |

## 许可

- 上游内容采用 **CC BY-NC 4.0**（署名—非商业性使用 4.0 国际）：
  <http://creativecommons.org/licenses/by-nc/4.0/>
- 本仓库**代码**采用 **MITNC-1.1**（MIT + No Capture，见仓库根 `LICENSE`）；**该许可不覆盖本目录数据**。
- 内置数据不得以 MITNC-1.1 名义再分发，也不得用于商业用途。
- 内容著作权归 emuera.sk.doc 的上游贡献者所有；每个生成文件顶部保留来源与许可声明。

## 生成与更新

数据来自上游离线 markdown 快照；发布前仅移除了失效的本机绝对路径链接。上游 `names` 索引混有示例代码记号，本仓库在查询层按
「id 末段 → 权威名 → 前缀家族」重新归属；可解析名字数在运行时计算（目前 701 / 原始 725）。

## 发布快照的修改

- 2026-12-13：公开分发前移除 4 篇教程中的 10 段 Emuera 引擎 C# 实现片段
  （`LogicalLineParser.cs`、`FunctionMethod.cs`、`StrForm.cs`、`FunctionIdentifier.cs` 等）
  及 1 段未标注语言的源码注释，在原位置替换为「引擎实现片段已省略」占位，只保留 ERB 侧可见的行为说明。
- 这样处理后，本包不再包含 Emuera 引擎源码片段；`CALLSHARP` 教程中的 5 段插件 API 示例仍随上游文档保留，
  它们是插件调用示例，不是引擎实现。教程正文仍按 CC BY-NC 4.0 分发。
