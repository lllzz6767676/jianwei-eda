const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { applyConnectionChange } = require('./evaluate.cjs');
const suite = require('../model/cross-project-cases.json');
const root = path.resolve(__dirname,'..');
const run = promisify(execFile);

async function main() {
  const out = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root,'build/dist');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'jianwei-examples-'));
  const rewired = path.join(dir,'status-rewired.netlist.json');
  try {
    const original = suite.projects['status-indicator'];
    const input = await fs.readFile(path.join(root,original),'utf8');
    await fs.writeFile(rewired,applyConnectionChange(input,suite.cases.find(c=>c.id==='status-rewired').change));
    const items = [
      ['装配取舍示例','装配取舍示例','examples/assembly-options.netlist.json','--svg','examples/assembly-options.svg'],
      ['状态指示灯','状态指示灯',original,'--with-reports'],
      ['指示灯改接','指示灯单引脚改接',rewired,'--with-reports'],
      ['按钮复位','按钮复位与充电时间',suite.projects['button-rc-reset'],'--svg','examples/button-rc-reset.svg','--with-reports'],
    ];
    for (const [name,title,netlist,...options] of items) {
      const {stdout} = await run(process.execPath,['scripts/export-project.cjs','--netlist',netlist,...options,
        '--title',title,'--catalog','examples/catalog-snapshot.json','--out',path.join(out,'见微-'+name+'.html')],{cwd:root,windowsHide:true});
      process.stdout.write(stdout);
    }
  } finally {
    await fs.rm(rewired,{force:true}); await fs.rmdir(dir);
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
