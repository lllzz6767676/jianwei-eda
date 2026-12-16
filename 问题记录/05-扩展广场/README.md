# JW-15　扩展广场 README 缺少功能演示图

2026 年 12 月 16 日，v2.5.0 收到审核反馈「README缺少功能演示图或功能演示gif」。

## 为什么仓库有图，广场却看不到

[扩展广场](https://prodocs.lceda.cn/cn/api/guide/extensions-marketplace.html)展示扩展包内的说明。打包时采用的是 [marketplace/README.md](../../marketplace/README.md)，当时该文件只有文字，打包脚本也只收录了图标。仓库首页的安装截图不会自动进入扩展包。

## v2.6.0 修复与复核

- 广场说明加入四张实际界面截图，分别展示双版点读、确认省装条件、改接后暂停省装，以及高亮供电通路。示例使用公开的 Arduino UNO Rev3 资料和项目自带的装配取舍示例。
- [打包脚本](../../scripts/package-marketplace.cjs)读取说明里的相对图片路径，将引用的图片写入扩展包，随后解包核对内容。测试了缺少演示、只剩图标、图片文件缺失、外部地址和越级路径五种情况，脚本均在写入前报错。
- 断网渲染最终包中的说明。390 和 1024 像素宽度都成功解码四张图，页面没有横向溢出。检查了正式包中的点读面板及独立 HTML 的改线复核。
- 北京时间 2026 年 12 月 16 日 10:43:26，v2.6.0 提交到原扩展的版本管理页，当时审核状态为「审核中」。下载同一版本后核对文件大小及 SHA-256，结果与本地送审包一致。最终审核结论以广场通知为准。

## v2.10.0 送审复核

2026 年 12 月 16 日，版本管理页已确认 v2.6.0 审核通过。v2.10.0 在原条目更新，提交时显示「审核中」。[广场公开页面](https://jlc-ext.com/item/lllzz6767676/schematic-reader)只展示审核通过的版本。

[包内 README](../../marketplace/README.md#功能演示) 引用了五张 PNG，分别演示点读、装配取舍、改版复核、供电路径和 API 直连。在 390 与 1024 像素宽度的离线图片预览中，五张图片均成功加载。已从版本管理页重新下载，文件大小为 1,429,500 字节，SHA-256 与[送审包](../../build/dist/marketplace/schematic-reader_v2.10.0.eext)一致。

## 下次发布前怎样核对

在安装依赖的项目根目录运行以下命令。桌面包用于本地导入，送审时选择 `build/dist/marketplace/` 下的同版本文件。

```powershell
npm run build
npm run package:marketplace
$version = (Get-Content -Raw -Encoding UTF8 extension.json | ConvertFrom-Json).version
$file = "build/dist/marketplace/schematic-reader_v$version.eext"
npm run check:release -- $file
Get-FileHash -Algorithm SHA256 -LiteralPath $file
```

将扩展包副本按 ZIP 解压，在 Markdown 预览器打开包内的 README，断网检查「功能演示」。提交后从版本管理页下载同一版本，用相同命令核对 [SHA-256 清单](../../competition/checksums.txt)。
