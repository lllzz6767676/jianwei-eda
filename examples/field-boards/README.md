# 三张原版低压硬件原理图

这些样板来自 SparkFun Electronics 的硬件仓库。各目录中的 `.sch` 为原厂 EAGLE 单页原理图。`sources.json` 记录完整提交号、上游路径和原始文件 SHA‑256，`LICENSE.upstream.md` 保存上游随附的许可说明。原始原理图、提取的接线 JSON 和改接副本均按 [CC BY‑SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 提供。

| 工程 | 固定上游文件 | 本地接线文件 |
| --- | --- | --- |
| SparkFun Qwiic Pro Micro USB‑C v20，DEV‑15795 | [SparkFun_Pro_Micro.sch](https://github.com/sparkfun/Pro_Micro/blob/df836f3bf2955c4f1199a852f618d2ac80866d47/Hardware/v20/SparkFun_Pro_Micro.sch) | [原版](pro-micro-v20/original.netlist.json) · [R6.1 改接副本](pro-micro-v20/r6-to-ground.netlist.json) |
| SparkFun TMP117 温度传感器，SEN‑15805 | [Sparkfun_TMP117_Qwiic.sch](https://github.com/sparkfun/SparkFun_High_Precision_Temperature_Sensor_TMP117_Qwiic/blob/aa763eaee71d9245e5c31daa6883f6f5c6186f16/Hardware/Sparkfun_TMP117_Qwiic.sch) | [原版](qwiic-tmp117/original.netlist.json) |
| SparkFun PCA9615 差分 I²C 转接板，BOB‑14589 | [SparkFun_Differential_I2C_Breakout_PCA9615_Qwiic.sch](https://github.com/sparkfun/SparkFun_Differential_I2C_Breakout_PCA9615_Qwiic/blob/49600312278fdb7ca43ea27716a2875781affc55/Hardware/SparkFun_Differential_I2C_Breakout_PCA9615_Qwiic.sch) | [原版](qwiic-pca9615/original.netlist.json) |

TMP117 的 `eda-sheet.svg` 由嘉立创 EDA 专业版 V4.1.128 导入同目录 EAGLE 文件后生成。`eda-sheet.json` 将图元映射到原始位号与网名，低有效中断符号按上游记法还原。构建时逐一比对 17 个电气元件与 12 条网络的引脚集合。两份文件与原图一样按 CC BY-SA 4.0 提供。

## 接线与装配复核

- **Pro Micro USB‑C v20，D3 与 R6。** 原图的路径是 `VCC → D3.A → D3.C(K) → N$7 → R6.2 → R6.1 → TXLED → U3.22(PD5)`。在供电有效且 PD5 配为输出并拉低时，PD5 吸收电流，绿色 D3 点亮。需要这个发出指示时，D3 和 1 kΩ 的 R6 都应保留。如完全用不到这项指示，可以两件一起省装。若只装 D3，R6 两焊盘留空时支路开路。改接副本只把 `R6.1` 从 `TXLED` 改到 `GND`，D3 由足够的 `VCC` 电压点亮，`TXLED` 保留自己的 U3.22 端点。原图另有一条 `3.3V → R11 → LED1 → GND` 的电源灯支路。 [SparkFun 接线指南](https://learn.sparkfun.com/tutorials/qwiic-pro-micro-usb-c-atmega32u4-hookup-guide/all)
- **TMP117 温度传感器，C1。** `C1.1` 和 `U1.5(V+)` 接 `3.3V`，`C1.2` 和 `U1.2(GND)` 接 `GND`。100 nF 的 C1 属于传感器本机电源旁路。省装方案应确保设备供电、接地脚附近仍有满足器件要求的等效旁路，并核对实际布局。 [TI TMP117 数据手册第 9 节](https://www.ti.com/lit/ds/symlink/tmp117.pdf#page=35)
- **PCA9615 差分 I²C 转接板，R2。** `R2.1`、`U1.6`、`J3.1` 同接 `DSCL-`，`R2.2`、`U1.7`、`J3.2` 同接 `DSCL+`。100 Ω 的 R2 横跨差分时钟对，两侧的 390 Ω 电阻 R1、R3 分别通向 `VDD_B`、`GND`，组成终端及偏置网络。R7、R8 和 JP2 属于独立的单端时钟和数据上拉路径。留空 R2 后，U1 到 J3 的两根线仍连通，跨线终端条件会改变。正常端点用法应保留原终端。考虑省装时，应确认本板的位置、整条差分线两端的等效终端和偏置，再验证信号质量。 [NXP PCA9615 数据手册第 7、8 节](https://www.nxp.com/docs/en/data-sheet/PCA9615.pdf) · [SparkFun 接线指南](https://learn.sparkfun.com/tutorials/qwiic-differential-i2c-bus-extender-pca9615-hookup-guide/all)

## 重现提取

从仓库根目录运行，使用 Python 3 标准库，离线读取本目录的三个源文件。

```powershell
python scripts/field-boards.py
python scripts/field-boards.py --check
```

脚本验证源文件和上游许可说明的 SHA‑256。它从 EAGLE 的 `net/segment/pinref` 读取原始网名，通过器件所属库的 URN、器件集、具体器件、门和引脚映射到全部封装焊盘。电气器件保留原位号、原值、原网名、未连接的映射焊盘以及一对多引脚映射。电源符号、图框、无电气引脚的标识等仅属于原图。LED 若在 EAGLE 用 `C` 表示阴极，输出把符号引脚显示名统一为 `K`，物理焊盘编号及 `eaglePin` 仍为 `C`。器件描述来自 EAGLE 库的纯文本标题或摘录。跳线封装上印制的默认短路和实际板级布局应结合上游说明或板图判定。

转成嘉立创 JSON 网表结构是格式转换。R6.1 改接副本另有一项实验修改，内容与 `sources.json` 中的 `variant` 相同。上游 `.sch` 保持原始字节。三个原版接线 JSON 可直接用作 `scripts/export-project.cjs --netlist` 的输入。

## 离线点读 HTML

安装项目的 Node 依赖和 Python 的 PyMuPDF 后运行 `node scripts/build-field-demo.cjs`，生成 `build/dist/见微-三张真实板点读.html`。保持此 HTML 一个文件即可离线打开。

Pro Micro 原版页显示 SparkFun 厂商 PDF 中的发送指示支路节选。图上的 R6、D3 及三段网络可直接点选，右侧列表可查看整板网表。坐标在 `sources.json` 中，打包时会核对 PDF 位号和导线图元。改接副本、TMP117 和 PCA9615 显示各自的完整网表连接视图。 [SparkFun 厂商原图 PDF](https://cdn.sparkfun.com/assets/4/4/f/2/a/Qwiic_Pro_Micro_V2_0_USB_C_Schematic.pdf)
