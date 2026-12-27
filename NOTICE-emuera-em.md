# 第三方声明：Emuera.EM/EE 插件（CALLSHARP）语义

本文件声明 `src/domain/symbols/plugins.ts`（`CALLSHARP` 目标解析）所依据的引擎行为来源与许可。
**没有复制 Emuera 源码**；只按 Emuera 许可第 1、2 条署名，并在此明示这是相关行为的重新实现。

## 来源

| 项 | 内容 |
|---|---|
| 上游仓库 | <https://gitlab.com/EvilMask/emuera.em>（Emuera.EM/EE，EEv56/57） |
| 版本 | `master` commit `9608cf62feee531778dc2a7360937cfa8e3817bd`（2026-10-31，`release:EEv57`） |
| 参考文件 | `Readme/License/Emuera.LICENSE.txt`、`Emuera/Runtime/Utils/PluginSystem/PluginManager.cs`（插件目录、`PluginManifest` 类型检测、方法名大小写不敏感查找）、`Readme/EmueraEE_readme.txt`（`CALLSHARP` 条目） |
| 参照副本 | <https://github.com/passed1999/era_mcp>（commit `c088b3f9452c2a2dadd1fb9685093f51ee94eb33`，内嵌同源 Emuera.EM/EE 源码并保留 Emuera 许可；该仓库自身无顶层 LICENSE，**未复用其任何代码或二进制**） |
| 上游许可 | Emuera 许可（类 BSD 三条款：可自由使用 / 修改 / 再分发，不得冒称原创、修改须明示；原文见下） |
| 实测对象 | 目标工程 `Emuera_skiaV19.0.1_x64.exe` 的 `plugins/`（2026-12-26 只读） |

## 使用范围与改动

- `src/domain/symbols/plugins.ts`：只读扫描 `<root>/plugins`（或 `Plugins`）下的 `*.dll`，**不加载、不执行**；以 `PluginManifest` 元数据标记筛选插件程序集；从 CLI 元数据字符串推候选方法名（`XxxMethod` → `XXX`，以及「元数据 token 前缀 + 方法干」组合），用于把 `CALLSHARP` 引用从死引用中排除。这是本仓库原创的启发式静态实现，与引擎的运行时反射查找不等价。
- `src/domain/symbols/extract.ts`：`CALLSHARP` 引用类别由 `call` 改为 `sharp`。
- 若插件的注册名不来自类名（例如纯字面量 `Name => "..."` 且与类型名无关），该 `CALLSHARP` 目标可能仍报未解析——这是安全方向，不会把真实死引用藏起来。

## 许可全文（Emuera License）

```text
Copyright (C) 2008- MinorShift, 妊）|дﾟ)の中の人

本ソフトウェアは「現状のまま」で、明示であるか暗黙であるかを問わず、何らの保証もなく提供されます。 本ソフトウェアの使用によって生じるいかなる損害についても、作者は一切の責任を負わないものとします。

以下の制限に従う限り、商用アプリケーションを含めて、本ソフトウェアを任意の目的に使用し、自由に改変して再頒布することをすべての人に許可します。

1.本ソフトウェアの出自について虚偽の表示をしてはなりません。あなたがオリジナルのソフトウェアを作成したと主張してはなりません。 あなたが本ソフトウェアを製品内で使用する場合、製品の文書に謝辞を入れていただければ幸いですが、必須ではありません。
2.ソースを変更した場合は、そのことを明示しなければなりません。オリジナルのソフトウェアであるという虚偽の表示をしてはなりません。
3.ソースの頒布物から、この表示を削除したり、表示の内容を変更したりしてはなりません。
```