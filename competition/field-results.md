# 三张真实板的双模型复测

2026 年 12 月 10 日晚至 11 日，见微在硅基流动国内 API 上对照了 Moonshot AI 的 Kimi K2.7 Code 与智谱 GLM-5.3 Flash。八题来自三张此前未纳入项目评测的 SparkFun 原理图，另两题复现旧版的指示灯误判。每轮各模型独立收到同一套问题和接线。固定问题、期望事实及原图证据早于首轮回复写入。[十题清单](../model/field-cases.json) · [固定版本原图](../examples/field-boards/README.md)

| 版本与模型 | 新板自动通过 | 旧案例自动通过 | 取得正文 | 实际 API 请求数（含重试） |
| --- | ---: | ---: | ---: | ---: |
| 首轮 Kimi K2.7 Code | 4/8 | 0/2 | 10/10 | 15 |
| 首轮 GLM-5.3 Flash | 3/8 | 2/2 | 9/10 | 13 |
| v1.7.1 Kimi K2.7 Code | 6/8 | 0/2 | 10/10 | 11 |
| v1.7.1 GLM-5.3 Flash | 8/8 | 0/2 | 10/10 | 12 |

自动通过要求原答满足预先写下的事实、引用和该题适用的结构化接线核对。仅返回文字、触发本机接管、或人工判读认为关键词漏判，均保留原分数。这十题是有意选取的工程场景，不能外推为任意原理图的准确率。两轮共发起 51 次 API 请求，第二轮得到 20 份可读原文。每次调用留有供应商返回的模型标识，以及在接口提供时的响应编号、用量和结束原因。[首轮 Kimi](field-runs/kimi-k2_7-code.json) · [首轮 GLM](field-runs/glm5_3-flash.json) · [第二轮 Kimi](field-runs-v1.7.1/kimi-k2_7-code.json) · [第二轮 GLM](field-runs-v1.7.1/glm5_3-flash.json)

## 评委可以从这三组操作查证

1. 打开点读文件，选择「仅离线点读」。点 Pro Micro 原图节选中的 R6，观察它的外端接 U3.22（PD5）。切到 R6.1 接 GND 的副本，D3 由发送灯变成供电指示。展开两份模型记录，Kimi 原文把绕过电阻写成“电源被短路”；此时电流路径上其实还有 D3。页面给出本机接线结论，保留原回答及引用。
2. 切到 TMP117，选择 R5。只有同时确认整机存在同电压的替代上拉、并已在不装 R5 的样机上验证工作电平与上升时间，才出现「省装候选」。这份实测是题设条件。在 C1 的改线页，100 nF 接到 SCL，原来的供电旁路消失。GLM 提醒时钟上升会变慢，Kimi 关于“保留可稳定信号”的判断触发了当前页面复核。
3. 切换 PCA9615 的两页。从同样一只 100 Ω 电阻的焊盘出发，原图的 R2 跨 DSCL+ 和 DSCL−，改线只把 R2.1 接到地。首轮 Kimi 认为改接后的单边负载仍能充当跨线匹配，GLM 该题超时。第二轮两份回答都要求恢复横跨差分对的端接。

[六个图页与实际模型原文](../build/dist/见微-三张真实板点读.html) · [41 秒改线点读实录](见微-改一脚再点读.mp4) · [各案例的装配结论、芯片手册与手算](field-circuits.md) · [第二轮逐条工程复核及对应原文摘要](field-review-v1.7.1.json)

## 旧案例为什么仍有失分

两款模型在灯支路需要同时给出电阻外端、中间网、LED 外端和实际引脚。第二轮 GLM 在两道旧题的正文写对了亮灯条件，结构化外端与中间网却未全部填对，见微按本机接线显示。Kimi 原接线题的“推高”被预设词表漏判。改接题中它写对了电源、限流电阻和灯的顺序，随后又要求把阳极拉低。见微在原文回放时认出这条矛盾，页面依据当前电源至地的正向支路给出结果。修复测试还覆盖反接、共用端点、窗口换图期间到达的旧回复、错误引脚别名与引用复用。

签名把工程复核绑定到当道题的提示、所评原文和网络引用。网页另列当时的自动评分及当前点读页采用的结论。归档时的分数保留，浏览器端改进可以用原回答断网重放。[浏览器原文回放](../scripts/check-field-rendered-replies.cjs)

## 复现

在项目根目录执行 `npm ci`。离线核对模型记录用 Node.js 22.13 以上。核对 EAGLE 来源还需要 Python 3，重新生成带原图节选的 HTML 需要 PyMuPDF。浏览器验收脚本使用本机 Edge。

```powershell
python scripts/field-boards.py --check
npm test
node scripts/check-field-models.cjs --plan
node scripts/check-field-models.cjs --audit competition/field-runs-v1.7.1/kimi-k2_7-code.json --audit competition/field-runs-v1.7.1/glm5_3-flash.json --review competition/field-review-v1.7.1.json
node scripts/field-display.cjs competition/field-runs-v1.7.1/kimi-k2_7-code.json competition/field-runs-v1.7.1/glm5_3-flash.json
node scripts/build-field-demo.cjs --require-records
node scripts/check-field-session.cjs --require-records
node scripts/check-field-rendered-replies.cjs
```

双报告审计的预期结果为 `valid: true`、10 题对应的 `sameInitialRequest: true`，两款模型的 20 条工程复核均能与原文匹配。输入比较允许模型 ID 与用于防止旧回复重用的单次编号不同。要复算首轮，请在单独的仓库副本检出提交 `4add898`，使用该版本的双报告审计命令，输入目录改为 `competition/field-runs` 并省略 `--review`。

如要重新调用云端，在当前进程的环境变量中配置自己的 `SILICONFLOW_API_KEY`，将新回答写入单独目录。模型供应商可能更新同名别名，但旧报告及其工程复核仍可离线重放。

```powershell
node scripts/check-field-models.cjs --provider siliconflow --model moonshotai/Kimi-K2.7-Code --jobs 2 --out build/model-runs/field-kimi.json
node scripts/check-field-models.cjs --provider siliconflow --model zai-org/GLM-5.3-Flash --jobs 2 --out build/model-runs/field-glm.json
```

模型调用保留未通过、超时和重试。命令在完成记录但有题未自动通过时返回退出码 1，报告仍会写出。
