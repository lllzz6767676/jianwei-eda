# 模型接入与复现

见微 v2.5.2 新增 [在线高推理实测](v2.5.2.md)和[逐题对照](../build/dist/v2.5.2/jianwei-model-review.html)。使用硅基流动一个接入平台上的八个模型。下文保留旧版与其他协议的复现说明。

**[下载 Windows 多平台配置助手](../build/dist/v2.5.2/jianwei-api.zip)** · [手动配置 API 图解](../使用指南.md#手动配置-api)

只想使用插件时，解压后双击 `双击配置API.cmd`。选密钥所属平台，填 API Key，点「连接并读取模型」。每次连接一个平台，可在见微里从同一份列表中选两个模型。自定义平台需要支持模型列表查询。下面的命令供使用源码、配置跨平台对照或复跑测试时参考。

## 配置助手的验证范围

- 助手含本版 v2.5.2 插件，首次启动安装本机依赖，不要求硅基流动账号。平台预设、接口协议和模型开发方是不同概念。
- 19 个选项包含 15 个云服务配置、3 个本机工具和 1 个自定义入口。OpenAI 的两种协议各占一个选项。这里的数量只描述配置入口。
- 使用模拟响应核对全部入口和六种协议的列表过滤、请求头、权限失败、账号切换和临时配对。另用本机模拟的 OpenAI 兼容接口提交两次相同的原理图问题，检查请求是否送达各自选定的模型。公开版 v1.8.9 曾读取硅基流动模型列表。v2.5.0 重测使用隔离环境和模拟接口，未新增付费模型实测。以上检查不计入厂商实测成绩。
- 云端和本地服务都要成功返回可用列表。实际分析还取决于账号余额、权限、平台限流及模型能否遵循输出格式。

在仓库根目录安装好依赖后，可用以下命令复跑。界面检查需要 Windows 和 Edge。命令本身只使用测试数据，不要求用户密钥。

```powershell
node --test tests/api-helper.test.cjs
node scripts/check-api-helper.cjs
node scripts/package-api-helper.cjs
```

## 用源码运行

在项目根目录运行 `npm ci`。用 `npm run ai -- list` 查看接入配置、默认地址和对应的密钥变量。Ollama 运行本机模型，其他配置可连接对应供应商或自行部署的服务。

## 六种接口协议

协议决定点读插件用什么格式发送消息和读取模型回答。接入配置给常用服务预设协议、地址和密钥变量。同一模型通过多种接口接入时，仍是同一份模型权重。

| 协议 | 常用配置 | 接入说明 |
| --- | --- | --- |
| OpenAI Chat Completions | `openai-chat`、`deepseek`、`qwen`、`moonshot`、`zhipu`、`doubao`、`hunyuan`、`mistral`、`xai`、`nvidia`、`siliconflow` | 使用对应供应商或部署返回的模型 ID。部署名和区域以账号控制台为准。[OpenAI](https://platform.openai.com/docs/api-reference/chat/create) · [DeepSeek](https://api-docs.deepseek.com/) · [阿里云百炼](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope) |
| OpenAI Responses | `openai` | 读取最终输出消息，关闭响应存储。[接口文档](https://platform.openai.com/docs/api-reference/responses/create) |
| Anthropic Messages | `anthropic` | 使用 `x-api-key` 和协议版本头，读取文本消息块。[接口文档](https://platform.claude.com/docs/en/api/messages/create) |
| Gemini generateContent | `gemini` | 密钥位于请求头，读取最终文本部分。[接口文档](https://ai.google.dev/api/generate-content) |
| Cohere Chat v2 | `cohere` | 读取返回消息中的文本内容。[接口文档](https://docs.cohere.com/v2/reference/chat) |
| Ollama 原生 chat | `ollama` | 默认连接 `http://127.0.0.1:11434`。评测记录本机运行版本、模型标签和完整 SHA-256。[接口文档](https://docs.ollama.com/api/chat) |

自建的 llama.cpp 和 LM Studio 分别使用 `llamacpp` 和 `lmstudio` 配置。vLLM、SGLang 等服务可以用 `custom` 指定实际支持的协议和 API 地址。

## 用本机模型分析原理图

提问时，模型读取 JLCEDA 网表里的器件名称、型号、参数、引脚和连接，生成分析回答，并引用所依据的网络编号。选择当前对象时，输入范围是它的直接连接和相邻支路。选择整板时，输入范围是图上的器件和电气网络。端点太多或整图超出输入上限时，界面会提示内容有截断。报价、绘图坐标和点读库已有的解释都不随分析请求发送。选择在线配置时，所选范围内的电路数据发给配置的推理服务。

先启动本机 Ollama 并准备模型。例如，另开一个终端运行下面第一行。在项目根目录的终端运行其余命令。

```powershell
ollama serve
ollama pull deepseek-r1:7b
npm run ai -- ask --provider ollama --model deepseek-r1:7b --select "component:R14" --question "原理图上的 R14 在做什么？请引用接线说明。"
npm run ai -- ask --provider ollama --model deepseek-r1:7b --netlist "./项目网表.json" --select board --question "请按供电、复位和时钟梳理这张原理图。"
```

`--select board` 读取整板，`component:R14` 或 `net:NRST` 聚焦一个器件或网络。多个图页存在同名项时可以用内部 ID。省略 `--netlist` 时使用随项目提供的 STM32 样板。命令输出 JSON，其中记录模型生成的回答和引用。

在嘉立创 EDA 扩展或分享 HTML 的界面使用本机模型时，先在项目根目录启动本机服务。

```powershell
npm run ai -- serve --provider ollama --model deepseek-r1:7b
```

在 EDA 中启用见微，勾选「允许外部交互」。开启点读后会自动读取本机 Ollama 已安装的模型。也可以在终端按回车打开浏览器点读页，点「打开图纸」载入工程点读 HTML 或 JLCEDA 网表。选好模型与分析方式，点「开始」。阅读时可点「更换模型或分析方式」。

### 切换到云端或自建服务

模型 ID 可自由填写。先在当前终端设置供应商对应的密钥环境变量，再执行命令。以下两行是配置示例，请将占位值换成控制台中实际可用的 ID 或部署名。

```powershell
npm run ai -- serve --provider anthropic --model "<模型 ID>"
npm run ai -- serve --provider custom --protocol chat --base "http://127.0.0.1:8000/v1" --model "<本机服务中的模型 ID>"
```

也可设置 `READER_PROVIDER`、`READER_MODEL`、`READER_PROTOCOL`、`READER_BASE_URL` 和 `READER_TIMEOUT_MS`。自定义地址若需要密钥，请设置 `READER_API_KEY`。改用第三方网关时，客户端不会自动把原厂密钥带到新地址。命令行密钥、临时连接凭据和原始供应商错误正文不会进入运行报告。

### 用硅基流动国内站的同一个账号切换模型

在硅基流动国内站创建 API Key，保存在启动本机服务的终端环境变量 `SILICONFLOW_API_KEY` 中。项目使用国内站 `https://api.siliconflow.cn/v1` 的 OpenAI 兼容接口。来自多个开发方的模型可走同一个平台账号，模型用量与费用在硅基流动查询。 [国内站接入](https://docs.siliconflow.cn/docs/usercases/use-siliconcloud-in-KiloCode) · [费用账单](https://docs.siliconflow.cn/docs/userguide/faqs/misc_finance)

启动本机服务后，打开点读设置，等待模型列表自动加载。服务通过 `GET /v1/models?type=text&sub_type=chat` 读取该账号的对话模型，将返回的 `data[].id` 放入选择列表。提问后才会发送推理请求。也可以在 PowerShell 7 直接核对账号的模型 ID。密钥留在当前终端的环境变量中，列表命令只显示模型 ID。

```powershell
$env:SILICONFLOW_API_KEY = Read-Host -MaskInput '硅基流动国内站 API Key'
$catalog = Invoke-RestMethod -Uri 'https://api.siliconflow.cn/v1/models?type=text&sub_type=chat' `
  -Headers @{ Authorization = "Bearer $env:SILICONFLOW_API_KEY" }
$catalog.data | Select-Object -ExpandProperty id
npm run ai -- serve --provider siliconflow --model 'deepseek-ai/DeepSeek-V4.1-Flash'
```

把最后一行的默认模型换成账号实际返回的 ID，保留原有大小写和前缀。以下是硅基流动国内站公开列出的对话模型，账号可用性以读取结果为准。 [模型查询 API](https://api-docs.siliconflow.cn/docs/api/models-get) · [国内站模型目录](https://www.siliconflow.cn/models)

| 开发方 | 国内站模型 ID | 可核对的版本信息 |
| --- | --- | --- |
| DeepSeek | `deepseek-ai/DeepSeek-V4.1-Flash` | 硅基流动公告 2026-10-21 将这一 ID 的后端升级到 DeepSeek-V4.1-Flash-1017，调用 ID 继续使用原拼写。 [平台更新公告](https://docs.siliconflow.cn/docs/release-notes/overview) |
| 智谱 AI | `zai-org/GLM-5.3`、`zai-org/GLM-5.3-Flash` | 平台目录分别列出两个规格。 [GLM-5.3-Flash 模型卡](https://www.siliconflow.cn/models/zai-org%2FGLM-5.3-Flash) |
| 阿里巴巴通义千问 | `Qwen/Qwen3.8-27B` | 平台标注发布日期 2026-08-14。 [模型卡](https://www.siliconflow.cn/models/Qwen%2FQwen3.8-27B) |
| 月之暗面 | `moonshotai/Kimi-K2.7-Code` | 平台标注发布日期 2026-06-12。 [模型卡](https://www.siliconflow.cn/models/moonshotai%2FKimi-K2.7-Code) |
| 美团 | `meituan-longcat/LongCat-2.0` | 平台标注发布日期 2026-06-30。 [模型卡](https://www.siliconflow.cn/models/meituan-longcat%2FLongCat-2.0) |
| 中国电信人工智能研究院 | `XingChenAGI/Xing4.1-Preview` | 本次接口返回了 Preview 别名，详细权重修订未披露。[模型卡](https://www.siliconflow.cn/models/XingChenAGI%2FXing4.1-Preview) |
| 蚂蚁集团 | `inclusionAI/Ling-flash-2.0` | 作为额外开发方进行同题补测。[开发方模型卡](https://huggingface.co/inclusionAI/Ling-flash-2.0) |
| 字节跳动 Seed | `ByteDance-Seed/Seed-OSS-36B-Instruct` | 本轮五题均收到 API 响应，但两次尝试后仍缺少可读正文。[开发方模型卡](https://huggingface.co/ByteDance-Seed/Seed-OSS-36B-Instruct) |

云端报告分别填写模型开发方、平台、实际请求及返回的模型 ID。平台公布了实际部署的具体版本时，可以将该版本和公告链接记录为复核依据。账号只返回模型 ID 时，保留当时的 ID 和时间，精确部署修订待平台确认。

本轮从账户目录读到 58 个对话模型标识，其中包括不同规格、别名、翻译和专用模型。实际提交同一组五题的只有八款。硅基流动请求使用 `temperature=0`、`max_tokens=4096`、`enable_thinking=false`、JSON 输出和 240 秒超时。若服务明确拒绝一个可选参数，程序可省去该参数再试一次。回答格式错误、无正文或明显接线冲突也最多复答一次，最终原文和缺失都会记录。[硅基流动 API 参数](https://api-docs.siliconflow.cn/docs/api/chat-completions-post) · [五题的模型原文](compatibility.md)

本轮正式评测按每次请求（含重试）的 API 用量相加，共 48 次，输入 62,993 token，输出 10,998 token。这里的统计覆盖本目录八份报告，首轮开发试跑和视频中的现场请求另计。实际扣款以平台账单为准。

## 复现真实分析评测

验证程序使用同一份 STM32 宿主网表和改线用例，包含四个聚焦场景及一个整板问题。记录模型的最终答案原文及它给出的引用，可与实际连线逐项对照。例如，LED1 原先由 PC13 经 R14 控制。改接后，3V3 有电时，电流从 3V3 经 R14 流向 LED1。两份用例的连线可用来核对模型是否识别了这个变化。

```powershell
node scripts/evaluate.cjs --provider ollama --model deepseek-r1:7b --out competition/analysis-runs/deepseek-r1-7b.json
```

先用 `ollama list` 核对已安装标签，再按同样的命令更换为其他模型标签和输出文件名。结果保存到 `competition/analysis-runs`。复核时同时检查电路事实、推断成立的条件和引用的接线。事实判断有误时，报告会保留最终答案。接口失败或格式无效时，报告记下错误。

云端可使用同一份网表和题组。以下 DeepSeek 示例采用平台公告可以核验的部署版本。换用账号中的其他模型时，更换完整模型 ID、开发方、来源链接和输出文件名。只有能核对到部署版本才填写 `--revision`。

```powershell
node scripts/evaluate.cjs --provider siliconflow --model 'deepseek-ai/DeepSeek-V4.1-Flash' `
  --vendor 'DeepSeek' --revision 'DeepSeek-V4.1-Flash-1017' `
  --model-source 'https://docs.siliconflow.cn/docs/release-notes/overview' `
  --out competition/cloud-runs/siliconflow-deepseek-v4_1-flash.json
```

开发阶段的 DeepSeek 7B、Phi 3.5 Mini 和 Granite 3.3 2B 人工复核逐题对照了真实端点，并记录了早期评分器的一条误判。[原文与网表对照](history/analysis-pilot/analysis-review-deepseek-phi-granite.md)

### 标签更新后仍然复现原版本

本地模型的完整摘要和原始分层清单用于锁定权重。用 Python 3.10 或以上版本执行第一行即可离线检查历史记录的清单。若公开标签后来指向其他版本，第二行会从 Ollama 官方库或 Hugging Face 的 Ollama 兼容库按摘要下载原始文件，逐层校验到指定目录。目录需容纳命令列出的字节数，各模型遵循各自的许可。

```powershell
python scripts/restore-model.py competition/runs/qwen2_5-1_5b.json
python scripts/restore-model.py competition/runs/qwen2_5-1_5b.json --cache "./build/model-runs/ollama-models"
```

在启动 Ollama 服务的终端将 `OLLAMA_MODELS` 指向该目录，再按上节命令运行分析评测。清单能核验版本，权重下载取决于上游是否仍提供对应文件。

## v1.2.0 兼容性记录

v1.2.0 的三题测试记录位于 `competition/runs`。当时模型只负责选择资料栏目，工程说明由本地点读库给出。这些记录用于核对历史接口兼容性。[v1.2.0 实测表](compatibility-v1.2.md)

当时还用同一份 Qwen2.5 1.5B 权重测试了 Ollama 提供的三种兼容接口，三道题的栏目选择均正确。原厂云端接口需要对应账号另行验证。 [Chat Completions 记录](protocol-runs/qwen-chat.json) · [Responses 记录](protocol-runs/qwen-responses.json) · [Messages 记录](protocol-runs/qwen-anthropic.json)

早期加载 Gemma 3 4B 时，第一题收到 HTTP 500。故障轮保留原始报告，之后重新执行了三题。另一轮诊断发现，InternLM2.5 7B 在栏目之后附带了聊天模板的结束标记，修复前后的接口行为也有留档。 [服务异常原件](retries/gemma3-4b-http500.json) · [兼容修复前的原件](retries/internlm2-7b-before-end-token.json)

补测中的两份社区 GGUF 均记录了开发方和量化来源。SmolLM3 的权重由 Hugging Face 发布，量化来自 ggml-org；MiniCPM4 的权重由 OpenBMB／面壁智能发布，Q8_0 量化来自 mradermacher。同一份量化模型只归属一个开发方。[SmolLM3 固定量化版本](https://huggingface.co/ggml-org/SmolLM3-3B-GGUF/tree/4965cb60b150737b68a0408c36aeefb65078f894) · [MiniCPM4 量化来源](https://huggingface.co/mradermacher/MiniCPM4-0.5B-GGUF)
