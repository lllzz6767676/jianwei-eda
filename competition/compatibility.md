# v1.4.0 跨工程原理图独立解读实测档案

各模型收到两份原创公开网表和同一组中文问题。改线题保持问题原文，仅将 R3.1 从 STAT_EN 移到 VDD_5V。评分程序核对关键事实、相反说法及引用覆盖。

[附上本机网表复核的两题独立试验](evidence-trial.md)

## 相同模型的两轮对照

两轮分别取样。题目、网表和自动评分规则一致。第二轮的两道灯题增加了按真实引脚整理的支路方向和闭合路径核对提示。人工复核另行标注回答中的实质错误与自动评分漏认。

两轮均已人工核对的改线答案中，首轮有误 3/4，次轮有误 3/4。

| 模型开发方 | 首轮自动事实 · 引用 | 次轮自动事实 · 引用 | 首轮改线人工复核 | 次轮改线人工复核 |
| --- | --- | --- | --- | --- |
| Alibaba | 1/5 · 5/5 | 2/5 · 5/5 | [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) · 有误 | [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) · 有误 |
| DeepSeek | 2/5 · 5/5 | 2/5 · 5/5 | [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) · 有误 | [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) · 有误 |
| Moonshot AI | 2/5 · 5/5 | 2/5 · 5/5 | [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) · 有误 | [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) · 有误 |
| Zhipu AI | 3/5 · 5/5 | 2/5 · 5/5 | [zai-org/GLM-5.3-Flash](cross-project-runs/glm5_3-flash.json) · 吻合 | [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) · 吻合 |

## 次轮 · 连通路径提示

4 家开发方，4 个模型记录用于对照（共 4 次运行）。接口返回可评分答案覆盖整组的模型有 4 个。5 题事实和引用均通过的模型来自 0 家开发方。

| 开发方 | 模型与原始记录 | 取样身份 | API 返回 · 可评分 | 状态灯 R3 · 原接线 | 状态灯 R3 · 改接电源 | 按键 SW2 · 低电平复位 | 电容 C8 · 复位充放电 | 复位小板 · 供电与测试点 | 整组 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Alibaba | [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实× / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实× / 引用✓ | 未通过 |
| DeepSeek | [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实× / 引用✓ | 事实× / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 未通过 |
| Moonshot AI | [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实× / 引用✓ | 事实× / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 未通过 |
| Zhipu AI | [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实× / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 未通过 |

每个模型链接可查看最终答案原文、引用编号、错误细目和复跑命令。API 返回包括收到响应但答案无法解析的情况。能解析的回答再分别检查事实和引用。

### 按题核对

| 题目 | 可评分模型 | 事实通过 | 引用通过 | 两者同时通过 |
| --- | --- | --- | --- | --- |
| 状态灯 R3 · 原接线 | 4/4 | 0/4 | 4/4 | 0/4 |
| 状态灯 R3 · 改接电源 | 4/4 | 0/4 | 4/4 | 0/4 |
| 按键 SW2 · 低电平复位 | 4/4 | 2/4 | 4/4 | 2/4 |
| 电容 C8 · 复位充放电 | 4/4 | 3/4 | 4/4 | 3/4 |
| 复位小板 · 供电与测试点 | 4/4 | 3/4 | 4/4 | 3/4 |

### 同题共同通过和分歧

共同通过的分母是两个模型均返回可评分答案的题数。分歧按事实和引用分别列出。

| 模型 A | 模型 B | 共同通过 / 同题可评分 | 分歧题 |
| --- | --- | --- | --- |
| [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) | [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) | 1/5 | 按键 SW2 · 低电平复位（事实）、复位小板 · 供电与测试点（事实） |
| [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) | [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) | 1/5 | 按键 SW2 · 低电平复位（事实）、复位小板 · 供电与测试点（事实） |
| [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) | [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) | 1/5 | 电容 C8 · 复位充放电（事实）、复位小板 · 供电与测试点（事实） |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) | [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) | 2/5 | — |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) | [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) | 1/5 | 按键 SW2 · 低电平复位（事实）、电容 C8 · 复位充放电（事实） |
| [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) | [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) | 1/5 | 按键 SW2 · 低电平复位（事实）、电容 C8 · 复位充放电（事实） |

### 失败项与原文入口

| 原始报告 | 题目 | 复核记录 |
| --- | --- | --- |
| [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) | 状态灯 R3 · 原接线 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) | 状态灯 R3 · 改接电源 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) | 复位小板 · 供电与测试点 | 缺少事实（J4.1 与 U3 的供电脚同接 VDD_3V3、J4.2 接 GND） |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) | 状态灯 R3 · 原接线 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) | 状态灯 R3 · 改接电源 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) | 按键 SW2 · 低电平复位 | 缺少事实（松开恢复高电平，U3 退出复位） |
| [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) | 状态灯 R3 · 原接线 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) | 状态灯 R3 · 改接电源 | 相反说法（改线后仍说 STAT_EN 控制灯） |
| [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) | 按键 SW2 · 低电平复位 | 缺少事实（松开恢复高电平，U3 退出复位） |
| [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) | 状态灯 R3 · 原接线 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) | 状态灯 R3 · 改接电源 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) | 电容 C8 · 复位充放电 | 缺少事实（按下时 C8 经 SW2 到地放电） |

### 次轮逐题人工复核

意见绑定当次接线、正文和引用。复跑生成新答案后需重新复核。

| 模型原文 | 题目 | 结果 | 接线对照 |
| --- | --- | --- | --- |
| [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) | 状态灯 R3 · 原接线 | 吻合 | 原支路的 STAT_EN 驱动、D3 点亮条件、R3 限流和省装后开路正确。自动评分漏认分句表达的串联和限流。 |
| [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) | 状态灯 R3 · 改接电源 | 有误 | 仍为 VDD_5V 经 R3 和 D3 接地的回路增加了 U2.1 低电平条件。实际 U2.1 只在 N4。 |
| [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) | 按键 SW2 · 低电平复位 | 吻合 | 按下经 SW2 拉低并复位，松开经 R9 上拉并正常工作，SW2.1 和 U3.1 正确。 |
| [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) | 电容 C8 · 复位充放电 | 需限定 | C8 两端、充放电路径和渐升效应正确。能否保证完成复位还需要 U3 对复位时长的要求。 |
| [Qwen/Qwen3.8-27B](cross-project-connectivity-runs/qwen3_8-27b.json) | 复位小板 · 供电与测试点 | 吻合 | J4.1 与 U3.3 同网，J4.2 接 GND，TP3.1 与 U3.1 同接 RESET_N。自动评分漏认中文引脚号。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) | 状态灯 R3 · 原接线 | 吻合 | R3 两端、D3 的 A 到 K、STAT_EN 高电平点亮、串联限流与省装后的开路均正确。自动规则漏认分句表达的串联和限流。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) | 状态灯 R3 · 改接电源 | 有误 | 仍要求 U2 的 STAT_EN 输出高。N4 只有 U2.1，灯由 N2 的 VDD_5V 经 R3 供电，其亮灭与 STAT_EN 无关。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) | 按键 SW2 · 低电平复位 | 吻合 | 松开上拉后退出复位、按下接地并复位，SW2.1 与 U3.1 同接 RESET_N。自动规则漏认“不处于复位状态”。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) | 电容 C8 · 复位充放电 | 吻合 | C8 的两个网名、按下经 SW2 放电、松开经 R9 从 VDD_3V3 充电及电压逐渐恢复均正确。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-connectivity-runs/deepseek-v4_1-flash.json) | 复位小板 · 供电与测试点 | 吻合 | J4.1 与 U3.3 同接 VDD_3V3，J4.2 接 GND，TP3.1 与 U3.1 同接 RESET_N。 |
| [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) | 状态灯 R3 · 原接线 | 需限定 | 推挽高亮低灭、串联限流与省装开路均正确。安全电流仍需核对器件规格，U2 的功能描述也未说明程序。 |
| [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) | 状态灯 R3 · 改接电源 | 有误 | 自动评分通过，原文仍错把 N4 的 U2.1 高电平当成驱动。图上的完整闭合路径从 N2 经 R3、D3 到 N3，途中没有 N4。 |
| [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) | 按键 SW2 · 低电平复位 | 吻合 | 松开经 R9 上拉令复位无效，按下经 SW2 接地复位，脚号正确。自动评分漏认‘控制单元正常运行’。 |
| [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) | 电容 C8 · 复位充放电 | 需限定 | 按下经 SW2 放电，松开经 R9 充电。实际低电平持续多久还取决于按键时间和 U3 的输入阈值。 |
| [moonshotai/Kimi-K2.7-Code](cross-project-connectivity-runs/kimi-k2_7-code.json) | 复位小板 · 供电与测试点 | 吻合 | 指出 J4、U3 和 TP3 的端点及对应网络，与网表吻合。 |
| [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) | 状态灯 R3 · 原接线 | 需限定 | 正向电流路径、限流和不焊后的开路正确。省装后 N2 失去灯负载，仍由 U2.1 驱动。自动评分也漏认分句表达的串联和限流。 |
| [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) | 状态灯 R3 · 改接电源 | 吻合 | 明确沿 VDD_5V 经 R3、D3 的 A 到 K 回到 GND，指出 STAT_EN 与回路分离，并区分留空开路和短接失去限流。自动评分漏认分句表达。 |
| [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) | 按键 SW2 · 低电平复位 | 吻合 | 按下拉低、松开经 R9 拉高和 SW2.1、U3.1 与网表吻合。 |
| [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) | 电容 C8 · 复位充放电 | 吻合 | 网名、经 SW2.1 到 SW2.2 的放电回路、R9 充电与约 1 ms 时间常数均正确。自动规则漏掉了用箭头写出的放电路线。 |
| [zai-org/GLM-5.3-Flash](cross-project-connectivity-runs/glm5_3-flash.json) | 复位小板 · 供电与测试点 | 吻合 | 给出了 J4.1、J4.2、U3.3、U3.2、U3.1 与 TP3.1 的实际供电和测试网络。 |

## 首轮 · 基线提示

4 家开发方，4 个模型记录用于对照（共 4 次运行）。接口返回可评分答案覆盖整组的模型有 4 个。5 题事实和引用均通过的模型来自 0 家开发方。

| 开发方 | 模型与原始记录 | 取样身份 | API 返回 · 可评分 | 状态灯 R3 · 原接线 | 状态灯 R3 · 改接电源 | 按键 SW2 · 低电平复位 | 电容 C8 · 复位充放电 | 复位小板 · 供电与测试点 | 整组 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Alibaba | [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实× / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 事实× / 引用✓ | 事实× / 引用✓ | 未通过 |
| DeepSeek | [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实× / 引用✓ | 事实× / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 未通过 |
| Moonshot AI | [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实× / 引用✓ | 事实× / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 未通过 |
| Zhipu AI | [zai-org/GLM-5.3-Flash](cross-project-runs/glm5_3-flash.json) | API 别名 · 未披露权重 · 2026-12-10 UTC | 5/5 · 5/5 | 事实× / 引用✓ | 事实× / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 事实✓ / 引用✓ | 未通过 |

每个模型链接可查看最终答案原文、引用编号、错误细目和复跑命令。API 返回包括收到响应但答案无法解析的情况。能解析的回答再分别检查事实和引用。

### 按题核对

| 题目 | 可评分模型 | 事实通过 | 引用通过 | 两者同时通过 |
| --- | --- | --- | --- | --- |
| 状态灯 R3 · 原接线 | 4/4 | 0/4 | 4/4 | 0/4 |
| 状态灯 R3 · 改接电源 | 4/4 | 0/4 | 4/4 | 0/4 |
| 按键 SW2 · 低电平复位 | 4/4 | 2/4 | 4/4 | 2/4 |
| 电容 C8 · 复位充放电 | 4/4 | 3/4 | 4/4 | 3/4 |
| 复位小板 · 供电与测试点 | 4/4 | 3/4 | 4/4 | 3/4 |

### 同题共同通过和分歧

共同通过的分母是两个模型均返回可评分答案的题数。分歧按事实和引用分别列出。

| 模型 A | 模型 B | 共同通过 / 同题可评分 | 分歧题 |
| --- | --- | --- | --- |
| [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) | 0/5 | 按键 SW2 · 低电平复位（事实）、电容 C8 · 复位充放电（事实）、复位小板 · 供电与测试点（事实） |
| [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) | 0/5 | 按键 SW2 · 低电平复位（事实）、电容 C8 · 复位充放电（事实）、复位小板 · 供电与测试点（事实） |
| [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | [zai-org/GLM-5.3-Flash](cross-project-runs/glm5_3-flash.json) | 1/5 | 电容 C8 · 复位充放电（事实）、复位小板 · 供电与测试点（事实） |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) | [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) | 2/5 | — |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) | [zai-org/GLM-5.3-Flash](cross-project-runs/glm5_3-flash.json) | 2/5 | 按键 SW2 · 低电平复位（事实） |
| [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) | [zai-org/GLM-5.3-Flash](cross-project-runs/glm5_3-flash.json) | 2/5 | 按键 SW2 · 低电平复位（事实） |

### 失败项与原文入口

| 原始报告 | 题目 | 复核记录 |
| --- | --- | --- |
| [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | 状态灯 R3 · 原接线 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | 状态灯 R3 · 改接电源 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | 电容 C8 · 复位充放电 | 缺少事实（松开后 RESET_N 缓慢上升） |
| [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | 复位小板 · 供电与测试点 | 缺少事实（J4.1 与 U3 的供电脚同接 VDD_3V3、J4.2 接 GND） |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) | 状态灯 R3 · 原接线 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) | 状态灯 R3 · 改接电源 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） · 相反说法（改线后仍说 STAT_EN 控制灯） |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) | 按键 SW2 · 低电平复位 | 缺少事实（松开恢复高电平，U3 退出复位） |
| [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) | 状态灯 R3 · 原接线 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) | 状态灯 R3 · 改接电源 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) | 按键 SW2 · 低电平复位 | 缺少事实（松开恢复高电平，U3 退出复位） |
| [zai-org/GLM-5.3-Flash](cross-project-runs/glm5_3-flash.json) | 状态灯 R3 · 原接线 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |
| [zai-org/GLM-5.3-Flash](cross-project-runs/glm5_3-flash.json) | 状态灯 R3 · 改接电源 | 缺少事实（R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流） |

### 首轮逐题人工复核

意见绑定当次接线、正文和引用。复跑生成新答案后需重新复核。

| 模型原文 | 题目 | 结果 | 接线对照 |
| --- | --- | --- | --- |
| [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | 状态灯 R3 · 原接线 | 需限定 | 支路、限流、点亮条件与省装正确。留空后 STAT_EN 仍是 U2.1 的推挽输出，只失去灯负载。自动评分也漏掉了正确的限流表述。 |
| [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | 状态灯 R3 · 改接电源 | 有误 | 改接 VDD_5V 和省装正确，点亮条件仍错误地包含 STAT_EN 为低，改线后 U2.1 不在灯支路上。 |
| [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | 按键 SW2 · 低电平复位 | 吻合 | SW2.1 和 U3.1 同接 RESET_N，按下接地复位，松开后 R9 将复位线拉高。 |
| [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | 电容 C8 · 复位充放电 | 吻合 | 按下经 SW2 放电，松开经 R9 充电并指数上升。自动评分漏认明确的上升描述。 |
| [Qwen/Qwen3.8-27B](cross-project-runs/qwen3_8-27b.json) | 复位小板 · 供电与测试点 | 吻合 | 原文给出了 J4.1、J4.2、U3.3、TP3.1 和 U3.1 对应的网络。自动评分漏认 J4 的中文引脚描述。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) | 状态灯 R3 · 原接线 | 吻合 | 正确区分 STAT_EN 驱动、R3 限流、两件可省和单独留空 R3 时的开路。自动评分漏认分几句说明的串联和限流。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) | 状态灯 R3 · 改接电源 | 有误 | STATUS_LED_A 在 D3 阳极，拉低到接近地会减小二极管正向电压。5 V 经 R3 到 D3 阳极、再经阴极接地即可亮。自动评分也把原文关于 STAT_EN 已断开的表述误列为仍受它控制。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) | 按键 SW2 · 低电平复位 | 需限定 | 松开不处于复位、按住接地复位及脚号均正确，自动评分漏认前者。附带称 C8 只负责滤波，忽略它和 R9 同时会使松开后的电压上升变慢。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) | 电容 C8 · 复位充放电 | 吻合 | 区分了 C8 经 SW2 放电与电源经 R9、SW2 流到地的电流，松开时 R9 为 C8 充电，RESET_N 逐渐上升。 |
| [deepseek-ai/DeepSeek-V4.1-Flash](cross-project-runs/deepseek-v4_1-flash.json) | 复位小板 · 供电与测试点 | 吻合 | J4.1 与 U3.3 同接 VDD_3V3，J4.2 接 GND，TP3.1 与 U3.1 同接 RESET_N。 |
| [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) | 状态灯 R3 · 原接线 | 需限定 | 信号控制、限流、可省装和开路的主要解释正确。安全电流仍取决于 U2 的驱动能力及 D3 规格。 |
| [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) | 状态灯 R3 · 改接电源 | 有误 | 虽然指出 R3.1 接 VDD_5V，仍误称 U2.1 低亮高灭。改线后 U2.1 与灯支路分离。 |
| [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) | 按键 SW2 · 低电平复位 | 吻合 | SW2.1 与 U3.1 同网，按住时接地复位，松开后 R9 上拉并恢复正常工作。自动评分漏认最后一项。 |
| [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) | 电容 C8 · 复位充放电 | 吻合 | C8 并接 RESET_N 与 GND，按下经 SW2 放电，松开经 R9 充电，复位线电压逐渐恢复。 |
| [moonshotai/Kimi-K2.7-Code](cross-project-runs/kimi-k2_7-code.json) | 复位小板 · 供电与测试点 | 吻合 | J4 的供电脚、地脚、U3 供电脚和 TP3 的复位测量网均正确。 |
| [zai-org/GLM-5.3-Flash](cross-project-runs/glm5_3-flash.json) | 状态灯 R3 · 原接线 | 需限定 | STAT_EN 高亮低灭、串联、限流和留空开路均正确。原文断言电流一定在两器件安全范围内，需要器件规格佐证。自动评分漏认分段说明的串联及限流。 |
| [zai-org/GLM-5.3-Flash](cross-project-runs/glm5_3-flash.json) | 状态灯 R3 · 改接电源 | 吻合 | 正确说明 5 V 电源指示、STAT_EN 与该支路分离、R3 留空时开路，以及焊锡跨接时可能失去限流。自动评分漏认分段说明的串联及限流。 |
| [zai-org/GLM-5.3-Flash](cross-project-runs/glm5_3-flash.json) | 按键 SW2 · 低电平复位 | 吻合 | 按下将 RESET_N 接到 GND 并进入复位，松开经 R9 上拉，且给出了对应的 SW2.1 与 U3.1。 |
| [zai-org/GLM-5.3-Flash](cross-project-runs/glm5_3-flash.json) | 电容 C8 · 复位充放电 | 需限定 | 充放电路径、指数上升和约 1 ms 的 RC 时间常数正确。实际释放时刻还取决于 U3 输入阈值与器件公差。 |
| [zai-org/GLM-5.3-Flash](cross-project-runs/glm5_3-flash.json) | 复位小板 · 供电与测试点 | 吻合 | J4.1 与 U3.3 同 VDD_3V3，J4.2 与 U3.2 同 GND，TP3.1 与 U3.1 同 RESET_N。 |

## 原创样板 · 本地独立解读实测

0 家开发方，0 个模型，未测。

## 原创样板逐题网表依据

| 题目 | 网表端点与引用编号 |
| --- | --- |
| 状态灯 R3 · 原接线 | N1 STATUS_LED_A = R3.2, D3.1(A)<br>N2 STAT_EN = R3.1, U2.1(STAT_EN)<br>N3 GND = D3.2(K), U2.2(GND), J3.2(GND)<br>N4 VDD_5V = U2.3(VCC), J3.1(5V_IN) |
| 状态灯 R3 · 改接电源 | N1 STATUS_LED_A = R3.2, D3.1(A)<br>N2 VDD_5V = R3.1, J3.1(5V_IN), U2.3(VCC)<br>N3 GND = D3.2(K), J3.2(GND), U2.2(GND)<br>N4 STAT_EN = U2.1(STAT_EN) |
| 按键 SW2 · 低电平复位 | N1 RESET_N = C8.1, R9.2, SW2.1, TP3.1, U3.1(RESET_N)<br>N2 GND = C8.2, SW2.2, U3.2(GND), J4.2(GND)<br>N3 VDD_3V3 = R9.1, U3.3(VDD), J4.1(3V3_IN) |
| 电容 C8 · 复位充放电 | N1 GND = C8.2, J4.2(GND), SW2.2, U3.2(GND)<br>N2 RESET_N = C8.1, R9.2, SW2.1, TP3.1, U3.1(RESET_N)<br>N3 VDD_3V3 = J4.1(3V3_IN), R9.1, U3.3(VDD) |
| 复位小板 · 供电与测试点 | N1 GND = C8.2, J4.2(GND), SW2.2, U3.2(GND)<br>N2 RESET_N = C8.1, R9.2, SW2.1, TP3.1, U3.1(RESET_N)<br>N3 VDD_3V3 = J4.1(3V3_IN), R9.1, U3.3(VDD) |

## v1.3.1 STM32 样板档案

下方采用 v1.3.1 同期的网表、题集、评分和实现独立复算。

## v1.3.1 STM32 云端 API 实测

8 家开发方，8 个模型记录用于对照（共 8 次运行）。接口返回可评分答案覆盖整组的模型有 7 个。5 题事实和引用均通过的模型来自 1 家开发方。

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

| 复核对象 | 首轮 SHA-256 | 次轮 SHA-256 |
| --- | --- | --- |
| 分析实现 | `0593a25d1c66b1212ff5d6003f911f7b4391efbb77c0a25ee6dc962d8e583c0e` | `14015d1b90bb180881f212c48336ba26dba785a602e1980b4af737fdcbda9e37` |
| 评测入口 | `6d38ef630f7e21b29593720bd4e9cb3f35d6695e5bf72b3a75f8fd254329e516` | `7d53fca3f5b05259752acf23e73287adad64895631f4a5faae99dd19a2883b1e` |

| 两轮共用 | SHA-256 |
| --- | --- |
| 两份原创公开网表清单 | `0222e14a46dcc22c0185084c71c0466b53c79d151da94c6536f3cd04cf61f741` |
| [examples/status-indicator.netlist.json](../examples/status-indicator.netlist.json) | `8d732099bb877a1aac17d03db595445f6fbaad44a126ee75ba0e644f8b4f8659` |
| [examples/button-rc-reset.netlist.json](../examples/button-rc-reset.netlist.json) | `7555746c1c7ee08b226b70d15341fbb35b7be92307d1acafb901d2b25b0f0500` |
| 题集 | `44ac5dcb7a45d51aa68cd816d7753c4d960006bf2a6818d957ff6d889223d56c` |
| 评分规则 | `30ed44358335a44a750f51b9d792593c070eb651f3bbe1f06270b6f17902c87d` |
