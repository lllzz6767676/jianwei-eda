// Small offline kit. Only these files may enter the hand-off ZIP.
const {readFile,writeFile}=require('node:fs/promises');
const {createHash}=require('node:crypto');
const path=require('node:path');
const assert=require('node:assert/strict');
const JSZip=require('jszip');
const {createScanner}=require('./release-safety.cjs');
const root=path.resolve(__dirname,'..');
const version=require('../extension.json').version;
const extension='schematic-reader_v'+version+'.eext';
const name='见微-v'+version+'-试用包.zip';
const start=[
  '见微 v'+version+' ｜ 原理图点读与装配取舍',
  '',
  '先解压。复核单可直接打开，六个点读示例请用 Edge 或 Chrome 打开，选「仅离线点读」。全部无需密钥。',
  '',
  '先认图，再查一颗电阻',
  '   打开 jianwei-learn.html，选「仅离线点读」。点 R2 调节取样比例，再比较 R6 和 R7。同样是 10 kΩ，接法决定了它们在这里的作用。',
  '   打开「整图导读」，沿 12V → U1 → +5V 查供电，再点 I²C 的 SDA、SCL 找到温度传感器。教学简图只画相关支路。',
  '',
  '一分钟看懂少装一颗元件的影响',
  '   打开 jianwei-assembly-demo.html，选「仅离线点读」。点 F1 →「留空 F1 会怎样？」→「高亮通路」，沿 J1 → F1 → U1 核对供电路径。',
  '   打开「整板取舍 → 功能清单 → 按功能预演」，填去掉 F1、保留 U1。原图和装配选择都不会改变。',
  '   打开 jianwei-paths.html，筛选「有替代路径」，对比留空前后的接线。接线存在时，仍需确认外部供电和工作条件。',
  '',
  '回看 v2.8.2 封存的陌生图评测',
  '   打开 jianwei-review.html，默认是「第三组 · 验收」。点 T04 的「离线首测」，再对比两款模型引用的引脚和补充的升压用途。',
  '   搜 T10 看模型说出用途后为什么仍未通过。用「新型号去重」筛选此前未见的型号。每张图只评一个目标，不能估算整板电气正确率。',
  '   前两组含补测，复测与首次成绩分列。150 张图的原始工程未打包。复核页中的来源链接可联网查看各自仓库和对应版本。',
  '',
  '打开 jianwei-branches.html，按位号查看原讲解补充记录，以及新图改接引脚前后的判断。',
  '打开 jianwei-cases.html 还可以比较七张公开图的原版与新版讲解。',
  '',
  '1. jianwei-assembly-demo.html',
  '   点 R2，选择要保留还是放弃指示灯。再确认调试和验收是否需要它，看装配建议有什么变化。',
  '2. jianwei-uno-demo.html',
  '   点「对比两版接线」，在 ON 下点「查看原图」或「查看改后」。灯的负极从地改接到 IO0，为什么要暂停省装？',
  '   只看结论可打开 jianwei-uno-review.html。这份复核单可直接转发。',
  '3. jianwei-handbook-demo.html',
  '   点 R14 看主控引脚的限制，点 R12 看稳压器使能，点 R9 看 USB-C 识别。',
  '',
  '   点图上方的「整板取舍」，在 R13、LED2 一组点「接受失去」，勾选调试和生产验收都不用。',
  '   先看 1 块板，再点 100 块和「采购对比」。看同款物料合并、起购量、库存和实际需买数量。',
  '   按 2026-12-12 的示例报价，两项合计预计少付 0 元和 6.86 元。未核价的物料另列，价格仅供演示。',
  '   「应用方案」后，点「保存带方案的 HTML」可再发给别人。手动导入的报价不随图保存。',
  '',
  '4. jianwei-field-demo.html',
  '   在 TMP117 原图上分别点 J3、J2。打开「整板取舍」，对 J3 点「仅保留 J2」，逐项核对供电、级联、调试和验收。',
  '',
  '5. jianwei-lab-demo.html',
  '   点 R1，打开「详细复核 → I²C 上拉复核」，试填 4700 Ω、100 pF、300 ns。再切换数据记录板，用「按功能预演」检查去掉存储卡、保留主控的影响。',
  '',
  '   第七页是自建电流采样教学例。点 R8，展开详细复核，填 2 A、160 mV 和 0.25 W，查看测量量程和功率的限制。',
  '',
  '安装到自己的嘉立创 EDA 专业版',
  '   打开原理图，点「高级 → 扩展管理器 → 导入」，选 '+extension+' 并启用。',
  '   在原理图图页选「高级 → 见微 · 原理图点读 → 开启点读」。',
  '   「整板取舍 → 改版复核」可导出基准，也能直接导入旧版点读 HTML 或 JLCEDA 网表 JSON。升级后请重新确认旧装配选择。',
  '   首次试删除请用副本。确认框会列出准备移除的器件。删除后如提示异常，请先检查原图，必要时撤销。',
  '   整板方案可在二次确认后移除当前图页的候选。每页仅保留最近一次删除前的备份，后续编辑会阻止直接恢复。',
  '   只想给一批板少焊时，保存装配选择即可。离线 HTML 无法修改原图。',
  '',
  '使用 AI 时，先在扩展配置中勾选「允许外部交互」。开启点读后选「API 直连」和平台，粘贴你自己的 API Key，点「连接并读取模型」，选好模型再点「开始」。个人电脑可勾选「在本机加密记住」，公用电脑请勿勾选。连接时只读模型列表，开始后所选接线会发送给对应服务，可能产生费用。',
  '项目与文档 https://github.com/lllzz6767676/jianwei-eda',
  '',
  '型号索引由 KiCad 符号库派生，按 CC BY-SA 4.0 分发，见 licenses/ThirdParty.txt。见微其余源码与原创示例采用 MIT 许可。最小系统板由 Kurisu 按 MIT 许可提供，见 licenses 目录。',
  'Arduino UNO Rev3 原图节选与派生接线资料按 CC BY-SA 4.0 分发，改线副本已标注。见 licenses/UNO.md。',
  'SparkFun 三张原图及派生网表、转换图页按 CC BY-SA 4.0 分发，来源见 licenses/SparkFun.md 和点读页。',
  '另有六张 SparkFun 原理图的接线视图，来源和许可见 licenses/Lab.md 与 licenses/Lab-upstream.md。',
  'https://creativecommons.org/licenses/by-sa/4.0/',
  '',
].join('\r\n');

async function main(){
  const read=file=>readFile(path.join(root,file));
  const sums=new Map((await read('competition/checksums.txt')).toString('utf8').trim().split(/\r?\n/).map(s=>s.split('  ').reverse()));
  const entries=new Map([[extension,'build/dist/'+extension],
    ['jianwei-learn.html','build/dist/v'+version+'/jianwei-learn.html'],
    ['jianwei-review.html','build/dist/v2.8.2/jianwei-review.html'],
    ['jianwei-paths.html','build/dist/v2.6.0/jianwei-review.html'],
    ['jianwei-branches.html','build/dist/v'+version+'/jianwei-branches.html'],
    ['jianwei-cases.html','build/dist/v'+version+'/jianwei-cases.html'],
    ['jianwei-uno-review.html','build/dist/v'+version+'/jianwei-uno-review.html'],
    ...['assembly','uno','handbook','field','lab'].map(k=>'jianwei-'+k+'-demo.html').map(f=>[f,'build/dist/v'+version+'/'+f]),
    ['licenses/ThirdParty.txt','THIRD-PARTY-NOTICES.txt'],['licenses/Jianwei.txt','LICENSE'],['licenses/Kurisu.txt','upstream/LICENSE'],['licenses/UNO.md','examples/uno-rev3/README.md'],
    ['licenses/Lab.md','examples/validation-v240/README.md'],['licenses/Lab-upstream.md','examples/validation-v240/Qwiic_Button/LICENSE.upstream.md'],
    ['licenses/SparkFun.md','examples/field-boards/README.md']]);
  const zip=new JSZip(), opts={date:new Date('2025-01-01T00:00:00Z'),createFolders:false};
  zip.file('先读我.txt','\ufeff'+start,opts);
  for(const [file,source] of entries){
    const data=await read(source);
    if(source.startsWith('build/'))assert.equal(createHash('sha256').update(data).digest('hex'),sums.get(source),file+' 未通过版本校验');
    zip.file(file,data,opts);
  }
  const content=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
  await createScanner().inspect(name,content);
  await writeFile(path.join(root,'build/dist',name),content);
  console.log(name,content.length,createHash('sha256').update(content).digest('hex'));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
