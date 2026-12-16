# 原理图 v2.10.0 · 逐图复核清单

共 19 张图，391 条器件记录，其中 0 条仍带有需要补充讲解的标记。清单中的位号应结合接线和器件资料继续核对。未列出的器件也需要独立检查。

和 v2.4.1 逐项核对 112 条。每条核对预期用途、两版说明、少装影响、全部接线和端点排列。共改接 335 次，每次均从原始图开始，核对依据随线更新。部分端点改接不会改变整个器件的用途。查看[来源与上游版本](../examples/validation-v240/README.md)和两份原始记录 [wiring](wiring-v2.10.0.json)、[external](external-v2.10.0.json)。

| 原图 | 器件记录 | 先前待补 | 本版待补 | 仍需补充讲解的位号 |
| --- | ---: | ---: | ---: | --- |
| Temperature_Sensor_TMP102_Qwiic | 15 | 3 | 0 | — |
| OpenLog_Artemis | 86 | 15 | 0 | — |
| Qwiic_Button | 20 | 4 | 0 | — |
| Qwiic_Micro_OLED | 18 | 5 | 0 | — |
| Qwiic_Twist | 29 | 14 | 0 | — |
| SparkFun_Qwiic_Buzzer | 32 | 10 | 0 | — |
| Qwiic_Keypad | 17 | 6 | 0 | — |
| Qwiic_Relay | 21 | 9 | 0 | — |
| SparkFun_Qwiic_6DoF_ISM330DHCX-micro | 20 | 7 | 0 | — |
| SparkFun_Qwiic_6DoF_ISM330DHCX-full | 19 | 4 | 0 | — |
| SparkFun_Qwiic_Pressure_Sensor_BMP384-full | 14 | 2 | 0 | — |
| SparkFun_Qwiic_Pressure_Sensor_BMP384-micro | 18 | 4 | 0 | — |
| Adafruit ATECC608.sch | 10 | 3 | 0 | — |
| Adafruit INA219 STEMMA QT.sch | 13 | 4 | 0 | — |
| Adafruit_INA219_CurPowerMonitor.sch | 11 | 3 | 0 | — |
| INA219 FeatherWing.sch | 12 | 5 | 0 | — |
| Adafruit MOSFET Driver STEMMA Breakout.sch | 14 | 5 | 0 | — |
| Adafruit QT 5-3V Shifter.sch | 13 | 5 | 0 | — |
| Adafruit Qwiic Stemma QT Breakout.sch | 9 | 4 | 0 | — |

## 接线和装配选择

- 对 20 组可评估的功能逐组确认条件、保存、重新载入。再分别撤回某项条件 50 次，单独改接组内引脚 68 次，原选择均失效。条件由测试程序构造，没有进行现场测量。
- 双接口专项有 224 次改接。电流检测专项有 12 次改接。各专项使用的样板和引脚可能重叠，不能相加推算泛化准确率。
- 另一组七张图预先指定的 29 个位置均未被列为可省装候选。详细条件在 [external.json](../examples/validation-v240/external.json)。

## 下一轮优先复核

1. 对继电器板，拆开看线圈驱动、续流器件和触点。核对控制端断电后的触点状态。不要凭位号决定保护器件能否省装。
2. 对数据记录板，先检查电池、供电切换和电流测量焊桥，再讨论串口、存储和传感器能否分别去掉。
3. 对另外七张图，优先核对多路上拉电阻排、不同工作电压的连接器和外接负载。保留同一封装内其余通道的用途。

运行 node scripts/check-v240-summary.cjs 可核对本页和归档数据。
