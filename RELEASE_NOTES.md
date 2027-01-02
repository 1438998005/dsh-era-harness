# dsh-era-harness 0.4.0

面向 eraTW / Emuera 的 DeepSeek Harness 插件更新：借鉴外部插件 `agent-play-plugin` 的调研结论，
一次性补强引擎工具契约、会话治理与自测可靠性，并完成一轮代码审查修复。工具总数仍为 **23 个**
（无新工具，扩展既有工具契约与输出）。本版本目前是**本地版本**，尚未打 tag 或发布 GitHub Release。

## 本次变更

### 新增

- **`era_game_control` 契约补强**：
  - **动作后回读**：`input` / `click` / `key` / `debug` 执行后自动读一次实时状态，返回
    `stateAfter { waitingFor, state, isWaitInput, inputType?, alive, moved, readAt }`；文本渲染追加
    `<state-after moved="…" alive="…">`；未移动时提示先 `screen` / `state` 确认，不要盲目重发。
  - **超时降级**：交互动作超时不再抛错，改为 `timedOut: true`、`settled: false` 并回读实时状态；
    只读命令（`state` / `screen` / `buttons` / `log`）失败时仍抛错，但附带 `[失败现场]`（会话存活/PID、
    引擎输出尾部、stderr 尾部）并保留 `ERA_ENGINE_COMMAND_TIMEOUT` 等错误码。
  - **增量输出**：每次调用返回自上次控制调用以来的新增输出 `outputDelta`（≤16 KB 尾部）；超限时
    完整文本落盘到 `%TEMP%\dsh-era-harness\<jobId>\` 并给出 `outputDeltaPath`；大结果 `resultSummary`
    超 64 KB 同样落盘 `resultPath`。
  - **批量动作**：新增 `actions`（≤10 项，顺序执行），返回 `results[]`；遇 `quit` 停止；某步会话退出
    时跳过余下动作。
  - **未读不重发**：上次控制调用之后新到的 `dialog` / `wait` 事件未读时，新的交互动作不发送，先返回
    `pending { type, seq, text?, ageMs? }` 与 `settled=false`；批量动作整批保持不发送。
  - **多会话与结果附带**：未给 `jobId` 且本 agent 有多个会话时，错误列出可用 id；结果带 `sessions[]`。
  - **`quit` 返回日志尾**：`logTail`（≤4 KB）与工作目录说明。
  - **新鲜度标注**：快照 `observedAt`、`stateAfter.readAt`、控制结果 `observedAt`。
- **会话注册表治理**：会话记录所属 agent（`exec.agent.id`），控制调用默认只能解析本 agent 的会话；
  每个 agent 最多同时持有 3 个会话；agent 销毁（`agent/disposed`）与插件卸载（`ctx.effect`）时自动
  优雅关闭其会话；启动失败路径「失败即弃」（移除注册表 + 终止进程 + kill job）。
- **协议层补强（`CliDebugSession`）**：事件带 `seq` / `at`；新增 `eventSeq()`、`eventsAfter()`、
  `waitForEventAfter()`；`send()` 在 stdin 关闭 / 进程退出 / 已关闭时抛 `ERA_ENGINE_SESSION_ENDED`；
  未换行输出超过 1,048,576 字符时截断并保留末尾 1000 字符；新增有界 `recentStderr()`。
- **`era_selftest` 动作生效校验**：`smoke` / `fuzz` 每个动作前后同时比对等待态与画面，只有两者都
  未变化才重试同一动作（最多 2 次），每次重试写 `note`，总次数进 `report.retries`；不新增失败检查项。
- **图像附件范式模块**：新增 `src/domain/engine/imageAttach.ts`（`pngDimensions` / `attachPngImage`），
  按「附件存储 → 模型输入模态 → 限额 → 保存」逐层探测并降级为说明，不抛错；**尚未接任何截图生产者**。
- **包元数据**：新增 `icon.svg`（自绘鸟居标），`package.json` 增加 `./icon` 导出并纳入 `files`；
  `README.md` 新增「引擎工具操作要点与已知陷阱」节与引擎工具 runbook。

### 改进

- 会话按 agent 归属后，其他 agent 的 `jobId` 不可控制（报 `forbidden` 并列出本 agent 可用 id）；
  无主会话（旧调用/测试）仍对所有 agent 可见；同一引擎路径仍全局只能一个会话。
- `era_game_control` 输出 schema 扩展（`stateAfter` / `settled` / `timedOut` / `pending` / `logTail` /
  `notes` / `outputDelta*` / `sessions` / `results` / `observedAt`）；`era_selftest` 报告 schema 新增 `retries`。
- 版本号 `0.3.0` → `0.4.0`；`engines.dsh` 保持 `>=0.2.0 <0.5.0` 不变。

### 修复（代码审查，2027-01-02）

- `CliDebugSession.dispose()` 先置 `disposed` 再调 `kill()` 导致从不终止存活子进程（握手失败会泄漏引擎进程）→ 先 kill 再置位，并在移除监听后补挂空 `error` 监听。
- `readOutput()` 在未换行缓冲内续读时重复吐出头部，且共享 `TextDecoder` 的 `stream:true` 会串字节 → 按字节切片、去掉流式解码。
- `recentOutput()` / `recentStderr()` 对单条超长最新行不裁剪 → 取末尾字节并加 `…` 前缀，守住 ≤16 KB 快照契约。
- 批量 `actions` 的 item notes 在顶层重复渲染 → 只保留在 `results[i].notes`。
- 未读守卫固定 50 条窗口会漏掉最早的未读 `wait` / `dialog` → 扫描全部保留事件。
- 落盘文件名同毫秒互相覆盖、`safeFilePart('..')` 可越出目录 → 加计数器、拒绝纯点名。
- 动作前实时 `state` 读失败时静默用缓存基线误报「动作未生效」→ 明确标注并抑制强结论；`status` 读失败补说明。
- `imageAttach`：`requestHeader()` 异常穿透、`pngDimensions` 不校验 `IHDR` → 降级为说明并校验首块类型。

### 验证

- `npm run typecheck`：0 错误。
- `npm test`：**502 tests / 497 pass / 5 skipped / 0 fail / 106 suites**
  （跳过项为 2 条 `ERATW_GAMEDIR` 语料闸 + 3 条 Windows 符号链接权限用例）；相对 0.3.0 的 471 例新增 31 例。
- `npm run build`：成功，`lib/client.js` 40 modules / 255,432 bytes。
- `npm pack --dry-run`：455 个文件，包含预构建 `lib/`、`cordis.patch.yml`、`locale/zh.json`、`icon.svg` 与六份 NOTICE。
- **未做/未验证**：真实 Emuera 进程上重跑新控制契约（仅单测 + fake 子进程）；`imageAttach` 未接截图工具；
  dsh 桌面端实机走查新渲染文案。

## 安装

> `0.4.0` 尚未发布：tag `v0.4.0` 未打，GitHub Release 尚无 `dsh-era-harness-0.4.0.tgz`。当前公开最新
> Release 为 `v0.3.0`；下面的命令在 `v0.4.0` 发布后把版本号换成 `0.4.0` 即可。

1. 下载 Release 的 `dsh-era-harness-0.4.0.tgz`。
2. 桌面版：Plugins（插件）→ Add plugin（添加插件）→ 选中该 `.tgz`。
3. CLI：

   ```sh
   npx @deepseek-ai/dsh plugin --profile web add "https://github.com/1438998005/dsh-era-harness/releases/download/v0.4.0/dsh-era-harness-0.4.0.tgz"
   npx @deepseek-ai/dsh --profile web --dump-config
   ```

安装后**开新会话**，在模式下拉里选 `Era 编辑模式 · 本体侧`、`Era 编辑模式 · 口上侧`
或 `Era 编辑模式 · 权限全开`。已有会话不会切换模式。

> 不要用 Release 页自动生成的 “Source code” 压缩包；它没有 `lib/`，安装后会加载失败。
> tarball 已带预构建 `lib/`，不需要 `npm install`、`prepare` 或 `allowBuilds`。

## 前提与限制

- dsh `>=0.2.0 <0.5.0`；已在 `0.3.0-rc.2` 与 `0.4.0-rc.2` 上验证（2026-12-14 / 2027-01-01）。
- Windows 10/11 为完整支持；`era_selftest` 的隐藏窗口和 `era_game_start` 需要本机
  `Emuera.exe`。只读、编辑、符号、日志与 Client UI 不依赖特定游戏引擎。
- 需要自备 eraTW / Emuera 工程；插件不附带游戏本体或引擎，也不携带游戏脚本正文或素材。
- 引擎控制的新契约（`stateAfter` / 超时降级 / 未读守卫 / 增量输出 / 批量动作）尚未在真实 Emuera 进程上
  重跑验证；`era_selftest` 的隐藏窗口仍是过渡方案（需要交互式桌面，不是真正无头）。
- 图像附件模块 `imageAttach` 只是范式模块，当前没有任何截图生产者；模型视觉能力未接入。
- 一键更新 v1 不支持 `.zip`、分页目录树 API、窗口化合并与 `/era-update` 命令；
  GitGud 源只走 `archive.tar.gz` 端点。
- npm 包 `dsh-era-harness` **尚未发布**；当前公开渠道是 GitHub Release tarball。
- 接口和 preset 配置仍可能调整。问题请提到
  <https://github.com/1438998005/dsh-era-harness/issues>。

## 校验

Release 资产由 GitHub Actions 在 tag 上重新构建并打包；资产摘要可通过 GitHub Releases API 的
`assets[].digest` 核对。
