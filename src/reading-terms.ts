// Short explanations belong to the beginner view. Keep the source answer intact.
const terms:[RegExp,string,string][]=[
  [/电位器|滑动端|旋钮/,'电位器','转动旋钮会改变中间接点的位置。两端接电源和地时，中间脚的电压也会变。'],
  [/模数转换|\bADC\b/i,'模数转换','把某一刻的电压变成一个数，让主控可以读取和比较。'],
  [/数模转换|\bDAC\b/i,'数模转换','把一个个数字变成相应的电压。例如播放音乐时，输出电压会随声音起伏。'],
  [/跳线|焊桥/,'跳线','可以接通或断开一条支路。有的板出厂时已用细铜线连好，要看实物有没有被割断。'],
  [/低通/,'低通滤波','让缓慢变化的信号比较容易通过，减弱变化很快的部分。'],
  [/磁珠/,'磁珠','串在线路里，能减弱一部分变化很快的干扰。'],
  [/电机驱动|H\s*桥/,'电机驱动','用小信号控制开关，让电源按指令给电机送电。'],
  [/栅极|栅源/,'栅极','场效应管的控制脚。它和源极之间的电压差会影响开关能否接通。'],
  [/源极|漏极/,'源极和漏极','场效应管上让电流通过的两个脚，图中常标为 S 和 D。'],
  [/体二极管/,'体二极管','开关管内部自带的二极管。有时开关还没打开，电流就能先朝一个方向流。'],
  [/等压点|分压/,'分压','两个电阻首尾相连时，总电压会分到它们两端。阻值相同且中间不另取电流时，各分一半。'],
  [/负反馈|反馈电阻/,'负反馈','把输出的一部分送回输入。输出偏高时，电路会往低调。偏低时则往高调。'],
  [/跟随器|信号缓冲|缓冲器/,'信号缓冲','让后一级提供带动负载所需的电流，减轻前一级的负担。'],
  [/比较器/,'比较器','比较两个输入脚的电压。正输入电压较高时，输出通常是高电压。负输入电压较高时则相反。'],
  [/正输入|负输入|反相端|同相端/,'正输入和负输入','图上标着 + 和 − 的两个信号脚。正输入升高会让输出往上变，负输入升高会让输出往下变。'],
  [/限流/,'限流','让电流保持在合适的范围内。例如给小灯串接电阻，可以减小流过灯的电流。'],
  [/标称值|标称电压/,'标称值','图纸或器件上写的数值。实际用表量出来的结果可能有一点差别。'],
  [/运放|运算放大器/,'运放','比较两个输入脚的电压。怎样把输出接回输入，会影响它是放大信号还是跟随信号。'],
  [/增益|放大倍数/,'增益','这里看电压变化放大了几倍。例如输入多 0.1 伏、输出多 0.3 伏，电压增益就是 3。'],
  [/线性区/,'线性区','输入变化多少，输出就按固定倍数变化。超出这个范围，原来的倍数就不一定成立。'],
  [/上拉|下拉/,'上拉和下拉','用电阻把信号线接向电源或地。其他器件松开这根线时，它就有了默认的高电压或低电压。'],
  [/高电平|低电平|拉低|电平转换/,'电平','用较高和较低的电压表示两种状态。不同芯片对高低的判断标准可能不同。'],
  [/开漏/,'开漏','这种输出能主动把一根线拉到低电压，松开后要靠上拉电阻让电压升高。'],
  [/\bI[²2]C\b|SCL|SDA/i,'I²C','常用两根线传消息。SCL 给出读写节奏，SDA 传数据。'],
  [/串口|UART|\bTXD?\b|\bRXD?\b/i,'串口','设备一位一位传数据。发送脚通常叫 TX，接收脚叫 RX。查图时从一端的 TX 追到另一端的 RX。'],
  [/SCK|SPI/i,'时钟线','SCK 上的电压有节奏地变化，告诉两边的芯片什么时候读写数据。'],
  [/并联/,'并联','两只电阻的两端分别接在相同的两根线上。电流可以分两路走，所以合起来的电阻更小。'],
  [/排阻|封装/,'封装','电路图上分开画的几部分，实际可能装在同一颗器件里。排阻就是把几只电阻放在一起。'],
  [/负载/,'负载','从这段电路取电或接收它输出信号的部分。接上负载后，电压和电流都可能改变。'],
  [/阻抗/,'阻抗','它表示电路对电流的阻碍有多大。电压变化得快慢不同，这个数值也可能不同。'],
  [/去耦|滤波|旁路电容/,'电容','电容能暂时存放电荷。电压变化时它会充电或放电，可以减小一些突然的电压波动。'],
  [/VIN|VCC|GND|[+]3V3/i,'常见标记','VIN 常表示输入电压，VCC 常标在电源线上，GND 是电路的零伏参考点。+3V3 表示标称 3.3 伏。'],
  [/位号|引脚|焊盘/,'图上的编号','例如 U1 表示一颗器件，U1.2 通常表示它的第 2 脚。焊盘是板上用来焊接引脚的金属区域。']
];

export function termsFor(text:string) {
  return terms.filter(([pattern])=>pattern.test(text)).slice(0,4).map(([,term,definition])=>({term,definition}));
}

export function explainTerms(parent:HTMLElement,text:string){
  const old=parent.querySelector<HTMLDetailsElement>('.reading-terms');
  const found=termsFor(text);
  if(!found.length){old?.remove();return;}
  const fields=found.map(e=>e.term).join('、');
  if(old?.dataset.terms===fields)return;
  const box=document.createElement('details');
  box.className='reading-terms';box.dataset.terms=fields;
  const key=document.createElement('summary');
  key.textContent='名词解释 · '+fields;
  key.style.cursor='pointer';
  box.style.cssText='margin:6px 0;font-size:0.94em;line-height:1.65;overflow-wrap:anywhere';
  box.append(key);
  for(const e of found){
    const row=document.createElement('div'),name=document.createElement('strong');
    name.textContent=e.term;
    row.style.marginTop='6px';
    row.append(name,'　'+e.definition);
    box.append(row);
  }
  if(old)old.replaceWith(box);
  else parent.append(box);
}
