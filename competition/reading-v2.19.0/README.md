# 见微 v2.19.0 原理图点读｜硅基流动四家同题实测

2026 年 12 月 20 日。通过硅基流动国内站读取账号的对话模型列表，逐一检查可用型号。每家从已列出的型号中按平台标注的发布日期选择最新一款。四家都找到了。只调用这四个云端型号，没有使用本地模型或厂商直连。平台的型号是服务别名，无法从答卷确认底层权重快照。

同一版本、7 个公开工程、每家 14 题。**首轮 56 题中收到 54 份完整答卷，整题通过 40 份。** 收到答案与答对分别统计，超时按首轮未通过计。补测不覆盖原记录。

| 平台型号及说明 | 发布日期 | 收到完整答卷 | 整题通过 | 入门整图 | 工程师整图 | UNO | 耗时中位数 |
|---|---|---:|---:|---:|---:|---:|---:|
| [DeepSeek V4.1 Flash](https://www.siliconflow.cn/models/deepseek-ai%2FDeepSeek-V4.1-Flash) | 2026-12-14 | 14/14 | 12/14 | 4/6 | 6/6 | 2/2 | 8.8 秒 |
| [Qwen3.8-27B](https://www.siliconflow.cn/models/Qwen%2FQwen3.8-27B) | 2026-08-14 | 12/14 | 8/14 | 4/6 | 2/6 | 2/2 | 146.6 秒 |
| [GLM-5.3 Flash](https://www.siliconflow.cn/models/zai-org%2FGLM-5.3-Flash) | 2026-08-26 | 14/14 | 9/14 | 3/6 | 5/6 | 1/2 | 38.8 秒 |
| [Kimi K2.7 Code](https://www.siliconflow.cn/models/moonshotai%2FKimi-K2.7-Code) | 2026-06-12 | 14/14 | 11/14 | 4/6 | 6/6 | 1/2 | 76.6 秒 |

智谱两款 5.3 同时可用。这次选择 8 月 26 日的 Flash，[GLM-5.3](https://www.siliconflow.cn/models/zai-org%2FGLM-5.3) 的平台日期为 8 月 14 日。每次只运行一个型号的单份输入，最多同时执行两道首轮题目。耗时从发起分析到客户端收到结果，按完整返回取中位数，受服务排队、网络和推理长度影响。

### 整图响应速度

| 模型 | 入门版中位数 | 工程师版中位数 | 首轮超时 |
|---|---:|---:|---:|
| DeepSeek V4.1 Flash | 8.9 秒 | 10 秒 | 0 |
| Qwen3.8-27B | 114.4 秒 | 188.3 秒 | 2 |
| GLM-5.3 Flash | 28.8 秒 | 71.9 秒 | 0 |
| Kimi K2.7 Code | 71.1 秒 | 101.5 秒 | 0 |

此表的中位数仅统计首轮收到完整回答的整图题，不含两道 UNO 器件题。超时单列，因此只看中位数会低估实际等待成本。

## 逐题结果

| 题目 | DeepSeek V4.1 Flash | Qwen3.8-27B | GLM-5.3 Flash | Kimi K2.7 Code |
|---|---|---|---|---|
| 电机驱动 · 入门 | 通过 | 需复核 | 通过 | 通过 |
| 电机驱动 · 工程师 | 通过 | 通过 | 通过 | 通过 |
| 数字音频 · 入门 | 需复核 | 通过 | 需复核 | 通过 |
| 数字音频 · 工程师 | 通过 | 超时 | 通过 | 通过 |
| 旋钮采集 · 入门 | 通过 | 通过 | 需复核 | 通过 |
| 旋钮采集 · 工程师 | 通过 | 超时 | 通过 | 通过 |
| 红外检测 · 入门 | 需复核 | 通过 | 需复核 | 通过 |
| 红外检测 · 工程师 | 通过 | 需复核 | 通过 | 通过 |
| 加速度 · 入门 | 通过 | 需复核 | 通过 | 需复核 |
| 加速度 · 工程师 | 通过 | 通过 | 通过 | 通过 |
| 舵机控制 · 入门 | 通过 | 通过 | 通过 | 需复核 |
| 舵机控制 · 工程师 | 通过 | 需复核 | 需复核 | 通过 |
| UNO · RN4 | 通过 | 通过 | 通过 | 通过 |
| UNO · U5 | 通过 | 通过 | 需复核 | 需复核 |

## 首轮失误

- **GLM-5.3 Flash · UNO · U5**　6.6 伏和跟随关系都正确。额外写成“L13 网络上的指示灯”不够准确。输出 L13 经 RN2 的一节电阻才到 N$1，指示灯 L 的正极接在 N$1。
- **Kimi K2.7 Code · UNO · U5**　最后的 6.6 伏正确，推导内却把分压中点说成参考电压的一半。两边相等时，中点等于 3.3 伏参考，也等于 VIN 的一半。
- **Qwen3.8-27B · 电机驱动 · 入门**　JP5 是带控制线、故障线和电源的接口。把它说成一根只发指令的细线，后面又说它报告故障，容易误导。驱动电流取决于驱动器和电源，不能只按线粗细来解释。
- **DeepSeek V4.1 Flash · 数字音频 · 入门**　误把左声道输出路径当成数字输入，还漏掉了 JP2。JP2 把数字音乐送到 X1，转换后的左声道电压才从 X1 经 R4 输出。
- **GLM-5.3 Flash · 数字音频 · 入门**　数据、时钟、R4 与 C7 的作用正确，但图上只画了线路输出和插座，无法断定是哪台外部设备决定音量。
- **Qwen3.8-27B · 数字音频 · 工程师**　首轮等到 240 秒仍未收到完整结果，无法评估这次回答的电路内容。 缺少网络引用 BITCLK_IN、WORDSEL_IN、DATA_IN、N$2、N$1、OUTL、OUTR、AVDD、3.3V。
- **GLM-5.3 Flash · 旋钮采集 · 入门**　旋钮到 A3 的路径正确，但把通信说成“两根数据线”。这里的数据线 SDA 传读数，时钟线 SCL 负责给节拍。
- **Qwen3.8-27B · 旋钮采集 · 工程师**　首轮等待 240 秒后超时。没有收到可供核对的引脚路径，首轮计为未通过。 缺少网络引用 A0、A1、A2、A3、N$1、VCC、SCL、SDA。
- **DeepSeek V4.1 Flash · 红外检测 · 入门**　U1 的输出和 U4 的输入在同一根线上，R5 从这条线接到地。把有人经过时的信号说成稳定在低电平再交给 U4，容易让读者误以为检测信号被固定在低电平。
- **GLM-5.3 Flash · 红外检测 · 入门**　硬件路径和线的作用正确，但直接说 U4 会“记下”事件。当前题只给出接线，是否保存过去的触发记录要看程序设置。
- **Qwen3.8-27B · 红外检测 · 工程师**　R5 的下拉位置说对了，阻值却写成 1 千欧，图中为 47 千欧。查信号连通性时应核对 U1.OUT 到 U4.12，两点都不直接接地。
- **Qwen3.8-27B · 加速度 · 入门**　量程和提醒条件说得清楚，但把通信地址也笼统归入芯片设置。板上 ADR 跳线接到 SDO 引脚，地址选择应和量程、触发条件分开解释。
- **Kimi K2.7 Code · 加速度 · 入门**　加速度描述速度变化得多快。网表不能证明重力分量已被滤掉，原答还把 R2、R3 都写成数据线上拉，其中 R2 接时钟线。
- **Kimi K2.7 Code · 舵机控制 · 入门**　控制与动力路径和脉冲的作用讲对了，原答引用没有覆盖 R13.5 至 JP2.10 的 N$9，按既定引用规则不能通过。 缺少网络引用 N$9。
- **Qwen3.8-27B · 舵机控制 · 工程师**　主通道和 R13 两个脚正确，但把 JP1 至 JP6 全部归为相同供电排针。JP3、JP4 的 5.0V 在第 1 脚，第 2 脚为 VCC，第 5 脚为 OE。
- **GLM-5.3 Flash · 舵机控制 · 工程师**　第 0 路在 R13 上从 4 脚到 5 脚，原答误写成 4 脚到 8 脚。查原图的排阻定义，8 脚实际与 1 脚属于同一节。

红外检测部分可对照 [SparkFun Qwiic PIR 接线说明](https://learn.sparkfun.com/tutorials/qwiic-pir-hookup-guide/all)。加速度计的地址选择可对照 [SparkFun BMA400 原板说明](https://learn.sparkfun.com/tutorials/sparkfun-triple-axis-accelerometer-breakout---bma400-qwiic-hookup-guide)，板上 ADR 跳线用于选择通信地址。具体测量与事件触发条件还需另查配置。

## 单独补测

首轮等待上限 240 秒。对没收到完整答案且具备重试条件的题，每题单独再调用一次，客户端等待上限延至 480 秒。补测的请求正文摘要必须与原请求一致，模型仍可能生成不同文本。2 份补测中通过 2 份。首轮计分不变。

- **Qwen3.8-27B · 数字音频 · 工程师**　通过，耗时 238.0 秒。补测收到完整答案，数字三线、左右输出、U2 经 FB1 的供电和实物检查项都正确。
- **Qwen3.8-27B · 旋钮采集 · 工程师**　通过，耗时 186.0 秒。补测给出了四组对应脚号、JP4 两端和默认接通条件，供电、通信和检查位置正确。

## 题目与判据

沿用 [v2.17.0 的公开题目、接线和评分条件](https://github.com/lllzz6767676/jianwei-eda/tree/a90b8d6362e80d5c8d4b84c479ff5359a952e4fb/competition/reading-v2.17.0)。题目已用于前期调优，这组结果衡量已知题复测表现，不能估计首次遇到新图时的成功率。未组织高中生或工程师真人试读。每家使用同一组电路证据和问题，提示措辞与推理预算按见微适配器设置。

- 入门版用短句说明电路起什么作用、输入改变后输出为什么变化。保留能在图纸上定位的位号。入门最多 180 个汉字，至少两句。
- 工程师版要求能核对接口、引脚对应和供电，还要给出一项具体检查。工程师最多 280 个汉字。
- 对照每题指定的事实和引用逐项审阅。漏项、推导矛盾、无依据的肯定判断、插件提示冲突或引用不全，整题不通过。程序按中文字符数、分句、型号、网络引用和计算条件复核。文字是否易懂和全部元件关系仍要结合原图判断。

## 离线核对

下载同目录文件后运行 `node verify.cjs`。无需联网或安装依赖。

- [逐题记录](逐题记录.json) 提供样题、原始回答正文、实际返回型号、耗时、引用、错误、评分要点与逐题审阅。records 是首轮，retries 为补测。空答案保留故障记录。
- [复现请求](复现请求.json) 按每条答卷 requests 中的 SHA-256 索引保存对应的原始请求正文。复用同一请求时只保存一份。自行重发需有对应服务权限，可能计费，结果可能变化。
- [核对脚本](verify.cjs) 检查请求摘要、题目接线、响应型号、覆盖范围、分组与汇总。无法独立证明远端模型身份、审阅全部事实或测量读者的实际理解程度。

同版自动化测试 368 项通过。嘉立创 EDA 4.1.128 的隔离工程验证了 UNO 的 U5、T1、RN4、ON，离线验证时扩展没有发起网络请求。浏览器离线页核验宽度为 390 与 1440 像素。

## 图纸来源

由以下公开原理图提取接线，用中文重写读图问题。各工程的固定提交、路径和摘要详见逐题记录的 sources 字段。图纸及其改编材料沿用各自许可。

- [Arduino · UNO Rev3](https://docs.arduino.cc/hardware/uno-rev3/) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- [Adafruit · 电机驱动](https://github.com/adafruit/Adafruit-DRV8833-Motor-Driver-Breakout-PCB/blob/dda79a86d6518d05a35091cb8b03b9c0d57d04e2/Adafruit%20DRV8833.sch) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)
- [Adafruit · 数字音频](https://github.com/adafruit/Adafruit-PCM510x-I2S-DAC-PCB/blob/2edfe9e71b59e6acc73d0ab2b2f796149146ce74/Adafruit%20PCM510x%20I2S%20DAC.sch) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)
- [SparkFun · 旋钮采集](https://github.com/sparkfun/SparkFun_Qwiic_12_Bit_ADC_-_4_Channel_ADS1015/blob/55cca07b538b2c613d5f3e2119e8593b06a65cd0/Hardware/SparkFun_Qwiic_12_Bit_ADC_-_4_Channel_ADS1015.sch) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- [SparkFun · 红外检测](https://github.com/sparkfun/Qwiic_PIR/blob/17b39a30d9ea2ae5aa8e94abd94721c7a31928aa/Hardware/Qwiic_PIR.sch) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- [SparkFun · 加速度](https://github.com/sparkfun/SparkFun_Qwiic_Accelerometer_BMA400/blob/2751c15eec8f50759e3414337c0133b55b9c19d1/Hardware/Qwiic%201x1/SparkFun_Qwiic_Accelerometer_BMA400.sch) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- [Adafruit · 舵机控制](https://github.com/adafruit/Adafruit-16-Channel-PWM-Servo-Driver-PCB/blob/32578c83a5ba2946249b80b1aa1fb18ae4e61e7d/Adafruit%20PCA9685%20rev%20C.sch) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)
