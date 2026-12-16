# 见微 v2.7.0 陌生原理图复测说明

[实测报告](../../competition/v2.7.0.md) · [百图复核页](../../build/dist/v2.7.0/jianwei-review.html) · [错误注入及型号去重](../../competition/audit-v2.7.0.json)

希望直接看实例时，打开复核页，选择第二组 T36、T07 和 T47，可以分别看到模型补对、双方一起答错、意见不一致三种结果。此页可断网使用。下面的复跑适合希望检查判分和输入的开发者。

## 一组用于开发，一组用于验证

| 记录 | 冻结的识别程序 | 本机首测 | 联合首测 |
| --- | --- | ---: | ---: |
| 第一组 | [第一次识别代码](v270-src.zip) | [34/50](../../competition/blind-v2.7.0-first.json) | [39/50](../../competition/attempts-v2.7.0.json) |
| 第二组 | [改进后代码](final-src.zip) | [40/50](../../competition/confirmation-v2.7.0-first.json) | [45/50](../../competition/consult-v2.7.0-first.json) |

[旧版快照](v260-src.zip)在相同题目上分别通过 12 和 14 题。开发时参考了第一组错题，在第一组取得的 [50/50](../../competition/blind-v2.7.0-retest.json) 单列为复测。第二组使用不同的识别程序和在线策略，两组保留各自的分母。复跑历史结果不会产生新的盲测成绩。

## 选图与封存

1. [候选清单](pool.json)含 537 个 Adafruit 和 SparkFun 公开仓库。按 `SHA256("jianwei-v270/" + 组织名 + "/" + 仓库名)` 升序排列。[抽样程序](../../scripts/draw-270.py)按顺序读取可导入的 EAGLE 原理图，排除与既有测试重复的仓库和原图摘要。每个仓库最多入选一张图。前 58 个候选入选 50 张，[第二组](../../scripts/confirmation-270.py)继续检查后续 60 个候选，入选 50 张。两个抽样日志分别在 [draw.json](draw.json) 和 [confirmation/draw.json](confirmation/draw.json)。
2. 图上须有 5 至 180 个元件。选取连接不同网络最多且至少连接 4 个网络的 U 或 IC，同数时按位号字符串升序选择。每题的仓库、提交、图纸路径、文件摘要与目标位号见[第一组清单](boards.json)及[第二组清单](confirmation/boards.json)。拿到结果后没有按分数换图。
3. 每组先固定识别程序和抽样输入，再标注目标用途，首测前将标签也纳入校验。分别见第一组的[输入摘要](inputs.sha256)、[标签](labels.json)、[判分校验](protocol.sha256)，第二组的[输入摘要](confirmation/inputs.sha256)、[标签](confirmation/labels.json)、[判分校验](confirmation/protocol.sha256)。摘要用于发现文件变化。这是项目内部标注的公开样本，模型训练中也可能出现过这些图纸。
4. 沿用 [inspect 函数](../../scripts/bench-260.cjs)。初学者和工程师两份讲解都要命中预先标注的用途词。证据行须在至少两个不同网络上正确写出目标位号、脚号与网名，每个网络须存在有效对端，卡片须已完成用途说明。沿用已覆盖类别的词表，新增类别单独记录。分数只衡量目标器件的用途与接线证据，无法证明整板电气正确。

## 怎样复算模型对照

第一组为全量三模型对照。[原始评分程序](../../scripts/score-270.cjs)要求回包完整。千问有中断，实际使用[分批记录](transport.json)和[缺答处理](../../scripts/attempts-270.cjs)复算。完整回答沿用原有核对和选择规则。未答题计入该模型的分母并判为未通过。首轮和补取后的成绩分开列出，补取记录不会覆盖首轮。

第二组按[固定条件](../../scripts/consult-270.cjs)从本机结果中选出 11 题。DeepSeek 和 GLM 分别作答，均需通过真实引脚和网络检查。用途一致且本机仍待补充时，才采用模型简述。其余题目保留本机结果。核对时可查看[第一组归档](../../competition/cross-v2.7.0/)和[第二组归档](../../competition/consult-v2.7.0/)。归档保留筛选后的回答、模型名、选项、摘要和可获得的用量。

[审计脚本](../../scripts/audit-270.cjs)还会故意更换网络、编造脚号和重复同一网络，并检查程序是否拒绝。目标型号去重按字符串去除首尾空格、统一大写后比较，属于事后分析。相近型号和不同后缀仍可能分开计数。

## 在 Windows 上复跑

使用包含本版源码与归档的项目目录、Node.js 22.13 或更新版本、Python 3.10 或更新版本。首次安装依赖和下载公开原图需要网络。打开 PowerShell，在仓库根目录执行以下命令。下载程序按提交读取文件并校验 SHA-256，缓存放在 `build/host/qa-260`，后两份旧图用于型号去重。

```powershell
npm ci
python -B scripts/unseen-270.py --download | Out-Null
python -B scripts/confirmation-270.py --download | Out-Null
python -B scripts/unseen-260.py --download | Out-Null
python -B scripts/holdout-260.py --download | Out-Null
npm test
npm run check:v270
```

已有依赖和原图缓存时可直接运行最后两行。`check:v270` 核对快照、标签、当前源代码、两组首次成绩、分批缺答、错误注入及复核页，读取本地模型记录，无需 API 密钥，也不会发起付费推理。复核页缺失时可运行 `node scripts/build-review-270.cjs` 重建。若需浏览器检查，准备好本版示例文件和 Windows Edge 后运行 `npm run check:v270:browser`。浏览器测试用固定回答验证交互，线上请求的证据在两组回包归档中。

复跑时无需使用 `--live`、`--record`、`--first`、`--freeze` 或 `--draw`。这些参数用于发起新请求或建立记录。

## 本机索引的来源

[生成脚本](../../scripts/chip-library.py)从 [KiCad 符号库](https://gitlab.com/kicad/libraries/kicad-symbols)提取单一用途的型号和符合厂商域名条件的 PDF 地址。运行 `python -B scripts/chip-library.py --download` 可下载 [Debian 的 9.0.8 源码归档](https://deb.debian.org/debian/pool/main/k/kicad-symbols/kicad-symbols_9.0.8.orig.tar.xz)，比较归档摘要后重新生成数据并在内存中与[本机索引](../../src/chip-index.ts)核对。详见[许可说明](../../THIRD-PARTY-NOTICES.txt)和 [KiCad 库许可](https://www.kicad.org/libraries/license/)。收录地址不代表已逐份阅读文档或验证每个链接仍可用。
