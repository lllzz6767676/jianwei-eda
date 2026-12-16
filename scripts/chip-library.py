"""Build a small, exact-match device index. No library text or pinouts are evaluated at runtime."""
from pathlib import Path
from collections import defaultdict,Counter
from hashlib import sha256
import tarfile,urllib.request,sys,re,json

root=Path(__file__).resolve().parents[1]
file=root/'build/host/qa-270/kicad-symbols_9.0.8.orig.tar.xz'
digest='9bfab4404c9528f077a63de010816e6776f58916acf19f2fb16edc737cff60ad'
if not file.exists() and '--download' in sys.argv:
    file.parent.mkdir(parents=True,exist_ok=True)
    with urllib.request.urlopen('https://deb.debian.org/debian/pool/main/k/kicad-symbols/'+file.name,timeout=90) as res:
        b=res.read(3077417)
    assert sha256(b).hexdigest()==digest
    file.write_bytes(b)
assert sha256(file.read_bytes()).hexdigest()==digest
titles={
    'Amplifier_Operational':'运算放大器','Amplifier_Instrumentation':'仪表放大器','Amplifier_Current':'电流与功率测量',
    'Analog_ADC':'模数转换','Analog_DAC':'数模转换','Comparator':'电平比较器','Analog_Switch':'多路复用与通道切换',
    'Display_Character':'屏幕显示','Display_Graphic':'屏幕显示','Driver_Display':'显示驱动','Driver_Haptic':'触觉振动驱动',
    'Driver_LED':'LED 亮度驱动','Driver_Motor':'电机驱动','Driver_Relay':'继电器驱动','Driver_FET':'栅极驱动',
    'Interface_Ethernet':'以太网通信','Isolator':'电气隔离','Isolator_Analog':'电气隔离',
    'Memory_EEPROM':'非易失存储器','Memory_Flash':'闪存','Memory_RAM':'数据存储',
    'Power_Supervisor':'电压监测','RF_Bluetooth':'低功耗蓝牙通信','RF_GPS':'卫星定位','RF_NFC':'近场通信与读卡',
    'RF_RFID':'近场通信与读卡','RF_GSM':'蜂窝移动通信','RF_WiFi':'无线射频通信',
    'Sensor_Distance':'距离测量','Sensor_Humidity':'温湿度检测','Sensor_Magnetic':'磁场检测','Sensor_Gas':'气体检测',
    'Sensor_Temperature':'温度测量','Sensor_Current':'电流与功率测量','Sensor_Pressure':'气压检测',
    'Sensor_Proximity':'接近与手势检测','Timer_RTC':'实时时钟','Timer':'定时器'
}
by_keyword=[
    ('热电偶测温',r'thermocouple'),('热电阻测温',r'resistance.to.digital|\bRTD\b.{0,12}converter'),
    ('电阻触摸屏控制器',r'resistive touch'),('电容触摸检测',r'capacitive touch'),('电池充电管理',r'battery charger|lipo charger'),
    ('电量检测',r'fuel gauge|battery gauge'),('电源管理',r'power management IC'),('能量采集电源',r'energy harvest'),
    ('电气隔离',r'isolator|optocoupler'),('电平转换',r'level (?:shifter|translator)'),
    ('一线总线桥接',r'1.wire (?:master|bridge)'),('端口扩展器',r'I/?O expander|port expander'),
    ('低功耗蓝牙通信',r'Bluetooth Low Energy'),('USB 转串口桥接',r'USB.{0,15}(?:serial|uart)'),
    ('RS-232 收发器',r'RS.?232'),('差分总线通信',r'RS.?485'),('CAN 总线通信',r'CAN (?:transceiver|controller)'),
    ('USB 供电与协商',r'USB.{0,9}power delivery'),('USB 接口桥接',r'USB (?:controller|hub|bridge|interface)'),
    ('加速度与运动检测',r'acceleromet|inertial mea|6.axis motion'),('角速度检测',r'gyroscope'),
    ('光照检测',r'ambient light sensor|light.to.digital'),('颜色与光谱检测',r'color sensor|colour sensor'),
    ('音频功放',r'(?:speaker|audio power) amplifier'),('音频编解码',r'audio codec'),
    ('麦克风与拾音',r'microphone'),('电流与功率测量',r'current sense'),
    ('时钟发生器',r'clock generator'),('移位寄存器',r'shift register')
]
extra={'Interface','Interface_CAN_LIN','Interface_UART','Interface_USB','Interface_Expansion','Analog','Power_Management','Sensor_Touch',
       'RF_Module','Sensor_Audio','Sensor_Motion','Sensor_Optical','Sensor','Audio','Amplifier_Audio','Interface_HID','Interface_LineDriver'}
hosts=['https://www.ti.com/lit/ds/symlink/','https://www.analog.com/media/en/technical-documentation/data-sheets/',
       'https://www.st.com/resource/en/datasheet/','https://ww1.microchip.com/downloads/en/DeviceDoc/']
groups=defaultdict(set)
links=defaultdict(set)
with tarfile.open(file,mode='r|xz') as ar:
    for item in ar:
        if not item.isfile() or not item.name.endswith('.kicad_sym'):continue
        name=Path(item.name).stem
        if name not in extra and name not in titles:continue
        text=ar.extractfile(item).read().decode()
        for sym in text.split('\n\t(symbol "')[1:]:
            model=sym.partition('"')[0]
            if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9-]{3,23}',model) or not re.search(r'\d',model) or not re.search(r'[a-zA-Z]',model) or 'x' in model:continue
            prop=dict(re.findall(r'^\t\t\(property "(Description|Datasheet)" "([^"\n]+)"',sym,flags=re.M))
            title=titles.get(name)
            if name in extra or name in ('Sensor_Temperature','Sensor_Pressure'):
                for label,rx in by_keyword:
                    if re.search(rx,prop.get('Description',''),re.I):
                        title=label
                        break
            if not title:continue
            if title=='端口扩展器':title='输入输出扩展'
            if name=='Sensor_Pressure' and not re.search(r'barometr|atmospher|air pressure',prop.get('Description',''),re.I):title='压力检测'
            key=model.upper()
            groups[key].add(title)
            url=prop.get('Datasheet','')
            for i,base in enumerate(hosts):
                if url.startswith(base) and re.fullmatch(r'[a-zA-Z0-9_.,+-]{2,66}\.pdf',url[len(base):]):
                    links[key].add(str(i)+url[len(base):-4])
rows=defaultdict(list)
for key,choices in sorted(groups.items()):
    if len(choices)!=1:continue
    label=next(iter(choices))
    link=next(iter(links[key])) if len(links[key])==1 else ''
    rows[label].append(key+(':'+link if link else ''))
compact={name:' '.join(rows[name]) for name in sorted(rows)}
content='// Generated with scripts/chip-library.py. KiCad libraries 9.0.8, CC BY-SA 4.0. See THIRD-PARTY-NOTICES.txt.\n'
content+='export const library:Record<string,string>='+json.dumps(compact,ensure_ascii=False,indent=2)+';\n'
content+='export const hosts='+json.dumps(hosts)+';\n'
dest=root/'src/chip-index.ts'
if '--save' in sys.argv:dest.write_bytes(content.encode('utf-8'))
else:assert dest.read_text(encoding='utf-8')==content
print('categories',len(rows),'models',sum(map(len,rows.values())),'official pdf links',sum(':' in v for values in rows.values() for v in values),'bytes',len(content.encode()))
