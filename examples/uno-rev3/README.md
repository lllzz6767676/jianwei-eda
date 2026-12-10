# Arduino UNO Rev3 外部验证工程

选用 Arduino 发布的直插版 UNO Rev3，商品编号 A000066，CAD 中的型号为 UNO-TH_Rev3e。ATmega328P 主控和 ATmega16U2 USB 接口芯片之间的两条串口线，与电源灯共用同一颗排阻。DefProc 另有独立实板改装记录，可以对照只断开电源灯的效果。[Arduino 产品资料](https://docs.arduino.cc/hardware/uno-rev3/) · [DefProc 实板记录，表 4](https://www.defproc.co.uk/tutorial/how-to-reduce-arduino-uno-power-usage-by-95/#power-led)

| 文件 | 来源或修改 |
| --- | --- |
| [原厂 CAD 压缩包](A000066-cad-files.zip) | 原始 EAGLE 原理图、PCB 及 Arduino 的 License.txt。ZIP 的 SHA-256 为 `532b306cb153846eafc0ca9fe991d7a4dfa0c52dcefafa2efeaebf4b845ec820`。[上游下载](https://docs.arduino.cc/static/6bb7a3ca51ebee82a252f60c0b418787/A000066-cad-files.zip) |
| [原厂原理图 PDF](A000066-schematics.pdf) | 第一页两处节选用于点读上电指示及 USB 串口。PDF 的 SHA-256 为 `2c1041200352485393108e03c5117a07d4ea03954654485526c2c56cd01f7a42`。[上游 PDF](https://docs.arduino.cc/resources/schematics/A000066-schematics.pdf) |
| [原接线](original.netlist.json) | 脚本从原始符号、物理焊盘及网络导出 112 个电气位号、61 条网，再对照板图核对 282 个原理图引脚。板图另有 RESET.5 接 5-GND，单独记录在来源字段。 |
| [改接副本](rewired.netlist.json) | 只将灯的阴极 ON.C 从 GND 改接 IO0。副本用于验证接线改变后能否发现负载与点亮条件的变化。 |
| [采购快照](pricing.json) | 三种候选料的商品号、起购量、购买倍数、美元报价、批量及余料计算。原图的通用器件库描述只用来定位器件，采购料号另行注明。 |

解压 CAD 包可在兼容 EAGLE 的编辑器中查看原设计。在仓库根目录用 Python 3 运行以下命令，重新从两份官方设计文件核对网表和改接副本。预期结果是 282 个接线一致、对照副本仅改一脚。

```powershell
python scripts/uno-board.py --check
```

要在嘉立创 EDA 专业版里编辑这张图，可导入压缩包内的 `UNO-TH_Rev3e.sch`。原理图与 PCB 的原始 EAGLE 文件均在包中。运行原生验收命令会在本机新建独立的 `.eprj3` 原理图工程，保留现有工程。4.1.128 导入器输出 116 个器件项、62 条网，点读验收逐脚核对了 ON、RN4、测试焊盘与两颗芯片的串口。官方 CAD 提取器与 EDA 导入器的计数分别保留。[原生复验命令](../../competition/native-acceptance-v1.8.0.md) · [原生读图记录](../../competition/native-uno-v1.8.0.json)

原图、PCB、原图节选、两份派生网表及其中的图纸内容按 Arduino 的 CC BY-SA 4.0 分发。原作者为 Arduino。见微对原图做了节选、添加点击区域、转换网表，并另外制作了清楚标注的改线副本。阅读器和脚本使用项目根目录的 MIT 许可。DefProc 的文字、照片与完整测试过程可在原文查看。[Arduino 官方设计](https://docs.arduino.cc/hardware/uno-rev3/) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans)
