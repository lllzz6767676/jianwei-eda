# v1.3.0 原理图独立解读实测

每个模型使用同一份公开 STM32 宿主网表及同一组中文问题。改线题只在内存副本里把 R14 的 2 脚从 PC13 接到 3V3。评分程序根据模型最终原文逐条核对事实，再验证引用编号与关键端点。

## 云端 API 实测

0 家开发方，0 个模型，未测。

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

[v1.2 分类实测表](compatibility-v1.2.md)

## 复核方式

运行 `npm run matrix` 可重算已保存报告。正常退出表示审计完成。无报告表示未测，表中的模型通过状态以重算结果为准。云端服务可更新别名对应的版本，报告保留请求时实际返回的标识与用量。

| 复核对象 | SHA-256 |
| --- | --- |
| 分析实现 | `f4c289c507a84f7ee1dfdb0f1102805594c9c887016af4956d89584b9c00ef68` |
| 原始宿主网表 | `c6ec380f40e6bca98ad3c984f1a36093bcb3991e2f1e94d68fbab60b0e605497` |
| 题集 | `715374053c45b1fff552bd7af3e0f5c8f967f48a18581f710d12f9d6b0dabfd7` |
| 评分规则 | `f319788fa4210a1670f0db717ed6103f0585a7c49076da70a6b31e29f19788e4` |
| 评测入口 | `589f01137372dbb4123064800f44ea2a207384511450f0e55e1a61cae15e8899` |
