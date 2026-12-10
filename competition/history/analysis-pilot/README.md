# 独立解读功能的开发试跑

2026 年 12 月 10 日，三个测试组使用 Ollama 0.40.21 在本机对七款模型做了初测。每款都收到同一套五道 STM32 问题和网表摘录。以下文件保留当时的实际最终回答、模型标识、逐题评分与失败原因。

| 模型 | 初测报告 |
| --- | --- |
| Google Gemma 3 4B | [实际回答](gemma3-4b.json) |
| Meta Llama 3.2 3B | [实际回答](llama3_2-3b.json) |
| DeepSeek R1 Distill Qwen 7B | [实际回答](deepseek-r1-7b.json) |
| Microsoft Phi 3.5 Mini | [实际回答](phi3_5-latest.json) |
| IBM Granite 3.3 2B | [实际回答](granite3_3-2b.json) |
| LG EXAONE 3.5 2.4B | [实际回答](exaone3_5-2_4b.json) |
| Mistral Ministral 3 3B | [实际回答](ministral-3-3b.json) |

Gemma 写出了 PC13 和 LED1，同时建议灯直接接电源。Llama 识别了限流作用，但遗漏了放弃指示功能时能否同时省装灯和电阻。Ministral 在负载突增时说电容吸收电流。负载增大、电压开始下跌时，已充电的旁路电容会暂时向负载提供电流。Granite 的一条回答把 LED 的接线说反，早期评分器仍判通过。[逐题人工复核](analysis-review-deepseek-phi-granite.md)

这些问题促成了接线索引、缺失引用复核、灯支路的接线冲突提示和评分回归测试。初测使用当时的实现，文件中的自动分数保留原状。当前版本的云端记录按同一版本和统一题组单独统计。[当前版本的实测](../../compatibility.md)
