# 见微 v2.17.0 · 四款云端模型读图实测

同样的三张旧图、六道题，四款模型合计从 10/24 变为 20/24。另取三张未参与调参的原理图，首次作答通过 11/24，其中入门 3/12，工程师 8/12。后面的同图复测单独列出。

全程通过硅基流动官方服务直连。实际请求使用以下模型 ID，均须与回复中报告的型号一致。

- DeepSeek V4 Pro　`deepseek-ai/DeepSeek-V4-Pro`
- GLM-5.3　`zai-org/GLM-5.3`
- Kimi K2.6 Pro　`Pro/moonshotai/Kimi-K2.6`
- Qwen3.6 27B　`Qwen/Qwen3.6-27B`

## 从哪条接线开始查

在红外板上，U1 的原始信号先到 U4.12，J5.1 却接 U4.13。两个脚都可能有变化，原因不同。加速度板可以用 J1 读到数值，J4 则可按设置报告事件。舵机板上，JP2.10 传命令，同组的 JP2.11 和 JP2.12 接电源和地。读这三张图时，既要找出线接到哪里，也要说明它为什么影响结果。

## 按型号看第一次作答

| 模型 | 旧图原设置 | 同题精读 | 新图入门 | 新图工程师 | 新图合计 | 入门连续两次通过¹ | UNO 原题末轮 |
|---|---:|---:|---:|---:|---:|---:|---:|
| DeepSeek V4 Pro | 2/6 | 5/6 | 1/3 | 2/3 | 3/6 | 3/3 | 2/2 |
| GLM-5.3 | 5/6 | 6/6 | 1/3 | 3/3 | 4/6 | 2/3 | 2/2 |
| Kimi K2.6 Pro | 2/6 | 4/6 | 1/3 | 2/3 | 3/6 | 2/3 | 2/2 |
| Qwen3.6 27B | 1/6 | 5/6 | 0/3 | 1/3 | 1/6 | 1/3 | 2/2 |
| 合计 | 10/24 | 20/24 | 3/12 | 8/12 | 11/24 | 8/12 | 8/8 |

¹ 第一轮精读的三道旧图入门题重复请求一次，逐题比对请求正文的 SHA-256。只有同一模型同一题两次都通过才计入。样本只有 12 对，不能从中推断长期成功概率。

## 修改后重新检查

| 模型 | 最后设置入门 | 两次均通过 | 最后设置工程师 | 入门首次中位秒数 | 入门最后中位秒数 | 工程师最后中位秒数 |
|---|---:|---:|---:|---:|---:|---:|
| DeepSeek V4 Pro | 5/6 | 4/6 | 5/6 | 57.7 | 29.2 | 53.7 |
| GLM-5.3 | 4/6 | 3/6 | 6/6 | 31.4 | 28.7 | 64.2 |
| Kimi K2.6 Pro | 3/6 | 3/6 | 5/6 | 81.5 | 41.9 | 83.1 |
| Qwen3.6 27B | 0/6 | 0/6 | 3/6 | 73 | 31.1 | 75.9 |
| 合计 | 12/24 | 10/24 | 19/24 | 63.9 | 30.9 | 69.5 |

旧图和新图各三张。每个模型各有六道入门题和六道工程师题。初轮入门 14/24，减少推理预算并调整语言后 17/24，通信与供电专项中四道题合计 7/16。按型号选择设置后，重新完整测六道入门题，通过 12/24。新图涉及的题目已经看过，不再计入首答。耗时从发起调用到返回，受网络、并发与服务负载影响。

入门终测前已看到 simple 和 bus 的结果。按每款模型在四道通信题上的整体表现选择同一套设置。DeepSeek 和 Qwen 恢复 simple，GLM 和 Kimi 保留 bus，电机和音频两套请求相同。终测 check 对四款模型分别重问全部六道入门题，使用所有回答。两次均通过要求终测与对应前次都通过且请求摘要一致。这是看过前测再选设置的同题复测，不能当成新盲测。工程师题中，电机与采集取 tuned，音频取 audio，其余取 unseen。UNO 取 last。交付版在断网模拟传输中重新生成请求，核对 56 份请求与对应实测正文逐字节相同，并重放可解析的答卷。该步骤没有重新调用模型。最终版另有本机复核规则，逐题记录里 offlineReplay 保留回放提示，不回写原答或原得分。每个组合只有短期复问，尚未检验长期稳定性。

## 逐轮台账

| 批次 | 场景 | 通过 | 需复核 |
|---|---|---:|---:|
| base | 调优前 | 10/24 | 14 |
| tuned | 整图精读 | 20/24 | 4 |
| stability | 入门重复 | 8/12 | 4 |
| unseen | 新图首答 | 11/24 | 13 |
| simple | 缩短入门 | 17/24 | 7 |
| bus | 通信与供电复测 | 7/16 | 9 |
| check | 入门终测 | 12/24 | 12 |
| audio | 音频复核 | 4/4 | 0 |
| uno | UNO 首答 | 6/8 | 2 |
| confirm | UNO 复测 | 5/8 | 3 |
| last | UNO 末轮 | 8/8 | 0 |

共计 176 份记录，其中 1 份请求没有取得可用答卷。保留报错和未通过原因。按答卷计算，轮次之间包含重复问题，不能把总和当成独立样本。

## 仍需复核的最后设置答卷

| 模型 | 题目 | 核查记录 |
|---|---|---|
| Qwen3.6 27B | 电机 · 工程师 | Q1 原标注 DMG3415U，回答写成 DM3415U。其余脚号相符。 |
| Qwen3.6 27B | 红外检测 · 工程师 | U4 读取传感器信号。所给“U4 主控 U1”暗示 U4 直接控制传感器，图上没有该控制路径。 |
| DeepSeek V4 Pro | 加速度 · 工程师 | “J1.4 到 U1.12 的对地通断”混淆端到端导通与对地短路两种测法。 |
| Kimi K2.6 Pro | 舵机 · 工程师 | 开头称 U1 经 Q1 给排针供电，混淆了信号芯片和 J1 供电路径。 |
| Qwen3.6 27B | 舵机 · 工程师 | 漏答 R13 的具体电阻节，且给第 0 路配错供电和地脚。应是 JP2.11、JP2.12。 |
| Qwen3.6 27B | 电机 · 入门 | 把同一块低压板的信号、电机电流讲成强弱电分离，容易把电流大小误解成不同的电压类别。 |
| Kimi K2.6 Pro | 音频 · 入门 | 把 R4 作用写成保护和隔离干扰，没有给出能验证的滤波解释。 |
| Qwen3.6 27B | 音频 · 入门 | 遗漏 JP2，并从线路输出推断可以驱动耳机。 |
| GLM-5.3 | 旋钮采集 · 入门 | 把从 A0 开始编号的 A3 说成“第三路”，遗漏了通道标记，容易选错。 |
| Qwen3.6 27B | 旋钮采集 · 入门 | 没有标明目标通道 A3 或 AIN3。 |
| Qwen3.6 27B | 红外检测 · 入门 | 把 R5、R1、R2 都说成信号途中经过的元件，实际分别是对地和上拉支路。 |
| Kimi K2.6 Pro | 加速度 · 入门 | 加速度是速度大小或方向变化的快慢，用“晃动快慢”容易误解成直接测运动速度。 |
| Qwen3.6 27B | 加速度 · 入门 | 断言未配置时芯片只存数据。BMA400 上电后默认处于睡眠，不能假设已在采集和存储。 |
| DeepSeek V4 Pro | 舵机 · 入门 | 列出了电脉冲、排阻和脚号，没讲脉冲长短怎样指挥舵机。 |
| GLM-5.3 | 舵机 · 入门 | 把脉冲越长转角必然越大作为结论，超出图纸能确认的舵机型号、行程及方向条件。 |
| Kimi K2.6 Pro | 舵机 · 入门 | 未说明脉冲如何控制舵机，出现多处未解释的 PWM、排阻、漏极和源极等术语。 |
| Qwen3.6 27B | 舵机 · 入门 | 将开关管 Q1 说成降压器，图上没有这种依据。 |

交付设置的 56 份回答中，插件离线回放提示 4 份要核查。规则能指出部分明确矛盾，不能代替语义审阅。

## 怎么判分

旧题用 v2.16.0 做基线。新题在 v2.17.0 第一轮精读代码上锁定原图、题目和参考要求，再首次作答。模型通过同一硅基流动接口调用，未提供 PCB、判分依据、范文或其他模型回答。请求内有产品的通用规则、器件知识和据网表整理的引脚观察，具体内容可查原请求。无法排除公开图纸出现在模型训练资料中。

判分采用既有六题的整题规则。每条要求均需满足，引用覆盖指定网络且未被插件标记。新图按预先列出的必答点核对。额外写错的具体脚号、型号或工作条件也会导致整题未通过。UNO 检查并联、阻值、等压点和两路用途，并核对额外陈述。

入门要求至少两句，最多 180 个汉字。工程师题最多 280 个汉字，具体脚号可回查，有可执行的检查项。长度仅统计汉字。语义、可读性与遗漏由本次助手按原图审阅，未邀请高中生或工程师做独立理解测试。小样本不足以确定普遍排名。

## 可复核材料

1. [逐题记录](逐题记录.json) 保存模型 ID、问题、接线、原答、引用、耗时、接口返回的用量、失败分类、审阅理由和评分。网络请求返回的思考过程、密钥及请求头均未收录。格式错误时只记录分类和可用元数据。
2. [复现请求](复现请求.json) 按请求正文 SHA-256 去重。按 records 中 requests 的顺序取原始字符串。需要再次调用时请使用自己的硅基流动账户，按[对话接口文档](https://docs.siliconflow.cn/docs/api/chat-completions-post)提交所选请求，可能计费。服务版本和生成结果可能变化。
3. 这两份 JSON 与 [核验脚本](verify.cjs) 放在同一目录后执行 `node verify.cjs`。离线检查请求摘要、题目覆盖、模型、引用、长度、重复组及合计。语义审阅采用存档判断，摘要不能证明服务端身份或独立证明语义正确。

## 图纸与证据

下面六个开源工程固定到具体提交。脱敏表格和接线摘录仅用于复核，各自按原作者许可署名。
- motor · [Adafruit · DRV8833.sch](https://github.com/adafruit/Adafruit-DRV8833-Motor-Driver-Breakout-PCB/blob/dda79a86d6518d05a35091cb8b03b9c0d57d04e2/Adafruit%20DRV8833.sch) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)。
- audio · [Adafruit · PCM510x I2S DAC.sch](https://github.com/adafruit/Adafruit-PCM510x-I2S-DAC-PCB/blob/2edfe9e71b59e6acc73d0ab2b2f796149146ce74/Adafruit%20PCM510x%20I2S%20DAC.sch) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)。
- adc · [SparkFun · Hardware/SparkFun_Qwiic_12_Bit_ADC_-_4_Channel_ADS1015.sch](https://github.com/sparkfun/SparkFun_Qwiic_12_Bit_ADC_-_4_Channel_ADS1015/blob/55cca07b538b2c613d5f3e2119e8593b06a65cd0/Hardware/SparkFun_Qwiic_12_Bit_ADC_-_4_Channel_ADS1015.sch) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。
- pir · [SparkFun · Hardware/Qwiic_PIR.sch](https://github.com/sparkfun/Qwiic_PIR/blob/17b39a30d9ea2ae5aa8e94abd94721c7a31928aa/Hardware/Qwiic_PIR.sch) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。
- accel · [SparkFun · Hardware/Qwiic 1x1/SparkFun_Qwiic_Accelerometer_BMA400.sch](https://github.com/sparkfun/SparkFun_Qwiic_Accelerometer_BMA400/blob/2751c15eec8f50759e3414337c0133b55b9c19d1/Hardware/Qwiic%201x1/SparkFun_Qwiic_Accelerometer_BMA400.sch) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。
- servo · [Adafruit · PCA9685 rev C.sch](https://github.com/adafruit/Adafruit-16-Channel-PWM-Servo-Driver-PCB/blob/32578c83a5ba2946249b80b1aa1fb18ae4e61e7d/Adafruit%20PCA9685%20rev%20C.sch) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)。
- [Arduino UNO Rev3](https://docs.arduino.cc/hardware/uno-rev3/) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。
- 软静音方向按 [TI PCM510xA 第 9.3.3 节](https://www.ti.com/lit/ds/symlink/pcm5102a.pdf#page=16)核查。双运放类型参见 [TI LMV358IDGKR](https://www.ti.com/product/LMV358/part-details/LMV358IDGKR)。
- 传感器与控制接口参见 [SparkFun Qwiic PIR](https://learn.sparkfun.com/tutorials/qwiic-pir-hookup-guide)、[Bosch BMA400 数据手册第 18 页](https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bma400-ds000.pdf#page=18) 与 [NXP PCA9685](https://www.nxp.com/docs/en/data-sheet/PCA9685.pdf)。

三张新图共 281 个原图焊盘与配套 PCB 对应一致。立创 EDA 4.1.128 在隔离工程里复验导入，转换中出现了以下差异。
- pir · 图上的 `~INT~`、`~RST~` 在原始网表中写作 !INT、!RST。
- accel · 导入时 U1 的两个地脚合写为 `8*2`。原理图与 PCB 确认 8、9 脚均接地。`~CS~` 对应 !CS!。
- servo · 导入把 R11.2 单列为 `$1N14`。此页按原图和 PCB 将它归到 PWM6。示例讲解用的是另一路 PWM0。

盲测采用原图接线，导入后的图形展示另外处理以上映射。交付插件通过 351 项自动化测试，扩展在 UNO 隔离工程做离线点读检查，扩展网络请求为零。

插件 SHA-256 为 702e7c277f6135ee3b9fe81053265c9275ef0bac9aa2b70673c0b7300ae36187。本目录仅含测试记录与复现材料。
