# 开发记录

本地 Git 于 2026 年 12 月 10 日从可运行的 v1.1.1 建立基线。更早阶段留有安装包和宿主验证记录，缺少逐提交的源代码历史。以下时间为本机原安装包的最后写入时间（UTC+8），供核对开发过程。参赛软件是点读扩展，STM32 电路是用于复现的第三方样板。

| 安装包 | 原文件写入时间 | 字节数 | SHA-256 |
| --- | --- | ---: | --- |
| [v1.0.1](history/schematic-reader_v1.0.1.eext) | 2026-12-09 22:54:15 | 38659 | `96e6df3172d4bddb398e40bf13957167d569bc6f4b59a468157bf54e7b281ff3` |
| [v1.1.0](history/schematic-reader_v1.1.0.eext) | 2026-12-10 11:08:25 | 44934 | `6ff0bf43906365e41516136b9e7d17568ce4ce013dd6d2370053ffac581de2e2` |
| [v1.1.1](history/schematic-reader_v1.1.1.eext) | 2026-12-10 14:41:32 | 46217 | `41ce3ac505c6f94bf3296a94c13071a62d4716d11b736ffb4ca8f4c1c93027dc` |

在本地源码仓库运行 `git log --reverse --oneline`，可以检查基线之后的实际提交。首个提交 `5cf944d` 保存现有源码，`9c36c51` 接入模型问答，`3883828` 增加协议、浏览器回归和固定权重复现。之后的验收材料包含实际运行时的权重清单、原始结果和演示视频。

v1.2.0 在嘉立创 EDA V4.1.128 和 Edge 158 上验证。模型批测使用 Ollama 0.40.21 和 RTX 4060 Laptop 8 GB。开发环境为 Node.js 24.15.0、npm 11.12.1。重建分享图纸时使用 PyMuPDF 1.28.2。Windows 版 Ollama 发布包的 SHA-256 为 `fa72024c5efea1161a595d09838e045f2a100feb8ab0c01f4d5b3c9d92c64130`。[Ollama 官方校验文件](https://github.com/ollama/ollama/releases/download/v0.40.21/sha256sum.txt)

复核过程中修正了 ZIP 自动创建目录时写入当前时间的问题，并适配了实测遇到的 InternLM 结束标记。ZIP 条目采用统一时间，便于重建时得到相同文件。交付包的哈希列在[文件校验表](checksums.txt)。从干净源码重建时，可用它逐字节对照 EDA 插件和单文件 HTML。

本地参赛 ZIP 附有 `项目开发历史.bundle`。在解压目录中运行 `git clone -b main 项目开发历史.bundle 原理图点读源码` 可以恢复带提交历史的完整仓库。在源码仓库内运行 `node scripts/package-submission.cjs` 可从当前 Git 提交重新导出参赛包。
