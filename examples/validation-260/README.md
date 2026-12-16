# 见微 v2.6.0 公开原理图复核

## 题单如何产生

第一组见 [50 张开发图](boards.json)和[用途词表](roles.json)，第二组见 [50 张独立留出图](holdout.json)和[新增用途词](holdout-roles.json)。清单保留仓库、完整提交、原图路径、SHA-256 和自动选中的位号。可从[百图复核页](../../build/dist/v2.6.0/jianwei-review.html)逐一前往对应 GitHub 提交。第三方设计的权利和许可证以各原仓库为准。

1. 候选来自 GitHub 的 Adafruit PCB 及 SparkFun Qwiic 公开仓库。过滤大型仓库、软件库和项目已有的来源，按固定前缀和仓库全名的 SHA-256 排序。按仓库取一个可解析的 EAGLE 原理图，要求有 5 至 180 个元件，不展开分层模块。两批间排除已取过的仓库，按图纸内容摘要去重。GitHub 排序、检索结果和仓库可用性会变，复现使用固定清单。
2. 在 U 或 IC 开头、后接可选美元符号及数字的位号中，取不同连接网络数最多且不少于四网的目标，同数按位号文本排序。保留误选为接口和转接座的情况。图名只用于溯源，插件输入为转换后的器件型号、库属性与实际接线。
3. 先封存源码和题单，再查看原图、器件属性和资料，标注每题主要用途。判分词和程序在首次运行前单独记录摘要。第二组采用同一检查函数，在第一组的规则改动完成后首次评测。两个题组均由本次开发过程选图与标注，开发者知道题型，尚未经外部评委独立复标。
4. 对照 [v2.5.2 源码](v252-src.zip)、[第一组首次源码](v260-first-src.zip)和[第二组首次源码](v260-second-src.zip)。[第一组输入](inputs.sha256)、[第一组判分](protocol.sha256)、[第二组输入](holdout.sha256)、[第二组判分](holdout-protocol.sha256)分别留存摘要。第二次封存后还修复了一项旧图的混合接口提示，最终源码逐项复验第二组输出，保留原始首测文件。

## 标注依据示例

- 第 11、41 题参考 [TI ADS1015 模数转换器](https://www.ti.com/product/ADS1015)，第 15 题参考 [ADI AD5693R 数模转换器](https://www.analog.com/en/products/ad5693r.html)。不能仅凭两根通信线区分模数与数模用途。
- 第 14、42 题的时钟功能对照 [ADI DS3231](https://www.analog.com/en/products/ds3231.html)，第 23 题的总线选通对照 [TI TCA9548A](https://www.ti.com/product/TCA9548A)，第 32 题的 CAN 功能对照 [Microchip MCP25625](https://www.microchip.com/en-us/product/mcp25625)。
- 第 9、37 题参考 [TI BQ25185 充电与供电路径](https://www.ti.com/lit/ds/symlink/bq25185.pdf)，第 31 题参考 [TI TPS61023 升压](https://www.ti.com/product/TPS61023)。实际工作状态不能从型号确定。
- 第二组的触摸、热电偶、热电阻和触觉驱动例子分别参考 [Microchip CAP1188](https://www.microchip.com/en-us/product/CAP1188)、[ADI AD8495](https://www.analog.com/en/products/ad8495.html)、[ADI MAX31865](https://www.analog.com/en/products/max31865.html) 和 [TI DRV2605](https://www.ti.com/product/DRV2605)。没有因算法尚不支持就删除难题。

## 复跑

在含项目依赖的仓库根目录执行。需要 Node.js 22.13 或更高版本以及 Python 3。首次准备缓存需要网络，已有缓存时可以跳过。新组原图放在 build/host/qa-260，另两条命令准备旧的 21 张回归图。

```powershell
python -B scripts/transfer-inputs.py order --download | Out-Null
python -B scripts/transfer-inputs.py transfer --download | Out-Null
python -B scripts/unseen-260.py --download | Out-Null
python -B scripts/holdout-260.py --download | Out-Null
```

以下复核无需调用大模型。新鲜检出时先构建对应版本及示例。浏览器检查默认使用 Windows 上的 Edge。

```powershell
npm run build
npm test
npm run check:v260
npm run check:v260:browser
node scripts/check-v240.cjs
node scripts/check-v240-browser.cjs
```

`npm run check:v260` 分别复验第一组首测、当前开发组、第二组封存成绩、当前版本与第二组逐题一致性、历史模型回包、逐件通路与复核页。命令不会覆盖首次成绩。旧版命令 `npm run check:order` 和 `npm run check:transfer` 使用 v2.5.2 快照及旧版 Git 历史重跑原协议。若要重新生成百图复核 HTML，运行 `node scripts/build-review-260.cjs`。历史回包用词和网名兼容规则见 [离线复核脚本](../../scripts/rescore-260.cjs)。
