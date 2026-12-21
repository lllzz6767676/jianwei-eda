# 见微
工具生态赛道 · #嘉立创EDA AI生态热身赛

**[下载 v2.21.2 安装包](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/schematic-reader_v2.21.2.eext)**　·　**[安装与升级图解](INSTALL.md)**　·　[下载离线图解](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/jianwei-install.html)　·　[嘉立创 EDA 扩展广场](https://jlc-ext.com/item/lllzz6767676/schematic-reader)　·　[使用指南](使用指南.md)　·　[本版实测](competition/v2.21.2.md)

点一下原理图上的电阻，看看它在电路里起什么作用。再跳到 PCB 上的同一只脚，查看它连到哪里、走线多长、跨了几层。

**一个面板跟随两种图纸。** 在嘉立创 EDA 专业版选择 **高级 → 见微 → 开启点读**。切换原理图和 PCB 标签时，面板自动跟随。基础点读可离线使用。安装过独立「见微｜PCB 点读」的用户可以停用旧扩展，避免重复入口。

1. 在原理图选中元件，打开 **图板复核**，选择引脚，点 **到 PCB 选中焊盘**。
2. 点 PCB 上的元件查看布局建议。点焊盘或走线查看同网端点和布线建议。切到工程师版可以核对实际距离、线宽、走线长度和过孔。
3. 点 **回到原理图** 核对接线。遇到多个候选时，先核对板组、封装、位号和引脚。

![在 STM32 示例板点选 R13，查看布局建议和焊盘列表](docs/installation/v2212-eda-board.png)

v2.21.2 新增 **联合体检**。在同一板组核对位号、联网引脚和网络，按位号、网名筛选，再定位到原理图或焊盘。新版还合并了连续点选的重复读取，增加超时重试和恢复前网表复查。[版本说明与文件校验](https://github.com/lllzz6767676/jianwei-eda/releases/tag/v2.21.2)　·　[六页点读练习](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/jianwei-stages.html)　·　[图板复核与单脚改接](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/jianwei-review-lab.html)

## 原理图点读

**接手一张陌生原理图，先用「整图导读」看电源树、功能模块和信号路径。点一颗零件，沿真实接线看它和谁配合、为什么放在这里、改变它会怎样。**

同样是 10 kΩ，为什么 R6 能让复位脚保持默认电平，R7 却能让采样值少受尖峰干扰？在[离线教学简图](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/jianwei-learn.html)里点开两颗电阻，看看它们各自接到了谁。

**[下载插件 v2.21.2](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/schematic-reader_v2.21.2.eext)**　·　[看图安装](INSTALL.md)　·　[免安装试用](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/jianwei-learn.html)

**[粘贴一次 API Key 开启点读](使用指南.md#插件内直连模型)**　·　[Windows 配置助手（可选）](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/jianwei-2.21.2.zip)

> **在扩展配置中勾选「允许外部交互」**，开启点读，选 **API 直连** 和你使用的平台。粘贴密钥，个人电脑可勾选 **在本机加密记住**，点 **连接并读取模型**。选好模型后点 **开始**。无需另开服务或输入配对码。

> 下载「免安装试用」，用 Edge 或 Chrome 打开，选 **仅离线点读**。点 **R2**，拖动 R2 和 R3 的阻值，观察反馈脚取样比例。点 **整图导读**，再沿 **12V → U1 → +5V → U3** 查供电。原图和网表不会被滑块修改。

[新手点读与工程师导读](使用指南.md#读懂一张陌生原理图) · [v2.9.0 的接线反例和同图复测](competition/v2.9.0.md)

## 陌生芯片，怎么核对模型有没有讲对？

打开[150 张陌生原理图的复核页](build/dist/v2.8.2/jianwei-review.html)。第三组 T04 是一张升压电路图。点「离线首测」看本机确认了哪两条接线，再点 DeepSeek、GLM，核对它们各自选的脚号和网络。搜 T10 看见微为什么保留原讲解。整个页面可以断网查看。

第三组 50 张图在封存 v2.8.2 后首次评测。纯离线通过 **46/50**，双模型复核补回 3 题，联合通过 **49/50**。两款模型各自都通过的有 38 题。按此前未见的目标型号去重后，离线通过 19/23，联合通过 22/23。每图只核对一个器件的用途和接线证据。[查看三组首次成绩、补测和漏判](competition/v2.8.2.md)

[离线试读真实板](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.13.5/jianwei-field-demo.html)时选择 TMP117 上的 U1，在详细复核里核对原厂资料。用自己的图纸实测时，请在分析设置里分别选「主模型」和「对照模型」。两个模型按各自的服务计费。[操作说明](使用指南.md#芯片用途与双模型复核)

## 一颗保险丝不装，哪条供电路径会消失？

打开 [装配取舍示例](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/jianwei-assembly-demo.html)，选「仅离线点读」，点 **F1**，展开「留空 F1 会怎样？」，再点「高亮通路」。图上可以看到从 **J1** 经过 **F1** 到 **U1** 的供电路径。换成 **R8**，就能核对芯片和扩展口之间的信号连接。

在「整板取舍 → 功能清单 → 按功能预演」里，填写去掉 F1、保留 U1。见微会在内存里排除所选元件，再按接线寻找其他路径。预演不会更改原图和装配选择。其他路径能否工作，还要核对供电、使能和外部条件。

[v2.6.0 通路复核页](build/dist/v2.6.0/jianwei-review.html) 可切换两个题组和三个版本，查看未通过的题目。筛选「有替代路径」可查看原接线与留空后的连接。

[看五张功能演示图](marketplace/README.md#功能演示) · [广场打包与复核记录](问题记录/05-扩展广场/README.md)

## 安装与点读

**[首次安装、升级、回退与排错](INSTALL.md)**　·　[下载离线图解](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/jianwei-install.html)

在专业版客户端进入 **高级 → 扩展管理器 → 扩展广场**，搜索「见微」，核对发布者 **lllzz6767676** 和版本，点击安装。若广场还没有 2.21.2，按下面四步导入文件。

要在自己的原理图上点读，只需下载 **一个插件文件**。离线点读无需 API 密钥，也不用敲命令。

1. **下载插件。** 保存 [schematic-reader_v2.21.2.eext](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/schematic-reader_v2.21.2.eext)，不用解压或双击。
2. **导入插件。** 打开嘉立创 EDA **专业版**，进入一张原理图。点顶部 **高级 → 扩展管理器 → 左下角「导入」**，选刚下载的文件。
3. **确认启用。** 在 **已安装** 里选 **见微**。右侧显示 **已启用** 后，关闭扩展管理器。
4. **开启点读。** 在原理图或 PCB 页选择 **高级 → 见微 → 开启点读**。默认由本机讲解。需要 AI 时，可按[直连步骤](使用指南.md#插件内直连模型)配置模型。

![原理图上的 R13 和见微面板](docs/installation/v2212-eda-sch.png)

**怎么知道装好了？** 点图上的一颗电阻，再点另一颗。点读窗口里的位号跟着变，就装好了。[找不到菜单或导入按钮？看分步截图](INSTALL.md)

- **入门** 用通俗的话解释作用和少焊的影响。**工程师** 可以核对引脚、网名和计算依据。
- **发给同事** 时，在同一菜单点 **导出工程点读 HTML**。对方用浏览器就能点读，无需安装插件。

## 只改一只脚，讲解会变吗？

打开 [离线接线复核页](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.10.0/jianwei-branches.html)，选 **改线对照 42**，搜索 **X1**。在 PyPortal 上，存储卡的片选脚改接到一条独立的线后，数据线还连着，主控却不一定能选中这张卡。切到 **工程师** 可核对引脚，展开 **首次测试时的原文** 能看到修复前的判断。

打开 [七张图的讲解对照页](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.10.0/jianwei-cases.html)。先看继电器的 Q1，再切到称重板的 U1。每项都可以切换「入门」和「工程师」，对照 v2.4.0、这一版和改接后的原文。页面不需要模型或网络。[输入来源、失败记录和复跑命令](competition/v2.5.2.md)

## 去掉存储卡，主控还要用哪些线？

打开 [六张公开板的离线示例](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.10.0/jianwei-lab-demo.html)，选「仅离线点读」，在右上角切换到「数据记录板」。打开 **整板取舍 → 功能清单 → 按功能预演**，填入想去掉的「存储卡」和要保留的「主控」。展开接线，查看 J6 留空后，SCK 上还有哪些端点。预演只读，原图和装配选择都不会改变。

想自己算一遍，可以切回「温度传感器」点 R1，看少装一颗上拉电阻后电压升得够不够快。第七页另有电流采样的教学片段，可核对电阻功耗和芯片量程。[操作步骤与示例输入](使用指南.md#先预演再决定)

## 只接一根线，能去掉第二个接口吗？

打开 [TMP117 原图](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.13.5/jianwei-field-demo.html)，选「仅离线点读」。分别点 **J3** 和 **J2**，可以看到地、电源、数据和时钟四根线一一相连。只用 J2 时，在「整板取舍」的 J3 一行点 **仅保留 J2**。确认供电、级联、调试和验收都用不到 J3，它才进入候选。

![TMP117 上 J3 的装配条件和保留接口](docs/installation/port-v231.png)

在「整板取舍」中可以切换功能清单、改版复核和采购对比。[接口取舍步骤](使用指南.md#裁剪第二个扩展口) · [本版复测](competition/v2.10.0.md)

同样的思路还能防止多删。在 [UNO 示例](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.13.5/jianwei-uno-demo.html)右侧选择 **U5**。这颗芯片一路带指示灯，另一路还控制电源开关。即使用不到灯，也要保留整颗芯片。

## 改版与采购对比

**上次决定不焊的灯，改版后还能省吗？** 打开 [UNO 点读示例](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.13.5/jianwei-uno-demo.html)，选「仅离线点读 → 对比两版接线」。两版有 112 个共同位号，只改了电源指示灯 ON 的阴极。原来它接地，改后接到串口信号 IO0。少装这盏灯会改变信号线上的负载，要先核对串口接收。RX、TX 两项的已核条件没变。点「查看原图」和「查看改后」可以回到相应支路。

![改版复核中标出 ON.C 改接和需要重新确认的原因](docs/installation/revision-v210.png)

给同事发[这张离线复核单](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.10.0/jianwei-uno-review.html)就能看明白变化。检查自己的图纸时，打开「整板取舍 → 改版复核」，导入上版的基准、点读 HTML 或 JLCEDA 网表 JSON。对比在本机完成，不需要密钥。[操作与限制](使用指南.md#改版复核) · [五张板的验证结果](competition/v2.1.0.md)

**取消一盏指示灯，做一块板能省多少钱？** 打开[采购示例](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/jianwei-handbook-demo.html)，选「仅离线点读 → 整板取舍」。在 R13、LED2 这组选择「接受失去」，确认调试和生产验收也用不到它。做 1 块时还要为另一盏灯买同款料，起购数量没变。切到 100 块，两项用料合计预计少付 **¥6.86**。这次快照中主控库存不够 100 块，所以只列 17 项可比小计。[看报价依据与复算过程](competition/v2.0.0.md)

![整板取舍中两种物料的原需求、方案用量和实际需买数量](docs/installation/board-cost-v231.png)

**用自己的工程**　按当前原理图的各页汇总装配位置。可以只导出取舍清单和采购对比，也可以在 EDA 里复核候选，二次确认后删除当前页的器件。删除前自动备份这页，验证备份失败会停止。每页只保留最近一次备份，后续编辑会阻止直接恢复。[操作与限制](使用指南.md#整板取舍和采购对比)

## 在点读窗口使用 AI

默认只在本次使用密钥。选择在本机记住并保存成功后，重开窗口会自动读取模型列表，点击 **开始** 才发送所选接线。整图分段、逐项点读和对照模型都会产生相应的调用。请留意平台费用。

![在扩展里选择平台、粘贴密钥并读取模型](marketplace/images/demo-api.png)

## Windows 一键使用模型（可选）

需要提取手册、使用本机工具或平台不支持直连时，在点读窗口切换到 **配置助手**。

**从旧版升级**　先退出旧助手，解压下面的同版配置助手，再把包内的插件导入 EDA。仓库 `windows/` 下的历史安装文件和旧版 PowerShell 命令仍对应 v1.8.9。

**[下载 API 配置助手（含插件）](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.21.2/jianwei-2.21.2.zip)**　[跟着截图填](使用指南.md#手动配置-api)　[配置自建服务](使用指南.md#自定义接口地址)

1. **解压**整个 ZIP。在 EDA 的 **高级 → 扩展管理器 → 已安装 → 见微 → 配置** 勾选 **允许外部交互**。关掉之前的问答服务窗口。
2. **双击** `双击配置API.cmd`。首次联网安装依赖，等浏览器自动打开。保留命令窗口。
3. **选择平台**，粘贴这个平台的 API Key，点 **连接并读取模型**。自建服务点 **用自己的接口地址**。使用本机 Ollama 时不需要云端密钥。
4. 看到 **EDA 已连接**，回到原理图开启点读。已经打开的设置窗口会自动读取模型。选主模型和分析方式，点 **开始**。也可在助手里点 **打开浏览器点读示例 → 打开图纸**，选见微导出的工程点读 HTML 或 JLCEDA 网表。

**使用 DeepSeek 官方接口**　默认「日常点读」关闭额外思考。需要复杂计算时，连接前可改选「深入复核」。配置页能看输入命中率、输出量、复用和重试次数。更新时关掉旧助手，重新下载并解压，使用包内配套的插件。[怎么看用量](使用指南.md#deepseek-用量与缓存)

下次仍然双击同一个文件。密钥默认不保存，可以选择让当前 Windows 账号加密记住。读取列表不会提交图纸。点「开始」后会按所选范围发送问题和接线，云端分析可能产生费用。

<details>
<summary>已发布的旧版 v1.8.9 · 硅基流动 PowerShell 安装命令</summary>

以下命令仅用于[硅基流动国内站](https://cloud.siliconflow.cn/account/ak)，只会安装旧版工具包，本版请使用上方配置助手。[查看详细步骤](使用指南.md#windows-一键配置)

1. 打开 **高级 → 扩展管理器 → 已安装 → 见微 → 配置**，勾选 **允许外部交互**。保持 EDA 和原理图打开。
2. 按 **Win + R**，输入 `powershell`，回车。复制下面整行，粘贴到 PowerShell 后回车。等提示出现，再粘贴自己的 API 密钥并回车。输入时看不到字符是正常的。

```powershell
$p="$env:TEMP\jianwei-setup.ps1"; curl.exe -fsSL https://github.com/lllzz6767676/jianwei-eda/releases/download/windows-setup-v1.1.3/setup.ps1 -o "$p"; if ($LASTEXITCODE -eq 0 -and (Get-FileHash -LiteralPath $p).Hash -eq "30756F205B89ADB74C60445129F87E82D25FF4655492FAC66B73B5B2DFA4EC0B") { powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$p" } else { Write-Error "启动器下载或校验失败" }
```

3. **保留命令窗口。** 看到 **EDA 已自动配对** 后，回到原理图重新开启点读。只想在浏览器试用，也可以直接用自动打开的示例。
4. 看到 **已连接，已读取 … 个模型** 后，选一个主模型。分析方式选 **点到哪个就分析哪个**，点 **开始**，再点图上的元件。想同时看两份回答，可以在开始前多选一个对照模型。

**下次使用**　按 **Win + R**，输入 `%LOCALAPPDATA%\Jianwei`，回车，双击 `start.cmd`。只用离线点读可以跳过这一步。

密钥只填在启动窗口。云端分析会发送所选范围内的问题和接线资料，可能产生费用。只读取模型列表不会提交分析。

[连接失败或开始按钮是灰色的](使用指南.md#常见问题) · [从旧版升级](使用指南.md#从旧版升级) · [本机模型与手动配置](使用指南.md#用一个或两个模型读图)

</details>

[连接失败或读不到模型](使用指南.md#常见问题) · [命令行手动配置](competition/models.md#切换到云端或自建服务)

## 试用反馈与复测

[换模型后还是同一句话](问题记录/01-点读与改线/README.md#jw-01) · [确定模型是否连上](问题记录/02-模型与连接/README.md#jw-08) · [DeepSeek 用量怎么算](问题记录/04-DeepSeek用量/README.md) · [查看 15 条记录和复跑方法](问题记录/README.md)

## 示例与更多用法

[下载 UNO 双模型示例](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.13.5/jianwei-uno-demo.html) · [观看操作实录](competition/见微-UNO装配复核.mp4) · [完整使用指南](使用指南.md) · [v2.21.2 发布文件](https://github.com/lllzz6767676/jianwei-eda/releases/tag/v2.21.2)

[目标验收表](competition/acceptance.md) · [模型实测记录](competition/compatibility.md)

<details>
<summary><strong>看真实原理图，比较改线前后的判断</strong></summary>

[三张真实板点读](https://github.com/lllzz6767676/jianwei-eda/releases/download/v2.13.5/jianwei-field-demo.html) · [整板点读](build/dist/见微-原理图点读示例.html)

**试试一盏能省的灯和一颗要保留的排阻。** 打开 UNO 点读 HTML，选择「仅离线点读」，点绿灯 ON。产品、调试和验收都用不到上电提示时，可以只省这颗灯。再点图中 RN4 的任意一节，能看到它的四节电阻实际装在同一个八脚封装内。拿掉整颗还会断开 USB 上传所需的两条串口线。切到「单脚改接副本」，同一颗灯接到了共享的 IO0，点亮条件和装配建议随之改变。两图可对照两款模型的原话、引脚依据与工程复核。[独立实板记录和采购差额](competition/uno-evidence.md) · [双模型逐题结果与复跑命令](competition/uno-results.md)

**试试只改一个焊盘。** 打开三张真实板点读文件，选「仅离线点读」。Pro Micro 原图上的 R6 由主控 PD5 拉低来点亮发送灯。切到 R6.1 改接地的副本，它变成了上电就亮的灯。在「详细复核」里可以看两款模型各自说了什么、引用了哪些脚。温度传感器与差分接口板各有一组类似对照。[三块板的装配判断与手算依据](competition/field-circuits.md) · [模型实测与复跑方法](competition/field-results.md)

点读文件会在原图上标出选中的电阻、与它串联的灯和两者之间的导线。整板示例保留了一份从 EDA 菜单导出的演示方案，假设产品、调试和生产验收都用不到状态灯。接收方可以修改这一选择，下载自己版本的文件。

</details>

<details>
<summary><strong>点读、装配选择、删除功能与导出图纸</strong></summary>

## 在原图上使用见微

1. 按[安装与点读](#安装与点读)打开插件。要联网查商城或调用模型，在扩展配置勾选「允许外部交互」。本机问答服务与扩展请使用同一版本。
2. 可以粘贴 API Key 直连，也可以切换到配置助手连接本机服务。看到模型列表后，选好模型与分析方式，点 **开始**。只想看接线时，直接点 **仅离线点读**。
3. 点元件后，**入门**先讲它的作用和少装的影响，**工程师**先按位号、引脚和网名给出简要结论。两种模式都可展开 **详细复核** 查看本机网表、模型原文、手册页及接线依据。双版同显共用一份复核，切换元件时会收起。对本机只能解释部分作用的器件，主模型可补充短讲解。引脚和网名与当前选中项对上后，卡片会显示「模型简述」及模型名。
4. 在器件卡的 **装配取舍** 中选择需求。点 **查看接线和少焊的后果** 可以对照引脚。对用途不明的器件，点 **列入待确认清单**，让熟悉产品的人接手。
5. 要改设计，在原生 EDA 器件卡点 **不装配并删除…**。指示灯和串联电阻构成独占支路时，可选 **删除这项功能…** 一起移除。其他功能可在 **自选功能包含的元件** 中勾选同页位号。确认框列出要删的位号和影响，再次确认后才执行，并从原图重新检查实际移除的器件。清理余下的导线、调整网名和同步 PCB 由设计者另行处理。
6. 选择 **高级 → 见微 → 导出工程点读 HTML**。收件人可以点图、看已查询的价格和调整装配方案，点击 **保存带方案的 HTML** 另存自己的版本。只有原生 EDA 能修改工程。实际节省金额取决于采购数量和相应的单价。

**工程师复核**　串联指示灯按实际 A/K 和两端接线区分电源、高电平驱动、低电平吸收电流。输入器件压降与带载电压后显示电流，可分别与灯和引脚的允许电流对照。单上拉、单电容的低有效复位支路可复算 `τ = RC`，给出供电和释放阈值后可算电压回升时间。每个输入均列单位和出处，手动值可填手册页码或测量条件。支路有额外负载、极性不明或缺少参数时会保留相应不确定性。

**装配判断的范围**　已识别的指示灯串联支路，以及接法和常开状态明确的手动复位键，可按使用、调试和验收需求评估省装。电源保险丝留空会切断经过它的供电通路，跨接则失去过流保护。接口 TVS、复位上拉与延时电容涉及抗扰或启动条件，放弃这项功能仍需核对设计。接线条件或极性不清的器件可以登记待确认。方案按工程、原理图及支路接线保存，改接后需重新选择。正式 BOM 和装配指令由设计者审定。

点选 TI 的 TXU0104、TXUN0104 或 TCA9406 时，见微按匹配型号的原厂手册核对信号方向和 OE 的有效电平，再从当前网表检查 OE 接到哪条线、偏置电阻另一端接到哪里。能沿一路固定方向输出直接或经过一颗串阻追到唯一接口脚时，还会检查模型填写的接口脚。改线后按新网表重算。回答与证据冲突会重问一次；仍有冲突时，在「详细复核」中保留警示和两次原文。芯片开着还是关着，取决于实际控制电平和供电。

TCA9406 的复核会分别沿 SDA 和 SCL 展示同侧仍然相连的端点。确定取消跨侧通信时，可只留空转换器。保留触摸通信时则需保留转换通路。若模型建议把时钟线和数据线短在一起，见微会提示具体冲突，并将其原文收进复核记录。

### 导出自己的工程

在仓库目录运行 `npm ci` 后，可以从已在 EDA 打开的 `.eprj3` 导出整个工程，也可以直接给一份 JLCEDA 网表生成连接视图。命令行按工程路径匹配当前会话。EDA 未加入 PATH 时，加 `--eda "专业版可执行程序路径"`。

```powershell
npm run export -- --project "D:/我的工程/控制板.eprj3" --out "控制板-点读.html"
npm run export -- --netlist examples/status-indicator.netlist.json --with-reports --out "状态指示灯.html"
npm run export -- --netlist examples/button-rc-reset.netlist.json --svg examples/button-rc-reset.svg --with-reports --out "按钮复位.html"
npm run demos
```

工程可以有多张原理图和图页。图纸来自当前 EDA 图页的矢量导出。只有网表时，文件按真实网络列出连接的元件和引脚。`--with-reports` 将通过审计的公开 API 原文附在对应的案例上。`--catalog examples/catalog-snapshot.json` 会附上与工程器件匹配的商城快照。自己的工程可在启动时选择双模型同题对照。[工程导出脚本](scripts/export-project.cjs) · [公开案例与预期](examples/README.md)

供电、复位、时钟和调试部分参考了立创开发板的中文入门教学及 ST 的 STM32F10xxx 硬件指南。插件根据当前工程的接线生成具体说明。[立创开发板《单片机是什么》](https://openkits-wiki.easyeda.com/zh-hans/fdb/basic/mcu-introduction.html) · [ST《STM32F10xxx 硬件开发指南》](https://shequ.stmicroelectronics.cn/thread-620346-1-1.html)

价格、手册与装配判断显示在所选器件的卡片中。已实测的 V4.1.128 使用可拖动的 EDA 扩展窗口。支持面板接口的版本优先使用右侧面板。原生删件使用专业版的器件删除接口。[官方扩展安装](https://prodocs.lceda.cn/cn/api/user-guide/using-extension.html) · [器件删除 API](https://prodocs.easyeda.com/cn/api/reference/pro-api.sch_primitivecomponent.delete.html)

</details>

<details>
<summary><strong>手动配置模型与查看对照记录</strong></summary>

已通过 API 配置助手或 Windows 启动器连接时，可以直接选择对照模型。下面的手动方法适用于本版完整包用户。

## 用两个模型分析同一张图

在 Windows 上安装 Node.js 22.13 或更高版本，双击 **启动云端问答.cmd**。第一次使用时，在窗口粘贴硅基流动国内站 API 密钥。输入会隐藏，并写入当前 Windows 用户的 `SILICONFLOW_API_KEY`。保持窗口打开，服务会自动连接 EDA。按回车可打开浏览器点读页。[云端启动器](启动云端问答.cmd) · [创建 API 密钥](https://cloud.siliconflow.cn/account/ak)

更换密钥时，关闭旧的服务窗口，在项目根目录的 PowerShell 运行 `.\启动云端问答.cmd -ReplaceKey`，按提示隐藏输入新密钥。

```powershell
npm ci
npm run ai -- serve --provider siliconflow
```

打开点读窗口，等待自动连接。看到「已连接，已读取 … 个模型」后再选主模型和对照模型。读取失败时会清空选项并禁用「开始」，也可以继续离线点读。选 **先分析整图，再随点选分析** 时，整图报告在独立的 **整图分析** 中查看。大图按接线分段。点选元件或网络后，**详细复核** 随选区更新。选 **点到哪个就分析哪个** 时直接从当前选区开始。连续点选时，在手头的请求结束后读取最新选区。回到相同接线可复用本次会话完成的回答。

选择云端时，界面会显示目的域名及接线范围。模型收到问题、相关网表和取得的原厂手册摘录。两款模型独立作答，回答可展开引脚引用并打开手册原页。报价单由本机读取。API 密钥保留在本机服务。每份回答会经过接线检查，重试后仍有疑点会在回答前标出。

[云端、自建和本地模型配置](competition/models.md) · [逐模型实测结果与完整记录](competition/compatibility.md)

### 跨工程的模型实测

对 UNO 电源灯的原图和单脚改接副本，分别向开启推理的 DeepSeek V4.1 Flash 与天翼 Xing4.1 Preview 提交了同一道省装题。逐项复核区分可采购的整颗物料、排阻内部通道与 PCB 测试焊盘。[模型原文、逐题复核与复跑命令](competition/uno-reasoning-v1.8.0/README.md)

在独立的两题试验中，四款模型都收到相同的本机接线复核，共请求 8 次，得到 7 份可读原文。改接后，智谱与通义正确指出灯已改为电源指示，Kimi 仍误用已断开的控制信号，DeepSeek 该题未取得合格格式的正文。界面可以独立显示来自网表的装配判断，两款模型各自给出的解释与引用也可核对。[试验说明、逐题复核与离线复算](competition/evidence-trial.md)

v1.4.0 在状态指示灯和按钮复位两份原创网表上，向 DeepSeek、通义、智谱和 Kimi 各提同样五道题，两轮共取得 40 份原文。复位题通常能对上引脚。把 R3 的一个脚从控制信号移到固定电源后，只有智谱在两轮都给出了正确的点亮条件。页面可同时查看本机支路、模型原话、引用及复核说明。可读回答和工程判断准确率分别记录。[状态灯原图](build/dist/见微-状态指示灯.html) · [单引脚改接副本](build/dist/见微-指示灯改接.html) · [四家逐题记录和历史结果](competition/compatibility.md)

### v1.3.1 历史对照

2026 年 12 月 10 日用硅基流动国内站实测八家开发方。其中 DeepSeek V4.1 Flash、Qwen3.8-27B、GLM-5.3-Flash、Kimi K2.7 Code、Xing4.1 Preview、LongCat 2.0 是本轮主测，另测 Ling-flash-2.0 和 Seed-OSS-36B-Instruct。七款模型答齐五题，共取得 35 份正文。Seed 五题经重试仍无可读正文。

七款有正文的模型都认出了原图由 PC13 驱动 LED1，改接后由 3V3 供电，也都找对了复位按钮和芯片脚号。后续推断出现分歧。例如 GLM 认出了改线后的电源灯，却误称只焊灯、让串联电阻留空会使灯过流。图上两个空焊盘之间没有导体，实际结果是灯不亮。整板题还有模型把标作 `3.3V` 和 `3V3` 的两条网误说成直接相通。

五题的事实和引用均通过自动评分的是 DeepSeek V4.1 Flash，其改线回答还有一句超出接线证据的跨接推断。分享页保留模型原文，在旁边给出逐条复核和图上引脚。动态问答也会根据当前网表提示串联支路、电容或同电压不同网名的对应关系。[五题评分和逐条复核](competition/compatibility.md#对照接线复核模型原文) · [第一轮暴露的问题](competition/history/cloud-v1.3.0/README.md)

</details>

<details>
<summary><strong>三个复现案例、价格和手册查询</strong></summary>

## 三个可直接复现的整板案例

在项目目录运行 `npm ci`，再运行下表中的命令。这三个离线案例读取从真实 EDA 宿主导出的 STM32 网表。云端评测覆盖相同器件、改线副本和整板概览。

| 场景 | 离线运行命令 | 预期可核验结果 |
| --- | --- | --- |
| 产品用不到 PC13 指示灯，R14 能否留空？ | `npm run examples -- indicator` | 需要指示灯时保留限流电阻。用不到灯时，LED1 和 R14 可以一起留空。网表能追到 PC13。 |
| 复位线连到按钮和芯片的哪一脚？ | `npm run examples -- reset` | NRST 有 5 个端点，列出 SW1 的 2 脚、U1 的 7 脚、R15 的 1 脚、C5 的 2 脚和 J1 的 4 脚。 |
| C6 怎样帮助稳定供电？ | `npm run examples -- supply` | C6 跨接 3V3 与 GND，起旁路作用，接线依据包括 U1 的 9 脚 VDDA。 |

```powershell
node scripts/evaluate.cjs --suite cross-project --round connectivity --provider siliconflow --model deepseek-ai/DeepSeek-V4.1-Flash --out build/model-runs/my-deepseek.json
npm run matrix
```

第一条命令提出五道题，保存模型原文、引脚引用、版本信息、逐项判定和 API 返回的用量。跨工程原图与改线题使用相同问法，只改 R3 的一个引脚。第二条命令按各轮对应源码重建输入、核对记录并按开发方去重。云端发布名可能更新，报告保留调用时间及服务实际披露的版本信息。[跨工程题目](model/cross-project-cases.json) · [赛事规则](https://oshwhub.com/activities/ai-hardware-tool-ecosystem)

## 立创商城价格与原厂手册

点选元件，价格卡直接显示最少要买几个、合计多少钱。见微核对立创编号和制造商型号，用商城的起购量和对应档位的人民币单价计算商品小计。例如，X1 晶振 C2973805 在 2026 年 12 月 10 日的起购量为 5 个，合计 ¥5.30。金额未含运费和订单优惠。离线示例会显示随文件保存的查询结果及日期。点「查商城价格与手册」可刷新，浏览器也可以通过已配对的本机服务查询。[晶振商品页](https://item.szlcsc.com/3371202.html) · [18 种料号的查询快照](examples/catalog-snapshot.json)

点 **查阅此支路的原厂手册** 可选择需要复核的元件。本机服务从已核对的商城商品页下载原厂 PDF，按元件类型和实际引脚提取数据与测试条件。每条摘录可打开对应的 PDF 页。模型分析时每次最多附上六个相关器件的资料。仅有扫描图、参数超出前 220 页或文件超过 20 MB 时，可直接查看原页。涉及固件、外接负载、实测电压的判断会保留待确认。

例如，某主控的 PC13 向指示灯供电时，即使串联电阻的电流算得很小，芯片手册仍禁止这种驱动接法。光看阻值会漏掉这个限制。复位支路同时显示外部 RC 近似值，以及在确认同一电源后纳入芯片弱上拉的估算。[驱动限制，第 33 页](https://atta.szlcsc.com/upload/public/pdf/source/20220812/8363ACEC51AD55ECEB84799464F7CB85.pdf#page=33) · [复位输入，第 66 页](https://atta.szlcsc.com/upload/public/pdf/source/20220812/8363ACEC51AD55ECEB84799464F7CB85.pdf#page=66)

核算自己的采购量时，可展开 **导入立创商城报价单**，填写报价日期并选择 UTF-8 CSV/TSV。一个商品可以有多个采购阶梯，每行分别填写数量与单价。可用以下表头，商品链接列可省略。

```csv
商品编号,商品型号,阶梯数量,人民币单价,商品链接
```

采购报价单可使用 `购买数量,商品单价` 两列代替数量档和单价，相应价格会标为「报价数量」。价格精确匹配 C 编号和制造商型号，并取最低已记录的数量档。商城报价详情显示适用数量、其他数量档、来源、报价日期和编号。没有编号、没有报价、型号不符和离线分别显示状态。有可用缓存时显示缓存报价与日期。

运行 `node scripts/refresh-public-catalog.cjs` 可按样板网表重新查询商城并更新示例快照。

</details>

<details>
<summary><strong>开发环境、运行命令与测试记录</strong></summary>

## 开发与验证

[v2.21.2 发布文件](https://github.com/lllzz6767676/jianwei-eda/releases/tag/v2.21.2)中的独立插件和配置助手 ZIP 内的插件，均与提交扩展广场的文件一致。若广场仍显示早期版本，可通过上面的独立插件安装。

开发和测试需要 Node.js 22.13 或以上和 Git。重建样板测试数据另需 Python 3。

在 Windows 上运行完整回归需安装 Edge、Python 3 和 Playwright。模型通信测试使用模拟服务，不需要提供真实密钥。可用 `python -m pip install playwright` 安装 Python 浏览器测试依赖。

```powershell
git clone --branch v2.21.2 https://github.com/lllzz6767676/jianwei-eda.git
cd jianwei-eda
npm ci
npm --prefix pcb ci
npm run check:product
npm run preview
```

生成离线安装教程时，先安装 `markdown-it-py`，再执行 `python scripts/build-install-guide.py`。校验版本和 [文件摘要](competition/checksums.txt) 后，运行 `node scripts/package-github.cjs` 生成含图解和广场版扩展的 Windows ZIP。

浏览器打开 [本地样板预览](http://127.0.0.1:4173)，从下拉框选择器件或网络。预览使用由原始工程提取的样板数据。其交互覆盖卡片、三种模式及报价单导入。宿主验证从画布真实选择开始。

[STM32 原理图点读 HTML](build/dist/STM32-原理图点读.html) 可以单独转发。用浏览器打开即可离线点选图纸上的元件或线路，体验三种讲解模式。要重新生成，安装 Python 3 和 PyMuPDF（`python -m pip install PyMuPDF`），再运行 `npm run share`。商城链接在联网时打开。

运行 `python scripts/extract-sample.py` 可用固定版工程和 BOM 重新生成样板 JSON。`tests/fixtures/host-netlist.json` 留存 V4.1.126 导出的网表字段，用于对比原始工程的全部连接分组。

要从实际工程重走一遍，请在专业版中打开本仓库的 `stm32.eprj3`，运行以下两行。第一行调用官方 CLI 读取该工程，第二行对刚导出的网表验收。CLI 未加入 PATH 时，给第一行加 `--eda "专业版可执行文件的完整路径"`。[EDA CLI 文档](https://prodocs.lceda.cn/cn/api/guide/cli.html)

```powershell
node scripts/export-sample.cjs --out build/model-runs/eda-live.json
npm run examples -- --netlist build/model-runs/eda-live.json
```

运行 `node scripts/check-browser.cjs --require-records` 可用 Edge 验证含旧版实测回放的 STM32 HTML。脚本会在断网条件下点击全部 87 个图元，逐份比对实测原文和引用，并切换桌面、键盘和 390 像素宽的触摸界面。其他 Chromium 浏览器可通过 `READER_BROWSER` 指定可执行文件位置。

### 当前验证记录

| 检查 | 结果 |
| --- | --- |
| v2.10.0 API 直连 | 在插件中使用自己的 API Key，可选择本机加密记住。保留 Windows 助手与离线点读。[复测范围](competition/v2.10.0.md) |
| v2.10.0 云端实测 | 单次接线核对通过，首板省装建议未通过人工复核。C7 建议保留。[查看原文、用量和人工复核](competition/cloud-c7-v2.10.0/README.md) |
| v2.9.0 本地验证 | 从整图供电、信号点到关键元件。同一批 50 张开发用图中，1,140 张元件卡待补充标记从 221 降至 109。[复测范围](competition/v2.9.0.md) |
| v2.8.2 本地验证 | 三组共 150 张新图。最后一组首次离线 46/50，联合 49/50。前两组用于后续开发，联网中断及补测另列。[结果与局限](competition/v2.8.2.md) · [逐题复核](build/dist/v2.8.2/jianwei-review.html) · [复跑说明](examples/validation-282/README.md) |
| v2.7.0 本地验证 | 新增两组公开图。第二组首次离线 40/50，按需双模型复核后 45/50。第一组首次离线 34/50，联合首轮 39/50。[过程与复核](competition/v2.7.0.md) · [逐题查看](build/dist/v2.7.0/jianwei-review.html) |
| v2.6.0 广场审核通过 | 独立 50 张图的用途词与引脚证据联合通过从 8/50 提至 23/50。另 50 张开发图首次 9/50，针对性复测 50/50。共 600 次换序结果一致。[报告与复现](competition/v2.6.0.md) · [逐题核对](build/dist/v2.6.0/jianwei-review.html) |
| v2.5.2 本地测试 | 新增器件与接线复核。11 张新图首次用途命中从旧版 1/11 提到 8/11，另存修正后成绩。[报告](competition/v2.5.2.md) · [离线模型对照页](build/dist/v2.5.2/jianwei-model-review.html) |
| v2.5.1 本地测试 | 新增 10 张陌生原理图盲测。对 332 个器件逐项换序复核，记录首次成绩、改线结果与讲解缺口。[一致性和盲测报告](competition/v2.5.1.md) |
| v2.5.0 本地测试 | 补充原清单 112 条讲解。再用 8 张新原理图复核 584 个器件，其中 42 个位置做改线对照。首轮和修正后的结果分开记录。[证据和限制](competition/v2.5.0.md) |
| v2.4.1 本地测试 | 另取七张原理图，保存首轮具体用途讲解不足的反例。复测覆盖 33 个指定保留位置、7 个重点器件和 7 次改接。三轮各 224 项通过。[范围与已知限制](competition/v2.4.1.md) |
| v2.4.0 本地测试 | 按功能预演、I²C 上拉和电流采样。新增 19 张公开图。双接口专项改接 224 次，采样支路改接 12 次，分别复核旧选择和公式能否及时撤回。[复跑命令与适用范围](competition/v2.4.0.md) |
| v2.3.1 本地测试 | 三个页签、复杂接线、采购估算、装配操作和改版复核。206 项自动测试通过，另在公开样板副本上做了原生插件复核。[验证范围与限制](competition/v2.3.1.md) |
| v2.1.0 改版复核 | 180 项自动测试通过。五张板各改一个脚，均定位到该脚，四项暂停省装，一项重新确认。另在 EDA 内导出实际改接前后两版，核对受影响的支路。[输入、步骤与记录](competition/v2.1.0.md) |
| v2.0.1 点读与复核 | 169 项自动测试通过。Edge 核对连接失败、整图和选区状态、模型下架与双模型单独重试。两款模型在合成接线上返回 12 份回答，离线复核命中 4 份需核对的说法。[样例与验证范围](competition/v2.0.1.md) |
| v2.0.0 整板方案 | 161 项自动测试通过。用五种公开样板的六份网表复算，确认改线后旧方案失效。原生隔离工程中验证单件和整组删除、取消恢复、确认恢复，离线 HTML 和扩展面板另测。[验收证据和运行命令](competition/v2.0.0.md) |
| v1.9.0 本地验收 | 150 项自动测试通过。五张板按同一网表与 v1.8.8 对照，通用提示由 180 条降到 24 条。三份离线示例通过 Edge 检查。在 EDA V4.1.128 的独立工程中验证改单脚、取消、单件和整组删除，另用 UNO 原生导入检查共享排阻。[记录与复跑方法](competition/v1.9.0.md) |
| v1.8.9 点读与模型连接 | 145 项自动测试通过。Edge 模拟未连接、配对失败、空列表、过期响应和调用失败，核对切换选区与「模型思考中」提示。新增运放反馈、改线和 SMA 接口回归用例。 |
| v1.8.8 GitHub 发行文件 | 140 项自动测试通过。Edge 断网验证了两份浏览器配置之间转交装配方案的流程，UNO 示例核对 16 条历史记录，保留一条超时记录。在 EDA V4.1.128 的独立样板上，选区对象与 ID 均指向 R14。改接单脚后讲解随之改变。删除状态灯支路后，其余 171 个引脚保留原网名。 |
| v1.8.0 从原理图删除一项功能 | 在嘉立创 EDA 专业版 4.1.128 的独立工程中选中状态灯支路。取消后仍有原来的 36 个位号。确认后只移除 R14 和 LED1，余下 34 个位号的 171 个引脚逐一对上原来的网名。测试脚本提供选中对象和弹窗选择，正式扩展执行删除，再由宿主导出网表核对。[确认框、删除前后的完整位号](competition/native-feature-removal-v1.8.0.json) |
| v1.5.0 装配取舍 | 在嘉立创 EDA 专业版 V4.1.128 点选同一支路，依次得到应保留、待确认和省装候选。关闭点读后重开恢复选择。从原生菜单保存的文件在断网浏览器中恢复原图、两项确认和两个候选装配位。 |
| v1.5.0 单文件交接 | 在独立的 Edge 浏览器之间转交方案，复核 R2/D1、F1、R8 三种结果、引脚依据、390 像素宽界面和撤回操作。运行 `npm run demos` 和 `node scripts/check-assembly-browser.cjs` 即可复验。 |
| 构建与包校验 | `npm run build` 成功，核对了 `.eext` 的 CRC、清单、面板资源与导出函数。 |
| 自动测试 | `npm test` 覆盖网表、改线、装配、模式、报价、六种模型协议的模拟响应、云端模型发现、配对及异常恢复。真实模型原文另见实测记录。 |
| v1.1.1 入门讲解 | Edge 预览逐项显示 36 个器件与 51 个网络。嘉立创 EDA V4.1.128 的 P1 图页实测了 C6 放电、NRST 按键重启和 C12 配合 X1 振动的说明。 |
| v1.1.0 入门讲解 | Edge 预览逐项切换 36 个器件与 51 个网络。嘉立创 EDA V4.1.128 从旧版更新成功，在 P1 图页验证了 R14 与 LED1 的省装条件、SW1 的手动复位、C6 的供电作用以及 J2 的实际引脚。R14 切换双版同显后仍对应同一支路。 |
| 浏览器预览 | Edge 158.0.4370.61 验证元件讲解、NRST 端点、三种模式、偏好持久化、快速切换和报价单缓存。 |
| 宿主点击 | Windows 嘉立创 EDA 专业版 V4.1.128 已导入扩展并实际点击 R13 位号、R14 本体、R15、LDO1、U1、USB1、X1、J1、NRST、PA13/SWDIO、3.3V 和 3V3。三种模式保留 SWDIO 卡片。修正版重新开启后恢复已保存的工程师模式。关闭点读后，CLI 确认两个图元监听均已释放。样板图页哈希一致。 |
| 宿主改线 | V4.1.128 在文件夹工程的独立副本中，通过官方 SDK 把 R14 改为 R140，再把电阻的第 2 脚从 PC13 改接 3V3。每次重新导出网表。改位号后两版讲解保持原意。改线后说明随实际连接更新。交付样板和原始工程哈希均一致。 |
| 商城在线 | 样板的 18 个料号均匹配到起购量、对应的人民币单价和原厂 PDF。可在点读窗口或分享 HTML 中核对商品页和查询时间。 |
| 商城缓存 | 使用合成报价单验证导入、持久化和同料复用。Edge 模拟断网后显示最低数量档、报价日期和来源。 |
| v1.6.0 模型、手册和删除 | 真实 API 分别完成整图和点选分析。单件取消、功能组删除与单件删除均在 EDA 独立工程副本核对。[模型原文及引用](competition/v1.6-模型与手册实测.json) · [目标验收表](competition/acceptance.md) |

可按安装步骤在宿主重复上述操作。验证改线请使用单独复制的工程。先点 R14 并记录讲解，再将位号改为 R140，最后将第 2 脚的 PC13 网标签改为 3V3。每次重新点选电阻查看连接。价格验证可使用自己的商城报价单。

要复跑整项功能删除，使用本机离线或半离线的 EDA 专业版，运行下列命令。脚本将随仓库提供的公开原图导入新的后台会话，并在关闭该会话前核对网表。EDA 未加入 PATH 时，加 `--eda "专业版可执行文件路径"`。

```powershell
node scripts/check-native-release.cjs --feature-removal --package build/dist/schematic-reader_v1.8.0.eext --sha256 553fab4f1c48fc4dbee082e117d3ac1e79e191a5d88c26fe216a6aa33f5c5c24
```

</details>

## 许可与样板署名

插件源码、命令行工具和原创文档使用 [MIT 许可证](LICENSE)。仓库不分发模型权重，各模型的来源链接见对应运行记录。

三张现场验证板来自 SparkFun Electronics。原图、节选图及派生接线资料沿用 CC BY-SA 4.0。每张图都附有固定提交、上游许可、修改说明和原文件摘要。[SparkFun 来源与重建方法](examples/field-boards/README.md)

Arduino UNO Rev3 的原理图、板图、点读文件中的原图节选与派生网表沿用 Arduino 的 CC BY-SA 4.0 许可。单脚改线副本标明了与原板的差异。[Arduino 来源、许可与文件校验](examples/uno-rev3/README.md)

STM32F103C8T6 完整最小系统板为 Kurisu 的第三方作品，Copyright © 2025 Kurisu，按 [MIT 许可证](upstream/LICENSE) 分发。`upstream` 保留原工程、PDF、BOM 与署名；`sample` 内为转换副本。原始 `.epro` 的 SHA-256 为 `66e823abdfdf5571b7648eb047586b3c74efeb98731ec41bb0ddaccf7c3a834e`。 [上游固定提交](https://github.com/Kurisu-g/STM32F103-Minimal-System-PCB-/tree/a70700ad2be9c5f96b5c2774294fa48912a5d35d)
