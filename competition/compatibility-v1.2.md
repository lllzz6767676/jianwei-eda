# v1.2.0 模型实测记录

本次测试覆盖 19 家模型开发方、24 个模型版本。其中 17 个版本在同一版作品的三道中文题上全部通过，按开发方去重后为 17 家。

每个模型名链接到原始 JSON，内含运行命令、权重摘要或版本、输入、预期、实际栏目、网表证据与用时。Ollama 是本地推理工具。结果描述这些版本在本题组上的表现，赛事计分以主办方复核为准。

| 模型开发方 | 模型和记录 | R14 装配 | NRST 引脚 | C6 原理 | 整组 |
| --- | --- | --- | --- | --- | --- |
| 01.AI | [yi:6b-chat](runs/yi-6b-chat.json) | × UNKNOWN | ✓ PINS | ✓ FUNCTION | 未通过 |
| Alibaba | [qwen2.5:1.5b](runs/qwen2_5-1_5b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| Allen Institute for AI | [olmo2:7b](runs/olmo2-7b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| Cohere | [command-r7b:7b](runs/command-r7b-7b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| DeepSeek | [deepseek-r1:1.5b](runs/deepseek-r1-1_5b.json) | × PINS | ✓ PINS | ✓ FUNCTION | 未通过 |
| DeepSeek | [deepseek-r1:7b](runs/deepseek-r1-7b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| Google | [gemma3:1b](runs/gemma3-1b.json) | × UNKNOWN | ✓ PINS | ✓ FUNCTION | 未通过 |
| Google | [gemma3:4b](runs/gemma3-4b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| Hugging Face | [hf.co/ggml-org/SmolLM3-3B-GGUF:Q4_K_M](runs/huggingface-smollm3-3b-q4-k-m.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| Hugging Face | [smollm2:1.7b](runs/smollm2-1_7b.json) | ✓ FIT | × FIT | × FIT | 未通过 |
| IBM | [granite3.3:2b](runs/granite3_3-2b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| LG AI Research | [exaone3.5:2.4b](runs/exaone3_5-2_4b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| Liquid AI | [lfm2.5-thinking:1.2b](runs/lfm2_5-thinking-1_2b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| Meta | [llama3.2:1b](runs/llama3_2-1b.json) | × FUNCTION | ✓ PINS | ✓ FUNCTION | 未通过 |
| Meta | [llama3.2:3b](runs/llama3_2-3b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| Microsoft | [phi3.5:latest](runs/phi3_5-latest.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| Mistral AI | [ministral-3:3b](runs/ministral-3-3b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| NVIDIA | [nemotron-mini:4b](runs/nemotron-mini-4b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| OpenBMB / 面壁智能 | [hf.co/mradermacher/MiniCPM4-0.5B-GGUF:Q8_0](runs/minicpm4-0_5b-q8_0.json) | × PINS | ✓ PINS | ✓ FUNCTION | 未通过 |
| Shanghai AI Laboratory | [internlm2:1.8b](runs/internlm2-1_8b.json) | × PINS | ✓ PINS | × FIT | 未通过 |
| Shanghai AI Laboratory | [internlm2:7b](runs/internlm2-7b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| Stability AI | [stablelm2:1.6b](runs/stablelm2-1_6b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| Technology Innovation Institute | [falcon3:1b](runs/falcon3-1b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |
| Zhipu AI | [glm4:9b](runs/glm4-9b.json) | ✓ FIT | ✓ PINS | ✓ FUNCTION | 通过 |

## 同一模型的接口对照

以下记录通过本机 Ollama 的兼容接口运行。同一组权重按三种协议各跑一遍，供复核接入代码。

| 接口 | 模型和原始记录 | 三题实际结果 |
| --- | --- | --- |
| anthropic | [qwen2.5:1.5b](protocol-runs/qwen-anthropic.json) | ✓ FIT · ✓ PINS · ✓ FUNCTION |
| chat | [qwen2.5:1.5b](protocol-runs/qwen-chat.json) | ✓ FIT · ✓ PINS · ✓ FUNCTION |
| responses | [qwen2.5:1.5b](protocol-runs/qwen-responses.json) | ✓ FIT · ✓ PINS · ✓ FUNCTION |

实现 SHA-256 为 `1334431ef0f54e610f9dc2286e55043668e61edca03ed81ba96d136acf4c712e`。可用 `npm run matrix` 重新核对报告与当前源码、输入及预期结果。
