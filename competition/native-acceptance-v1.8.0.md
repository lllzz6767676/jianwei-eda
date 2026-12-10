# v1.8.0 原生原理图验收

正式包 `schematic-reader_v1.8.0.eext` 的 SHA-256 为 `553fab4f1c48fc4dbee082e117d3ac1e79e191a5d88c26fe216a6aa33f5c5c24`。在嘉立创 EDA 专业版 `4.1.128` 的半离线模式中新建独立会话，通过官方 SDK 将公开工程导入本地临时目录。正式包的入口脚本及导出模板均取自该文件。原有会话保留，两个隔离会话结束后关闭。

## STM32 点读、改单脚、删件与导出

- P1 真实网表有 36 个元器件和 51 条网络。正式包分别读出 R14 是 `PC13` 控制的灯支路、R13 是 `3V3` 电源指示灯支路、C6 跨接 `3V3` 与 `GND`。
- 改变实际线段 `e1785` 后，重新读取原生网表和 R14 解说。R14.2 从 `PC13` 变为 `3V3`，R14.1 仍接 `$1N1788`。点读结果随接线改为电源指示。
- 通过正式包提交删除 R14。取消后器件清单完全一致。确认后网表只少了 R14，LED1 仍在。
- 正式包导出包含实际 P1 SVG 的单文件 HTML，大小 559912 字节，SHA-256 为 `8b6dd900dfb449e8070083411d567a850ff172eb2b4b7a8df1e7020c7bb69286`。断网 Edge 打开后载入画布和 35 个器件，可点读 C6 为 `100nF`。导出数据已去除 R14 并保留 LED1，浏览器未记录 HTTP 请求或 JS 错误。

原生画布选择 API 这次未返回已选中的器件。点读验收使用原生 API 读到的实际器件对象，经测试代码派发到正式包入口。监听注册、面板消息、弹窗选项和保存目标由测试代码提供。此记录覆盖正式包处理器和原生数据、编辑及导出，物理鼠标点击、图形弹窗和扩展管理器安装未验收。[STM32 原始记录](native-stm32-v1.8.0.json) · [断网浏览器记录](native-offline-v1.8.0.json)

## Arduino UNO Rev3 原生导入

使用 Arduino A000066 原厂 EAGLE 原理图 `UNO-TH_Rev3e.sch`。本地导入后原生网表有 116 个器件和 62 条网络。画布中的 RN4 有四个符号，四个符号共享同一个原生器件 ID。原生网表只列一个 RN4 物理件，保留 `DeviceName=resistor-dil_4R-N_CAY16`、`Origin Footprint=CAY16`、`Name=1K` 和八个端子，没有门映射和料号。[UNO 原始记录](native-uno-v1.8.0.json)

| 通道 | RN4 两端 | 从实际图读出的用途 |
| --- | --- | --- |
| A | `1 ↔ 8` | `ZU4.3 (TXD)` 经 `IO1 → M8TXD` 到 `U3.8 (RXD1)` |
| B | `2 ↔ 7` | `U3.9 (TXD1)` 经 `M8RXD → IO0` 到 `ZU4.2 (RXD)` |
| C | `3 ↔ 6` | `+5V → N$3` |
| D | `4 ↔ 5` | `+5V → N$3` |

正式包的原生入口仅在具体库器件、原封装和八个物理端子均吻合时，按原厂库恢复映射和已记录的阻值。`ON.A` 与测试点 `TP_ONL.X` 同接 `N$3`，`ON.C` 接 `GND`。C、D 各 1 kΩ 并联为 500 Ω。需要串口时保留整颗 RN4。若调试、使用和验收都不需要上电提示，可以只留空 ON。该判断没有改动原生网表的网络和端点，也未调用模型服务。[原生入口回归用例](../tests/native-netlist.test.cjs)

## 复验命令

在 UNO 导入图上，同一个 RN4 位号对应四个图符。本轮验证了通过其中的图符点读整颗排阻。删除流程遇到不能唯一定位的位号会停止，本轮确认删除的原生用例是单图符 R14。

```powershell
$env:READER_EDA = 'E:/lceda-pro/lceda-pro.exe'
$eext = 'build/dist/schematic-reader_v1.8.0.eext'
$sha = '553fab4f1c48fc4dbee082e117d3ac1e79e191a5d88c26fe216a6aa33f5c5c24'
node scripts/check-native-release.cjs --package $eext --sha256 $sha
node scripts/check-native-release-uno.cjs --package $eext --sha256 $sha
```

脚本输出指向各自的 `build/host/native-release` 证据目录。STM32 脚本将画布原生选择作为独立检查，出现上述未返回选择的情况时仍记录其余阶段结果，并返回退出码 1。
