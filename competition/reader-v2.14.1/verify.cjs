'use strict';
const a = require('node:assert/strict'), path = require('node:path'), cp = require('node:child_process');
const q = require('./questions.json');
const assembly = require('../assembly-v2.14.1/questions.json');
a.deepEqual(q.models,assembly.models);
a.equal(q.package,assembly.package);
a.equal(q.version,assembly.version);
const nets = new Map();
for(const line of q.prompt.split('\n').filter(t=>/^\S+ = /.test(t))){
  const [name,list]=line.split(' = ');
  for(const pin of list.split(', ')){
    a(!nets.has(pin));
    nets.set(pin,name);
  }
}
a.deepEqual([...nets.keys()].sort(),q.available);
const net = (...pins)=>pins.map(p=>nets.get(p));
const expected = [
 ['VIN','+5V','+5V','+3V3'],['CMP','+3V3'],['GATE_CMD','GATE_CMD'],
 ['L13','L13'],['IO1','IO1','M8TXD','M8TXD'],['+5V','N$3','+5V','N$3']
];
a.deepEqual(q.questions.map(x=>net(...x.pins)),expected);
a.deepEqual(net('RN1.8','RN1.1','RN1.2','RN1.7'),['VIN','CMP','CMP','GND']);
a.deepEqual(net('U5.5','RN2.8','RN2.1','L.A','ON.A'),['SCK','L13','N$1','N$1','N$3']);
a.equal(q.questions[1].value,3.3*(1+10000/10000));
a.equal(q.questions[5].value,1/(1/1000+1/1000));
const receipts=q.models.map(m=>require('./runs/'+m.vendor.replaceAll(' ','-')+'.json'));
a(receipts.every(r=>r.version===q.version&&r.model===r.reported&&r.status===200));
const run=file=>cp.execFileSync(process.execPath,[path.join(__dirname,file)],{stdio:'inherit'});
run('models.cjs');
console.log('Reading',receipts.flatMap(r=>r.results).filter(r=>r.pass).length+'/36',
    'by question',q.questions.map((_,i)=>receipts.filter(r=>r.results[i].pass).length));
run('../assembly-v2.14.1/verify.cjs');
