# 见微的公开原理图复核样本

本组用 12 张 SparkFun EAGLE 原理图核对接线。前六张出现在离线示例里，后六张用于追加回归。部分产品有两个尺寸，计为两张原理图。每张图保留提交号、源文件 SHA-256、转换网表和上游许可。原始硬件和派生接线资料版权归 SparkFun Electronics，按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 分享。转换去掉了图形布局，保留器件、引脚、网络和属性。许可副本只统一了空白及换行。

| 组别 | 原始图纸（固定版本） | 器件记录 |
| --- | --- | ---: |
| 首轮 | [OpenLog_Artemis](https://github.com/sparkfun/OpenLog_Artemis/blob/f9c8e66b7da6f27a4bf9be55016c5b9231b9fb22/Hardware/SparkFun_Artemis_OpenLog.sch) | 86 |
| 首轮 | [Qwiic_Button](https://github.com/sparkfun/Qwiic_Button/blob/e89a82fe2ddb293bfe0d6d9f63ccf4782a77c359/Hardware/Qwiic_Button.sch) | 20 |
| 首轮 | [Qwiic_Micro_OLED](https://github.com/sparkfun/Qwiic_Micro_OLED/blob/c3ee0d437bd69ed8c1e5bce32e425c81365d2e21/Hardware/Qwiic_OLED_Breakout.sch) | 18 |
| 首轮 | [Qwiic_Twist](https://github.com/sparkfun/Qwiic_Twist/blob/f9bbde3fad9b549a7cbdb31b192a003f8ffae182/Hardware/Qwiic%20Twist.sch) | 29 |
| 首轮 | [SparkFun_Qwiic_Buzzer](https://github.com/sparkfun/SparkFun_Qwiic_Buzzer/blob/c6be60f1dea6db2bfb4b55cf7b543160fb68c8b6/Hardware/SparkFun_Qwiic_Buzzer.sch) | 32 |
| 首轮 | [Temperature_Sensor_TMP102_Qwiic](https://github.com/sparkfun/Temperature_Sensor_TMP102_Qwiic/blob/24c9eabdab49e98ae49cbbc4b0808b097c4f4112/Hardware/SparkFun_TMP102_Qwiic.sch) | 15 |
| 追加 | [Qwiic_Keypad](https://github.com/sparkfun/Qwiic_Keypad/blob/3c219d96fedc362823868bff1757e3e6ec07d017/Hardware/Qwiic_keypad.sch) | 17 |
| 追加 | [Qwiic_Relay](https://github.com/sparkfun/Qwiic_Relay/blob/68fed0ebfe4ea963a69497c696047c61dd3f1b70/Hardware/Qwiic_Relay.sch) | 21 |
| 追加 | [SparkFun_Qwiic_6DoF_ISM330DHCX-micro](https://github.com/sparkfun/SparkFun_Qwiic_6DoF_ISM330DHCX/blob/f848874e34e034c00f4e4b8a50d073738f87817b/Hardware/Qwiic%20Micro/SparkFun_6DoF_ISM330DHCX_Qwiic_Micro.sch) | 20 |
| 追加 | [SparkFun_Qwiic_6DoF_ISM330DHCX-full](https://github.com/sparkfun/SparkFun_Qwiic_6DoF_ISM330DHCX/blob/f848874e34e034c00f4e4b8a50d073738f87817b/Hardware/Qwiic/SparkFun_6DoF_ISM330DHCX.sch) | 19 |
| 追加 | [SparkFun_Qwiic_Pressure_Sensor_BMP384-full](https://github.com/sparkfun/SparkFun_Qwiic_Pressure_Sensor_BMP384/blob/1c8760b268bb4a6e29c42cfcd8dbe696ea46ce3a/Hardware/Qwiic%201x1/BMP384%20Breakout.sch) | 14 |
| 追加 | [SparkFun_Qwiic_Pressure_Sensor_BMP384-micro](https://github.com/sparkfun/SparkFun_Qwiic_Pressure_Sensor_BMP384/blob/1c8760b268bb4a6e29c42cfcd8dbe696ea46ce3a/Hardware/Qwiic%20Micro/BMP384%20Breakout.sch) | 18 |

## 另一组公开设计

另选 Adafruit Industries 的七张原理图，包含三个电流监测设计。项目仅收录来源、核对条件和测试记录。复跑时在内存中转换上游文件，不分发它们的原图或网表。每项设计的资料与许可可在相应上游仓库查看。

- [Adafruit ATECC608.sch](https://github.com/adafruit/Adafruit-ATECC608-PCB/blob/1535820f36fb71b8a76cebc654b934e32a760c9c/Adafruit%20ATECC608.sch)，核对 ECC1、C1、C2。
- [Adafruit INA219 STEMMA QT.sch](https://github.com/adafruit/Adafruit-INA219-Current-Sensor-PCB/blob/f7ef6a540648572549d64ff2b9b1932f17173e40/Adafruit%20INA219%20STEMMA%20QT.sch)，核对 R5、J1、U1、R6。
- [Adafruit_INA219_CurPowerMonitor.sch](https://github.com/adafruit/Adafruit-INA219-Current-Sensor-PCB/blob/f7ef6a540648572549d64ff2b9b1932f17173e40/Adafruit_INA219_CurPowerMonitor.sch)，核对 R5、J1、U1、R1、R2。
- [INA219 FeatherWing.sch](https://github.com/adafruit/Adafruit-INA219-Current-Sensor-PCB/blob/f7ef6a540648572549d64ff2b9b1932f17173e40/INA219%20FeatherWing.sch)，核对 R5、J1、U1、R6。
- [Adafruit MOSFET Driver STEMMA Breakout.sch](https://github.com/adafruit/Adafruit-MOSFET-Driver-STEMMA-PCB/blob/ea11049753a79330cc2651df233909c0191a5af4/Adafruit%20MOSFET%20Driver%20STEMMA%20Breakout.sch)，核对 Q1、R2、D3、X1、X4。
- [Adafruit QT 5-3V Shifter.sch](https://github.com/adafruit/Adafruit-QT-5-3V-Shifter-PCB/blob/1b59f72ce55b4b116f2b8756c4eefdb9fa2e4eb3/Adafruit%20QT%205-3V%20Shifter.sch)，核对 R3、Q2、U2、CONN3、CONN4。
- [Adafruit Qwiic Stemma QT Breakout.sch](https://github.com/adafruit/Adafruit-Qwiic-Stemma-QT-Breakout-Board-PCB/blob/da06d4686b1067d85027d88b1607fdd3d8d6a381/Adafruit%20Qwiic%20Stemma%20QT%20Breakout.sch)，核对 CONN5、JP1、C1。

## 复跑

在源码仓库根目录装好 Node.js 22.13 以上、Python 3.10 以上和 npm 依赖后运行。脚本只读取上面列出的固定版本。校验网表转换所需的完整来源见 sources.json、holdout/sources.json 和 external.json。最后一条用本地历史代码作对照，需要有对应历史提交。

~~~powershell
python scripts/verify-lab-sources.py --download
python scripts/check-external-boards.py --download
npm run check:v240
~~~

这些图用于开发和回归。接线经过核对，模型讲解的正确率仍需要在单独保留的样本上逐条评定。
