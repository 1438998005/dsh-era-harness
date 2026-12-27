# 第三方声明：块嵌套配对告警规则（erabasic-analyze）

本文件声明 `src/domain/structure.ts` 中**块配对检查**（`mismatches` 与 `pair` 告警）的来源与许可。
**这是行为移植，不是逐行翻译**；仍按上游许可保留署名。

## 来源

| 项 | 内容 |
|---|---|
| 上游仓库 | <https://github.com/udonko777/erabasic-analyze> |
| 参考文件 | `crates/syntax/src/parser/unclosed_block.rs`、`crates/syntax/src/parser/error.rs`（`BlockKind` 六类块、错闭合 / 未闭合 / 杂散闭合的判定）、`crates/diagnostics/src/messages.rs`（EB1007–EB1009） |
| 版本 | commit `476f12af350b74f4a6c09e0e5ecb8c279f7f1b1a`（2026-12-21） |
| 上游许可 | **MIT OR Apache-2.0**（`LICENSE-MIT.txt` / `LICENSE-APACHE.txt`）；本仓库按 **MIT** 选项署名 |
| 抓取时间 | 2026-12-26 |

## 移植范围

- `src/domain/structure.ts`：在原有 7 组块计数之外增加栈式配对——`@` 函数边界或 EOF 时未闭合（`unclosed`）、闭词与栈顶开词不配对（`mismatch`）、没有开词的闭词（`stray`）。
- 告警只在编辑后**新增**配对问题时出现，并按「问题形状」计数去重（行号平移不会重复告警）；已经由块计数告警覆盖的标签不再重复报配对告警。
- 比上游 `BlockKind` 多覆盖 `TRYCATCH`/`ENDTRYCATCH`（目标工程 Emuera.EM/EE 支持）；`PRINTDATA/STRDATA`、`TINPUT` 类数据块不纳入。
- 目标工程 4,752 个 `.erb/.erh` 文件（2026-12-26 只读实测）配对问题 **0**，写盘告警不会在真实语料上新增噪声。

## 有意差异

1. 上游是完整 lelwel 语法分析器的错误类型（作为诊断直接报错）；本插件只做**相对告警**（只报编辑后新增的配对问题），语法与语义仍以 `era_selftest compile` 的引擎输出为准。
2. 上游词法器还检查 `{}` 续行、`%` 字符串、指令括号等语法级错误；本仓库只移植块配对部分（续行块已有 `logical-lines.ts` 的独立实现）。

## 许可全文（MIT）

```text
MIT License

Copyright (c) 2026 erabasic-analyze Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```