# dsh-era-harness 0.1.2

补丁版，接在 `0.1.1` 之后。运行时行为没有变化，改动集中在代码许可与许可声明。

## 本次变更

- 插件代码许可由 **Apache-2.0** 改为 **MIT-NC**（MIT License with a non-commercial
  restriction）：完整文本见 `LICENSE`。这是自定义许可，不是 OSI 认可的开源许可，
  也不对应 SPDX 标准标识符；`package.json` 的 `license` 因此写作 `SEE LICENSE IN LICENSE`。
- 许可声明同步：`README.md`、`NOTICE-reference.md`、`NOTICE-knowledge.md`、内嵌指令数据
  文件头与 `CHANGELOG.md` 均改为 MIT-NC / 代码许可的表述；`NOTICE-emuera-lsp.md` 的
  上游 MIT 许可全文保持不变。
- 第三方数据边界不变：`emuera.sk.doc` 指令手册快照仍为 **CC BY-NC 4.0**，
  `emuera-lsp` 行为移植部分仍为 **MIT** 并保留署名。
- 此前发布的 `0.1.0`、`0.1.1` 仍适用 Apache-2.0；如需 MIT-NC 条款请安装本版。
- 文档同步：安装命令、版本号、变更记录。

已在当前代码上验证：`typecheck` 与 315 例测试通过（311 通过 / 4 跳过），
`npm run build` 与 `npm pack` 正常，tarball 含 `lib/`。

## 安装

1. 下载本 Release 的 `dsh-era-harness-0.1.2.tgz`。
2. 桌面版：Plugins（插件）→ Add plugin（添加插件）→ 选中该 `.tgz`。
3. CLI：

   ```sh
   npx @deepseek-ai/dsh plugin --profile web add "https://github.com/1438998005/dsh-era-harness/releases/latest/download/dsh-era-harness-0.1.2.tgz"
   npx @deepseek-ai/dsh --profile web --dump-config
   ```

安装后**开新会话**，在模式下拉里选 `Era 编辑模式 · 本体侧`、`Era 编辑模式 · 口上侧`
或 `Era 编辑模式 · 权限全开`。已有会话不会切换模式。

> 已在用 `0.1.1` 的用户：用上面的新 tarball 再装一次，重启 dsh 并开新会话即可；
> 继续使用 `0.1.1` 则仍按 Apache-2.0 授权。

> 不要用 Release 页自动生成的 “Source code” 压缩包；它没有 `lib/`，安装后会加载失败。
> tarball 已带预构建 `lib/`，不需要 `npm install`、`prepare` 或 `allowBuilds`。

## 本版包含

- 三个身份 preset：`era`（本体侧）、`era-persona`（口上侧）、`era-unrestricted`（权限全开）。
- `era_identity`：只读报告当前写盘范围与路径分类。
- `era_edit_erb` / `era_undo_edit`：编码安全的 ERB 写盘、写前审批、字节级撤销。
- `era_list_backups`：按文件列出最近五份字节备份。
- ERB 结构校验：`IF/ENDIF`、`FOR/NEXT`、`WHILE/WEND` 等块与括号平衡；只告警，不阻断写入。
- `era_symbols`：项目级符号索引，支持 `stats` / `find` / `refs` / `list` / `unresolved`。
- `era_selftest`：一次受控的 Emuera CliDebug 自检，覆盖 `compile` / `boot` / `smoke` / `fuzz`。
- `era_game_start` / `era_game_control`：启动 Emuera 并接入 dsh 后台 job，支持只读状态、
  输入、点击、按键和干净退出。

## 前提与限制

- dsh `>=0.2.0 <0.4.0`；已在 `0.3.0-rc.2` 上验证。
- Windows 10/11 为完整支持；`era_selftest` 的隐藏窗口和 `era_game_start` 需要本机
  `Emuera.exe`。只读、编辑、符号与日志工具不依赖平台。
- 需要自备 eraTW / Emuera 工程；插件不附带游戏本体或引擎。
- 接口和 preset 配置仍可能调整。问题请提到
  <https://github.com/1438998005/dsh-era-harness/issues>。

## 校验

Release 资产由 GitHub Actions 在 tag 上重新构建并打包；资产摘要可通过 GitHub Releases API 的
`assets[].digest` 核对。