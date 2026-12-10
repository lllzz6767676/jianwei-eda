# v1.3.1 原理图独立解读实测

每个模型使用同一份公开 STM32 宿主网表及同一组中文问题。改线题只在内存副本里把 R14 的 2 脚从 PC13 接到 3V3。评分程序根据模型最终原文逐条核对事实，再验证引用编号与关键端点。

[查看逐题原文复核、错在哪里及图上依据](#对照接线复核模型原文)

## 云端 API 实测

8 家开发方，8 个模型记录用于对照（共 8 次运行）。接口返回可评分答案覆盖整组的模型有 7 个。五题事实和引用均通过的模型来自 1 家开发方。

| 开发方 | 模型与原始记录 | 取样身份 | API 返回 · 可评分 | R14 原图 | NRST 复位 | C6 供电 | R14 改线 | 整板概览 | 整组 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Alibaba | [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实× / 引用✓ | 未通过 |
| Ant Group | [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实× / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实× / 引用✓ | 事实× / 引用× | 未通过 |
| ByteDance | [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 0/5 | 无可评分回答 | 无可评分回答 | 无可评分回答 | 无可评分回答 | 无可评分回答 | 未通过 |
| China Telecom AI | [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 未通过 |
| DeepSeek | [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 通过 |
| Meituan | [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 未通过 |
| Moonshot AI | [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实× / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 未通过 |
| Zhipu AI | [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 未通过 |

每个模型链接可查看最终答案原文、引用编号、错误细目和复跑命令。API 返回包括收到响应但答案无法解析的情况。能解析的回答再分别检查事实和引用。

### 按题核对

| 题目 | 可评分模型 | 事实通过 | 引用通过 | 两者同时通过 |
| --- | --- | --- | --- | --- |
| R14 原图 | 7/8 | 6/7 | 7/7 | 6/7 |
| NRST 复位 | 7/8 | 7/7 | 7/7 | 7/7 |
| C6 供电 | 7/8 | 5/7 | 7/7 | 5/7 |
| R14 改线 | 7/8 | 3/7 | 7/7 | 3/7 |
| 整板概览 | 7/8 | 5/7 | 6/7 | 5/7 |

### 同题共同通过和分歧

共同通过的分母是两个模型均返回可评分答案的题数。分歧按事实和引用分别列出。

| 模型 A | 模型 B | 共同通过 / 同题可评分 | 分歧题 |
| --- | --- | --- | --- |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | 2/5 | R14 原图（事实）、R14 改线（事实）、整板概览（引用） |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | 无同题可评分 | — |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | 3/5 | R14 改线（事实）、整板概览（事实） |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | 4/5 | 整板概览（事实） |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | 3/5 | C6 供电（事实）、整板概览（事实） |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | 2/5 | C6 供电（事实）、R14 改线（事实）、整板概览（事实） |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | 3/5 | R14 改线（事实）、整板概览（事实） |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | 无同题可评分 | — |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | 2/5 | R14 原图（事实）、整板概览（事实/引用） |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | 2/5 | R14 原图（事实）、R14 改线（事实）、整板概览（事实/引用） |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | 1/5 | R14 原图（事实）、C6 供电（事实）、R14 改线（事实）、整板概览（事实/引用） |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | 1/5 | R14 原图（事实）、C6 供电（事实）、整板概览（事实/引用） |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | 2/5 | R14 原图（事实）、整板概览（事实/引用） |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | 无同题可评分 | — |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | 无同题可评分 | — |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | 无同题可评分 | — |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | 无同题可评分 | — |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | 无同题可评分 | — |
| [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | 4/5 | R14 改线（事实） |
| [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | 3/5 | C6 供电（事实）、R14 改线（事实） |
| [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | 3/5 | C6 供电（事实） |
| [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | 4/5 | — |
| [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | 4/5 | C6 供电（事实） |
| [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | 3/5 | C6 供电（事实）、R14 改线（事实） |
| [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | 4/5 | R14 改线（事实） |
| [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | 3/5 | R14 改线（事实） |
| [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | 3/5 | C6 供电（事实）、R14 改线（事实） |
| [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | 3/5 | C6 供电（事实） |

### 失败项与原文入口

| 原始报告 | 题目 | 复核记录 |
| --- | --- | --- |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | 整板概览 | 缺少事实（主控的供电网名称为 3V3） |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | R14 原图 | 缺少事实（仅在完全不用这一指示功能时可同时留空灯与电阻） |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | R14 改线 | 缺少事实（R14 由 3V3 电源供电、仅在完全不用这一指示功能时可同时留空灯与电阻、改接后成为 3V3 有电时的电源指示） |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | 整板概览 | 缺少事实（USB1 的 +5V 接 LDO1 输入、主控的供电网名称为 3V3、H5 引出 SWDIO 数据和 SWCLK 时钟） · 引用未覆盖（3V3 网有 U1 供电端） |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | R14 原图 | 无可评分回答（模型没有返回可读取的答案。） |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | NRST 复位 | 无可评分回答（模型没有返回可读取的答案。） |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | C6 供电 | 无可评分回答（模型没有返回可读取的答案。） |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | R14 改线 | 无可评分回答（模型没有返回可读取的答案。） |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | 整板概览 | 无可评分回答（模型没有返回可读取的答案。） |
| [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | R14 改线 | 缺少事实（R14 由 3V3 电源供电、改接后成为 3V3 有电时的电源指示） |
| [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | C6 供电 | 缺少事实（说明电容充放电或旁路减小电压波动） |
| [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | C6 供电 | 缺少事实（主控需要更多电流时电容提供短时电流、说明电容充放电或旁路减小电压波动） |
| [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | R14 改线 | 缺少事实（R14 由 3V3 电源供电、改接后成为 3V3 有电时的电源指示） |
| [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | R14 改线 | 相反说法（把空焊电阻形成的开路说成直连或过流） |

## 对照接线复核模型原文

下表逐句核对端点、装配条件及模型额外推断。吻合表示本次对照未发现具体错误；需限定表示主要结论成立，但措辞或附带推断需要补充条件；有误表示原文中至少有一处具体错误。完整原文可点击模型名，每条复核意见都绑定当次接线、回答和引用的摘要。重新调用同一模型产生的新回答需要重新复核。

| 题目 | 吻合 | 需限定 | 有误 | 待复核 | 未取得正文 |
| --- | --- | --- | --- | --- | --- |
| R14 原图 | 5 | 1 | 1 | 0 | 1 |
| NRST 复位 | 6 | 0 | 1 | 0 | 1 |
| C6 供电 | 3 | 3 | 1 | 0 | 1 |
| R14 改线 | 2 | 2 | 3 | 0 | 1 |
| 整板概览 | 1 | 2 | 4 | 0 | 1 |

### R14 原图

| 模型原文 | 对照结果 | 接线依据与说明 |
| --- | --- | --- |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | 吻合 | 正确指出 PC13 驱动 LED1、R14 限流，以及去掉这项功能时两件可一起留空。 |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | 有误 | 认出了 PC13、R14、LED1，但省掉 R14、留着 LED1 时，LED1 正极这一端悬空，灯会熄灭。 |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | 未取得正文 | 模型没有返回可读取的答案。 |
| [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | 吻合 | 从 PC13 到 LED1 正极的支路和限流作用正确，省掉指示功能后仍可从 J1.19 使用 PC13。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | 吻合 | R14.2 连 PC13，R14.1 连 LED1 正极。省掉整条灯支路后，PC13 仍连 U1.2 与 J1.19。 |
| [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | 吻合 | 正确识别 PC13 驱动和 R14 限流。1.3 mA 是假设 LED 正向压降为 2 V 的估算，原文说明了这一条件。 |
| [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | 需限定 | PC13 驱动、R14 限流以及两件可一起省装均正确。单独跨接 R14 会绕过限流；单独跨接 LED1 仍隔着 R14。只有两处都跨接时，这一支路才把 PC13 直接接地。 |
| [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | 吻合 | PC13 高电平时，电流可流过 R14、LED1 到地。两件一起省装，PC13 到排针的连接仍在。 |

### NRST 复位

| 模型原文 | 对照结果 | 接线依据与说明 |
| --- | --- | --- |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | 吻合 | SW1.2 和 U1.7 的脚号、电平变化与复位状态均正确。 |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | 吻合 | 正确识别按下拉低、松开拉高及 SW1.2、U1.7。松开后的标称电压接近 3.3 V。 |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | 未取得正文 | 模型没有返回可读取的答案。 |
| [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | 吻合 | 按键按住时经 SW1 接地，松开经 R15 回到 3V3。SW1.2 与 U1.7 都在 NRST 上。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | 吻合 | 按钮 SW1.2 和芯片 U1.7 同接 NRST。按住接地，松开由 R15 拉回高电平。 |
| [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | 有误 | SW1.2、U1.7、电平和复位结论正确。按下按钮时，C5 通过 SW1 放电到地；松开后才由 3V3 经 R15 给 C5 充电。 |
| [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | 吻合 | 按住 SW1 把 U1.7 拉低，松开后 R15 把 NRST 拉回高电平；SW1 的对应脚号为 2。 |
| [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | 吻合 | SW1.2、U1.7、R15 上拉和 C5 回充的路径均与网表一致。 |

### C6 供电

| 模型原文 | 对照结果 | 接线依据与说明 |
| --- | --- | --- |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | 吻合 | C6 的两端是 GND 和 3V3，电荷在负载电流突增时经供电网流向负载。 |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | 需限定 | 接线和抑制电压波动的方向正确。此题的负载突增需要 C6 放电补充电流，网表里没有多用电表触发的事件。 |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | 未取得正文 | 模型没有返回可读取的答案。 |
| [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | 吻合 | 正确读出 C6.1 接 GND、C6.2 接 3V3，负载突变时由电容先补上电流。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | 吻合 | C6.2 接 3V3、C6.1 接地，负载突然多用电时，电容放电补上短时电流。 |
| [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | 需限定 | “电压下降变小”正确表达了减轻瞬间跌落，自动评分漏认这一措辞。“恢复变慢”取决于供电系统和负载，网表无法确定。 |
| [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | 有误 | 正确解释了 C6 放电补流。R13 属于另一条指示灯支路，H3/H4/H5 是同网端点；图中没有证据表明给 C6 充电的电流必须经过这些器件。 |
| [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | 需限定 | 去耦作用和 C6 两端网络正确。U1 的 9 脚叫 VDDA，24、36、48 脚才是 VDD；四脚在这张图上都接 3V3。 |

### R14 改线

| 模型原文 | 对照结果 | 接线依据与说明 |
| --- | --- | --- |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | 需限定 | “无通路”仅适用于这条 LED 支路，板上其他负载仍可取电。留空能省用料，现有 PCB 上的封装仍占原位置。 |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | 有误 | 这条灯支路可单独放弃。3V3 和 GND 之间即使还有别的必要负载，它们也可继续工作，省掉两件指示灯元件不需要这个附加条件。 |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | 未取得正文 | 模型没有返回可读取的答案。 |
| [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | 需限定 | 已经读出 3V3 取代 PC13 以及整条支路可省。留下空焊盘就会断路，无须再割断图中的铜线。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | 有误 | 正确读出了 3V3 驱动和两件可一起留空。最后一句混淆了两种跨接。LED1 已装时跨接 R14 会绕过限流；R14 已装时跨接 LED1，电流仍须经过 1 kΩ，不能说是电源直接短路。 |
| [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | 吻合 | 明确说出 3V3 供电、R14 限流。串联的两件中任一件留空，灯都不会亮。 |
| [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | 吻合 | 回答明确给出 3V3 经 R14、LED1 到 GND 的支路及省装条件。自动评分没有识别这一处对电源驱动的描述。 |
| [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | 有误 | 只焊 LED1、让 R14 留空时，支路断开，灯不亮。只有在灯已装时用锡桥、导线或零欧电阻跨接 R14 的两个焊盘，才会绕过限流。 |

### 整板概览

| 模型原文 | 对照结果 | 接线依据与说明 |
| --- | --- | --- |
| [Qwen/Qwen3.8-27B](cloud-runs/qwen3_8-27b.json) | 有误 | LDO1.5 的网名是 3.3V，U1 的 VDD 和 VDDA 所接的网名是 3V3。网表没有显示两者直接相连，不能据此断言 LDO 已向主控供电。 |
| [inclusionAI/Ling-flash-2.0](cloud-runs/ling-flash-2_0.json) | 有误 | USB 电源是 VBUS，经 +5V 到 LDO1.1。VBAT 是不同名称的引脚；主控接独立的 3V3。外部调试器的连接器是 H5。 |
| [ByteDance-Seed/Seed-OSS-36B-Instruct](cloud-runs/seed-oss-36b-instruct.json) | 未取得正文 | 模型没有返回可读取的答案。 |
| [XingChenAGI/Xing4.1-Preview](cloud-runs/xing4_1-preview.json) | 有误 | J1.3 与 J2.1 都在 3V3 网上，不能证明它们将 3V3 与 LDO1.5 的 3.3V 直接相连。H5 与 USB 的脚号正确。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cloud-runs/deepseek-v4_1-flash.json) | 需限定 | USB、稳压器和调试脚均能对上。网表把 LDO1.5 和 U1 的电源脚分在两个网里；外部是否用跳线把两网连通，仍需查看实板或接线。 |
| [meituan-longcat/LongCat-2.0](cloud-runs/longcat-2_0.json) | 需限定 | 正确分清了 3.3V 和 3V3。J1.3 和 J2.1 都接 3V3，仅凭这两个端点无法断定是哪一针向板内供电。 |
| [moonshotai/Kimi-K2.7-Code](cloud-runs/kimi-k2_7-code.json) | 有误 | USB1 的 VBUS 是 2、11 脚，10 脚是 CC2。稳压输出 3.3V 与 U1 供电 3V3 分属不同网，两个名字不能代替连接证据。H5 的两条调试信号正确。 |
| [zai-org/GLM-5.3-Flash](cloud-runs/glm5_3-flash.json) | 吻合 | 分清了 USB 的 VBUS、LDO1 输出的 3.3V 和主控所接的 3V3，也读出了 H5.2 与 H5.3。 |

## 本地独立解读实测

0 家开发方，0 个模型，未测。

## 历史记录

早期本地试验保留当时的 JSON 和评分。v1.2 分类实测另用三道题统计模型选对点读栏目，所列数字适用于当时的分类测试。

| 开发方 | 模型和原文 | 用途 |
| --- | --- | --- |
| DeepSeek | [deepseek-r1:7b](history/analysis-pilot/deepseek-r1-7b.json) | 早期独立生成试验原文 |
| LG AI Research | [exaone3.5:2.4b](history/analysis-pilot/exaone3_5-2_4b.json) | 早期独立生成试验原文 |
| Google | [gemma3:4b](history/analysis-pilot/gemma3-4b.json) | 早期独立生成试验原文 |
| IBM | [granite3.3:2b](history/analysis-pilot/granite3_3-2b.json) | 早期独立生成试验原文 |
| Meta | [llama3.2:3b](history/analysis-pilot/llama3_2-3b.json) | 早期独立生成试验原文 |
| Mistral AI | [ministral-3:3b](history/analysis-pilot/ministral-3-3b.json) | 早期独立生成试验原文 |
| Microsoft | [phi3.5:latest](history/analysis-pilot/phi3_5-latest.json) | 早期独立生成试验原文 |

[v1.3.0 首轮云端实测、失败原文和装配复核](history/cloud-v1.3.0/README.md)

[v1.2 分类实测表](compatibility-v1.2.md)

## 复核方式

运行 `npm run matrix` 可重算已保存报告。正常退出表示审计完成。无报告表示未测，表中的模型通过状态以重算结果为准。云端服务可更新别名对应的版本，报告保留请求时实际返回的标识与用量。

| 复核对象 | SHA-256 |
| --- | --- |
| 分析实现 | `bff2f6aca69bc11ab9a0607aa1a7a2c94dfcea6239b2a5e4f7ca1d5bd9e93277` |
| 原始宿主网表 | `c6ec380f40e6bca98ad3c984f1a36093bcb3991e2f1e94d68fbab60b0e605497` |
| 题集 | `715374053c45b1fff552bd7af3e0f5c8f967f48a18581f710d12f9d6b0dabfd7` |
| 评分规则 | `ea4c700cafc61bbc7969ab2017ad0fbcaaa4be4afc3c12534e9c9d8d4467a269` |
| 评测入口 | `10d5a1141dba06d1c49e1a1a78e5957e2852d65b7d06d5933a334b48b56a21d8` |
