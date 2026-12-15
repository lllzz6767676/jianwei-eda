# 原理图 v2.4.0 · 逐图复核清单

共 19 张图，391 条器件记录，其中 112 条仍带有需要补充讲解的标记。清单中的位号应结合接线和器件资料继续核对。未列出的器件也需要独立检查。

前 12 张和 v2.3.1 对照，待补充数量减少 44 条。另 7 张仅展示当前结果。查看[来源与上游版本](../examples/validation-v240/README.md)和两份原始记录 [wiring](wiring-v2.4.0.json)、[external](external-v2.4.0.json)。

| 原图 | 器件记录 | 先前待补 | 本版待补 | 仍需补充讲解的位号 |
| --- | ---: | ---: | ---: | --- |
| Temperature_Sensor_TMP102_Qwiic | 15 | 4 | 3 | J3、J4、R5 |
| OpenLog_Artemis | 86 | 29 | 15 | BT1、J7、JP2、R1、R2、R22、R23、R24、R25、R29、R45、R47、R5、R6、R7 |
| Qwiic_Button | 20 | 9 | 4 | J5、J7、R11、R4 |
| Qwiic_Micro_OLED | 18 | 6 | 5 | R1、R13、R14、R2、R3 |
| Qwiic_Twist | 29 | 19 | 14 | J10、J3、J5、J7、R1、R10、R11、R12、R13、R14、R4、R5、R7、R9 |
| SparkFun_Qwiic_Buzzer | 32 | 17 | 10 | R12、R13、R14、R15、R17、R5、R6、R7、R8、R9 |
| Qwiic_Keypad | 17 | 9 | 6 | J1、J3、J5、J6、R1、R4 |
| Qwiic_Relay | 21 | 9 | 9 | J4、K1、R1、R2、R4、R6、R7、R8、U3 |
| SparkFun_Qwiic_6DoF_ISM330DHCX-micro | 20 | 7 | 7 | J1、J3、J4、R3、R4、R5、R6 |
| SparkFun_Qwiic_6DoF_ISM330DHCX-full | 19 | 4 | 4 | R3、R4、R5、R6 |
| SparkFun_Qwiic_Pressure_Sensor_BMP384-full | 14 | 6 | 2 | R3、R4 |
| SparkFun_Qwiic_Pressure_Sensor_BMP384-micro | 18 | 8 | 4 | J2、J3、R3、R4 |
| Adafruit ATECC608.sch | 10 | — | 3 | CONN3、CONN4、ECC1 |
| Adafruit INA219 STEMMA QT.sch | 13 | — | 4 | CONN3、CONN4、J1、R6 |
| Adafruit_INA219_CurPowerMonitor.sch | 11 | — | 3 | J1、R1、R2 |
| INA219 FeatherWing.sch | 12 | — | 5 | J1、JP1、MS1、R6、SW1 |
| Adafruit MOSFET Driver STEMMA Breakout.sch | 14 | — | 5 | R1、R2、R3、X1、X4 |
| Adafruit QT 5-3V Shifter.sch | 13 | — | 5 | CONN3、CONN4、R1、R3、U2 |
| Adafruit Qwiic Stemma QT Breakout.sch | 9 | — | 4 | CONN5、R1、R2、R3 |

## 接线和装配选择

- 对 20 组可评估的功能逐组确认条件、保存、重新载入。再分别撤回某项条件 50 次，单独改接组内引脚 68 次，原选择均失效。条件由测试程序构造，没有进行现场测量。
- 双接口专项有 224 次改接。电流检测专项有 12 次改接。各专项使用的样板和引脚可能重叠，不能相加推算泛化准确率。
- 另一组七张图预先指定的 29 个位置均未被列为可省装候选。详细条件在 [external.json](../examples/validation-v240/external.json)。

## 下一轮优先复核

1. 对继电器板，拆开看线圈驱动、续流器件和触点。核对控制端断电后的触点状态。不要凭位号决定保护器件能否省装。
2. 对数据记录板，先检查电池、供电切换和电流测量焊桥，再讨论串口、存储和传感器能否分别去掉。
3. 对另外七张图，优先核对多路上拉电阻排、不同工作电压的连接器和外接负载。保留同一封装内其余通道的用途。

运行 node scripts/check-v240-summary.cjs 可核对本页和归档数据。
