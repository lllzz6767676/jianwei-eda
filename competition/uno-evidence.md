# Arduino UNO Rev3 的装配选择与采购差额

Arduino 原厂 SKU `A000066` 同板配置 ATmega328P 主控和 ATmega16U2 USB 转串口控制器。本页以原厂 CAD 中 `UNO-TH_Rev3e.sch` 的实际引脚及物理封装为准。原始 ZIP 的 SHA-256 为 `532b306cb153846eafc0ca9fe991d7a4dfa0c52dcefafa2efeaebf4b845ec820`，原理图 SHA-256 为 `f44b5a90b74757e91477fb3adb776ffc556d9ea5dd8cc6ef3c79c1bbba0aee23`。随附 `License.txt` 明示 Arduino 硬件按 CC BY-SA 4.0 授权。 [官方产品文档](https://docs.arduino.cc/hardware/uno-rev3/) · [原厂 CAD 与许可](https://docs.arduino.cc/static/6bb7a3ca51ebee82a252f60c0b418787/A000066-cad-files.zip) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans)

## 连接与可选装配

| 装配项 | 出厂接线 | 省装条件和功能影响 |
|---|---|---|
| 绿色电源灯 `ON` | `+5V` 经过 `RN4C` 与 `RN4D` 两个 `1 kΩ` 电阻并联后到 `N$3`，接 `ON.A`，`ON.C` 接地 | 允许失去电源目视确认时，省装 `ON` 本体可断开灯支路。`+5V` 仍为两颗 MCU 及其他电路供电。 |
| 黄色收发灯 `RX` / `TX` | `+5V` 经 `RN2B` / `RN2C` 到 `N$35` / `N$36`，再分别进 LED 阳极。两个阴极由 ATmega16U2 的 `PD4` / `PD5`（`RXLED` / `TXLED`）拉低点亮 | 不需要活动指示时可省装两个 LED 本体，失去 USB 串口活动的目视诊断。两颗 MCU 之间的实际串口数据仍走 `RN4A` / `RN4B`。 |
| 黄色板载灯 `L`、排阻 `RN2` / `RN4` | `RN2A` 串联 `L`，`RN2D` 接在 `DTR` 与地之间。`RN4A` 连 `IO1` 与 `M8TXD`，`RN4B` 连 `IO0` 与 `M8RXD` | 本表所有变体保留 `L` 和两颗完整排阻。抽掉 `RN2` 会同时失去 `L` 串联电阻及 `DTR` 下拉，抽掉 `RN4` 会同时断开两条板内串口线。 |

两颗 `1 kΩ` 排阻各有四个通道，每颗占一个八脚封装和一个贴装位置。省装这些 LED 后，仍需每板两颗排阻。省装方案的应用条件是产品接受对应灯光功能的缺失。 [原厂原理图](https://docs.arduino.cc/resources/schematics/A000066-schematics.pdf)

## DefProc 实板公开比较

DefProc Engineering 为英国 Environment Agency 项目记录了 Uno 的实板修改。文章引用官方 Uno Rev3 原理图，描述与本次 CAD 相符的 ATmega16U2 双芯片架构和电源灯支路，并公布切开电源灯支路的照片。文章标为 Uno，具体实物板修订号、批次、灯料号和样本数量未披露。 [DefProc 测试、表 4 与照片](https://www.defproc.co.uk/tutorial/how-to-reduce-arduino-uno-power-usage-by-95/) · [文中引用的 Arduino Rev3 原理图](https://www.arduino.cc/en/uploads/Main/Arduino_Uno_Rev3-schematic.pdf)

测试全程使用同一 PowerPax SW4298D 12 V/2 A 电源，从 Uno 的 DC 圆孔入口供电，在 12 V 供电线上串接 µCurrent Gold 转接器，用万用表读数。固件使用 Blink，基准数据按多个循环平均。表 4 的两列代表 Blink 控制的板载灯 `L` 的两种状态。 [DefProc 实验条件](https://www.defproc.co.uk/tutorial/how-to-reduce-arduino-uno-power-usage-by-95/)

| DefProc 表 4 的比较 | Blink 灯 `L` 熄灭 | Blink 灯 `L` 点亮 |
|---|---:|---:|
| 原板 | 53 mA | 55 mA |
| 断开常亮电源灯 `ON` | 46 mA | 48 mA |
| 该入口测得的下降 | 7 mA | 7 mA |

这组电流差属于 DefProc 在上述线路、供电与固件下的比较。其标题的 95% 包括换电源调节器、改变 USB 转串口供电、断开灯和 MCU 深度休眠。文中讨论 `RX` / `TX` 的段落同时改变了 ATmega16U2 的供电方式，因此只用表 4 佐证单独断开 `ON` 的情况。其他供电方式、生产批次及装配组合均需各自测量。 [DefProc 表 3 至表 5 与休眠结果](https://www.defproc.co.uk/tutorial/how-to-reduce-arduino-uno-power-usage-by-95/)

## 1 块与 100 块的采购比较

官方 CAD 为 LED 给出颜色和 0805 封装，为 `RN2` / `RN4` 给出 `1 kΩ` 四路阵列及 `CAY16` 封装，未填写确切厂家料号。LED 库描述列出多个器件示例。第三方整理的 BOM 可作为找料参考，所列黄灯 `KP-2012SYC` 与下表候选 `KP-2012SYCK` 各有独立型号。以下数字按采购候选计算，原装 MPN、极性、亮度、排阻引脚和实际到货条件需在定型时确认。 [原厂 CAD](https://docs.arduino.cc/static/6bb7a3ca51ebee82a252f60c0b418787/A000066-cad-files.zip) · [第三方 BOM 记录](https://gist.github.com/yahyatawil/ee6ad731bcf5a5b37dcf2cac04245fbe) · [Kingbright 器件资料](https://www.kingbright-europe.de/_daten/SMD_LED.pdf)

价格来源为立创 LCSC 国际站公开商品页，币种 USD。报价留档时间取自商城 HTTP 响应头 `2026-12-10T17:04:39Z`。国内目录与国际站可能使用不同价格、库存和交易条件。完整阶梯、库存快照、用量与采购量可在 [pricing.json](../examples/uno-rev3/pricing.json) 逐项核对。

| 所含位号 | 候选料与商城编号 | 起购／倍数／标准整卷 | 本次涉及的单价（USD/个） |
|---|---|---|---|
| `ON` | Kingbright `KP-2012CGCK` · [C598271](https://www.lcsc.com/product-detail/C598271.html) | 5／5／2000 个 | 5+ $0.0779，50+ $0.0683 |
| `L`、`RX`、`TX` | Kingbright `KP-2012SYCK` · [C598287](https://www.lcsc.com/product-detail/C598287.html) | 5／5／2000 个 | 5+ $0.1461，50+ $0.1112，150+ $0.0938 |
| `RN2`、`RN4` | Bourns `CAY16-102J4LF` · [C784824](https://www.lcsc.com/product-detail/C784824.html) | 20／20／5000 个 | 20+ $0.0248，200+ $0.0193 |

同一个采购 SKU 将整板需求合并，按起购量和购买倍数补足，依实际买量取阶梯单价。可买截带，标准整卷数量单列。**下单小计**按每行实际买量乘单价并四舍五入至美分。**理论用料**按每行实际装入的数量乘该批次的同一单价，保留四位小数，余料留存。表中只列三种相关物料，比较假定同一订单中其余器件相同、无原库存，贴装人工、损耗、税运、折扣和倒换成本另计。

| 批量 | 省装位号 | 下单物料量（绿灯／黄灯／排阻） | 下单小计 USD | 下单少付 USD | 理论用料 USD | 理论节省 USD/板 |
|---:|---|---|---:|---:|---:|---:|
| 1 块 | 全装（基准） | 5／5／20 | 1.62 | 0.00 | 0.5658 | 0.0000 |
| 1 块 | `ON` | 0／5／20 | 1.23 | 0.39 | 0.4879 | 0.0779 |
| 1 块 | `RX`、`TX` | 5／5／20 | 1.62 | 0.00 | 0.2736 | 0.2922 |
| 1 块 | `ON`、`RX`、`TX` | 0／5／20 | 1.23 | 0.39 | 0.1957 | 0.3701 |
| 100 块 | 全装（基准） | 100／300／200 | 38.83 | 0.00 | 38.8300 | 0.0000 |
| 100 块 | `ON` | 0／300／200 | 32.00 | 6.83 | 32.0000 | 0.0683 |
| 100 块 | `RX`、`TX` | 100／100／200 | 21.81 | 17.02 | 21.8100 | 0.1702 |
| 100 块 | `ON`、`RX`、`TX` | 0／100／200 | 14.98 | 23.85 | 14.9800 | 0.2385 |

举例，100 块省装 `RX`、`TX`，仍需 100 颗同款黄灯用于 `L`。原订单 300 颗按 $0.0938/颗，为 $28.14。变体订单 100 颗按 $0.1112/颗，为 $11.12。两笔下单差额为 $17.02。1 块时黄灯还需买 5 颗，理论用料减少 2 颗对应 $0.2922，下单差额为 $0.00。
