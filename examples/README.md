# 公开网表示例

两份 JSON 是原创教学网表，采用嘉立创 EDA 的 `components` 和 `pinInfoMap` 结构，可直接用于本项目的网表解析和模型评测。U2 和 U3 是简化的逻辑单元，元件字段描述了示例所需的电气功能。示例可按本仓库的 MIT 许可证分发。

| 网表 | 可核对的连线 |
| --- | --- |
| [状态指示灯](status-indicator.netlist.json) | U2.1 输出 `STAT_EN`，经 R3（1 kΩ）接到 D3 阳极。D3 阴极接地。J3 提供 5 V 电源输入。 |
| [按键 RC 复位](button-rc-reset.netlist.json) | R9（10 kΩ）将 `RESET_N` 接至 `VDD_3V3`，C8（100 nF）把该节点接至地。按下 SW2 会把 `RESET_N` 接地。U3.1 和测试点 TP3.1 均接在这个节点上。 |

指示灯的改线题只把 R3.1 从 `STAT_EN` 改接到已有的 `VDD_5V`，其余引脚和元件字段保持原样。评测时从状态指示灯网表生成这一变体，两道指示灯题使用相同的提问。

## 复验

运行 `npm run matrix` 可离线复算首轮、次轮和旧 STM32 样板报告。历史实现由仓库中的固定 Git 提交提供。两轮云端原文、引用和逐题人工复核见 [评测表](../competition/compatibility.md)。

使用已配置的硅基流动 API 密钥重新抽样时，将输出写到新的文件名。

```powershell
node scripts/evaluate.cjs --suite cross-project --round connectivity --provider siliconflow --model deepseek-ai/DeepSeek-V4.1-Flash --out competition/cross-project-connectivity-runs/deepseek-new.json
```
