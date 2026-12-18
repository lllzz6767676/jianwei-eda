# 同源原理图与板图

下列原始 EAGLE 设计来自 SparkFun Electronics。每个本地 ZIP 只收录该提交的一组原厂 .sch 与 .brd、上游许可和新增的 origin.json。后者给出原始路径、提交和逐文件 SHA-256。派生的接线、焊盘、走线图和任务页中图纸内容按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans) 共享。原厂不为本项目背书。

| 本地数据 | 固定来源 | 首次用途 |
| --- | --- | --- |
| [buzzer.zip](buzzer.zip) | [SparkFun Qwiic Buzzer](https://github.com/sparkfun/SparkFun_Qwiic_Buzzer/tree/c6be60f1dea6db2bfb4b55cf7b543160fb68c8b6) | 开发核对 |
| [oled09.zip](oled09.zip) | [SparkFun Qwiic OLED 0.91](https://github.com/sparkfun/SparkFun_Qwiic_OLED-0.91/tree/270ccc6685ca933dee99031f7079327c7b601f08) | 封存后首次计分，后用于练习 A |
| [oled13.zip](oled13.zip) | [SparkFun Qwiic OLED 1.3](https://github.com/sparkfun/SparkFun_Qwiic_OLED_1.3in/tree/fe1cef157c993c8265288fbccf211043df3708be) | 封存后首次计分，后用于练习 B |

[转换脚本](../../scripts/paired-eagle.py)将 EAGLE 坐标从毫米转为 mil，按封装原点、旋转和背面镜像变换焊盘，提取顶底层走线和贯通孔。按同源文件摘要限定范围，结合库、封装和引脚网络核验。无跨工程通用 UID。图中省略铜皮、丝印和复杂图形，不能用于生产。原始网表不替代芯片手册。另见 [UNO 原厂资料及改线副本](../uno-rev3/README.md)。
