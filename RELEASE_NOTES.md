# dsh-era-harness 0.2.0

面向 eraTW / Emuera 的 DeepSeek Harness 插件大版本：新增引导与教程、Client 插件
**「Era 工作台」**，以及**一键更新 / 专属知识库 / 全局记忆**三项裁剪版能力。
工具总数从 15 增至 **23 个**，并完成一轮系统性代码审查、缺陷修复与 Client UI 重做。

## 本次变更

### 新增

- **引导与教程（`src/guide/`，零运行时依赖）**：34 篇原创文章（入门通用 9 / 口上线 6 /
  本体线 6 / 流程与进阶 5 / 常见问题 8）、30 条术语、4 组手册导读、8 条知识白话、
  17 条功能导览、6 条示例句、7 条出处；口上作者与本体开发者两条线并重。
- **`era_guide` 工具、`era-guide` 技能与 `/era-help` 速查卡**：只读讲解与检索，只在
  三个 Era 模式作用域可见。
- **Client 插件「Era 工作台」**：
  - 首启五步弹窗、每次对话的短提示、空会话起手区（`Era 工作台` + `读工程 / 写口上 / 看日志`）、
    输入区按钮、插件详情「怎么用」与启用引导条；
  - 右栏五个对等板块：**总览 / 上手指南 / 专属知识库 / 全局记忆 / 游戏更新**；
  - 上手指南含搜索、分类文章、术语表、手册导读、知识白话与功能导览；文章支持「详细解释」预填；
  - 专属知识库 / 全局记忆 / 游戏更新各有步骤卡、适用边界、提示词卡与复制按钮；
  - 所有写盘与更新操作仍走审批，UI 不直接写文件。
- **一键更新 eraTW**：`era_update_check` / `era_update_apply` / `era_update_rollback`，
  支持 GitGud archive、本地目录与 `.tar.gz`；`apply/rollback` 始终审批并先备份可回滚，
  v1 不支持 `.zip`、分页目录树 API、窗口化合并与 `/era-update` 命令。
- **专属知识库**：`era_kb_list` / `era_kb_read` / `era_kb_scaffold`，数据存放在
  `<工作区>/.era-harness/knowledge/`，每轮仅在 Era 会话注入启用库索引（≤4096 字节）。
- **全局记忆**：`era_memory`（`list` / `add` / `update` / `remove`），存放在
  `<DSH_HOME>/era-harness/global-memory.json`，原子写、损坏自动备份，每轮注入 ≤4096 字节。
- **Client 构建管线**：`tsconfig.client.json` + 纯 Node 打包脚本 `scripts/build-client.mjs`，
  不引入 bundler；`npm run build` 产出 `lib/host.js`、`lib/index.js`、`lib/client.js`。

### 修复与改进

- **修复 dsh 暗色主题下所有主按钮白底白字**：主按钮改用 host 对比安全 token
  `--dsw-alias-button-primary-fill` / `--dsw-alias-label-primary-foreground` /
  `--dsw-alias-button-primary-hover`，交互强调改用 `--dsw-alias-state-business-primary`。
- **Client UI 重做**：新增共享样式注入 `ensureEraStyles()`，重绘首启弹窗、hero、输入区按钮、
  插件详情区块与工作台；修复总览 hero 被纵向 flex 压缩、窄侧栏导航挤压与示例胶囊挤占模式芯片；
  窄侧栏（≤560px 容器）自动切为顶部横向导航（1024px 视口下右栏 343px 无横向溢出）。
- **代码复审修复**：有引用芯片时草稿预填不回退 `setDraft`；更新 apply/rollback 提前加锁并覆盖
  无变化基线分支；拒绝 `_备份` / `.era-harness` / `knowledge` 符号链接逃逸；`era_kb_*` 显式
  `workspaceRoot` 限定为会话工作区或 `gameRoot`；`ActivationNote` 缺 `packageName` 不渲染；
  Client 打包器模块表改用 `hasOwnProperty`；`makeId` 使用注入时钟。
- **文档与指南同步**：旧称「Era 指南 / 指南页」统一为「Era 工作台」五板块，并修正不实描述
  （UI 没有知识库/记忆直接列表或开关，`era_memory` 没有 `clear`）。
- 代码许可为 **MIT-NC**；`0.1.0` / `0.1.1` 仍为 Apache-2.0，`0.1.2` 起为 MIT-NC。

### 验证

- `npm run typecheck`：0 错误。
- `npm test`：**430 tests / 425 pass / 5 skipped / 0 fail / 93 suites**
  （跳过项为 2 条 `ERATW_GAMEDIR` 语料闸 + 3 条 Windows 符号链接权限用例）。
- `npm run build`：成功，`lib/client.js` 35 modules / 227,820 bytes。
- `npm pack --dry-run`：440 个文件，包含预构建 `lib/`、`cordis.patch.yml`、locale 与四份 NOTICE。
- 隔离 Web 实测（dsh `0.3.0-rc.2` + 独立 `DSH_HOME` + dev profile + 无头 Chrome）：
  首启五步主按钮可见、Era 工作台五板块、搜索「乱码」9 条、详细解释预填提示、术语详情、
  知识库提示词卡、1440px 与 1024px（右栏 343px）布局均正常，0 控制台错误。
- 暗色主题下未重新截图；主按钮 token 配对由新增单元测试锁定。

## 安装

1. 下载本 Release 的 `dsh-era-harness-0.2.0.tgz`。
2. 桌面版：Plugins（插件）→ Add plugin（添加插件）→ 选中该 `.tgz`。
3. CLI：

   ```sh
   npx @deepseek-ai/dsh plugin --profile web add "https://github.com/1438998005/dsh-era-harness/releases/latest/download/dsh-era-harness-0.2.0.tgz"
   npx @deepseek-ai/dsh --profile web --dump-config
   ```

安装后**开新会话**，在模式下拉里选 `Era 编辑模式 · 本体侧`、`Era 编辑模式 · 口上侧`
或 `Era 编辑模式 · 权限全开`。已有会话不会切换模式。右栏「Era 工作台」五板块与首启弹窗
会在 Era 会话中出现。

> 已在用 `0.1.x` 的用户：用上面的新 tarball 再装一次，重启 dsh 并开新会话即可。

> 不要用 Release 页自动生成的 “Source code” 压缩包；它没有 `lib/`，安装后会加载失败。
> tarball 已带预构建 `lib/`，不需要 `npm install`、`prepare` 或 `allowBuilds`。

## 前提与限制

- dsh `>=0.2.0 <0.4.0`；已在 `0.3.0-rc.2` 上验证（2026-12-14）。
- Windows 10/11 为完整支持；`era_selftest` 的隐藏窗口和 `era_game_start` 需要本机
  `Emuera.exe`。只读、编辑、符号、日志与 Client UI 不依赖特定游戏引擎。
- 需要自备 eraTW / Emuera 工程；插件不附带游戏本体或引擎，也不携带游戏脚本正文或素材。
- 一键更新 v1 不支持 `.zip`、分页目录树 API、窗口化合并与 `/era-update` 命令；
  GitGud 源只走 `archive.tar.gz` 端点。
- npm 包 `dsh-era-harness` **尚未发布**；当前公开渠道是 GitHub Release tarball。
- 接口和 preset 配置仍可能调整。问题请提到
  <https://github.com/1438998005/dsh-era-harness/issues>。

## 校验

Release 资产由 GitHub Actions 在 tag 上重新构建并打包；资产摘要可通过 GitHub Releases API 的
`assets[].digest` 核对。