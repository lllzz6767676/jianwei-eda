# 公开网表示例

三份 JSON 是原创教学网表，采用嘉立创 EDA 的 `components` 和 `pinInfoMap` 结构。简化逻辑单元的器件字段描述了示例所需的电气功能。示例及配套图纸按本仓库的 MIT 许可证分发。

| 网表 | 可核对的连线 |
| --- | --- |
| [装配取舍](assembly-options.netlist.json) · [原理图](assembly-options.svg) | U1.1 经 R2 接到 D1。J1.1 经保险丝 F1 给 U1.2 供电。R8 接在 U1.4 与扩展口 J2.1 之间，外接设备用途未给出。 |
| [状态指示灯](status-indicator.netlist.json) | U2.1 输出 `STAT_EN`，经 R3（1 kΩ）接到 D3 阳极。D3 阴极接地。J3 提供 5 V 电源输入。 |
| [按键 RC 复位](button-rc-reset.netlist.json) | R9（10 kΩ）将 `RESET_N` 接至 `VDD_3V3`，C8（100 nF）把该节点接至地。按下 SW2 会把 `RESET_N` 接地。U3.1 和测试点 TP3.1 均接在这个节点上。 |

指示灯的改线题只把 R3.1 从 `STAT_EN` 改接到已有的 `VDD_5V`，其余引脚和元件字段保持原样。评测时从状态指示灯网表生成这一变体，两道指示灯题使用相同的提问。

## 复验

运行 `npm ci` 和 `npm run demos`，会在 `build/dist` 生成装配取舍、原接指示灯、单脚改接指示灯和按键复位四个 HTML。打开装配取舍示例，可复跑下列三个场景。也可以直接运行 `node scripts/check-assembly-browser.cjs`，由 Edge 在断网条件下实际点击并将结果交给另一个浏览器。

| 选中元件 | 操作 | 预期结果 |
| --- | --- | --- |
| R2、D1 | 选择需要状态灯，再接受失去它，分别确认调试和生产验收均不用它 | 应保留 → 待确认 → 省装候选。从 R2 切到 D1，仍是同一项功能，统计两个装配位。撤回任一确认即恢复待确认。 |
| F1 | 选择需要从 J1 经过保险丝给 U1 供电 | 显示应保留。留空会切断这条供电支路，跨接会绕过保险丝。在图上可核对 F1 两端的 VIN_5V 和 VDD_5V。 |
| R8 | 沿 AUX_IO、EXT_IO 查两端，点「列入待确认清单」 | 显示待确认。两只电阻同为 1 kΩ，R8 接扩展口，外接设备未知，无法由阻值推断能否省装。 |

运行 `npm run matrix` 可离线复算首轮、次轮和旧 STM32 样板报告。历史实现由仓库中的固定 Git 提交提供。两轮云端原文、引用和逐题人工复核见 [评测表](../competition/compatibility.md)。

附加本机复核的两题试验与两轮档案分别保存。可以用原报告的文件路径离线复算。

```powershell
node scripts/evidence-trial.cjs --audit competition/evidence-trial-runs/deepseek-v4_1-flash.json
```
