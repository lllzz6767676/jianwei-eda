# 原理图点读

嘉立创 EDA 专业版扩展。第一次装板的人可以点一个元件，看看它有什么用、能不能少焊。熟悉电路的人可以直接查这颗器件接到哪个引脚、判断依据是什么。比如 STM32 样板上的 R13 和 R14 都是 1 kΩ，一颗管电源灯，一颗管程序控制的灯。换选元件就能看到两条不同的支路。

**工具生态赛道 · #嘉立创EDA AI生态热身赛**

v1.3.1 可以让两个模型独立解读同一份接线。打开下方 HTML，点 R14，展开 **对照已保存的云端实测回答**。切到“改接到 3V3 的副本”，就能看到同样的问题只改一根线后，各模型怎样改判。转发这一个文件就能离线看到原图、回答、引脚和逐条复核意见。

[打开可转发的离线 HTML](build/dist/STM32-原理图点读.html) · [安装 EDA 扩展](build/dist/schematic-reader_v1.3.1.eext) · [模型实测与逐题复核](competition/compatibility.md) · [目标验收表](competition/acceptance.md) · [演示视频](competition/video.md)

## 安装与点读

1. 在嘉立创 EDA 专业版中，选择 **高级 → 扩展管理器 → 导入**，导入上方 v1.3.1 的 `.eext`，并在「已安装」确认已启用。
2. 选择 **文件 → 打开工程**，打开 [STM32 文件夹工程](sample/cli-converted/stm32/stm32.eprj3)。保留 `stm32` 文件夹中的配套文件，然后在工程树双击原理图图页 **P1**。 [第三方原始工程](upstream/Hardware/ProPrj_stm32_2025-12-13.epro)
3. 在原理图顶部菜单或 **高级 → 原理图点读** 中选择 **开启点读**。单击 R13 或 R14 的本体或位号，再单击 NRST 或 PA13/SWDIO 标签。入门模式可展开「对照图上的接线」查看说明用到的引脚。工程师模式可展开「连接依据」或「完整端点」。
4. 可随时切换 **工程师、入门、双版同显**。切换后保留当前对象，扩展会保存阅读偏好。用窗口关闭按钮或扩展菜单 **关闭点读** 结束监听。

入门模式回答「要不要装」。例如，样板上的 R14 与 LED1 串联，产品用不到 PC13 指示灯时可以一起省下这两颗。保留灯就要保留限流电阻。选中网络时，入门模式说明这根线把哪些器件连起来。工程师模式可查看引脚、网络名及判断依据。讲解中涉及固件选择、外部供电或烧录工装的装配条件，需要结合实际产品确认。

供电、复位、时钟和调试部分参考了立创开发板的中文入门教学及 ST 的 STM32F10xxx 硬件指南。插件根据当前工程的接线生成具体说明。[立创开发板《单片机是什么》](https://openkits-wiki.easyeda.com/zh-hans/fdb/basic/mcu-introduction.html) · [ST《STM32F10xxx 硬件开发指南》](https://shequ.stmicroelectronics.cn/thread-620346-1-1.html)

价格显示在扩展界面中，紧跟位号和型号或参数。已实测的 V4.1.128 使用可拖动的 EDA 扩展窗口。该版本的公开 SDK 提供按视口定位的窗口，画布上的器件锚点、随缩放移动和图纸以外的临时价格标记缺少可用接口。支持面板接口的版本会优先尝试右侧面板。点读期间仅调用原理图读取接口。 [官方扩展安装](https://prodocs.lceda.cn/cn/api/user-guide/using-extension.html) · [内联窗口 API](https://prodocs.lceda.cn/cn/api/reference/pro-api.sys_iframe.html)

## 用两个模型分析同一张图

在 Windows 上安装 Node.js 22 或更高版本，双击 **启动云端问答.cmd**。第一次使用时，在窗口粘贴硅基流动国内站 API 密钥。输入会隐藏，并写入当前 Windows 用户的 `SILICONFLOW_API_KEY`。窗口随后显示供 EDA 和 HTML 使用的临时配对码。[云端启动器](启动云端问答.cmd) · [创建 API 密钥](https://cloud.siliconflow.cn/account/ak)

更换密钥时，关闭旧的配对窗口，在项目根目录的 PowerShell 运行 `.\启动云端问答.cmd -ReplaceKey`，按提示隐藏输入新密钥。

```powershell
npm ci
npm run ai -- serve --provider siliconflow
```

在点读卡下展开 **用模型分析原理图**，填配对码，点 **读取模型**。从账户有权使用的对话模型中选主模型及对照模型，选择分析范围，输入问题并点 **开始分析**。两款模型分别收到同样的接线和问题，彼此看不到对方的答案。使用 EDA 时，在 **高级 → 扩展管理器 → 已安装 → 原理图点读 → 配置** 勾选 **允许外部交互**。离线阅读点读卡可直接打开 HTML。

选择云端时，界面会显示目的域名及将发送的接线范围。发送内容包括问题、位号、型号或参数、网名、引脚和由连接计算的支路。报价单由本机读取，API 密钥只作为模型服务的鉴权请求头使用。大图的节选会注明范围。每份回答都能展开所引网络，两份回答下方还会显示共同引用的网络。遇到引用缺失、串联灯与电阻的明显接线冲突或格式错误时，服务至多请同一模型重新分析一次，仍有疑点会在回答前标出。

[云端、自建和本地模型配置](competition/models.md) · [逐模型实测结果与完整记录](competition/compatibility.md)

### 同一道题，各模型答得有多像

2026 年 12 月 10 日用硅基流动国内站实测八家开发方。其中 DeepSeek V4.1 Flash、Qwen3.8-27B、GLM-5.3-Flash、Kimi K2.7 Code、Xing4.1 Preview、LongCat 2.0 是本轮主测，另测 Ling-flash-2.0 和 Seed-OSS-36B-Instruct。七款模型答齐五题，共取得 35 份正文。Seed 五题经重试仍无可读正文。

七款有正文的模型都认出了原图由 PC13 驱动 LED1，改接后由 3V3 供电，也都找对了复位按钮和芯片脚号。后续推断出现分歧。例如 GLM 认出了改线后的电源灯，却误称只焊灯、让串联电阻留空会使灯过流。图上两个空焊盘之间没有导体，实际结果是灯不亮。整板题还有模型把标作 `3.3V` 和 `3V3` 的两条网误说成直接相通。

五题的事实和引用均通过自动评分的是 DeepSeek V4.1 Flash，其改线回答还有一句超出接线证据的跨接推断。分享页保留模型原文，在旁边给出逐条复核和图上引脚。动态问答也会根据当前网表提示串联支路、电容或同电压不同网名的对应关系。[五题评分和逐条复核](competition/compatibility.md#对照接线复核模型原文) · [第一轮暴露的问题](competition/history/cloud-v1.3.0/README.md)

## 三个可直接复现的案例

在项目目录运行 `npm ci`，再运行下表中的命令。这三个离线案例读取从真实 EDA 宿主导出的 STM32 网表。云端评测覆盖相同器件、改线副本和整板概览。

| 场景 | 离线运行命令 | 预期可核验结果 |
| --- | --- | --- |
| 产品用不到 PC13 指示灯，R14 能否留空？ | `npm run examples -- indicator` | 需要指示灯时保留限流电阻。用不到灯时，LED1 和 R14 可以一起留空。网表能追到 PC13。 |
| 复位线连到按钮和芯片的哪一脚？ | `npm run examples -- reset` | NRST 有 5 个端点，列出 SW1 的 2 脚、U1 的 7 脚、R15 的 1 脚、C5 的 2 脚和 J1 的 4 脚。 |
| C6 怎样帮助稳定供电？ | `npm run examples -- supply` | C6 跨接 3V3 与 GND，起旁路作用，接线依据包括 U1 的 9 脚 VDDA。 |

```powershell
npm run ai -- verify --provider siliconflow --model deepseek-ai/DeepSeek-V4.1-Flash --out competition/cloud-runs/deepseek.json
npm run matrix
```

第一条命令提出五道题，保存模型原文、引脚引用、版本信息、逐项判定和 API 返回的用量。原图与改线题使用相同问法，只有 R14 的一个引脚从 PC13 改到 3V3。第二条命令从当前源码重建输入、核对记录并按模型开发方去重。云端发布名可能更新，报告保留调用时间及服务实际披露的版本信息。[公开题目](model/analysis-cases.json) · [赛事规则](https://oshwhub.com/activities/ai-hardware-tool-ecosystem)

## 立创商城报价

当前版本的价格来自用户导入的中国大陆立创商城报价单。请在扩展窗口内展开 **导入立创商城报价单**，填写原报价日期，选择从立创商城导出或按原报价单整理的 UTF-8 CSV/TSV。支持按一个商品多行记录阶梯，每行填对应数量及单价。模板列名如下，商品链接列可省略。

```csv
商品编号,商品型号,阶梯数量,人民币单价,商品链接
```

采购报价单可使用 `购买数量,商品单价` 两列代替数量档和单价，相应价格会标为「报价数量」。价格精确匹配 C 编号和制造商型号，并取最低已记录的数量档。商城报价详情显示适用数量、其他数量档、来源、报价日期和编号。没有编号、没有报价、型号不符和离线分别显示状态。有可用缓存时显示缓存报价与日期。

已在商城核对 [C8734](https://item.szlcsc.com/9243.html)、[C11702](https://item.szlcsc.com/12256.html) 和 [C82942](https://item.szlcsc.com/84106.html) 的商品型号。公开页面当前无法向扩展提供可验证的最低起购阶梯单价。正式包内无预置报价。测试中的金额为合成测试数据。 [立创商城开放接口](https://www.jlc.com/portal/q7i64392.html)

## 开发与验证

早期安装包、摘要和 Git 基线日期可在[开发记录](competition/development.md)中核对。项目保存在本地 Git 仓库，按 MIT 许可整理。

环境要求 Node.js 22 或以上。重建样板测试数据另需 Python 3。

```powershell
npm ci
npm run build
npm test
npm run preview
```

浏览器打开 [本地样板预览](http://127.0.0.1:4173)，从下拉框选择器件或网络。预览使用由原始工程提取的样板数据。其交互覆盖卡片、三种模式及报价单导入。宿主验证从画布真实选择开始。

[STM32 原理图点读 HTML](build/dist/STM32-原理图点读.html) 可以单独转发。用浏览器打开即可离线点选图纸上的元件或线路，体验三种讲解模式。要重新生成，安装 Python 3 和 PyMuPDF（`python -m pip install PyMuPDF`），再运行 `npm run share`。商城链接在联网时打开。

运行 `python scripts/extract-sample.py` 可用固定版工程和 BOM 重新生成样板 JSON。`tests/fixtures/host-netlist.json` 留存 V4.1.126 导出的网表字段，用于对比原始工程的全部连接分组。

要从实际工程重走一遍，请在专业版中打开本仓库的 `stm32.eprj3`，运行以下两行。第一行调用官方 CLI 读取该工程，第二行对刚导出的网表验收。CLI 未加入 PATH 时，给第一行加 `--eda "专业版可执行文件的完整路径"`。[EDA CLI 文档](https://prodocs.lceda.cn/cn/api/guide/cli.html)

```powershell
node scripts/export-sample.cjs --out build/model-runs/eda-live.json
npm run examples -- --netlist build/model-runs/eda-live.json
```

运行 `node scripts/check-browser.cjs --require-records` 可用 Edge 验证正式 HTML。脚本会在断网条件下点击全部 87 个图元，逐份比对实测原文和引用，并切换桌面、键盘和 390 像素宽的触摸界面。其他 Chromium 浏览器可通过 `READER_BROWSER` 指定可执行文件位置。

### 当前验证记录

| 检查 | 结果 |
| --- | --- |
| 构建与包校验 | `npm run build` 成功，核对了 `.eext` 的 CRC、清单、面板资源与导出函数。 |
| 自动测试 | `npm test` 覆盖网表、改线、装配、模式、报价、六种模型协议的模拟响应、云端模型发现、配对及异常恢复。真实模型原文另见实测记录。 |
| v1.1.1 入门讲解 | Edge 预览逐项显示 36 个器件与 51 个网络。嘉立创 EDA V4.1.128 的 P1 图页实测了 C6 放电、NRST 按键重启和 C12 配合 X1 振动的说明。 |
| v1.1.0 入门讲解 | Edge 预览逐项切换 36 个器件与 51 个网络。嘉立创 EDA V4.1.128 从旧版更新成功，在 P1 图页验证了 R14 与 LED1 的省装条件、SW1 的手动复位、C6 的供电作用以及 J2 的实际引脚。R14 切换双版同显后仍对应同一支路。 |
| 浏览器预览 | Edge 158.0.4370.61 验证元件讲解、NRST 端点、三种模式、偏好持久化、快速切换和报价单缓存。 |
| 宿主点击 | Windows 嘉立创 EDA 专业版 V4.1.128 已导入扩展并实际点击 R13 位号、R14 本体、R15、LDO1、U1、USB1、X1、J1、NRST、PA13/SWDIO、3.3V 和 3V3。三种模式保留 SWDIO 卡片。修正版重新开启后恢复已保存的工程师模式。关闭点读后，CLI 确认两个图元监听均已释放。样板图页哈希一致。 |
| 宿主改线 | V4.1.128 在文件夹工程的独立副本中，通过官方 SDK 把 R14 改为 R140，再把电阻的第 2 脚从 PC13 改接 3V3。每次重新导出网表。改位号后两版讲解保持原意。改线后说明随实际连接更新。交付样板和原始工程哈希均一致。 |
| 商城在线 | 三个样品的商品编号与型号已核对。V4.1.128 点开 U1 的商品链接可在浏览器访问立创商城。实际在线最低起购档报价未取得。 |
| 商城缓存 | 使用合成报价单验证导入、持久化和同料复用。Edge 模拟断网后显示最低数量档、报价日期和来源。 |
| 商城查询失败 | V4.1.128 中未导入报价时显示「暂无报价」。Edge 模拟断网时，无缓存器件显示「当前离线，暂无缓存报价」。自动测试覆盖模拟接口异常和缓存回退。 |

可按安装步骤在宿主重复上述操作。验证改线请使用单独复制的工程。先点 R14 并记录讲解，再将位号改为 R140，最后将第 2 脚的 PC13 网标签改为 3V3。每次重新点选电阻查看连接。价格验证可使用自己的商城报价单。

## 许可与样板署名

插件源码、命令行工具和原创文档使用 [MIT 许可证](LICENSE)。仓库不分发模型权重，各模型的来源链接见对应运行记录。

STM32F103C8T6 完整最小系统板为 Kurisu 的第三方作品，Copyright © 2025 Kurisu，按 [MIT 许可证](upstream/LICENSE) 分发。`upstream` 保留原工程、PDF、BOM 与署名；`sample` 内为转换副本。原始 `.epro` 的 SHA-256 为 `66e823abdfdf5571b7648eb047586b3c74efeb98731ec41bb0ddaccf7c3a834e`。 [上游固定提交](https://github.com/Kurisu-g/STM32F103-Minimal-System-PCB-/tree/a70700ad2be9c5f96b5c2774294fa48912a5d35d)
