# 见微 v2.8.2 新图抽样与复跑

[逐题复核](../../build/dist/v2.8.2/jianwei-review.html) · [成绩与局限](../../competition/v2.8.2.md) · [逐题判分与错误注入](../../competition/audit-v2.8.2.json)

三组图各有一份独立的代码快照和首次记录。看过前一组的失败后再开发下一版，最后一组留作验收。每次用本组冻结的程序重算，不覆盖旧成绩。

| 批次 | 候选序号，从 1 算起 | 选入 / 查看 | 代码与规则 | 图纸与目标 | 首次离线 |
| --- | --- | ---: | --- | --- | --- |
| v2.8.0 | 119–192 | 50 / 74 | [源码](../validation-280/src.zip) · [封存](../validation-280/frozen.sha256) | [清单](../validation-280/boards.json) · [标签](../validation-280/labels.json) · [摘要](../validation-280/protocol.sha256) | [原文](../../competition/blind-v2.8.0-first.json) |
| v2.8.1 | 193–252 | 50 / 60 | [源码](../validation-281/src.zip) · [封存](../validation-281/frozen.sha256) | [清单](../validation-281/boards.json) · [标签](../validation-281/labels.json) · [摘要](../validation-281/protocol.sha256) | [原文](../../competition/blind-v2.8.1-first.json) |
| v2.8.2 | 253–321 | 50 / 69 | [源码](src.zip) · [封存](frozen.sha256) | [清单](boards.json) · [标签](labels.json) · [摘要](protocol.sha256) | [原文](../../competition/blind-v2.8.2-first.json) |

## 怎样取图

1. 延续 v2.7.0 的 [537 个公开仓库](../validation-270/pool.json)。沿用 [原抽样程序](../../scripts/draw-270.py) 按 `jianwei-v270/` 加仓库全名计算 SHA-256 后的顺序。前 118 个候选已在上次使用。每次先保存程序快照，再按顺序检查候选，取够 50 张就停。
2. 每库按路径排序，取第一张能转换且符合条件的 EAGLE XML 原理图。器件数为 5 至 180，至少有一个 U 或 IC 位号连接四条不同网络。取其中网络数最多的位号，同分按位号排序。板名和预测难度不参与选位号。按仓库名与文件 SHA-256 排除往期题目。程序不做电路拓扑去重，不同板可能沿用同一芯片或相近设计。
3. [第一组](../validation-280/draw.json)遇到一份无法作为 XML 读取的文件，抽样中断。确认该文件的哈希后用[兼容脚本](../../scripts/binary-280.py)将该解析异常归入不合格，再从相同起点按原顺序抽取。[第二组](../validation-281/draw.json)网络中断的候选在取齐后再计入抽样，未因下载失败跳过。第二组和[第三组](draw.json)单列 [第二组非 XML 文件](../validation-281/nonxml.json)与[第三组非 XML 文件](nonxml.json)。不合格的候选不进入评测，已选入的题目不因本机或模型失误移除。
4. 开发者查看原图器件字段和资料后给目标标注用途，在首次计分前封存目标、用途词和新增词条。沿用旧词表及[补充词表](../validation-280/extra-roles.json)。推理和选择回答时不传入答案标签。哈希用于检验文件有无变化，不能单独证明时间顺序或第三方独立性。

## 怎样判分

[同一套检查](../../scripts/bench-260.cjs)要求入门与工程师两段同时命中该题的用途表达式，至少两条独立网络分别有目标位号、脚号和网名同现的证据，原图中还要有有效对端。只要目标卡片仍待补充就不通过。每图计一题，连接正确也可能因用途不明确而丢分。独立模型的回答还要通过[类别与脚号核对](../../scripts/score-270.cjs)，真实证据行由本机按模型所选的脚号和网络编号生成。

在线测试按每 10 题一组，DeepSeek 与 GLM 各自接收相同的公开网表片段、少量相邻器件信息和分类提示。没有发送仓库名、答案文件、离线结论或另一模型的回答。模型可能接触过这些公开工程。联合分由[插件的同一选择逻辑](../../src/cross-review.ts)决定，保留本机说明的题目也在分母内。两模型各自通过、两者同时通过、两者同意采用的类别以及最终联合通过分别统计。日常点击时上下文和提问方式会随工程变化。

[第一组首轮](../../competition/cross-v2.8.0-first.json)和[第二组首轮](../../competition/cross-v2.8.1-first.json)包含未完成请求。恢复时只请求缺失批次，第三组在恢复后首次联网。三组的[回答清单](../../competition/supplement-v2.8.2/)列出了成功记录的哈希。文件名里的 `supplement` 表示统一收集目录，首次与补测请按逐题审计里的 `retry`、`originalPairs` 判断。输出存档保留最终结构化回答、推理开关、用量和摘要，不保留 API 密钥或模型思维过程。

额外两项为事后检查，未用于改分。

- 将 v2.6.0、v2.7.0 各两组及本次三组按先后排序，型号字符串仅去掉两端空白并转大写，同名只保留第一次，跳过空值。该口径会漏掉同件异名，也可能合并不同的通用名称。
- 对每份通过本机结构校验的回答分别交换两个真实网络、捏造脚号、重复同一个脚号及网络。逐个断言被相应的校验拒绝。这里只验证这三类接线错误。

## 在 Windows 复跑

需要本地完整项目、Node.js 22.13 或更高版本、Python 3.10 或更高版本、Git 和 Edge 或 Chrome。先在仓库根目录安装依赖和构建。新环境准备公共输入时需要联网，没有付费模型请求。

```powershell
npm ci
npm run build
$inputs = 'unseen-260','holdout-260','unseen-270','confirmation-270','new-280','new-281','new-282'
foreach ($entry in $inputs) {
    python -B "scripts/$entry.py" --download | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "下载或核对失败 $entry" }
}
```

缓存按文件哈希放在 `build/host/qa-260`。下载遇到中断时重新执行相同命令即可。首次记录、回答存档和程序快照均已随项目保存。准备好输入后，以下命令只回放本机存档。若缺少复核页，生成命令会重建 HTML 并核对已有审计结果。

```powershell
npm test
npm run check:v280
npm run check:v281
node scripts/report-282.cjs --save
npm run check:v282
npm run check:v282:browser
```

最后一组的检查会对照当前 `src` 和冻结快照。继续开发后如需复现旧版，请在对应版本的工作目录中运行。`--check` 不会发起付费调用。复跑只能验证已保存输入产生的成绩，无法保证再次请求远程模型会逐字复现。
