# 第三方声明：ERB 逻辑行 / 预处理语义（emuera-lsp）

本文件声明 `src/domain/logical-lines.ts` 与 `src/domain/structure.ts` 中 ERB **读取口径**的来源与许可。
**这部分是行为移植，不是逐行翻译**；仍按上游许可保留署名。

## 来源

| 项 | 内容 |
|---|---|
| 上游仓库 | <https://github.com/Poboking/emuera-lsp> |
| 参考文件 | `crates/erbcc-lang/src/logical.rs`（逻辑行读取 + `[SKIPSTART]`/`[IF]` 预处理状态机）、`src/lang/lex.rs`（语句位判定） |
| 抓取时间 | `2026-12-13`（仓库当时 6 个 commit，无 release） |
| 上游许可 | **MIT**，`Copyright (c) 2026 Poboking and emuera-lsp contributors` |
| 再上游 | `eratw-android-port/tools/erbcc-rs`；其口径依次源自 Emuera 的 `LogicalLineReader` / `ErbLoader` 与 `core-vm`（Kotlin）移植 |

## 移植范围

- `src/domain/logical-lines.ts`：CR/LF/CRLF 切行、行首空白与 `;!;` / `;^;`、`{}` 续行块合并与四类错误、
  `[SKIPSTART]` / `[SKIPEND]` / `[IF_DEBUG]` / `[IF_NDEBUG]` / `[IF]` / `[ELSEIF]` / `[ELSE]` / `[ENDIF]`
  的状态机与匹配栈。
- `src/domain/structure.ts`：块关键字只在逻辑行**语句位**计数；`{}` 不作为括号对；印字族语句内的括号按字面字符处理。

## 有意差异

1. **没有宏表时 `[IF 宏]` 两个分支都算活**。引擎在宏未定义时会把整段判死；本插件拿不到 ERH 宏表，
   若照抄就会**少算真实代码**、漏掉真回归。合法代码在每个分支内部各自平衡，所以两支相加仍为 0。
   `[SKIPSTART]` 与 `[IF_DEBUG]` 与宏无关，仍按引擎丢弃。传入 `macros` 后行为与引擎一致。
2. **不做诊断、只做告警**：本插件没有语句解析器，判据止于「块配对 / 括号 / 续行块」；
   语法与语义仍以 `era_selftest compile` 的引擎输出为准。
3. **未闭合的 `[SKIPSTART]` 会被报出来**。引擎只在文件末尾发一条告警；本插件把它当成结构问题上报，
   因为跳过区一旦没闭合，其后所有行都不会被读到——文件会「看起来完全平衡」，静默失效比误报更糟。

## 追加（2026-12-26）：内建名表数据

- 文件：`src/domain/reference/builtins.ts` —— `BUILTIN_FUNCTIONS` 331 个内建函数（返回类型 / 最少参数 / 最多参数，`-1` 为可变参数）与 `BUILTIN_STATEMENTS` 315 个语句名（映射到规范语句名）。
- 来源：同仓库 `crates/erbcc-lang/tests/data/builtins.tsv` 与 `opcodes.tsv`，commit `dfae8eec368152aade62201b93e5f2f810f4bd13`（2026-12-20，MIT）。
- 形态：**只搬数据表，不搬代码**；`findBuiltin` / `describeBuiltin` 等查询逻辑为本仓库原创。数据不含任何文档正文或游戏文本。
- 用途：`era_reference` / `era_search_reference` 快照未命中时的元数据兜底（返回类型与参数个数）、`era_symbols find` 对「无 ERB 定义」名字的内建确认。
- 边界：该表是 core-vm 注册表快照，不含 EM+EE 扩展也没有说明正文；**快照有条目时始终以 CC BY-NC 4.0 快照为准**，内建表只在快照缺席时补充一句元数据。

## 许可全文（MIT）

```text
MIT License

Copyright (c) 2026 Poboking and emuera-lsp contributors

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
