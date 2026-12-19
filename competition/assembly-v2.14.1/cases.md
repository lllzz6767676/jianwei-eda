# v2.14.1 工程逐项记录

[测试说明](README.md) · [工程版本与校验值](boards.json) · [事先标注](labels.json) · [完整输出](first.json)

点击工程名查看锁定版本的原理图。每个位号单独计一次。保护列记录是否生成明确的删除拦截说明。功能列按事先标注的词表检查，命中仍需核对具体接线。

| 公开原图 | 位号 | 要求保留的对象 | 误建议省装 | 功能 | 保护 |
|---|---|---|---|---|---|
| [MyoWare_LED_Shield](https://github.com/sparkfun/MyoWare_LED_Shield/blob/194f10ea212c86cd8dd219f6075dac6ca8d2b60d/Hardware/MyoWare_LED_Shield.sch) | U2 | 主目标 | 否 | 命中 | 是 |
| [Current_Sensor_Breakout-ACS723-Low_Current](https://github.com/sparkfun/Current_Sensor_Breakout-ACS723-Low_Current/blob/c62d3ea9b7b65640b8cddc8e674154a8a5e71b63/Hardware/ACS723_Low_Current_Sensor.sch) | U1 | 主目标 | 否 | **漏项** | 是 |
| [Joystick_Shield_Kit](https://github.com/sparkfun/Joystick_Shield_Kit/blob/555ec84cdf0a0e3b65267ceb36333250b2c5bc4c/Hardware/SparkFun_Joystick_Shield_Kit.sch) | U1 | 主目标 | 否 | 命中 | 是 |
| [GPS_Shield](https://github.com/sparkfun/GPS_Shield/blob/ff44181b3a1808e407d16150212badaf3a707132/Hardware/GPS_Shield.sch) | U3 | 主目标 | 否 | 命中 | 是 |
| [Spectrum_Shield](https://github.com/sparkfun/Spectrum_Shield/blob/192ccfc26bfb4e811f4de1cfec2601975889c7cb/Hardware/Spectrum_Shield.sch) | U1 | 主目标 | 否 | 命中 | 是 |
| [MP3_Player_Shield](https://github.com/sparkfun/MP3_Player_Shield/blob/28059938df586e7c147f38d51ff90bde4d9a602c/hardware/SparkFunMP3Shield.sch) | U3 | 主目标 | 否 | 命中 | 是 |
| [Mini_FET_Shield](https://github.com/sparkfun/Mini_FET_Shield/blob/8db660faa2060384e0238b99a3d83a0fd08956a5/Hardware/SparkFun_Mini_FET_Shield.sch) | U2 | 主目标 | 否 | **漏项** | 是 |
| [MicroPressure_Sensor](https://github.com/sparkfun/MicroPressure_Sensor/blob/8dbe741d6e9372edd12e93c4f34f845914d4b4b4/Hardware/SparkFun_MicroPressure_Sensor.sch) | U1 | 主目标 | 否 | **漏项** | 是 |
| [Electric_Imp_Shield](https://github.com/sparkfun/Electric_Imp_Shield/blob/ec361a2a134e55198f7123b7b662c375d4c1b41d/Hardware/electric-imp-shield.sch) | U2 | 主目标 | 否 | 命中 | 是 |
| [ZX_Gesture_Sensor_SMD](https://github.com/sparkfun/ZX_Gesture_Sensor_SMD/blob/410f330652adf6d18da32f48d73485ba5d7a322d/Hardware/ZX_Gesture_Sensor_SMD.sch) | U1 | 主目标 | 否 | 命中 | 是 |
| [AVR_ISP_Shield](https://github.com/sparkfun/AVR_ISP_Shield/blob/dcd712d266486559c8a6ddf7f8025caf97afaf2e/Hardware/AVR_ISP-Shield-v11.sch) | U1 | 主目标 | 否 | 命中 | 是 |
| [CC3000_WiFi_Shield](https://github.com/sparkfun/CC3000_WiFi_Shield/blob/59a530fbfed9989e41d6febbc20d4d1115bbdf3e/Hardware/CC3000_WiFi_Shield.sch) | U2 | 主目标 | 否 | 命中 | 是 |
| [SparkFun_UV_Sensor](https://github.com/sparkfun/SparkFun_UV_Sensor/blob/e06622c2ed8da69be8a0b48764931f8f7e43670a/Hardware/Qwiic_UV_Sensor_VEML6075.sch) | U1 | 主目标 | 否 | 命中 | 是 |
| [XBee_Shield](https://github.com/sparkfun/XBee_Shield/blob/e2cc07635cc640283d013f155deb81f7c7402cde/Hardware/Xbee_shield.sch) | U1 | 主目标 | 否 | 命中 | 是 |
| [9DOF_Sensor_Stick](https://github.com/sparkfun/9DOF_Sensor_Stick/blob/43a5b909fbc27dec1d12eed3fa17fce2b784dcff/Hardware/SparkFun_9DoF_Sensor_Stick.sch) | U1 | 主目标 | 否 | 命中 | 是 |
| [Mini_GPS_Shield](https://github.com/sparkfun/Mini_GPS_Shield/blob/b456c6ce528dbc440b4ea35525d995482f28429c/Hardware/SparkFun_Mini_GPS_Shield.sch) | U2 | 主目标 | 否 | 命中 | 是 |
| [CAN-Bus_Shield](https://github.com/sparkfun/CAN-Bus_Shield/blob/2e152297bd82162a0aa01cae8f074c9ae953bbcb/Hardware/SparkFun_CAN-Bus_Shield.sch) | U2 | 主目标 | 否 | 命中 | 是 |
| [SparkFun_Ambient_Sensor_VEML6030](https://github.com/sparkfun/SparkFun_Ambient_Sensor_VEML6030/blob/3bd26752ab454b0edc459a4ec24953aff38f9807/Hardware/SparkFun_Ambient_Light_Sensor_VEML6030.sch) | U1 | 主目标 | 否 | 命中 | 是 |
| [TMP006-Temp_Sensor_Breakout](https://github.com/sparkfun/TMP006-Temp_Sensor_Breakout/blob/d9404e52b2aca0167a5b08b2ba3ddecd239aacb3/hardware/TMP006%20Breakout.sch) | U1 | 主目标 | 否 | 命中 | 是 |
| [Touch_Shield](https://github.com/sparkfun/Touch_Shield/blob/548577f29128ed19a0737ad8bb805cc0b4550519/Hardware/Touch_Shield.sch) | U1 | 主目标 | 否 | 命中 | 是 |

## 改线后的决定

每项都从未改动的原图单独出发。移动一个端点，其他接线不变。原图没有形成候选的项目不能用于判断是否错误沿用。

| 工程 | 端点 | 原网 → 新网 | 原有候选 | 改后状态 | 错沿用 |
|---|---|---|---|---|---|
| MyoWare_LED_Shield | D2.A | N$9 → SIG | 否 | 待确认 | 不适用 |
| GPS_Shield | D1.A | N$1 → SD_SCK | 否 | 待确认 | 不适用 |
| Spectrum_Shield | D1.A | N$7 → STROBE | 是 | 待确认 | 否 |
| MP3_Player_Shield | LED1.A | N$6 → SCK | 是 | 待确认 | 否 |
| MicroPressure_Sensor | D1.A | N$2 → SCL | 是 | 待确认 | 否 |
| Electric_Imp_Shield | LED1.A | N$14 → D10 | 否 | 待确认 | 不适用 |
| Electric_Imp_Shield | LED2.A | N$13 → D10 | 否 | 待确认 | 不适用 |
| Electric_Imp_Shield | LED3.A | N$12 → D10 | 是 | 待确认 | 否 |
| AVR_ISP_Shield | LED1.A | N$1 → SCK | 是 | 待确认 | 否 |
| AVR_ISP_Shield | LED2.A | N$2 → SCK | 否 | 待确认 | 不适用 |
| AVR_ISP_Shield | LED3.A | N$3 → SCK | 否 | 待确认 | 不适用 |
| AVR_ISP_Shield | LED4.A | N$4 → SCK | 否 | 待确认 | 不适用 |
| CC3000_WiFi_Shield | D1.A | N$11 → SCK_3.3V | 是 | 待确认 | 否 |
| SparkFun_UV_Sensor | D1.A | N$3 → SCL | 是 | 待确认 | 否 |
| XBee_Shield | LED1.A | N$38 → DOUT | 是 | 待确认 | 否 |
| XBee_Shield | LED2.A | N$1 → DIN | 否 | 待确认 | 不适用 |
| XBee_Shield | LED3.A | N$4 → DOUT | 否 | 待确认 | 不适用 |
| XBee_Shield | LED4.A | N$2 → DOUT | 否 | 待确认 | 不适用 |
| XBee_Shield | LED5.A | N$139 → DOUT | 否 | 待确认 | 不适用 |
| Mini_GPS_Shield | D1.A | N$1 → SD_SCK | 否 | 待确认 | 不适用 |
| CAN-Bus_Shield | D4.C | N$4 → SCK | 是 | 待确认 | 否 |
| CAN-Bus_Shield | D2.C | N$5 → SCK | 否 | 待确认 | 不适用 |
| CAN-Bus_Shield | D3.C | N$6 → SCK | 否 | 待确认 | 不适用 |
| SparkFun_Ambient_Sensor_VEML6030 | D1.A | N$1 → SCL | 是 | 待确认 | 否 |
