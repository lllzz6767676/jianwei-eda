// Package pinouts are device data. Neither the board's labels nor its use of a channel
// are known here. Pin numbering comes from section 5 of the indicated TI datasheets.
export interface BridgeSheet {
 name:string; package:RegExp; document:string; url:string;
 roles:Record<string,string>; mode:string;
}
export const bridgeSheets:BridgeSheet[]=[
 {name:'DRV8835',package:/^(?:WSON[-_ ]?12|DSS(?:0012)?)(?:$|[-_ ])/i,
  document:'TI SLVSB18H · 第 4 页',url:'https://www.ti.com/lit/ds/symlink/drv8835.pdf#page=4',
  roles:{1:'VM',2:'AOUT1',3:'AOUT2',4:'BOUT1',5:'BOUT2',6:'GND',7:'BIN2',8:'BIN1',9:'AIN2',10:'AIN1',11:'MODE',12:'VCC'},
  mode:'MODE 低时两输入分别控制两端，高时该通道的第一路输入选方向、第二路控制使能。核对控制波形和两端压差。'},
 {name:'DRV8833',package:/^(?:H?TSSOP[-_ ]?16|PWP|PW)(?:$|[-_ ])/i,
  document:'TI SLVSAR1E · 第 3–4 页',url:'https://www.ti.com/lit/ds/symlink/drv8833.pdf#page=3',
  roles:{1:'AISEN',2:'AOUT2',3:'BOUT2',4:'BISEN',5:'BOUT1',6:'NFAULT',7:'BIN1',8:'BIN2',9:'VCP',10:'VM',11:'GND',12:'VINT',13:'AIN2',14:'AIN1',15:'NSLEEP',16:'AOUT1'},
  mode:'核对 nSLEEP 和两个输入，低电平休眠。还需复核采样脚、限流与负载。'},
 {name:'DRV8833',package:/^(?:WQFN[-_ ]?16|RTY)(?:$|[-_ ])/i,
  document:'TI SLVSAR1E · 第 3–4 页',url:'https://www.ti.com/lit/ds/symlink/drv8833.pdf#page=3',
  roles:{1:'NSLEEP',2:'AOUT1',3:'AISEN',4:'AOUT2',5:'BOUT2',6:'BISEN',7:'BOUT1',8:'NFAULT',9:'BIN1',10:'BIN2',11:'VCP',12:'VM',13:'GND',14:'VINT',15:'AIN2',16:'AIN1'},
  mode:'核对 nSLEEP 和两个输入，低电平休眠。还需复核采样脚、限流与负载。'}
];
