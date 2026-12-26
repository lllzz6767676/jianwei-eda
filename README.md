# 见微 · 原理图与 PCB 智能点读及电路推演助手
工具生态赛道 · #嘉立创EDA AI生态热身赛

**[下载 v2.35.0 安装包](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.35.0/schematic-reader_v2.35.0.eext)**　[安装与升级](INSTALL.md)　[使用指南](使用指南.md)　[测试记录和已知边界](docs/point-reader/validation.md)

在嘉立创 EDA 专业版打开图纸，选 **高级 → 见微 → 开启点读**。点一颗器件、一个引脚或一条网，查看它在当前电路里的作用。切到 PCB，可以看焊盘、同网端点和走线建议。

## 一个网名，很容易看错的两条支路

MI0283QT 转接板上有一颗 47 Ω 的 R5，两端叫 LCD_LED 和 LEDPWM。光看名字，容易把它当成给 LED 限流的电阻。沿 LEDPWM 找到 T1 的栅极，才能看出 R5 位于控制支路，限制的是栅极充放电的瞬间电流。

| 入门 · 先看作用 | 工程师 · 再查接线和条件 |
| --- | --- |
| ![R5 的入门讲解](docs/point-reader/beginner.png) | ![同一 R5 的工程师讲解](docs/point-reader/engineer.png) |

图中为安装包内面板加载嘉立创工程选区并连接 DeepSeek 的实测画面。电路来源和复现方法见[验证记录](docs/point-reader/validation.md)。

## 开始点读

1. 在 **高级 → 扩展管理器 → 已安装 → 导入** 选择下载的 `.eext`，确认版本和启用状态。
2. 打开实际原理图页或 PCB，选择 **高级 → 见微 → 开启点读**。未接模型时，本机讲解可直接使用。
3. 要使用 AI，在扩展配置里勾选 **允许外部交互**，打开面板 **工具 → AI 设置**，选平台，填入相应密钥，点 **连接并读取模型**，选好主模型后点 **完成设置**。
4. 选区停稳后自动点读。成功时，模型名和回答直接出现在正文里。切换「入门」「工程师」或改选其他对象，正文随之更新。到 **工具 → AI 设置 → 断开并关闭** 可恢复本机点读。

**数据与费用**　完成设置后，自动点读会把当前对象及其局部接线、器件参数、元件和网络总数发给所选主模型，可能按次计费。请只对有权发送的设计启用。跨项目会断开自动点读。中途断开无法撤回已发送的请求。

## 按任务进入

| 想做的事 | 入口 |
| --- | --- |
| 了解整张图的供电、信号和关键模块 | 整图导读 |
| 看具体引脚或相邻网络 | 点元件后，打开引脚与网络，选择一行 |
| 对照两张图的引脚与焊盘 | 工具 → 图板复核 |
| 试改阻值、连接或直流工作点 | 工具 → 改动预演 |
| 评估少焊一颗器件 | 工具 → 装配取舍 → 评估不装 |
| 查 BOM、报价和改版差异 | 工具 → 整板与采购，或料号与报价 |

自动点读只讲当前选区。整图导读独立运行。删减评估有自己的预览和发送按钮。改动预演在副本中计算，实际删除功能会修改图纸，使用前请另存备份。

## 开发与验证

使用 Git 和 Node.js 22.13 或更高版本。4 项历史回归需要读取旧提交。复测全套用例时请完整克隆，保留 .git 目录。直接下载 Source code 压缩包可以构建扩展，但不包含 Git 历史。

```sh
git clone --branch v2.35.0 https://github.com/lllzz6767676/jianwei-eda.git
cd jianwei-eda
npm ci
npm --prefix pcb ci
npm run build
npm run package:marketplace
npm test
npm --prefix pcb test
```

安装包输出在 `build/dist/marketplace/`。已安装 Python 3、Playwright 和 Microsoft Edge 时，可另运行 `npm run check:point`，用模拟网络响应检查快速切换、断网和重试。该测试不会调用付费模型。更多用法见[使用指南](使用指南.md)。

旧版案例、手册和实验入口保留在 [v2.21.2 文档](https://github.com/lllzz6767676/jianwei-eda/tree/v2.21.2)，旧版菜单与本版有区别。

## 许可与样板署名

插件源码、命令行工具和原创文档使用 [MIT 许可证](LICENSE)。[第三方声明](THIRD-PARTY-NOTICES.txt) 列出外部依赖与数据的许可。仓库不分发模型权重。

本页示例的接线节选来自 [Watterott MI0283QT-Adapter](https://github.com/watterott/MI0283QT-Adapter/tree/7ec56e877d2026f4794e4b59a13d5fb55460c599)，经过导入、选区提取和中文讲解。电路派生资料沿用 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。

三张现场验证板来自 SparkFun Electronics。原图、节选图及派生接线资料沿用 CC BY-SA 4.0。每张图都附有固定提交、上游许可、修改说明和原文件摘要。[SparkFun 来源与重建方法](examples/field-boards/README.md)

Arduino UNO Rev3 的原理图、板图、点读文件中的原图节选与派生网表沿用 Arduino 的 CC BY-SA 4.0 许可。单脚改线副本标明了与原板的差异。[Arduino 来源、许可与文件校验](examples/uno-rev3/README.md)

STM32F103C8T6 完整最小系统板为 Kurisu 的第三方作品，Copyright © 2025 Kurisu，按 [MIT 许可证](upstream/LICENSE) 分发。`upstream` 保留原工程、PDF、BOM 与署名。`sample` 内为转换副本。原始 `.epro` 的 SHA-256 为 `66e823abdfdf5571b7648eb047586b3c74efeb98731ec41bb0ddaccf7c3a834e`。 [上游固定提交](https://github.com/Kurisu-g/STM32F103-Minimal-System-PCB-/tree/a70700ad2be9c5f96b5c2774294fa48912a5d35d)
