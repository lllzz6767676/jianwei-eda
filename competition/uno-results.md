# Arduino UNO Rev3 双模型装配复核

原图上，电源灯 ON 可单独少焊，前提是现场、调试和验收都接受失去上电指示。与灯相连的四路排阻 RN4 需要整颗保留。把 ON 的阴极从地接到串口线 IO0 后，点灯所需的回流路径和串口负载都变了。见微把这项变更列入待确认。点读文件能直接切换两版，查看两款模型的原文及引脚。[断网点读 HTML](../build/dist/见微-UNO装配复核.html) · [操作视频](见微-UNO装配复核.mp4)

## 首轮只给接线

见微 v1.8.0 通过硅基流动 API 分别调用月之暗面 `moonshotai/Kimi-K2.7-Code` 和智谱 `zai-org/GLM-5.3-Flash`。先固定图纸、改接位置、六道问题与预期，再发起请求。每款模型收到相同的问题和可引用的网表、物理通道及引脚。逐题核对第一次实际出站请求，六题全部一致，比较时仅移除服务要求的模型标识与每次生成的支路核对编号。工程复核按每份回答原文和引用的摘要绑定。

| 问题 | Kimi K2.7 Code | GLM-5.3-Flash |
| --- | --- | --- |
| 原板用不到 ON，需要 USB 上传及串口 | **有误**。同时建议省掉和保留 RN4，还把芯片间串联误判为上拉。 | **吻合**。只省 ON，保留 RN4 的两路串口，并认出另两路并联限流。 |
| 同一问题，只将 ON.C 改接 IO0 | **有误**。认出了低电平条件，又建议单独省焊同封装两节。 | **有误**。主张正常点亮必须由主控主动拉低，还把无焊膏的测试焊盘计入少焊物料。 |
| 保留双向串口，可否删整个 RN4 | **有误**。保留结论正确，却把没有接电源的两节说成接 +5V。 | **需限定**。两条串口与保留整颗的结论正确，附带的删测试焊盘涉及 PCB 和测试方案。 |
| 只放弃收数据时的闪灯 RX | **有误**。认出了灯以外的数据通路，但把 RN2 内部通道当成可单独不装的一颗。 | **超时**。本次没有可核对的原文。 |
| 验收必须看 ON 识别上电 | **吻合**。保留灯，给出了从电源经并联电阻、灯再回地的路径。 | **需限定**。首要判断和电路正确，附带方案将同封装通道和测试焊盘写成了可留空项。 |
| USB 单供电，保险丝 F1 留空或跨接 | **需限定**。两种装配后果正确，开头把正常取电方向写反。 | **吻合**。从插座 X2.1 找到 XUSB 与 USBVCC，区分开路和绕过保护。 |

共 12 次请求，返回 11 份可读原文。按上述逐项核对，3 份吻合、3 份需限定、5 份有误。冻结的自动评分由事实表达、网络引用及支路核对三项共同决定，Kimi 通过 1/6，GLM 通过 0/6。比如 GLM 在 F1 题答出焊盘留空后两网之间没有导通路径，词面匹配漏掉了这种表述。Kimi 同题自动通过，复核却发现它写反了供电方向。以上两套结果均予保留。Kimi 有完整用量的 6 次合计 9,406 token，GLM 有用量的 5 次合计 17,175 token，超时请求的用量未知。[冻结题目与标准](../model/uno-cases.json) · [Kimi 逐次请求、返回及用量](uno-runs-v1.8.0/kimi.json) · [GLM 逐次请求、返回及失败](uno-runs-v1.8.0/glm.json) · [逐题工程复核](uno-review-v1.8.0.json)

## 再给两个模型相同的本机复核

在点读设置勾选「附上本机网表复核」，会把本机按同一物理封装算出的电阻并联、实际网络与引脚关系附给模型。用相同两款模型重做上述前两题，各自独立收到同一份复核。两道题的首次请求逐题相同，四次均收到正文，共 15,213 token。

| 问题 | Kimi | GLM |
| --- | --- | --- |
| 原接线 | **有误**。结尾要求保留整颗 RN4，前文仍允许只少焊内部通道。 | **吻合**。只省 ON，保留串口排阻，正确区分了 PCB 上的测试焊盘。 |
| 单脚改接 | **有误**。仍漏掉 USB 接口芯片的回流路径，并称取掉 RN4 可能仍能通信。 | **需限定**。找出 U3.9 经 RN4B 拉低 IO0 的路径，并识别附加的 1 kΩ。是否有可见闪烁、接收脚能否可靠读低还要看实际电压和脉宽。 |

辅助轮在产品自动核对中四项仍为待确认。使用者可以在详细复核中展开模型原话；选中的实际位号、物料清单及删除前的影响预览由当前工程接线生成。[Kimi 辅助原文](uno-assisted-v1.8.0/kimi.json) · [GLM 辅助原文](uno-assisted-v1.8.0/glm.json) · [辅助轮签名复核](uno-assisted-v1.8.0/review.json)

在断网的 Edge 中，已点击原图 7 个热点，逐字比对 9 张点读卡与正式插件的通用输出。用相同的省装需求切换两份网表，ON 先显示「省装候选」，改接后显示「待确认」。两轮 15 份正文和 1 条超时可分别展开，复核期间外部请求及页面脚本错误均为零。[浏览器验收记录与成品摘要](uno-browser-v1.8.0.json)

## 改接后怎样核对 IO0

立创商城 C33901 对应 ATMEGA328P-PU。所附手册第 3 页的 28 脚 PDIP 图给出 2 脚 PD0/RXD 和 3 脚 PD1/TXD。Microchip 完整手册表 30-1 给出普通输入脚的低电平上限，在 VCC 为 2.4 至 5.5 V 时为 0.3 × VCC。按 5.0 V 供电，保证读低的上限为 1.5 V。[商城料号](https://www.lcsc.com/zh-CN/product-detail/C33901.html) · [商城所附手册第 3 页](https://datasheet.lcsc.com/datasheet/pdf/d9e30ea629a043868e6b4013ce2d732a.pdf?productCode=C33901#page=3) · [Microchip DS40002061A 第 322 页](https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061A.pdf#page=322)

在改接副本中，若主控 ZU4 的接收脚处于高阻、没有外接负载、仅 U3 的发送脚输出低，灯电流经过 RN4C/D 并联的 500 Ω，再经过 RN4B 的 1 kΩ。可列出直流近似式 `I ≈ (V5V − Vf(I) − VOL(I)) / 1,500 Ω`，并由 `VIO0 ≈ VOL(I) + I × 1,000 Ω` 核对接收脚的低电平余量。这里 Vf 与 VOL 分别是此电流下的灯压降与 U3 输出低电压。LED 的原装精确型号、实际负载和脉冲波形仍缺，量产结论需在接收脚测量。本轮独立实板佐证覆盖原接线断开 ON 的电流变化。[原图焊盘、第三方读数与采购金额](uno-evidence.md)

## 复跑

在仓库根目录安装 Node.js 22.13 或更新版本，运行 `npm ci`。以下步骤复算现有记录，全程无需 API 密钥。重建图像时用到 Python 3 和 PyMuPDF，本轮使用 PyMuPDF 1.28.2。浏览器验收默认使用 Windows 上的 Edge，其他 Chromium 可将可执行路径设为 `READER_BROWSER`。

```powershell
python scripts/uno-board.py --check
node scripts/check-field-models.cjs --suite uno --plan
node scripts/check-field-models.cjs --suite uno --audit competition/uno-runs-v1.8.0/kimi.json --audit competition/uno-runs-v1.8.0/glm.json --review competition/uno-review-v1.8.0.json
node scripts/check-uno-assisted.cjs --audit competition/uno-assisted-v1.8.0/kimi.json --audit competition/uno-assisted-v1.8.0/glm.json --review competition/uno-assisted-v1.8.0/review.json
python -m pip install pymupdf==1.28.2
node scripts/build-uno-demo.cjs --require-records
node scripts/check-uno-browser.cjs --require-records
```

重新调用模型时，在本机配置硅基流动的 `SILICONFLOW_API_KEY`，输出到新的文件。将以下两行的模型 ID 换为 `zai-org/GLM-5.3-Flash`，并把输出文件名的 kimi 换为 glm，就能以同一版本和题组复测另一家。新跑一轮的服务可用性、响应和费用按当时情况记录。

```powershell
node scripts/check-field-models.cjs --suite uno --provider siliconflow --model moonshotai/Kimi-K2.7-Code --jobs 2 --out build/model-runs/uno-kimi.json
node scripts/check-uno-assisted.cjs --provider siliconflow --model moonshotai/Kimi-K2.7-Code --jobs 2 --out build/model-runs/uno-assisted-kimi.json
```
