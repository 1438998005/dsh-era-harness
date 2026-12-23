import type { GuideArticle } from '../types.ts'

const VERIFIED_PLAN = '按已批准计划 §7 的裁剪版设计编写；接口名以实际交付为准（2026-12-23）'

/** 流程与进阶（workflow）：更新、专属知识库、全局记忆与调试。 */
export const ARTICLES_WORKFLOW: readonly GuideArticle[] = [
  {
    id: 'update-eratw',
    title: '一键更新 eraTW：检查 → 计划 → 冲突 → 应用 → 回滚',
    category: 'workflow',
    summary: '更新工具先检查上游并列出冲突，确认后才备份并应用；任何时候都可回滚到更新前。',
    relatedIds: ['version-update-notes', 'backup-and-undo', 'approval-and-boundary'],
    verified: VERIFIED_PLAN,
    credits: ['old-era-harness'],
    body: `## 它解决什么
eraTW 的上游整合包会持续更新，而你的工程里通常有自己的改动。手动覆盖最容易丢本地修改或把编码搞乱，所以本插件提供「先计划、再确认、可回滚」的更新流程。

## 五个阶段
1. **检查更新**（\`era_update_check\`）：读取当前工程版本与上游信息，报告是否有新版本；只读，不改文件。
2. **生成计划**：列出将新增/替换/跳过的文件，以及**本地改动与上游冲突**的文件清单；此时仍不写盘。
3. **处理冲突**：冲突文件不会自动覆盖。让 AI 把两边差异讲清楚，由你决定保留本地、采用上游或逐处合并。
4. **应用更新**（\`era_update_apply\`）：先把受影响文件备份到 \`_备份/update_backup_<日期>_<时间>_...\` 下，再写入新版本；会请求确认。
5. **回滚**（\`era_update_rollback\`）：用更新前备份恢复到应用前状态；确认前会说明会覆盖哪些文件。

## 三个工具与两个入口
- **工具**：\`era_update_check\` / \`era_update_apply\` / \`era_update_rollback\`，只在 Era 模式可用。
- **界面**：Era 工作台的「游戏更新」板块提供检查、本地源检查、应用、回滚四张提示词卡（只填入输入框或复制，不直接写盘）；会话里也可直接说「检查一下 eraTW 有没有更新」。

## 为什么更新要留备份
- 更新后的合并结果不一定一次就对：可能漏了编码、漏了变量迁移，或者某个口上与新版契约冲突。
- 有了带清单的备份，「回滚」是一个确定性操作，而不是重新找一份旧包。

## 常见问题
- **更新后改了没生效**：看是否需要重启引擎或清 \`lazyloading.bin\`；不是备份丢了。
- **回滚后又想保留某个本地改动**：先回滚，再让 AI 用 \`era_undo_edit\` 或重新改那一处。
- **更新状态文件在哪**：工程根 \`.era-harness/update-state.json\`（新旧版本共享该状态格式）。`,
  },
  {
    id: 'knowledge-base',
    title: '专属知识库：把工程自己的约定记下来，让 AI 每次参考',
    category: 'workflow',
    summary: '专属知识库放 <workspace>/.era-harness/knowledge/，按 slug 存 Markdown；只注入索引（≤4KB），非铁律。',
    relatedIds: ['global-memory', 'structure-and-knowledge', 'first-chat'],
    verified: VERIFIED_PLAN,
    credits: ['old-era-harness'],
    body: `## 它是什么
内嵌的 8 条知识讲的是 eraTW 的通用约定；**专属知识库**记录你这个工程自己的东西：目录习惯、自定义流程、口上命名规则、踩过的坑。

## 放在哪
- 位置：\`<工作区根>/.era-harness/knowledge/<slug>/\`。
- 每个库一个 slug 目录，里面通常有：
  - \`kb.json\`：库的元数据（名称、说明、启用状态、更新时间等）；
  - \`index.md\`：索引，一行一条，带 \`相对路径:行号\` 方便定位；
  - 若干 \`.md\` 分片：真正的笔记正文。
- \`.era-harness\` 是受保护目录：更新器不会把它当普通文件合并/删除。

## 索引怎么被使用
- 每次组装提示词时，**只注入已启用知识库的索引摘要**（上限约 4KB，超出截断）；正文不会整库塞进上下文。
- 索引在提示词里标注为「**参考，不是铁律**」：遇到冲突以当前代码与用户指令为准。
- AI 需要细节时再用 \`era_kb_list\` 列库、\`era_kb_read\` 读分片。

## 怎么建库
1. 打开 Era 工作台 → 专属知识库，先用「查看已有知识库」提示词卡让 AI 调 \`era_kb_list\`，或直接预填建库提示词。
2. 推荐用 **权限全开** 会话建库（需要写入工作区根下的 \`.era-harness/knowledge/\`，普通模式可能受工作区限制）。
3. 让 AI 扫一遍工程，把目录结构、命名约定、重要流程按主题写成 Markdown，并生成 \`index.md\`。

## 管理
- Era 工作台只提供提示词卡，不直接显示库列表或开关表单：查看/读分片由 AI 调 \`era_kb_list\` / \`era_kb_read\`，修改 \`kb.json\` 的 \`enabled\` 或删除库走普通文件工具（写盘会审批）或由你手动操作；关闭某个库后它的索引不再注入，但文件保留。
- 专属知识库是跨会话的；全局记忆（下一篇）是跨项目的个人偏好，两者别混。`,
  },
  {
    id: 'global-memory',
    title: '全局记忆：让 AI 记住你的长期偏好与项目位置',
    category: 'workflow',
    summary: '全局记忆是跨项目小笔记（最多 50 条、每条 200 字，注入 ≤4KB），存 DSH_HOME/era-harness/global-memory.json。',
    relatedIds: ['knowledge-base', 'first-chat', 'set-game-root'],
    verified: VERIFIED_PLAN,
    credits: ['old-era-harness'],
    body: `## 它是什么
你在不同工程里反复告诉 AI 的同一件事（例如「我的 eraTW 工程都在 D:\\...」「我习惯先看 dryRun」「口上命名喜欢带 K 编号」），存成**全局记忆**后，在任意 Era 会话里都会被参考。

## 边界与上限
- 最多 **50 条**；每条内容 **≤ 200 字**；每次注入提示词的总量 **≤ 4KB**（超出按顺序截断）。
- 只注入到 **Era 三个模式的会话**；标准模式等非 Era 会话不读取、不注入。
- 存储在 \`DSH_HOME/era-harness/global-memory.json\`（默认 \`C:\\Users\\<你>\\.dsh\\era-harness\\global-memory.json\`），采用临时文件 + 重命名原子写，不怕半截写入。
- 目前没有独立设置页；在 Era 工作台 → 全局记忆 板块预填提示词，或让 AI 调 \`era_memory\` 管理。

## 怎么操作
- **添加/更新**：对 AI 说「记住：……（改成短句）」，或使用 Era 工作台「全局记忆」板块的提示词卡；工具是 \`era_memory\`（action: list / add / update / remove）。
- **查看**：让 AI 调 \`era_memory(action:'list')\`，或点「查看全局记忆」提示词卡。
- **删除**：先 list 查条目 id，再让 AI 调 \`era_memory(action:'remove', id)\`；没有一键清空，删到空即可。不会自动学习——只保存你明确让它记的内容。

## 和专属知识库的区别
| | 全局记忆 | 专属知识库 |
|---|---|---|
| 范围 | 跨项目、跨工作区 | 绑定某个工作区工程 |
| 内容 | 个人偏好、常用路径、工作习惯 | 工程自己的结构与约定 |
| 大小 | 50 条 / 每条 200 字 / 注入 ≤4KB | 索引注入 ≤4KB，分片按需读 |
| 位置 | \`DSH_HOME/era-harness/\` | \`<工作区根>/.era-harness/knowledge/\` |`,
  },
  {
    id: 'cli-debug',
    title: 'CliDebug 调试通道：不靠猜地看引擎执行到哪',
    category: 'workflow',
    summary: 'era_game_start 可带 CliDebug 调试开关产出 JSONL 事件流；era_game_control 负责查询状态与干净退出。',
    relatedIds: ['engine-start-selftest', 'read-logs', 'edit-workflow'],
    verified: '对照 src/domain/engine/clidebug.ts、sessions.ts 与 game.ts 工具核对于 2026-12-23',
    credits: ['old-era-harness'],
    body: `## 它解决什么问题
仅看 \`Emuera.log\` 很难知道「某个事件为什么没触发」「当前停在哪个函数」。CliDebug 让引擎与外部通过结构化消息通话，把执行过程变成可读的 JSONL 事件。

## 怎么开始
1. 让 AI 调 \`era_game_start\`，在参数里启用调试模式（或指定引擎可执行文件）；确认时留意「会写存档/日志/缓存」的副作用说明。
2. 启动成功后得到调试会话 id；期间引擎产生的每条事件按行写入 JSONL。
3. 用 \`era_game_control\` 查询状态、发送只读命令或结束会话；让 AI 用 \`era_log_diagnose\` / 直接读取事件片段来分析。

## 事件流怎么读
- 每条是一行 JSON，通常带事件类型、函数/标签名、参数与时间。
- 关注「最后几条」：程序卡住或分支没走到时，末尾事件往往给出所在函数。
- 大日志只看有界片段；不要整份粘贴进对话。

## 注意事项
- 调试模式仍然可能按引擎自身行为写存档与缓存；不要在正式存档上做破坏性实验。
- 用完让 AI 发退出命令，确认没有残留 Emuera 进程占用文件。
- 如果只是语法小改，不一定需要开调试：先看结构告警与 \`era_selftest\` 结果。`,
  },
  {
    id: 'profiles-and-config',
    title: '工程画像与配置：era_profile 能告诉你什么',
    category: 'workflow',
    summary: 'era_profile 读取工程画像（版本、目录、口上约定等）；配置项分插件行配置（gameRoot 等）与 dsh 宿主配置，不要混在一起。',
    relatedIds: ['set-game-root', 'project-structure', 'install-three-steps'],
    verified: '对照 src/tools/profile.ts、src/config.ts 与 profile 域模型核对于 2026-12-23',
    credits: ['old-era-harness'],
    body: `## era_profile：工程的“身份证”
- 读取/生成工程画像：包括版本相关声明（如 \`ERB/DIM.ERH\` 中的版本标记）、目录布局、口上约定、引擎可执行文件等。
- 用途：让 AI 不必每次从零扫工程；你也可以看它确认 AI 对工程的理解是否正确。
- 如果画像与现场不符（例如你刚升级了游戏），让 AI 重新生成/刷新，并说明依据。

## 两类配置别混
1. **本插件（dsh-era-harness）行配置**：在插件页对应「era-tools」行里，字段有
   - \`gameRoot\`：工程根路径；
   - \`identity\`：self / persona / unrestricted（三套预设各默认一个）；
   - \`personaRoots\`：额外的口上目录（可选）；
   - \`requireWriteApproval\`：是否逐条写盘确认；
   - \`maxBytes\` / \`maxLogBytes\` / \`baselineDir\`：读取上限、日志上限与备份目录（一般不改）。
2. **dsh 宿主自己的配置**：模型、界面主题、插件管理相关等，在宿主设置/插件页里；本插件不往设置里加页面。

## 常见问题
- **改了配置没生效**：配置是整行替换而非深合并，重述该行所有字段；改完新开会话或重启宿主。
- **era_profile 显示旧版本**：看现场文件为准，让 AI 重新解析 \`DIM.ERH\`。`,
  },
]