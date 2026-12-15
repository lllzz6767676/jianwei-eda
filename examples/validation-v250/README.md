# 复核原理图讲解和改线反例

在包含 Git 历史的本地 v2.5.0 项目根目录运行。需要 Git、Node.js 22.13 或更高版本和 Python 3.10 或更高版本。首次读取外部案例需要网络，测试不调用模型。PowerShell 中可把 npm 换成 npm.cmd。

## 快速查看

直接用浏览器打开 [离线复核页](../../build/dist/v2.5.0/jianwei-branches.html)。三组选项分别对应 v2.4.1 的 112 个待补充位置、新图 42 个改线位置，以及这批新图首轮缺讲解的 191 个位置。后两组有重叠。复核页只展示存档，用户自己的工程要在 EDA 中打开。

~~~powershell
npm ci
npm test
npm run check:v250
node scripts/check-v250-browser.cjs
~~~

最后一条需要 Windows 和 Edge。它在断网模式核对 345 条页面记录的正文、依据、首次原文和改线文案，分别切换两种讲解以及三档宽度。项目中的 HTML 已带数据。仅运行 check:v250 核查归档不会重新计算分析结果。

## 用网表重新计算

~~~powershell
node scripts/check-v240.cjs
python -B scripts/check-external-boards.py --download
node scripts/check-v240-summary.cjs
python -B scripts/check-external-boards.py --complex --download
python -B scripts/check-external-boards.py --complex --compare --download
python -B scripts/check-external-boards.py --unseen --download
python -B scripts/check-external-boards.py --unseen --compare --download
~~~

- 前三条使用[上一轮的 19 张图](../validation-v240/README.md)。[断言表](../../scripts/check-resolved.cjs)逐个比对 v2.4.1 记录的位号，核对预期用途、说明、少装影响、原始端点、颠倒数据顺序后的用途和省装资格。每次只把一个有接线的脚换到独立网络，下一次从原图重新开始。预期 112 条逐项通过，335 次接线证据有变化。
- [第一批](complex.json)固定源码 4a6b886，五张图有 411 个器件，原有 143 条待补。另选 [第二批](unseen.json)，固定源码 cc8eee2，三张图有 173 个器件，原有 48 条待补。两份清单分别在第一次运行前用 dd2d7e4、53ec8ad 记录。每批不加 --compare 时从 Git 读取当时的源码，加上时用当前代码计算。预期两批复测的待补数量均为 0，受保护位号没有进入候选，42 个指定位置都能看到改接后不同的判断。
- 不传 --save 时和已归档的结果逐字比较。未加载指定历史提交、输入散列不符或内容与存档不同都会使命令失败。维护者重建记录时才使用 --save。仓库不再分发这批原始工程，命令按清单中的组织、仓库、提交、文件路径与 SHA-256 读取原图。若已在本机缓存了匹配的上游 ZIP，可以省去 --download。

## 测试边界

公开项目来自 Adafruit 和 SparkFun。每张原理图的来源链接在[第一批记录](../../competition/complex-v2.5.0.json)和[第二批记录](../../competition/unseen-v2.5.0.json)的 source 字段，版权和许可依各项目页面。读入的是 EAGLE 的 .sch 原理图。脚本把图中明确记录的连接和符号脚映射转换成分析输入，不等于嘉立创原生工程导入测试。普通多页原理图按[同名网络跨页相连的规定](https://help.autodesk.com/cloudhelp/ENU/Fusion-ECAD/files/ECD-SCHEMATIC-ED-CMDS-REF.htm)处理，发现层级模块、同脚冲突或缺失的封装脚映射会停止。

判据是可复跑的软件检查。原图用途来自针脚、符号、实际网络和器件资料。两版匹配使用预先写好的关键词与接线依据，改线检查比较前后功能标签，对部分场景还检查断线提示。单一关键词可能漏掉同义表达，也可能出现在不完整的解释里。保留位置检查只防止把已指定的器件列入候选，其余候选仍需复核。八张图已经用于改进规则，修正后的结果不能用来预测任意新工程的判断准确率。
