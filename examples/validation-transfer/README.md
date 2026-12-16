# 复现新图验证与高推理测试

[结果与局限](../../competition/v2.5.2.md) · [题单与原图哈希](manifest.json) · [首轮校验值](first.sha256) · [补规则前的记录及源码快照校验值](snapshots.sha256)

本组取自 Adafruit、SparkFun 的公开 EAGLE 仓库。选题时看过库名、器件型号和位号，每张图选一个主要器件，预先指定预期用途。题目覆盖同类器件的不同图纸和不同封装标注。测试者知道题型，首次改进时未查看这 11 张图的得分、答案或逐脚接线。这里的“首次”指在针对这组输出调整规则之前。上游仓库和文件版本见题单，原图和许可留在各上游仓库。

## 离线判读与历史回放

在有完整历史的仓库根目录运行。需要 Node.js 22.13 或更高版本、Git、Python 3.10 或更高版本和已安装的项目依赖。需要安装依赖时先用 `npm ci`。首次获取公开原图时加 `--download`，校验字节后再转换。缺少网络时可以复用已校验的缓存。

```sh
npm run check:order -- --download
npm run check:transfer -- --download
npm run check:sealed
node scripts/check-transfer-wiring.cjs
npm test
```

后续去掉 `-- --download` 即可断网复跑。电气连接按 EAGLE 网表转换，未使用布局和实测数据。核验时读取以下记录。

| 版本 | 如何复现 |
|---|---|
| [旧版](../../competition/transfer-first.json) | `check:transfer` 用题单中的 Git 提交和 `v251-sources.zip` 中 5 个改动文件恢复 v2.5.1，校验依赖摘要。 |
| [第一次改进](../../competition/transfer-v2.5.2-first.json) | `check:sealed` 再加载 `v252-first-sources.zip` 中的 4 个文件，逐图比对器件卡、网络卡、整板候选和目标上下文摘要。 |
| [后续修正](../../competition/transfer-v2.5.2.json) | `check:transfer` 用当前实现核对原题、候选集合与各题原文。 |
| [接线反例](../../competition/transfer-wiring-v2.5.2.json) | 6 种等价换序。每次从原图重新开始，将一个已接线焊盘改到独立网络，要求该器件的装配签名随之变化。 |

题单、评分代码、转换程序和源码摘要写入对应报告。首次结果采用独占创建，历史记录只能证明本地复现和内容一致性，没有第三方时间认证。

## 已归档的在线回答

下列命令均不会调用模型。第一行重建提交内容并比对摘要，第二行校验引脚、术语和用量计数，第三、四行核对离线网页。最后一项使用本机 Edge。

```sh
npm run check:reasoning
npm run score:reasoning
node scripts/build-reasoning-review.cjs
node scripts/check-reasoning-browser.cjs
```

原题按题单顺序分成 A1–A10、A11–A20 两批，新图 B1–B11 一批。每批题目相同，模型看不到题单预期、冻结分数、本地结论或项目文件名。输入保留器件本身的型号、库描述、网名、端点及无结论的两端接线。模型可从库描述获得器件用途线索。模型答题采用批量提示，和日常逐个点读的提示形式不同。

[在线脚本](../../scripts/check-reasoning.cjs)中的 `--live` 才会为缺失批次发起付费请求，需明确指定题组与厂商，读取 `SILICONFLOW_API_KEY`。已有报告逐个校验并跳过。不要在原归档上删除结果来重复取样。新实验应使用独立目录并说明提示或参数的变化。在线实验保留服务回报的型号、参数、最终回答的摘要、提取的字段、计时和用量，不记录密钥和推理文本。

[硅基流动推理说明](https://docs.siliconflow.cn/docs/userguide/capabilities/reasoning)与[接口字段](https://docs.siliconflow.cn/docs/api/chat-completions-post)说明了推理开关、预算和档位适用范围。在线脚本请求 32768 的推理预算，DeepSeek 和 GLM 额外请求 max。收到了参数不等于服务逐项执行了它们。没有返回用量时保留空值。

## 判读规则的器件资料

原理图来源与提交号在[固定题单](manifest.json)和[原题清单](../validation-order/manifest.json)中。以下资料用于查对型号、功能与引脚，不作为在线答题的提示。

- 环境检测参考 Bosch 的 [BME280](https://www.bosch-sensortec.com/en/products/environmental-sensors/humidity-sensors-bme280)、[BME680](https://www.bosch-sensortec.com/en/products/environmental-sensors/gas-sensors/bme680)、[BMP280 数据手册](https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bmp280-ds001.pdf)，以及 Sensirion 的 [SHT3x](https://sensirion.com/products/catalog/series/sht3x)。
- 模拟输出与端口扩展参考 Microchip 的 [MCP4725](https://www.microchip.com/en-us/product/MCP4725)、[MCP4728](https://www.microchip.com/en-us/product/MCP4728) 和 TI 的 [PCA9536](https://www.ti.com/product/PCA9536)。
- 音频、无线与串行存储参考 TI 的 [TPA2016D2](https://www.ti.com/product/TPA2016D2)、Adafruit 的 [RFM 模块接线](https://learn.adafruit.com/adafruit-rfm69hcw-and-rfm96-rfm95-rfm98-lora-packet-padio-breakouts/arduino-wiring) 和 Winbond 的 [串行闪存产品资料](https://www.winbond.com/productResource-files/Winbond%20Serial%20Flash%20Product%20Brief.pdf)。
- 电源与充电路径参考 TI 的 [TPS61090](https://www.ti.com/product/TPS61090) 和 Microchip 的 [MCP73871](https://www.microchip.com/en-us/product/MCP73871)、[MCP73833](https://www.microchip.com/en-us/product/MCP73833)。这里只按网表识别支路用途，无法判断某一块实板是否适配特定电池或负载。
