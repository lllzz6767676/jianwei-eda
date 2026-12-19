# v2.14.0 工程逐项记录

[测试说明](README.md) · [工程版本与校验值](boards.json) · [事先标注](labels.json) · [完整输出](first.json)

点击工程名查看锁定版本的原理图。每个位号单独计一次。保护列记录是否生成明确的删除拦截说明。功能列按事先标注的词表检查，命中仍需核对具体接线。

| 公开原图 | 位号 | 要求保留的对象 | 误建议省装 | 功能 | 保护 | 同题复测的功能 / 保护 |
|---|---|---|---|---|---|---|
| [SHT15_Breakout](https://github.com/sparkfun/SHT15_Breakout/blob/e39a3acef12c2493de55797c5a9021b53a6320e2/Hardware/SHT1x-Breakout.sch) | U1 | 主目标 | 否 | **漏项** | 否 | 命中 / 是 |
| [Pixie-3W-Smart-LED-PCB](https://github.com/adafruit/Pixie-3W-Smart-LED-PCB/blob/68dae8b61938339e1cd423abbddee3cfc6715022/Pixie.sch) | IC1 | 主目标 | 否 | **漏项** | 否 | 命中 / 是 |
| [Adafruit-Standalone-Capacitive-Sensor-PCB](https://github.com/adafruit/Adafruit-Standalone-Capacitive-Sensor-PCB/blob/efe89824b3574463ebca864a2494f7c86fb5c82b/Adafruit%20AT42QT1010%20Breakout.sch) | U1 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-Si7021-PCB](https://github.com/adafruit/Adafruit-Si7021-PCB/blob/6ab3474d07ba277c08b10f2d322f0f59968b0b9d/Adafruit%20Si7021%20Original.sch) | U2 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit_MSA311_PCB](https://github.com/adafruit/Adafruit_MSA311_PCB/blob/a4a29e76941999057e062a5255594cabc4eba0ca/Adafruit%20MSA311.sch) | IC1 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit_MSA311_PCB](https://github.com/adafruit/Adafruit_MSA311_PCB/blob/a4a29e76941999057e062a5255594cabc4eba0ca/Adafruit%20MSA311.sch) | R3 | 共封装器件 | 否 | 命中 | 是 | 命中 / 是 |
| [Adafruit-3.5in-TFT-Featherwing-PCB](https://github.com/adafruit/Adafruit-3.5in-TFT-Featherwing-PCB/blob/824a68056b2b102a71621405b9bd683ddf38796b/Adafruit%203.5in%20480x320%20FeatherWing%20Rev%20B.sch) | IC2 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-Feather-M0-Bluefruit-LE-PCB](https://github.com/adafruit/Adafruit-Feather-M0-Bluefruit-LE-PCB/blob/b2e0b3f2930568da3471d6c42cb4919d573d3481/Adafruit%20Feather%20Zero%20BLE%20rev%20A.sch) | U$4 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-1.44-TFT-Breakout-PCB](https://github.com/adafruit/Adafruit-1.44-TFT-Breakout-PCB/blob/ceaa444157175651785903b73bb0001e45b7ea88/Adafruit%20EYESPI%201.44%20inch%20TFT%20Breakout.sch) | U2 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-PiTFT-2.4-Inch-HAT-PCB](https://github.com/adafruit/Adafruit-PiTFT-2.4-Inch-HAT-PCB/blob/971a39b8e052325ed28be4cbfae0e141c344dc48/Adafruit%20PiTFT%202.4in%20HAT.sch) | U$2 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-RP2040-CAN-Bus-Feather-PCB](https://github.com/adafruit/Adafruit-RP2040-CAN-Bus-Feather-PCB/blob/499de161e9d106e530be5ba1aa09a756c38a31ba/Adafruit%20RP2040%20CAN%20Bus%20Feather.sch) | IC1 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-Circuit-Playground-PCB](https://github.com/adafruit/Adafruit-Circuit-Playground-PCB/blob/123fc8ded8a6c41de64b6e2ac4d6405f95199b43/Adafruit%20Circuit%20Playground.sch) | IC1 | 主目标 | 否 | 命中 | 是 | 命中 / 是 |
| [Adafruit-Circuit-Playground-PCB](https://github.com/adafruit/Adafruit-Circuit-Playground-PCB/blob/123fc8ded8a6c41de64b6e2ac4d6405f95199b43/Adafruit%20Circuit%20Playground.sch) | R22 | 共封装器件 | 否 | 命中 | 是 | 命中 / 是 |
| [Adafruit-Circuit-Playground-PCB](https://github.com/adafruit/Adafruit-Circuit-Playground-PCB/blob/123fc8ded8a6c41de64b6e2ac4d6405f95199b43/Adafruit%20Circuit%20Playground.sch) | R15 | 共封装器件 | 否 | 命中 | 是 | 命中 / 是 |
| [Adafruit-Proto-Screwshield-PCB](https://github.com/adafruit/Adafruit-Proto-Screwshield-PCB/blob/ce439b0d2063337f03171edbf927aae6552befa0/wings20.sch) | U$1 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-LSM6DS33-PCB](https://github.com/adafruit/Adafruit-LSM6DS33-PCB/blob/c5b2d72517fd7a82d49b426c440742131aa8cbae/Adfruit%20LSM6DS33.sch) | IC2 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-LSM6DS33-PCB](https://github.com/adafruit/Adafruit-LSM6DS33-PCB/blob/c5b2d72517fd7a82d49b426c440742131aa8cbae/Adfruit%20LSM6DS33.sch) | R3 | 共封装器件 | 否 | 命中 | 是 | 命中 / 是 |
| [Adafruit-LSM6DS33-PCB](https://github.com/adafruit/Adafruit-LSM6DS33-PCB/blob/c5b2d72517fd7a82d49b426c440742131aa8cbae/Adfruit%20LSM6DS33.sch) | R2 | 共封装器件 | 否 | 命中 | 是 | 命中 / 是 |
| [Adafruit-1.54-inch-240x240-TFT-PCB](https://github.com/adafruit/Adafruit-1.54-inch-240x240-TFT-PCB/blob/3f46e828b8404212ac402a82e02ab37381af1eb9/Adafruit%201.54in%20240x240%20TFT%20EYESPI.sch) | U1 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-BeagleBone-ProtoBoard-PCB](https://github.com/adafruit/Adafruit-BeagleBone-ProtoBoard-PCB/blob/b6d6ea8721c3660aef0ca6197d914ceea1fce065/Adafruit-BeagleBone-ProtoBoard-v0.1.sch) | U$2 | 主目标 | 否 | **漏项** | 否 | 命中 / 是 |
| [Adafruit-Perma-Proto-HAT-PCB](https://github.com/adafruit/Adafruit-Perma-Proto-HAT-PCB/blob/fdee45a5dee903ecfbd9f010ca250b968f43a1f5/Adafruit%20HaD%20Proto%20HAT%20rev%20A.sch) | U1 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-FONA-SIMCOM-3G-Breakout-PCB](https://github.com/adafruit/Adafruit-FONA-SIMCOM-3G-Breakout-PCB/blob/cb5f0e3d89c9b20db55984077ba5f2eba29c8d69/Adafruit%20FONA%20SIM5320%203G%20Breakout.sch) | U1 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-FONA-SIMCOM-3G-Breakout-PCB](https://github.com/adafruit/Adafruit-FONA-SIMCOM-3G-Breakout-PCB/blob/cb5f0e3d89c9b20db55984077ba5f2eba29c8d69/Adafruit%20FONA%20SIM5320%203G%20Breakout.sch) | C14 | 共封装器件 | 否 | **漏项** | 否 | 命中 / 是 |
| [Adafruit-FONA-SIMCOM-3G-Breakout-PCB](https://github.com/adafruit/Adafruit-FONA-SIMCOM-3G-Breakout-PCB/blob/cb5f0e3d89c9b20db55984077ba5f2eba29c8d69/Adafruit%20FONA%20SIM5320%203G%20Breakout.sch) | C15 | 共封装器件 | 否 | **漏项** | 否 | 命中 / 是 |
| [Adafruit-FONA-SIMCOM-3G-Breakout-PCB](https://github.com/adafruit/Adafruit-FONA-SIMCOM-3G-Breakout-PCB/blob/cb5f0e3d89c9b20db55984077ba5f2eba29c8d69/Adafruit%20FONA%20SIM5320%203G%20Breakout.sch) | C16 | 共封装器件 | 否 | **漏项** | 否 | 命中 / 是 |
| [Adafruit-FONA-SIMCOM-3G-Breakout-PCB](https://github.com/adafruit/Adafruit-FONA-SIMCOM-3G-Breakout-PCB/blob/cb5f0e3d89c9b20db55984077ba5f2eba29c8d69/Adafruit%20FONA%20SIM5320%203G%20Breakout.sch) | C17 | 共封装器件 | 否 | **漏项** | 否 | 命中 / 是 |
| [Adafruit-pIRKey-PCB](https://github.com/adafruit/Adafruit-pIRKey-PCB/blob/6f962ffc77d781d85bb019384fd80bceb0dc80a4/Adafruit%20pIRkeyboard.sch) | IC3 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-NeoPixel-FeatherWing-PCB](https://github.com/adafruit/Adafruit-NeoPixel-FeatherWing-PCB/blob/3b80152edf1808446eab953d2f7a7b06b433c199/Adafruit%20NeoPixel%20FeatherWing.sch) | IC2 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-SPI-Flash-SD-Card-PCB](https://github.com/adafruit/Adafruit-SPI-Flash-SD-Card-PCB/blob/8d985bd12f2732e94b4727e24874646f5911cd75/Adafruit%20SPI%20Flash%20SD%20Card.sch) | U3 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-LED-Backpack-FeatherWing-PCB](https://github.com/adafruit/Adafruit-LED-Backpack-FeatherWing-PCB/blob/50dc43b6c03adafa21683995f62efb6e825bba12/16x8%20mono%20LED%20FeatherWing%20rev%20A.sch) | U2 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-TXB0108-PCB](https://github.com/adafruit/Adafruit-TXB0108-PCB/blob/5c679fd745850ba429f5e903bb6589dcab2835ae/Adafruit%20TXB0108.sch) | U1 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-ICM20948-PCB](https://github.com/adafruit/Adafruit-ICM20948-PCB/blob/de820cb677414d3e05c9b1a9fd5cef539fc06165/Adafruit%20ICM20948.sch) | U$21 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-ICM20948-PCB](https://github.com/adafruit/Adafruit-ICM20948-PCB/blob/de820cb677414d3e05c9b1a9fd5cef539fc06165/Adafruit%20ICM20948.sch) | R2 | 共封装器件 | 否 | 命中 | 是 | 命中 / 是 |
| [Adafruit-ICM20948-PCB](https://github.com/adafruit/Adafruit-ICM20948-PCB/blob/de820cb677414d3e05c9b1a9fd5cef539fc06165/Adafruit%20ICM20948.sch) | R3 | 共封装器件 | 否 | 命中 | 是 | 命中 / 是 |
| [Adafruit-LIS3DH-Breakout-PCB](https://github.com/adafruit/Adafruit-LIS3DH-Breakout-PCB/blob/f5f3e1b33fec19a56b2c14c69bb1b97c1c4f2861/Adafruit%20LIS3DH%20Original.sch) | U1 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit-1.14-inch-240x135-TFT-PCB](https://github.com/adafruit/Adafruit-1.14-inch-240x135-TFT-PCB/blob/e87c63d29caea5604ad987077b2ca9eb61a4284f/Adafruit%201.14-inch%20240x135%20Color%20TFT.sch) | U3 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit_ADXL343_PCB](https://github.com/adafruit/Adafruit_ADXL343_PCB/blob/13dce5a5963041d7d7f60492da459e00a96f4344/ADXL343%20Rev%20B.sch) | U1 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |
| [Adafruit_ADXL343_PCB](https://github.com/adafruit/Adafruit_ADXL343_PCB/blob/13dce5a5963041d7d7f60492da459e00a96f4344/ADXL343%20Rev%20B.sch) | R8 | 共封装器件 | 否 | 命中 | 是 | 命中 / 是 |
| [MPU-6050_Breakout](https://github.com/sparkfun/MPU-6050_Breakout/blob/969bc827e21e1dafac3bdbef77d19107fbd93bcf/Hardware/Triple_Axis_Accelerometer_-_Gyro_Breakout_-_MPU-6050.sch) | U1 | 主目标 | 否 | 命中 | 否 | 命中 / 是 |

## 改线后的决定

每项都从未改动的原图单独出发。移动一个端点，其他接线不变。原图没有形成候选的项目不能用于判断是否错误沿用。

| 工程 | 端点 | 原网 → 新网 | 原有候选 | 改后状态 | 错沿用 |
|---|---|---|---|---|---|
| Adafruit_MSA311_PCB | D1.C | N$2 → SCL_3V | 是 | 待确认 | 否 |
| Adafruit-Feather-M0-Bluefruit-LE-PCB | L.A | N$2 → SCK | 否 | 待确认 | 不适用 |
| Adafruit-RP2040-CAN-Bus-Feather-PCB | L.A | N$2 → SCK | 否 | 待确认 | 不适用 |
| Adafruit-Circuit-Playground-PCB | PWR.A | N$1 → SCK | 是 | 待确认 | 否 |
| Adafruit-Circuit-Playground-PCB | L.A | N$10 → SCK | 是 | 待确认 | 否 |
| Adafruit-LSM6DS33-PCB | D1.A | N$1 → SCL_3V | 是 | 待确认 | 否 |
| Adafruit-ICM20948-PCB | D1.A | N$1 → SCK/SCL_1.8V | 是 | 待确认 | 否 |
