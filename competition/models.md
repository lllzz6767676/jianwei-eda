# 模型接入与复现

在项目根目录运行 `npm ci`。用 `npm run ai -- list` 查看当前的协议、默认基址和密钥变量。默认模型是本机 Ollama 的 `qwen2.5:1.5b`。查看每个实测模型的厂商、权重摘要、输入和结果，请打开[实测表](compatibility.md)。

| 协议 | 可选配置 | 接入说明 |
| --- | --- | --- |
| OpenAI Chat Completions | `openai-chat`、`deepseek`、`qwen`、`moonshot`、`zhipu`、`doubao`、`hunyuan`、`mistral`、`xai`、`nvidia`、`siliconflow` | 使用对应供应商或部署返回的模型 ID。部署名和区域以账号控制台为准。[OpenAI](https://platform.openai.com/docs/api-reference/chat/create) · [DeepSeek](https://api-docs.deepseek.com/) · [阿里云百炼](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope) |
| OpenAI Responses | `openai` | 读取最终输出消息，关闭响应存储。[接口文档](https://platform.openai.com/docs/api-reference/responses/create) |
| Anthropic Messages | `anthropic` | 使用 `x-api-key` 和协议版本头，读取文本消息块。[接口文档](https://platform.claude.com/docs/en/api/messages/create) |
| Gemini generateContent | `gemini` | 密钥位于请求头，读取最终文本部分。[接口文档](https://ai.google.dev/api/generate-content) |
| Cohere Chat v2 | `cohere` | 读取返回消息中的文本内容。[接口文档](https://docs.cohere.com/v2/reference/chat) |
| Ollama 原生 chat | `ollama` | 约束模型从五个栏目中选择。验证时查询本机标签与完整 SHA-256。[接口文档](https://docs.ollama.com/api/chat) |
| 自建推理服务 | `llamacpp`、`lmstudio`、`custom` | 前两项使用各自的默认本机端口。vLLM、SGLang 等兼容服务可指定 API 基址和协议。 |

用同一份 Qwen2.5 1.5B 权重额外测试了 Ollama 对外提供的三种兼容接口，三种接口在三道题上都返回了正确栏目和网表证据。它们复用了同一家开发方，厂商数保持不变。云端原厂端点仍需用相应账号单独验证。 [Chat Completions 实测](protocol-runs/qwen-chat.json) · [Responses 实测](protocol-runs/qwen-responses.json) · [Messages 实测](protocol-runs/qwen-anthropic.json)

### 在命令行问自己的工程

使用 EDA 的 JLCEDA JSON 网表。选择器接受唯一位号、网络名或内部 ID。多个图页存在同名项时可使用 ID。

```powershell
npm run ai -- ask --provider ollama --model qwen2.5:1.5b --netlist "./项目网表.json" --select "component:R14" --question "这颗电阻能留空吗？"
```

省略 `--netlist` 会读取随项目提供的 STM32 网表。命令返回 JSON，含模型名称、栏目、讲解和所选对象的证据。可由其他支持命令行的工具读取。

### 切换到云端或自建服务

模型 ID 可自由填写。先在当前终端设置供应商对应的密钥环境变量，再执行命令。以下两行是配置示例，请将占位值换成控制台中实际可用的 ID 或部署名。

```powershell
npm run ai -- serve --provider anthropic --model "<模型 ID>"
npm run ai -- serve --provider custom --protocol chat --base "http://127.0.0.1:8000/v1" --model "<本机服务中的模型 ID>"
```

也可设置 `READER_PROVIDER`、`READER_MODEL`、`READER_PROTOCOL`、`READER_BASE_URL` 和 `READER_TIMEOUT_MS`。自定义地址若需要密钥，请设置 `READER_API_KEY`。改用第三方网关时，客户端不会自动把原厂密钥带到新地址。命令行密钥、配对码和原始供应商错误正文不会进入运行报告。

### 生成兼容性记录

1. 按模型记录中的 `command` 数组执行命令。对于 Ollama，先运行 `ollama pull <模型:标签>`，启动服务。可以执行 `ollama list` 核对已安装模型。若公共标签更新，以运行记录中的完整权重摘要区分版本。
2. 验证程序从同一份宿主网表读取 R14、NRST、C6，向模型提交同一组三道中文题。它同时比较模型选取的栏目和本机返回的电路事实。任一题不符会返回非零退出码。
3. 用 `--out 路径.json` 保存记录。新的云端模型需要提供 `--vendor`。如果服务没有返回带日期的快照 ID，用 `--revision` 指定控制台可核实的固定版本。厂商指模型开发方，网关和运行时另行记录。
4. 随仓库交付的记录位于 `competition/runs`。运行 `npm run matrix` 会核对源码、题组、网表指纹和每道题的输出。运行 `npm run matrix -- --write` 会重新生成结果表。模拟 HTTP 测试覆盖协议形状和错误恢复，统计厂商数时只使用实际推理记录。

这套题检验模型能否用中文找到正确的工程资料。小模型在省装、原理和引脚之间也可能选错。实测表保留了逐题错误，便于挑选适合的版本。

### 标签更新后仍然复现原版本

每条本地模型记录都带有推理时的完整摘要。仓库同时保存相应的原始分层清单。用 Python 3.10 或以上版本执行第一行即可离线检查清单。若公开标签后来指向其他版本，第二行会从该模型的公共仓库按摘要下载原始文件，逐层校验到指定目录。支持 Ollama 官方库及 Hugging Face 的 Ollama 兼容库。目录需容纳命令列出的字节数，各模型遵循各自的许可。

```powershell
python scripts/restore-model.py competition/runs/qwen2_5-1_5b.json
python scripts/restore-model.py competition/runs/qwen2_5-1_5b.json --cache "./build/model-runs/ollama-models"
```

在启动 Ollama 服务的终端将 `OLLAMA_MODELS` 指向该目录，再运行报告内的验证命令。清单能核验版本，权重下载取决于上游是否仍提供对应文件。

### 两次故障的复核记录

在一轮加载模型时，Gemma 3 4B 的第一题收到 HTTP 500。保留该轮原始报告后，重新执行了全部三题。另一轮诊断发现，InternLM2.5 7B 在合法栏目之后附带了聊天模板的结束标记。解析器现在可剥离该标记，再严格校验整个栏目。附带其他说明或多个栏目的回答依然会报错。早期记录保留下来供追溯，最终表格统一使用当前源码的推理结果。[服务异常原件](retries/gemma3-4b-http500.json) · [兼容修复前的原件](retries/internlm2-7b-before-end-token.json)

补测中的两份社区 GGUF 均记录了开发方和量化来源。SmolLM3 的权重由 Hugging Face 发布，量化来自 ggml-org；MiniCPM4 的权重由 OpenBMB／面壁智能发布，Q8_0 量化来自 mradermacher。同一份量化模型只归属一个开发方。[SmolLM3 固定量化版本](https://huggingface.co/ggml-org/SmolLM3-3B-GGUF/tree/4965cb60b150737b68a0408c36aeefb65078f894) · [MiniCPM4 量化来源](https://huggingface.co/mradermacher/MiniCPM4-0.5B-GGUF)
