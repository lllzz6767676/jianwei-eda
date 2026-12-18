'use strict';
// Small, editable, single-channel teaching circuits. Explicit pin names keep
// package selection out of the examples. Pin numbers are local to the symbol.
function read(parts, nets){
  const components=Object.entries(parts).map(([ref,body])=>({id:ref.toLowerCase(),ref,
    ...(/^[RC]\d/.test(ref)?{model:ref[0],value:body}:{model:body})}));
  return {components,nets:Object.entries(nets).map(([name,items])=>({id:name,name,endpoints:items.split(' ').map(word=>{
    const [componentId,pin,pinName]=word.split('.');
    return {componentId,pin,...(pinName?{pinName}:{})};
  })}))};
}
function amp(inverting=false){
  return read({J1:'HEADER',U1:'OPAMP',R1:'10k',R2:'20k',C1:'1nF',R3:'1k',C2:'100nF',U2:'MCU'},{
    '+5V':'j1.1.VCC u1.5.V+ u2.1.VDD',
    GND:'j1.2.GND u1.4.V- u2.2.GND c2.2'+(inverting?'':' r1.2'),
    ...(inverting?{VREF:'j1.4.REF u1.3.IN+',SENSE:'j1.3.OUT r1.2'}:{SENSE:'j1.3.OUT u1.3.IN+'}),
    FB_A:'u1.2.IN- r1.1 r2.1 c1.1',AMP_OUT:'u1.1.OUT r2.2 c1.2 r3.1',SAMPLE:'r3.2 c2.1 u2.3.ADC1'
  });
}
function mos(p=false){
  return read({J1:'HEADER',U1:'MCU',Q1:p?'P-MOSFET':'N-MOSFET',R4:'100',R5:'10k',R6:'1k'},{
    '+5V':'j1.1 u1.1.VDD '+(p?'q1.2.S r5.2':'r6.1'),
    GND:'j1.2 u1.2.GND '+(p?'r6.1':'q1.2.S r5.2'),
    CTRL:'u1.3.GPIO7 r4.1',GATE:'r4.2 q1.1.G r5.1',LOAD:'q1.3.D r6.2'
  });
}
function level(){
  return read({U1:'MCU',U2:'I2C SENSOR',Q1:'BSS138',Q2:'BSS138',R1:'4.7k',R2:'10k',R3:'4.7k',R4:'10k'},{
    '+3V3':'u1.1.VDD r1.1 r3.1 q1.1.G q2.1.G','+5V':'u2.1.VDD r2.1 r4.1',GND:'u1.2.GND u2.2.GND',
    SCL_L:'u1.3.SCL r1.2 q1.2.S',SCL_H:'u2.3.SCL r2.2 q1.3.D',
    SDA_L:'u1.4.SDA r3.2 q2.2.S',SDA_H:'u2.4.SDA r4.2 q2.3.D'
  });
}
module.exports={amp,mos,level,read};
