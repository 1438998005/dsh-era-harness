# dsh-era-harness 0.3.0

面向 eraTW / Emuera 的 DeepSeek Harness 插件更新：完成一次外部 Era 插件 / 工具生态审计，
落地三项高价值能力，加固 ERB 写盘链路，并为 Era 工作台加入可切换的外观皮肤（默认跟随宿主，
只在 Era 会话生效）。工具总数仍为 **23 个**（无新工具，扩展既有工具契约）。

## 本次变更

### 新增

- **`CALLSHARP` 插件方法解析（`era_symbols`）**：支持 Emuera.EM/EE 的 C# DLL 插件机制。
  - 每次构建只读扫描 `<gameRoot>/plugins`（或 `Plugins`）顶层带 `PluginManifest` 标记的 DLL
    （单文件 ≤64 MB、最多 64 个，**不加载、不执行**），从元数据字符串用启发式提取候选方法名
    （`FooMethod` → `FOO` 干名及「token 前缀 + 干名」组合，大小写不敏感）；
  - 引用类别新增 `sharp`；`era_symbols stats` 新增 `pluginDlls` / `pluginMethodCount` /
    `pluginDir` 字段与文本行；命中插件候选名的 `CALLSHARP` 不再算死引用；`find` 区分
    「插件 DLL 提供」/「引擎内建」/「未定义」；
  - 目标工程（`Emuera_skiaV19.0.1_x64.exe`，4,752 个 `.erb/.erh`）实测：`CALLSHARP` 死引用
    **37 → 0**，总死引用 **69 → 32**（剩余为该版本真实死引用）。
- **内建名表兜底（`era_reference` / `era_search_reference` / `era_symbols find`）**：
  内嵌 `Poboking/emuera-lsp`（MIT）的内建名表——331 个内建函数（返回类型 / 参数个数上下限）与
  315 个内建语句名。快照未命中但命中内建表时返回「内建表确认：…」（`era_reference` 新增
  `builtin` 输出字段）；快照命中时仍以原快照为准。该表只含 core-vm 注册表信息，不含 EM+EE 新指令
  与说明正文。
- **块嵌套配对告警（`era_edit_erb` 结构告警）**：`analyzeStructure` 新增 `mismatches`
  （`kind: mismatch | stray | unclosed`），`StructureWarning.kind` 新增 `pair`。可发现「计数
  平衡但交叉嵌套」「错闭词」「杂散闭词」，覆盖 `TRYCATCH` / `ENDTRYCATCH`；按签名计数只报编辑后
  新增的问题，已有同标签 `block` 告警时不重复报。
- **写盘链路加固（`era_edit_erb` / `era_undo`）**：
  - **stale-source 守卫**：写入前按读取时的 SHA-256 校验源文件，被他人改动则拒绝（`ERA_WRITE_STALE_SOURCE`）；
  - **写后回读校验**：写入 / 撤销后从磁盘回读比对字节，不一致自动回滚并报 `ERA_WRITE_VERIFY_FAILED`；
    结果新增 `sha256`、`verified` 字段，文本输出 `verified: sha256 … (read back from disk)`；
  - **CP932 字节级 splice**：CP932 文件只重编码实际改动的行，未改动行（含 NEC/IBM 重复映射字符）
    保持原始字节；无法安全映射时 fail-closed（`ERA_WRITE_ENCODING_DRIFT`）。
- **第三方声明**：新增 `NOTICE-erabasic-analyze.md`（块配对规则移植，MIT OR Apache-2.0 按 MIT 署名）
  与 `NOTICE-emuera-em.md`（`CALLSHARP` 行为重实现参考，Emuera 许可，未复制源码）；
  `NOTICE-emuera-lsp.md` 追加内建名表数据节。分发包现含六份 NOTICE。

### 前端主题与外观皮肤

- **四套皮肤**：默认 `host` 跟随宿主亮/暗；三套角色皮肤 `reimu-night`（博丽 · 朱夜）、
  `reimu-day`（博丽 · 本殿白）、`marisa-night`（魔理沙 · 星夜）整层覆盖 Era 工作台 / 首启弹窗 /
  起手区的 38 个 `--era-*` 变量与遮罩，角色纹章（三横线 / 鸟居 / 星形自绘 SVG）随皮肤切换。
  皮肤配色与纹章均为原创自绘，与东方 Project 官方无关联。
- **只在 Era 会话生效**：`data-era-skin` 属性由 Era 会话表面挂载时申请、卸载时释放（引用计数）；
  切回标准模式后 `<html>`/`<body>` 不残留皮肤属性、宿主界面保持原样，只记住用户显式选过的皮肤。
- **切换入口**：工作台顶栏皮肤按钮（色板圆点 + 当前皮肤名 + 下拉菜单）与首启弹窗底部「外观」chip；
  菜单支持键盘操作（打开聚焦当前项、↑/↓ 循环、Home/End、Esc 与选中后焦点归还触发按钮）。
- **主题分层**：`.era-ui` 把 `--era-*` 映射到宿主 `--dsw-alias-*` token，`radius.*` / `font.*`
  也经 `--era-radius-*` / `--era-font` / `--era-mono` 解析；组件只消费 `--era-*` / `color.*`。
- **修复**：首启弹窗遮罩补挂 `.era-ui` 使各皮肤 `--era-mask` 真正生效；调亮三套皮肤
  `--era-faint` 并把 `--era-dimmed` 对齐到 faint，所有文字-背景配对 ≥ 4.5；激活 chip 计数不再做
  透明度淡化（原先在 `reimu-day` 上仅 4.02）；存储写入失败时内存中的皮肤选择优先于旧存储值。

### 参考数据与鸣谢（2027-01-01）

- 离线指令快照从 `emuera.sk.doc@41451be6` 增量同步到 **`ab05a985`**（2027-01-01）：新增 6 条 `AUDIO_*`（skia）指令，更新 `VARSET` / `THROW` / `Emuera/system_flow` / `Emuera/HTML_PRINT#DIV` / `tutorial/html-syntax`；规模 **410 条 / 740 个原始名字（716 可解析）**。
- 借兄弟项目 `era-harness-core` 同锚点快照全量交叉验证，修复 2 处老快照转换缺陷：`MATH_EXTENSION` 补齐 9 个 Skia 数学函数（14 名字 / 13 签名）、`tutorial/event-functions` 清空误解析签名并补回标题系统函数表；`ROUND` 已进快照，兜底例子换用 `EXPONENT` / `ADDSPCHARA`。
- `README.md` 新增「鸣谢」节，登记 eraTW 本体、emuera.sk.doc、Emuera 各变体与工具链的上游仓库与作者。

### 宿主兼容性跟进（2027-01-01）

- 正式跟进 dsh `0.4.0-rc.2`：`engines.dsh` 放宽为 `>=0.2.0 <0.5.0`；peerDeps `cordis ~4.3.0` / `dsh-tools 0.4.0-rc.2` / `schemastery ~3.21.0`，devDeps 九个 `@deepseek-ai/dsh-*` 包同步 `0.4.0-rc.2`。类型层 strict 全量 0 错误、隔离宿主实测加载零告警。
- `tsconfig.json` 的 `skipLibCheck` 由 `false` 改 `true`：上游 `@deepseek-ai/dsh-llm` 0.4.0-rc.2 的 `.d.ts` 自带 TS2308（`MessageSourceMap` 双源导出），上游缺陷不应阻塞本包编译；本包源码检查不受影响，上游修复后可改回。

### 改进与修复

- 修复 `era_symbols` 在含插件 DLL 的工程上把 `CALLSHARP` 方法全部误报为死引用的问题。
- `era_reference` 未命中时不再只给「找不到」，而是区分为「快照缺席但确为引擎内建名」并给出一句
  元数据确认；`era_symbols find` 对引擎内建名给出明确提示。
- `era_edit_erb` 结构告警扩展 `pair` 类：编辑引入交叉嵌套或错闭词时给出告警（原有 `block` /
  `bracket` / `logical` 保留）。
- 更正 `README.md` 已知限制：插件 DLL 扫描每次构建都会重新执行（不进逐文件缓存），替换或新增
  插件 DLL 后无需 `refresh` 即在下次调用生效。
- 代码许可由 MIT-NC 升级为 **MITNC-1.1**（MIT + No Capture，SPDX `LicenseRef-MITNC-1.1`；source-available，非 OSI 开源）；`engines.dsh` 放宽至 `>=0.2.0 <0.5.0` 并对齐 dsh 0.4.0-rc.2。

### 验证

- `npm run typecheck`：0 错误。
- `npm test`：**471 tests / 466 pass / 5 skipped / 0 fail / 100 suites**
  （跳过项为 2 条 `ERATW_GAMEDIR` 语料闸 + 3 条 Windows 符号链接权限用例）；相对 0.2.0 的
  430 例新增 41 例（其中前端主题/皮肤 20 例）。
- 语料闸（真实目标工程，4,752 个文件）：2/2 通过；全量配对问题 0。
- `npm run build`：成功，`lib/client.js` 40 modules / 255,432 bytes。
- `npm pack --dry-run`：450 个文件，包含预构建 `lib/`、`cordis.patch.yml`、`locale/zh.json` 与
  六份 NOTICE。
- 隔离 Web 走查（dsh `0.3.0-rc.2` + 无头 Chrome）：四套皮肤 × 宿主亮/暗、工作台五板块与首启弹窗
  渲染后逐页审计可见文字对比度，最低 4.72、0 失败、0 控制台错误；标准模式隔离与皮肤切换器键盘
  焦点回归通过。

## 安装

1. 下载本 Release 的 `dsh-era-harness-0.3.0.tgz`。
2. 桌面版：Plugins（插件）→ Add plugin（添加插件）→ 选中该 `.tgz`。
3. CLI：

   ```sh
   npx @deepseek-ai/dsh plugin --profile web add "https://github.com/1438998005/dsh-era-harness/releases/latest/download/dsh-era-harness-0.3.0.tgz"
   npx @deepseek-ai/dsh --profile web --dump-config
   ```

安装后**开新会话**，在模式下拉里选 `Era 编辑模式 · 本体侧`、`Era 编辑模式 · 口上侧`
或 `Era 编辑模式 · 权限全开`。已有会话不会切换模式。右栏「Era 工作台」五板块与首启弹窗
会在 Era 会话中出现。外观默认跟随宿主，可在工作台右上角皮肤按钮或首启弹窗底部「外观」行
切换 `跟随宿主 / 博丽 · 朱夜 / 博丽 · 本殿白 / 魔理沙 · 星夜`；切回标准模式后宿主界面保持原样。

> 已在用 `0.2.0` 或更早版本的用户：用上面的新 tarball 再装一次，重启 dsh 并开新会话即可。

> 不要用 Release 页自动生成的 “Source code” 压缩包；它没有 `lib/`，安装后会加载失败。
> tarball 已带预构建 `lib/`，不需要 `npm install`、`prepare` 或 `allowBuilds`。

## 前提与限制

- dsh `>=0.2.0 <0.5.0`；已在 `0.3.0-rc.2` 与 `0.4.0-rc.2` 上验证（2026-12-14 / 2027-01-01）。
- Windows 10/11 为完整支持；`era_selftest` 的隐藏窗口和 `era_game_start` 需要本机
  `Emuera.exe`。只读、编辑、符号、日志与 Client UI 不依赖特定游戏引擎。
- 需要自备 eraTW / Emuera 工程；插件不附带游戏本体或引擎，也不携带游戏脚本正文或素材。
- `CALLSHARP` 插件方法解析是静态启发式：只读带 `PluginManifest` 的插件 DLL 元数据，注册名不
  来自类名的插件可能仍报未解析（安全方向）；不加载/不执行第三方 DLL。
- `era_reference` 的内建表兜底只覆盖 emuera-lsp 的 core-vm 注册表（331 函数 / 315 语句名），
  不含 EM+EE 扩展指令与文档正文；参考数据是 410 条精选快照（`emuera.sk.doc@ab05a985`）。
- 一键更新 v1 不支持 `.zip`、分页目录树 API、窗口化合并与 `/era-update` 命令；
  GitGud 源只走 `archive.tar.gz` 端点。
- npm 包 `dsh-era-harness` **尚未发布**；当前公开渠道是 GitHub Release tarball。
- 接口和 preset 配置仍可能调整。问题请提到
  <https://github.com/1438998005/dsh-era-harness/issues>。

## 校验

Release 资产由 GitHub Actions 在 tag 上重新构建并打包；资产摘要可通过 GitHub Releases API 的
`assets[].digest` 核对。