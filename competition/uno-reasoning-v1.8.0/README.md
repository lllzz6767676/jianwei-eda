# UNO 电源灯与共享排阻的推理模型复测

**四份回答都认出了灯珠 ON 可以少焊、整颗排阻 RN4 必须保留。按原厂 PCB 逐项核对，四份回答的省装清单都有多余项。** 天翼在两张图上均追对了供电和串口线路，DeepSeek 在改线图上漏掉了从 USB 接口芯片回流的路径。

2026 年 12 月 11 日经硅基流动国内站实测 `deepseek-ai/DeepSeek-V4.1-Flash` 与 `XingChenAGI/Xing4.1-Preview`。账号的模型目录中有这两个 ID。平台于 10 月 21 日将 DeepSeek 的服务升级为 1017 版，API ID 沿用原名。天翼 Xing4.1 Preview 的平台发布日期为 11 月 27 日。[DeepSeek 版本公告](https://docs.siliconflow.cn/docs/release-notes/overview?release=model-upgrade-deepseek-v41-flash-upgraded-to-deepseek-v41-flash-1017) · [天翼模型资料](https://www.siliconflow.cn/models/XingChenAGI%2FXing4.1-Preview)

> 设备必须保留 USB 上传、双向串口和主控运行，现场、调试和出厂测试都不看这盏灯。根据当前接线，ON 怎样才会亮？可以少焊哪些整颗物料？它和同封装其他电阻各承担什么？

两款模型各自在独立请求中阅读原图与改线网表的节选，只把 ON 的阴极从 GND 移到 IO0。问题、系统指令和两张网表的节选均与历史盲测逐字核对。本轮显式打开 `enable_thinking`，将 `max_tokens` 从历史的 4,096 提到 12,288，温度仍为 0。新旧轮次的差别同时包括模型和推理设置。厂商给出的发布日期、规模及“推理模型”标签用于选型，电路答案另按实际焊盘、同封装关系和信号路径核对。[先于调用固定的判据](criteria.md) · [原厂工程及许可](../../examples/uno-rev3/README.md)

## 四份回答逐题核对

| 模型和图纸 | 对省装清单的核对 | 对接线解释的核对 |
| --- | --- | --- |
| DeepSeek · 原图 | 说可省 ON、保留 RN4，又建议单独留空 RN4 的 C、D 两节。贴上 RN4 后，里面四节会一起装上。 | 找对了两节 1 kΩ 并联给灯供电，配错了两条串口线的端点。 |
| DeepSeek · 改线 | 认出 ON 可省，又把测试焊盘 TP_ONL 列入少焊清单，并有条件地提议去掉 TP_0 和排针 IOL。 | 找到 ON.C 改接 IO0，却断言只有主控主动拉低才亮。它还把串在两颗芯片之间的 RN4A、B 当成了接 +5V 的上拉。 |
| 天翼 · 原图 | 说可省 ON、保留 RN4，又把放弃测试时可省的 TP_ONL 列入回答。该处没有独立物料。 | 正确追出 +5V 经 RN4C、D 和灯珠回地的路径，以及串口两端各自对应的引脚。 |
| 天翼 · 改线 | 保留了整颗 RN4，同样把 TP_ONL 加入可省项。 | 找到 ON.C 改接 IO0，还找出主控以外的回路。USB 接口芯片 U3 的第 9 脚输出低时，电流也可能经 RN4B 流到这个脚。 |

共向 API 发出 6 次请求，覆盖 2 款模型 × 2 张图，得到 4 份可评分正文。DeepSeek 两题各约 8.5 秒，天翼改线题约 3 分 33 秒。天翼原图题第一次等了 5 分 7 秒仍未收到正文，第二次等到 10 分钟超时，两次均无服务端用量回执。第三次仅改为流式接收，约 4 分 9 秒取得完整正文。有正文的答案均按第一次取得的结果评分。两款模型看到了网表中的测试点标记，盲测输入没有包含原厂 PCB 的无焊膏属性，复核时用 PCB 查明了它的实物形态。本轮结论限于 UNO 上这条灯支路。[DeepSeek 两题原文](deepseek.json) · [天翼首轮原文与失败记录](xing.json) · [原图第二次记录](xing-original-retry.json) · [原图第三次流式原文](xing-original-stream.json) · [逐题复核与原文摘要校验](review.json)

## 引脚与采购件

- 原板的电流从 +5V 经 RN4C 与 RN4D 两节并联的 1 kΩ 电阻到 ON.A，再由 ON.C 回到地。两节并联等效 500 Ω。若产品、调试和验收都用不到这盏灯，可以把 ON 的两个焊盘留空。
- RN4 的四节都在同一颗八脚排阻内。A 的 1、8 脚串接 IO1 与 M8TXD，B 的 2、7 脚串接 IO0 与 M8RXD。保留这两条串口线，就要贴整颗 RN4。
- 改接后，ON.C 接到 IO0。主控接收脚处于高阻时，USB 接口芯片 U3.9 输出低电平，仍可经 RN4B 形成回流。灯的实际电流与串口接收脚是否能可靠读低取决于电平和负载。只省 ON 可以断开这条额外的灯负载。
- 原厂 PCB 里，TP_ONL 和 TP_0 均为 `TP-SP` 的单个无焊膏测试焊盘。即使生产不用探针测这两处，物料单也没有两颗可省的零件。IOL 是接 IO0 至 IO7 的八脚排针，其用途超出这盏灯。[原厂 CAD](../../examples/uno-rev3/A000066-cad-files.zip) · [改接后的输入门限与算式](../uno-results.md#改接后怎样核对-io0)

## 复现

在项目根目录使用 Node.js 22.13 或更新版本，先运行 `npm ci`。以下命令能离线核对存档，输出中的 `valid` 表示输入、原文、引用、评分及运行记录互相吻合。

```powershell
node scripts/check-uno-reasoning.cjs --plan
node scripts/check-uno-reasoning.cjs --audit competition/uno-reasoning-v1.8.0/deepseek.json --audit competition/uno-reasoning-v1.8.0/xing.json --review competition/uno-reasoning-v1.8.0/review.json
node scripts/retry-uno-reasoning.cjs --audit competition/uno-reasoning-v1.8.0/xing-original-retry.json --review competition/uno-reasoning-v1.8.0/review.json
node scripts/retry-uno-reasoning.cjs --audit competition/uno-reasoning-v1.8.0/xing-original-stream.json --review competition/uno-reasoning-v1.8.0/review.json
```

要再次实际调用模型，可在本机设置 `SILICONFLOW_API_KEY`，指定新的输出文件。每个模型的两道题并行发送。

```powershell
node scripts/check-uno-reasoning.cjs --model deepseek-ai/DeepSeek-V4.1-Flash --out build/model-runs/uno-thinking-deepseek.json
node scripts/check-uno-reasoning.cjs --model XingChenAGI/Xing4.1-Preview --out build/model-runs/uno-thinking-xing.json
```

以下命令可以重放天翼原图题的两次补测。第一次补测逐字校验非流式请求的 HTTP 正文，使用统一的 10 分钟请求时限。第二次补测校验前两份失败记录，发送相同的消息和推理参数并打开流式接收。新记录写入本机的 build 目录。

```powershell
node scripts/retry-uno-reasoning.cjs --report competition/uno-reasoning-v1.8.0/xing.json --case uno-on-serial --out build/model-runs/uno-thinking-xing-original-retry.json
node scripts/retry-uno-reasoning.cjs --stream --report competition/uno-reasoning-v1.8.0/xing.json --case uno-on-serial --after competition/uno-reasoning-v1.8.0/xing-original-retry.json --out build/model-runs/uno-thinking-xing-original-stream.json
```
