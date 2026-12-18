import type { CircuitIndex, Component, Net, Endpoint } from './circuit';
import {library,hosts} from './chip-index';
import {additionalRole,partToken} from './chip-roles';

// Family names describe a part's capability. No table entry supplies a missing
// pin, a voltage, an enabled operating mode or permission to remove anything.
type Entry = [string, string, RegExp, RegExp?];
const families: Entry[] = [
  ['总线上升沿加速','在线路由低变高时提供额外上拉，帮助总线更快恢复高电平',/LTC(?:1694|4311)/,/rise.time accelerator|active (?:i2c|smbus) terminator/i],
  ['模数与数模转换','采集模拟输入，并可把数字设定值转换为模拟输出',/PCF8591|AD559[23]|MAX1130[01]/,/(?:A\/D|ADC) and (?:D\/A|DAC) converter/i],
  ['气象波段接收','接收气象广播信号，解读预警还需核对信号和软件设置',/SI4707/,/weather band(?: and SAME data)? receiver/i],
  ['电源反向电流控制','控制供电路径以限制反向电流，反接保护效果需结合外围电路核实',/LM74610|LM74700|LTC435[79]/,/ideal diode controller/i],
  ['负载开关控制','通过使能信号控制负载是否接入供电',/TPS229\d+|AP228\d+|MIC94\d+/,/load switch/i],
  ['视频字符叠加','在视频画面上叠加字符或图案',/MAX7456|AT7456/,/on.screen display|video overlay/i],
  ['逻辑缓冲器','将输入的逻辑状态送给后级，增强信号驱动能力',/(?:SN|MC)?74(?:AHC|HC|HCT|LVC|LV|AHCT|AUP|VHC)(?:[1234]G)(?:34|17)|NC7WZ(?:17|34)/,/non.inverting buffer|dual buffer gate/i],
  ['三态逻辑缓冲器','使能时传递逻辑信号，关闭输出时可释放共用的数据线',/(?:SN|NC|MC)?74(?:AHC|HC|HCT|LVC|AHCT|AUP|LVT|VHC)(?:[124]G)?(?:125|126)/,/tri.state (?:logic )?buffer|3.state buffer/i],
  ['Wi-Fi 与蓝牙无线通信','让主机通过无线网络或蓝牙交换数据，具体模式看固件',/NINA[-_]?W(?:10|15)[012X]/,/Wi.?Fi.{0,8}(?:BLE|Bluetooth) (?:radio|module)|dual.mode.{0,12}Wi.?Fi/i],
  ['键盘矩阵扫描','逐行逐列读取按键，把按下的位置报告给主控',/TCA8418|ADP558[5-9]|MAX7360|MAX734[789]/,/keypad (?:scan|controller)|keyboard scanner|矩阵键盘/i],
  ['光学颗粒物检测','用发光和反射光采样检测颗粒造成的散射，具体用途还要核对光路和程序',/MAX30105/,/optical.{0,16}(?:smoke|particle) sensor/i],
  ['电量累计与库仑计数','把流过采样电阻的电流随时间累积，通过脉冲和方向脚报告电荷变化',/LTC4150/,/coulomb counter/i],
  ['串口转 USB 键盘','把串口收到的数据转为 USB 键盘输入报告',/CH9328/,/serial.{0,12}USB keyboard/i],
  ['安全认证芯片','保存密钥并执行身份校验等操作',/OPTIGA[_ -]?TRUST[_ -]?X/,/OPTIGA[ _-]TRUST[ _-]X/i],
  ['正负电源转换','从一路输入产生正、负两路输出，分别检查反馈和开关回路',/TPS6513[01X]/,/positive and negative output.{0,12}converter/i],
  ['颗粒物检测','检测空气中悬浮颗粒的含量',/PMS[57]003|SPS30|HM3301|SDS011/,/particulate matter|dust sensor/i],
  ['数字电位器','按控制信号调整电阻分压或阻值',/MCP4[01]\d{3}|MCP4[12]HV\d+|AD5(?:20|16|24)\d|DS18(?:0[34]|41|43|45|46)|MAX54(?:0[012]|[3678]\d)|MCP4[56]\d{2}|X9C\d+/,/digital potentiometer/i],
  ['降压稳压电源','把较高的输入电压转换为较低且稳定的电源电压',/MPM36\d+|MP(?:15[89]\d|2307)|TPS62\d+|LM(?:257[56]|2596)|AP632\d+/,/step.down (?:regulator|converter)|buck (?:regulator|converter)|降压稳压/i],
  ['电子开关与负载驱动','用低功率控制信号控制负载支路的通断',/ULN(?:200[34]|280[34])|TBD620[68]\d|TPL7407/,/darlington (?:array|driver)/i],
  ['音频接口转换','转换数字音频接口的传输格式',/DIR9001|WM880[45]|CS8416/,/digital audio interface|S\/PDIF receiver/i],
  ['USB 供电检测','检测充电接口呈现的供电条件',/TPS251[13]|MAX1463[67]/,/charging port (?:controller|detector)/i],
  ['电阻触摸屏控制器','读取触摸屏两轴的电压，计算按下位置',/AR1100|TSC20\d+|XPT2046|ADS784[36]|STMPE(?:610|811)|TSC200[347]/,/resistive touch|电阻式触摸屏/i],
  ['电容触摸屏控制器','读取屏幕感应层的触点位置',/FT(?:5[236]\d+|6[23]\d+)|F[TW]6X36|GT9\d+|CST8\d+/,/capacitive touch ?screen/i],
  ['能量采集电源','收集外部换能器产生的能量并转换为可用电源',/LTC(?:310[58]|3588)|BQ255\d+|AEM109\d+/,/energy harvest/i],
  ['RS-232 收发器','在逻辑电平和 RS-232 串口信号之间转换',/(?:MAX|TRS|SP|ADM)(?:2[03]2|32[234]\d|323[25])/,/RS[ -]?232 (?:transceiver|driver|receiver)/i],
  ['一线总线桥接','让主控通过一组接口访问 1-Wire 单总线器件',/DS(?:248[0-5X]|2490)/,/1.wire (?:master|bridge|adapter)/i],
  ['电气隔离','在电气隔离的两侧传递信号，帮助分离两边的参考电位',/ADUM\d+|ISOUSB\d+|VO6\d+|ACPL[-_]?[A-Z]?\d+|ISO(?:7[278]\d+|15\d+)|ILD2\d+|PC817|TLP2\d+|6N13[67]|SI86\d+/,/opto.?coupler|digital isolator|光电耦合|光耦/i],
  ['反相逻辑门','把输入信号的高低状态反过来送到输出',/(?:SN)?74(?:AHC|HC|LVC|HCT|AHCT|AC)(?:[123]G)?(?:14|04)|CD40(?:69|106)/,/schmitt.trigger inverter|hex inverter/i],
  ['栅极驱动','提供开关管栅极充放电所需的驱动信号',/IR21\d+|TC44\d+|UCC27\d+/,/gate driver|mosfet driver/i],
  ['电平比较器','比较输入信号与参考电平，输出比较结果',/LM(?:393|339|311)|MCP65\d+|TLV(?:320[12]|37[01][124])(?![A-Z]*\d)/,/voltage comparator/i],
  ['仪表放大器','放大两输入之间微小的电压差',/AD62[023]|INA(?:12[68]|33[13])/,/instrumentation amplifier/i],
  ['树莓派扩展板接口','将主板的电源、GPIO 和通信信号引到扩展板',/RASPBERRY[_ -]?PI|RPI_GPIO|PI_HAT/,/raspberry pi (?:header|connector|hat)/i],
  ['以太网通信','让主机通过有线网络收发数据',/W5[15]\d+|ENC28J60|LAN8\d+|RTL82\d+/,/ethernet (?:controller|transceiver|phy)/i],
  ['USB 供电与协商','检测或协商 USB 端口的供电条件',/FUSB30\d|STUSB45\d+|HUSB238|CH224|TPS257\d+|TUSB320/,/USB.{0,8}power delivery|type.?c controller/i],
  ['电压监测','检查供电状态，为其他电路提供状态或复位信息',/MCP1[02][01]|TPS38\d+|STM8[01]\d+|MAX8[01]\d/,/voltage supervisor|reset supervisor/i],
  ['显示驱动','按收到的图像或段码数据驱动屏幕',/HT162[12]|RA887[56]|EVE_BT|FT8[01]\d/,/(?:LCD|OLED|display) driver/i],
  ['压力检测','把压力变化转换为测量信号',/MPRLS|MS58\d+|ABP2/,/pressure transducer/i],
  ['图像采集','采集图像并传送像素数据',/OV(?:26|56|76)\d+|IMX2\d+|MT9V/,/image sensor|camera module/i],
  ['磁编码器','读出磁体的角度或转动位置',/AS(?:504|560)\d|MT6701/,/magnetic encoder/i],
  ['数据存储','为控制器提供读写数据的存储空间',/IS62\d+|23LC\d+|APS6404/,/\bSRAM\b|\bDRAM\b/i],
  ['定时器','按设定条件产生延时或定时脉冲',/(?:NE|TLC|LMC|LM)55[56]|TPL5\d+/,/programmable timer/i],
  ['继电器驱动','控制继电器的线圈通断',/MAX48(?:20|21)/,/relay driver/i],
  ['电容触摸检测','检测电极附近的电容变化，让程序知道哪里被触碰',/CAP1(?:1\d\d|2\d\d)|MPR121|AT42QT|TTP22[39]|CY8CMBR|CAPTOUCH/,/cap(?:acitive)?\s+touch|电容触摸/i],
  ['热电偶测温','把热电偶两端很小的电压差变成可读取的温度信号',/MCP960[014]|AD849[4-7X]|MAX(?:3185[56]|6675)/,/thermocouple/i],
  ['热电阻测温','根据探头的电阻变化测量温度',/MAX31865/,/\bRTD\b.{0,15}(?:converter|sensor)/i],
  ['红外温度测量','感应物体发出的红外辐射来测温',/AMG88\d\d|MLX906(?:14|32|4[01])|TMP00[67]/,/infrared thermometer|IR grid sensor/i],
  ['温湿度检测','把温度和空气湿度转成可读数据',/SHT[1-4]\d|AHT[12]\d|HDC10\d\d|SI70(?:21|13)|DHT(?:11|22)|HTU21/,/humidity sensor|湿度传感/i],
  ['温度测量','将温度变化转换为可读取的信号',/MCP980[0-8]|TMP(?:10[012]|11[67]|36|75)|ADT74\d\d|DS18B20|LM(?:35|75)|PCT2075|MCP970[01]/,/temperature sensor|thermometer|温度传感/i],
  ['气压检测','测量周围气压的变化',/B(?:MP|ME)(?:18|28|38|39|68)\d|MPL(?:115|3115)|MS56\d\d|LPS2\d|DPS310/,/barometr|pressure sensor|气压传感/i],
  ['气体检测','把空气中相关气体的变化变成读数',/SGP(?:30|4[01])|CCS811|ZMOD\d+|SCD(?:30|4[013])|ENS160|MICS[0-9]/,/gas sensor|air quality sensor|CO2 sensor/i],
  ['光照检测','测量落到感光面上的光强',/APDS930[016]|TSL(?:25|26|23|45)\d+|VEML(?:7700|6030)|BH1750|OPT3001|LTR(?:303|329)|ISL29\d+|ALS_PT/,/light.to.digital|ambient light|light sensor|lux sensor/i],
  ['紫外线检测','感应紫外光并送出测量信号',/ML8511|VEML607[05]|SI1145|GUVA|LTR390/,/UV sensor|ultraviolet sensor/i],
  ['颜色与光谱检测','分开测量不同波段的光',/TCS(?:34|32)\d+|AS7(?:26|34)(?:\d+|X)|VEML6040/,/colou?r sensor|spectral sensor/i],
  ['接近与手势检测','感应附近物体或手势的变化',/APDS99\d+|VCNL\d+/,/proximity sensor|gesture sensor/i],
  ['距离测量','把到目标的距离转换为可读取的测量结果',/VL(?:53|61)\w+|GP2Y0[AE]\w+|TFMINI|LIDAR[-_]?LITE|HC[-_]?SR04|TMF8\d+/,/time.of.flight|distance sensor|rangefinder/i],
  ['心率与生物信号检测','采集人体产生的微弱变化供后续分析',/MAX3010[012]|MAX861[45]\d|MAX3000[13]|AD823[23]|ADS129[238]/,/pulse oximeter|heart rate sensor/i],
  ['加速度与运动检测','测量运动引起的加速度变化',/LIS331|LSM330|ADXL\d+|LIS(?:2|3D)[A-Z0-9]+|MMA(?:8|7)\d+|MPU[69]\d+|ICM[24]\d+|LSM303[A-Z]*|LSM[69][A-Z0-9]+|BNO0\d+|BMI[012]\d+|FXOS\d+|KX[01]\d+|BMA\d+|MC3\d+|MSA\d+|ACCEL/,/accelerometer|inertial measurement|motion co.processor|加速度/i],
  ['角速度检测','感应旋转并送出角速度数据',/L3GD20|ITG[-_]?32\d+|FXAS\d+|GYRO/,/\bgyro\b|gyroscope|陀螺仪/i],
  ['磁场检测','检测磁场变化，给后级提供磁场数据',/HMC5\d+|MMC5\d+|MAG3110|LIS3MDL|LIS2MDL|TLV493D|MLX903\d+|QMC5883|RM3100/,/magnetometer|hall.effect sensor|磁力计/i],
  ['电流与功率测量','采集电流相关信号，供程序监测负载',/INA(?:18[01]|2[01236]\d|3221|7\d\d)|ACS7\d+|PAC19\d+|MAX408\d/,/current (?:and power )?(?:sensor|monitor)|current sense amplifier/i],
  ['电量检测','估算电池还剩多少电量',/LC70920\d|MAX170[4-5]\d|BQ27\d+|MAX172\d+/,/fuel gauge|battery gauge|电量计/i],
  ['电池充电管理','管理外部电源给电池充电的过程',/MCP738\d+|BQ2[45]\d+|LTC40\d+|TP405[67]|STBC\d+|CN30\d+/,/(?:battery|lipo|li.ion|solar) (?:battery )?charger|充电管理/i],
  ['升压电源转换','把输入电压升高，供后级取电',/FAN533[12]|AP3602|RT9361|TPS61(?:0|2)\d+|MCP164\d|TPS613\d+|MT3608|PAM2401|MAX756/,/boost converter|step.up regulator/i],
  ['稳压与电源转换','将输入电源调节为后级所需的供电',/LD39\d+|LP(?:29|38|59)\d+|NCP(?:11|17)\d+|MIC(?:29|52|53)\d+|XC62\d+|ME6211|HT73\d+|MP2145|RT6150|TPS630\d+|AP(?:73|21)\d+|MCP(?:17|18)\d+|AMS1117|MIC5\d+|TPS(?:62|63|73|7A)\d+|LM(?:25|78|11)\d+|VREG|LD1117|RT90\d+|TLV7\d+/,/voltage regulator|linear regulator|buck converter|step.down|稳压器/i],
  ['电源管理','管理各路电源的供给与切换',/AXP\d+|IP5306|LTC441\d|TPS21\d+|TPS229\d+/,/power management|power mux|load switch/i],
  ['电机驱动','把控制信号转换成能带动电机的输出',/DRV(?:82|84|87|88|89|10)\d+|TB6612|L29[38]|A4988|TMC2\d+|MX1508|STSPIN/,/motor driver|motor controller|电机驱动/i],
  ['触觉振动驱动','按控制指令驱动振动器，提供触觉反馈',/DRV26\d+|DA7280/,/haptic driver/i],
  ['LED 亮度驱动','控制灯的点亮和亮度',/TLC(?:59|58)\d+|IS31FL\d+|LP5\d+|PCA963\d|HT16K33|MAX7219|WS28\d+|SK68\d+|LPD8806|WS2801|APA10[2-7]|SK9822|DOTSTAR|NEOPIXEL/,/LED (?:matrix )?(?:driver|controller)|恒流.*驱动/i],
  ['PWM 脉宽调制','产生占空比可调的脉冲，送给后级控制电路',/PCA9685|PCA995\d/,/PWM driver|pulse.width modulator/i],
  ['屏幕显示','把送来的文字或图像显示在屏幕上',/LCD|OLED|TFT|EPAPER|EINK|ILI9\d+|ST7[37]\d+|GC9[A-Z0-9]+|SSD1[36]\d+|SH11\d+|DISP_/,/display panel|display module|LCD display|OLED display/i],
  ['音频数模转换','将数字音频还原成模拟音频信号',/TLV320DAC\d+|PCM(?:17|27|5)\d+|UDA1334|CS43\d+|ES90\d+|WM8524/,/audio DAC|stereo DAC/i],
  ['音频功放','把声音信号放大，用于推动扬声器',/MAX98(?:3|4)\d+|PAM8\d+|TPA2\d+|TPA3\d+|LM386|TS2\d{3}|AUDIOAMP/,/audio (?:power )?amp|speaker amp|class.d amp/i],
  ['麦克风与拾音','为后级采集或放大麦克风信号',/MAX(?:4466|9814)|MAX98(?:12|13)|SPK0\d+|SPH0\d+|INMP\d+|ICS4\d+|MP34DT|SPW\d+|I2SMIC|PDM_MIC|MEMS_MIC|MIC[_-]?(?:I2S|PDM)|I2S[_-]?MIC|ICS434\d+/,/microphone|麦克风/i],
  ['音频编解码','在声音信号和数字音频之间转换',/VS10[1-9]\d|WM8\d+|SGTL5000|TLV320AIC\d+|ES83\d+/,/audio codec/i],
  ['音频播放','将存储的声音数据解码并送出音频',/VS1000|DFPLAYER|WT20\d+|WTV0\d+|ISD1\d+/,/sound board|audio playback|mp3 decoder/i],
  ['模数转换','把模拟量变成程序能读取的数字',/ADS[178]\d+|MCP3[02]\d+|MCP34\d+|HX711|NAU7802|ADS12\d+|ADS10\d+|ADS11\d+|ADS5\d+/,/analog.to.digital|模数转换|\bADC\b.*converter/i],
  ['数模转换','将数字设定值转换为模拟信号',/MCP4[78]\d+|DAC\d+|AD5[36]\d+/,/digital.to.analog|数模转换/i],
  ['运算放大器','根据两输入端的电压差改变输出，具体作用取决于反馈接法',/OPAMP|MCP6[02]\d+|TL0[678]\d|LM(?:358|324)|OPA\d+|AD86\d+|TLV90\d+/,/operational amplifier|op.amp|运算放大/i],
  ['实时时钟','记录日期和时间，供程序查询',/DS(?:1302|1307|323[12]|13[34]\d)|PCF85(?:0|2|3|6|8)\d+|RV30\d+|MCP794\d+|RTC_/,/real.time clock|\bRTC\b/i],
  ['时钟发生器','为其他器件产生周期性的时钟信号',/SI53\d+|LTC69\d+|DS10[87]\d/,/clock generator|oscillator module/i],
  ['USB 转串口桥接','让电脑通过 USB 和板上的串口交换数据',/FT23[012]|FT23[4X]|CH910[12]|PL2303|CP210[249X]|FT2232|FT42\d+|CP21\d+|CH3(?:4|1)\d|MCP2200|MCP2221/,/USB.{0,12}(?:UART|serial (?:converter|bridge))/i],
  ['USB 接口桥接','让 USB 主机和板上其他接口交换数据',/MCP2210|CY7C652\d+|FT2[456]\d|CH3(?:7|5)\d|MAX3421|USB25\d+/,/USB (?:interface|bridge|hub|controller)/i],
  ['CAN 总线通信','让板上控制电路通过 CAN 总线交换消息',/MCP25\d+|TCAN\d+|SN65HVD23\d|TJA10\d+/,/CAN (?:transceiver|controller)/i],
  ['差分总线通信','通过成对的信号线传输数据',/RS[-_]?4(?:22|85)|SP(?:3485|485)|SN75176|ADM(?:248|485)\d*|PCA9615|LTC485|MAX48[1357]|MAX34[89]\d|SN65HVD[137]\d(?!\d)|LTC28\d+/,/differential (?:I2C|bus)|RS.485/i],
  ['电平转换','在不同电压域之间传递逻辑信号',/TX[BS]\d+|TXU\d+|PCA9306|SN74LVC[1248]T\d+|74(?:HC4050|LVC[1248]T\d+)|LSF0\d+|LVL_SHIFTER|(?:CD|HEF)?4050/,/level (?:translator|shifter|converter)|电平转换/i],
  ['多路复用与通道切换','按选择信号把不同通道接到公共端',/TCA954\d|PCA954\d|TCA984\d|PCA984\d|PI4MSD\d+|CD(?:40[56]\d)|74HC(?:40[56]\d|138)|TMUX\d+|TS3A\d+/,/multiplexer|analog switch|多路复用/i],
  ['输入输出扩展','为主控增加可读写的外部引脚',/MCP23[0S]\d+|PCF857[45]|[PT]CA(?:95[35679]|64[012])\d+|PCAL64\d+|SX150\d|AW9523|MAX73\d+|GPIO_EXPAND/,/(?:I\/?O|GPIO|port) expander|端口扩展/i],
  ['总线缓冲','隔开或加强两段线路之间的信号传输',/(?:SN|MC)?74(?:AHC|HC|HCT|LV|LVC|AHCT|ACT|LCX|LVT|VHCT?)\d*(?:245|244|17|541|540|367)|LTC(?:430[01345789]|431[023456])|TCA43\d+|PCA95(?:0|1)\d/,/bus (?:buffer|transceiver)|bidirectional buffer/i],
  ['移位寄存器','按时钟逐位移入或移出数据，转换串行和并行信号',/74(?:AHC|HC|HCT|AHCT|LVC)(?:595|165|164)|TPIC6[A-Z]595/,/shift register/i],
  ['闪存','在断电后保留程序或数据',/SPIFLASH|QSPI_FLASH|W25[QN]\d+|GD25\d*Q|AT45DB|W25X\d+|MX25[LR]\d+|SST25\d*|AT25[DF]|S25FL|IS25LP/,/\b(?:SPI|NOR|NAND) flash/i],
  ['非易失存储器','断电后继续保存设置和数据',/EEPROM|FRAM|MB85R|AT24C|24(?:AA|LC|C)\d+|FM2[45]/,/EEPROM|\bFRAM\b/i],
  ['存储卡接口','让主控读写可插拔存储卡',/MICROSD|SDCARD|SD_SOCKET|MICRO[-_]SD|TF_CARD/,/micro.sd (?:socket|connector)/i],
  ['蜂窝移动通信','让设备通过蜂窝网络交换数据',/GSM|SIM[578]\d+|SARA[RU]?|BG9\d|EC2\d|FONA|SIMCOM[-_]?SIM\d+/,/GPRS|GSM module|cellular module|LTE (?:module|modem)|cellular modem/i],
  ['卫星定位','接收卫星信号并计算位置和时间',/GPS|GNSS|NEO[-_][6-9M]|SAM[-_]M8|PA1010|MTK33\d+|L76|ZED[-_]?F9|NEO[-_]?(?:M8|M9)|MAX[-_]?M[89]|SAM[-_]?M[89]|XA1110|PA1616/,/\b(?:GPS|GNSS) (?:receiver|module)/i],
  ['低功耗蓝牙通信','让附近设备通过蓝牙无线交换数据',/NRF8001|NRF5[234]\d+|BLE_|MDBT\d+|BLUEFRUIT[_-]?(?:LE|NRF)|RN487\d|CC254\d/,/bluetooth (?:low energy|le\b)|\bBLE module/i],
  ['蓝牙通信','通过蓝牙与其他设备交换数据，需核对具体协议和工作模式',/BLUETOOTH(?:_MODULE)?|BLUEFRUIT|RN(?:42|41)|HC[-_]?0[56]|BT_MODULE/,/bluetooth (?:module|classic|adapter)|classic bluetooth|蓝牙模块/i],
  ['施密特触发与非门','根据两路输入输出与非结果，输入的回差可以减小边沿抖动的影响',/(?:CD|HEF|MC1|HCF)?4093(?:B|D|$)/,/NAND.{0,10}schmitt|schmitt.{0,10}NAND/i],
  ['红外人体感应','通过多个红外通道感知人体热辐射的变化',/AK975[03]/,/human (?:presence|movement) sensor/i],
  ['无线主控微控制器','执行程序、读取外设并提供 Wi-Fi 通信能力',/ESP(?:8266|8285)/,/ESP8266(?:EX)?\s+(?:chip|SoC)/i],
  ['无线射频通信','在板上数据和无线信号之间进行转换',/CC(?:25[02]0|3000)|ATWINC\d+|ESP[-_]?(?:12[EF]?|WROOM[-_]?02)|RN(?:24|29)\d+|RFM\d+|SX12\d+|CC1101|NRF24|XBEE|AT86RF|WIFI|WLAN|CC3[12]\d\d|WINC15\d+|ESP[-_]0[17]/,/radio transceiver|RF transceiver|Wi.?Fi module/i],
  ['近场通信与读卡','利用近场耦合与标签或读卡设备交换数据',/PN5\d+|MFRC5\d+|ST25|NTAG\d+|NFC|RFID/,/near.field communication|RFID reader/i],
  ['调频收发','处理调频广播信号，收发方向需要按型号确认',/SI47\d+|RDA58\d+|TEA57\d+/,/FM (?:radio|transmitter|receiver)/i],
  ['数字视频接口','在不同设备间传递图像数据',/TFP4\d+|DVI|HDMI|ADV76\d+/,/video receiver/i],
  ['主控微控制器','执行程序，读取输入并控制外设',/AT(?:MEGA|TINY|XMEGA)\d+|ATSAM|SAM[DCEL]\d+|STM(?:8|32)|RP(?:2040|2350)|ESP[-_]?(?:WROOM|WROVER)[-_]?32|ESP32|CH5(?:4|5|6)\d|EFM(?:8|32)\w+|MSP432|ATSAMD|AT90USB\d+|AT32UC\d+|MK[1-7]\d+|M?IMX[_-]?RT\d+|MAX326(?:2[056]|60|90)|AT91SAM|AVR\d+|RA[246][A-Z]\d+|PIC(?:1[268]|24|32)\w+|MSP430|LPC\d+|CH32\w+|MEGA\d+|TINY\d+|PSOC\d*|RA4M\d/,/microcontroller|cortex.m\d|微控制器|单片机/i],
  ['扩展板接口','把主板的引脚接到扩展板',/ARDUINOR3|ARDUINO_(?:R3|UNO|MEGA|SHIELD)|FEATHERWING|SHIELD_|ARDUINO[-_](?:SHIELD|NANO|VIAS|HEADER|PINS|R3|PRO[_-]MINI)|RPI_PICO_HEADER|PICO[_-](?:HAT|SHIELD)|SHIELD[-_]HEADER/,/shield (?:header|connector)/i],
  ['接口转接与引脚引出','将器件引脚引到外部连接点',/ADAPTER|HEADER|CONN_|FPC_|FFC_|DIPSOCKET|BREAKOUT(?:$|[_-]?PADS)/,/breakout board|pin header|flat flex connector/i],
  ['安全认证与加密','为主机提供身份验证或加密计算',/ATECC\d+|ATSHA\d+|SE050/,/cryptoauthentication|secure element/i],
];

export const capabilities = families.map(([name])=>name).concat([
  '音频接口','温度补偿','开关控制','红外接收','逻辑门','模拟信号调理','接口保护','传感器接口','频率合成','电荷泵电源','音频混合','模拟开关','触摸按键','视频输出','气体流量检测','指纹识别','电压基准','信号整形','电阻应变采样','称重模数转换','时钟缓冲','总线主控','总线隔离','串口扩展'
]);

// Substrings in unrelated order numbers are not proof of a chip family.
const compiled=families.map(([title,job,name,description])=>({title,job,description,
  pattern:new RegExp('(?:^|[^A-Z0-9])(?:'+name.source+')(?![0-9])','i')}));
const manufacturers: [string, string, string][]=[
 ['TI','https://www.ti.com/product/','TLV320DAC3100 SN74LVC2G34 TCA8418 PCF8575C DRV2605L DRV2605 DRV8833 PCA9548A TCA9548A ADS1115 ADS1015 INA219 INA260 INA3221 TMP117 BQ25185 TPS61023 PCM5102A TLC59711 MAX3243 TPS63060 TPS62827 TSC2007 SN74LVC3G14 SN74HC595 PCA9306'],
 ['ADI','https://www.analog.com/en/products/','MAX7456 LTC4311 DS1841 MAX31865 AD8495 MAX98357A MAX98306 ADXL343 DS3231 DS1307 MAX31855 MAX17048 MAX30102 MAX4466 MAX6675 MAX9814 DS2484 ADUM4160 MAX31856'],
 ['Microchip','https://www.microchip.com/en-us/product/','CAP1188 CAP1203 MCP73831 AR1100 MCP9600'],
 ['ST','https://www.st.com/en/imaging-and-photonics-solutions/','VL53L0X']
];
const topics: Record<string,string>={
  '总线上升沿加速':'核对两路总线、上拉和使能端，不能由此假定总线分段或电平转换。',
  '模数与数模转换':'核对参考电压、模拟输入通道和输出使能，确认程序实际使用了哪些功能。',
  '视频字符叠加':'检查视频输入、输出和同步信号，不能只凭串口判定视频正常。',
  '三态逻辑缓冲器':'核对使能极性及共用线路上的其他输出，留意两端同时驱动。',
  '数字电位器':'沿电阻端和滑动端核对分压、允许电压及上电默认值。',
  '蓝牙通信':'不能由串口接线推出蓝牙版本、配对状态或已经建立无线连接。',
  'Wi-Fi 与蓝牙无线通信':'核对模块的射频能力与固件实际启用的协议，主机总线不能证明无线链路已连接。',
  '键盘矩阵扫描':'按行、列核对按键位置和中断引脚，再查程序是否启用了扫描模式。',
  '降压稳压电源':'核对输入输出、反馈与使能。网名中的数字不能代替电压测量。',
  '升压电源转换':'核对输入、输出和储能元件，不能仅凭输出网名推断电压。',
  '接近与手势检测':'核对发光端、接收窗口、中断线及配置寄存器，确认启用了哪些检测模式。',
  '接口转接与引脚引出':'核对插装位置、引脚方向和实际装配件，转接焊盘不能证明已经装了主控。',
  '电阻触摸屏控制器':'核对 X、Y 电极接法和触点校准，别把背光当作触摸接口。',
  '电气隔离':'核对两侧地网、供电和隔离要求，不能靠器件型号确认整板隔离。',
  '一线总线桥接':'检查主机数据线、时钟线及 1-Wire 侧上拉。',
  '反相逻辑门':'对照每个门的输入和输出，再检查有效电平。',
  'RS-232 收发器':'核对逻辑侧、线缆侧的收发方向和电荷泵电容。',
  '能量采集电源':'检查换能器输入、储能元件和供电启动条件。',
  '电容触摸检测':'核对感应电极、通道启用和灵敏度设置。',
  '热电偶测温':'核对热电偶类型、接线极性和冷端补偿。',
  '热电阻测温':'核对参考电阻、二三四线接法及滤波配置。',
  '电流与功率测量':'核对电流路径、量程和校准条件。',
  '模数转换':'核对输入量程、参考电压和通道选择。',
  '触觉振动驱动':'核对执行器类型、驱动模式与校准设置。',
  '电池充电管理':'核对电芯规格、编程电流和温度保护。',
  '多路复用与通道切换':'核对通道控制、复位状态和各侧上拉。',
  '音频功放':'核对输入格式、输出接法和负载阻抗。',
  '实时时钟':'核对备用电源、振荡器及走时设置。',
  '稳压与电源转换':'核对输入范围、使能脚与输出电容。',
  '电量检测':'核对电芯模型与电压采样连接。'
};
type Lookup={name:string;title:string;link:string};
let index:Map<string,Lookup>|undefined;
function symbol(part:Component) {
  if(!index){
    index=new Map();
    for(const [title,items] of Object.entries(library)){
      for(const entry of items.split(' ')){
        const [name,link='']=entry.split(':');
        index.set(name,{title,name,link});
      }
    }
  }
  const matches=new Set<Lookup>();
  for(const value of [part.model,part.value]){
    // Keep suffixes intact. A footprint or a longer part number must not
    // accidentally acquire a datasheet through a prefix or fuzzy match.
    const hit=value&&index.get(value.trim().toUpperCase());
    if(hit)matches.add(hit);
  }
  return matches.size===1?[...matches][0]:undefined;
}
export function documentation(part:Component) {
  const bits=[part.model,part.value].map(x=>(x||'').trim().toUpperCase());
  const extra=[
    ['STMPE610','ST','https://www.st.com/resource/en/datasheet/stmpe610.pdf'],
    ['PCF8591','NXP','https://www.nxp.com/docs/en/data-sheet/PCF8591.pdf'],
    ['NINA-W102','u-blox','https://www.u-blox.com/en/product/nina-w10-series-open-cpu'],
    ['SN74AHC1G125','TI','https://www.ti.com/product/SN74AHC1G125'],
    ['LSM303AGR','ST','https://www.st.com/en/mems-and-sensors/lsm303agr.html'],
    ['MPM3610','MPS','https://www.monolithicpower.com/en/products/power-modules/mpm3610.html'],
    ['APDS-9960','Broadcom','https://www.broadcom.com/products/optical-sensors/integrated-ambient-light-and-proximity-sensors/apds-9960'],
    ['AP3602A','Diodes','https://www.diodes.com/part/view/AP3602A']
  ].filter(([name])=>bits.includes(name)).map(([name,brand,url])=>({name,brand,url}));
  const hits=manufacturers.flatMap(([brand,base,list])=>list.split(' ').filter(name=>bits.includes(name)).map(name=>({
    name,brand,url:base+(['ADI','ST'].includes(brand)?name.toLowerCase()+'.html':name)
  })));
  hits.push(...extra);
  if(hits.length)return hits.length===1?hits[0]:undefined;
  const hit=symbol(part);
  if(hit?.link && /^[0-3][A-Za-z0-9_.,+-]+$/.test(hit.link))
    return {name:hit.name,brand:'KiCad 收录',url:hosts[Number(hit.link[0])]+hit.link.slice(1)+'.pdf'};
}
export function identifyChip(part:Component) {
  if(part.excluded||! /^(?:IC|U)\$?\d/i.test(part.ref))return;
  const model=[part.model,part.value].filter(Boolean).join(' ').slice(0,180);
  if(/(?:adapter for|socket for|(?<!pin )compatible with|breakout for|connector for|适用于|专用插座)/i.test(model+' '+part.description))return;
  const description=[part.description,part.catalogName].filter(Boolean).join(' ').split(/https?:/i)[0].slice(0,160);
  const match=(text:string)=>{
    const explicit=additionalRole(text);
    if(explicit)return compiled.find(r=>r.title===explicit);
    const token=partToken(text);
    return compiled.find(r=>r.pattern.test(text)||r.pattern.test(token));
  };
  const hits=[...new Set([part.model,part.value].filter(Boolean)
    .flatMap(n=>n!.slice(0,180).split(/\s*(?:[\/;,|]|或)\s*/)).map(match).filter(Boolean))];
  if(hits.length>1)return;
  const byName=hits[0];
  const labels=compiled.filter(r=>r.description?.test(description));
  const dual=labels.find(r=>r.title==='Wi-Fi 与蓝牙无线通信');
  const compatibleRadio=dual&&labels.every(x=>x===dual||['无线射频通信','蓝牙通信','低功耗蓝牙通信'].includes(x.title));
  const exact=symbol(part);
  const indexed=exact&&compiled.find(r=>r.title===exact.title);
  const info=byName??indexed??(compatibleRadio?dual:labels.length===1?labels[0]:undefined);
  if (!info) return;
  // Keep a conflicting description visible as unresolved rather than silently
  // changing the identity. Allow common multi-function / integrated blocks.
  if (byName && labels.length && !labels.includes(byName) && ![
    ['Wi-Fi 与蓝牙无线通信','低功耗蓝牙通信'],['Wi-Fi 与蓝牙无线通信','蓝牙通信'],['Wi-Fi 与蓝牙无线通信','无线射频通信'],
    ['模数与数模转换','模数转换'],['模数与数模转换','数模转换'],['音频数模转换','音频功放'],
    ['负载开关控制','电源管理'],['电平转换','逻辑缓冲器'],['三态逻辑缓冲器','总线缓冲'],['低功耗蓝牙通信','蓝牙通信'],
    ['键盘矩阵扫描','输入输出扩展'],['加速度与运动检测','磁场检测'],['接近与手势检测','光照检测'],
    ['接近与手势检测','颜色与光谱检测'],['颜色与光谱检测','光照检测'],['降压稳压电源','稳压与电源转换'],
    ['低功耗蓝牙通信','主控微控制器'],['触觉振动驱动','电机驱动'],['温湿度检测','温度测量'],
    ['主控微控制器','闪存'],['主控微控制器','非易失存储器'],['主控微控制器','USB 接口桥接'],
    ['气压检测','温湿度检测'],['热电偶测温','温度测量'],['角速度检测','加速度与运动检测'],
    ['紫外线检测','光照检测'],['紫外线检测','接近与手势检测'],['低功耗蓝牙通信','无线射频通信'],
    ['主控微控制器','无线射频通信'],['数字视频接口','显示驱动']
  ].some(([a,b])=>a===byName.title&&labels.some(l=>l.title===b)))return;
  const doc=byName||indexed?documentation(part):undefined;
  const basis=doc&&doc.brand!=='KiCad 收录'?'原厂产品资料':indexed===info?'KiCad 符号库':byName?'图纸型号族':'元件库描述';
  return {title:info.title,job:info.job,doc,basis,
    verify:topics[info.title]||'按实装型号核对引脚表、工作模式和供电条件。'};
}

export interface PinFact {pin:string;label:string;net:string;name:string;peer:string}
export function observedPins(ix:CircuitIndex, part:Component):PinFact[] {
  if(part.excluded||! /^(?:IC|U)\$?\d/i.test(part.ref))return [];
  const seen=new Set<string>(),facts:PinFact[]=[];
  const rank=(p:Endpoint,n:Net)=>/^(?:GND|VDD|VSS|VCC|VIN|3V3|5V|VBUS|AGND|DGND)/i.test(p.pinName||n.name)?2:
    (/^(?:SDA|SCL|SDI|SDO|SCK|MISO|MOSI|TX|RX|IN|OUT|CLK|D[+-]|AIN|GPIO|ANT|CS|SW|FB|INT)/i.test(p.pinName||'')?0:1);
  const direct=ix.netsFor(part.id);
  const selected=direct.flatMap(n=>{
    const pins=n.endpoints.filter(e=>e.componentId===part.id);
    for(const p of pins){if(!p.pin||seen.has(p.pin))return [null];seen.add(p.pin);}
    const peer=n.endpoints.find(e=>e.componentId!==part.id&&ix.components.has(e.componentId)&&!ix.components.get(e.componentId)?.excluded);
    if(!pins.length||!peer||!(n.name||n.id))return [];
    const p=pins[0];
    return [{n,p,peer,order:rank(p,n)}];
  });
  if(selected.some(s=>!s))return [];
  const names=new Set<string>();
  for(const {p,n,peer} of selected.filter(s=>!!s).sort((a,b)=>a.order-b.order)) {
    const name=n.name||n.id;
    if(names.has(name))return [];
    names.add(name);
    facts.push({pin:p.pin,label:p.pinName||'',name,net:n.id,peer:ix.components.get(peer.componentId)!.ref+'.'+peer.pin});
  }
  return facts;
}

// Use terminal names only when the set is distinctive. A generic serial bus
// alone cannot distinguish e.g. a humidity sensor from a temperature sensor.
function pinSignature(part:Component,facts:PinFact[]){
  const identity=[part.model,part.value,part.description].join(' ');
  if(/socket|breakout for|compatible with|adapter for|connector|插座|转接板/i.test(identity))return;
  const labels=new Set(facts.map(p=>p.label.toUpperCase().replace(/^[!~]+/,'').replace(/@\d+$/,'')));
  const has=(...a:string[])=>a.every(x=>labels.has(x));
  const either=(...a:string[])=>a.some(x=>labels.has(x));
  const options=[
    [has('SDA','SCL') && [...labels].filter(l=>/^ROW[_-]?\d+$/.test(l)).length>=2
      && [...labels].filter(l=>/^COL[_-]?\d+$/.test(l)).length>=2,'键盘矩阵扫描'],
    [has('WS','BCLK','DATA') && either('SELECT','L/R') && /\b(?:MIC|MEMS)\b/i.test(identity),'麦克风与拾音'],
    [has('SDA','SCL') && either('INT','INTB') && [...labels].filter(l=>/^P[01]?[0-7]$/.test(l)).length>=6,'输入输出扩展'],
    [has('SDA','SCL')&&either('1WIRE','1-WIRE','1W','IO_1W'),'一线总线桥接'],
    [has('X+','X-','Y+','Y-')&&(has('SDA','SCL')||has('D+','D-')||has('DIN','DOUT')),'电阻触摸屏控制器'],
    [has('R1IN','R1OUT','T1IN','T1OUT','C1+','C1-'),'RS-232 收发器'],
    [has('CANH','CANL')&&(has('TXD','RXD')||has('TX','RX')),'CAN 总线通信'],
    [has('D+','D-','TXD','RXD')&&/USB|UART|SERIAL/i.test(identity),'USB 转串口桥接'],
    [has('MICIN','MICOUT','MICBIAS'),'麦克风与拾音'],
    [has('MISO','MOSI','SCK')&&either('ANT','RFIO')&&/RF|RADIO|TRANSCEIVER/i.test(identity),'无线射频通信'],
    [has('FORCE+','FORCE-')&&either('RTDIN+','RTD+'),'热电阻测温'],
    [has('PZ1','PZ2','VIN','SW')&&either('VOUT','PGOOD'),'能量采集电源'],
    [has('VBAT','SCL','SDA')&&either('X1','OSCI','32KHZ')&&either('X2','OSCO','SQW'),'实时时钟'],
    [has('SD0','SD1','SC0','SC1','SCL','SDA'),'多路复用与通道切换'],
    [has('PWM','AIN1','AIN2','AOUT1','AOUT2'),'电机驱动'],
  ].filter(([yes])=>yes);
  if(options.length!==1)return;
  const family=compiled.find(r=>r.title===options[0][1]);
  return family&&{title:family.title,job:family.job,doc:undefined,basis:'引脚组合推测',
    verify:'请先核对器件型号。'+(topics[family.title]||'按手册复核供电与接口模式。')};
}

// A generic DC/DC label does not tell us which direction it converts.
// Require distinct input and output rails, reference and sensed output.
function converter(ix:CircuitIndex,part:Component){
  if(!/^DC[-_/ ]?DC[-_ ]?(?:CONVERTER|MODULE|REGULATOR)$/i.test(part.model.trim()))return;
  if(part.value&&!/^DC[-_/ ]?DC[-_ ]?(?:CONVERTER|MODULE|REGULATOR)$/i.test(part.value.trim()))return;
  const nets=ix.netsFor(part.id);
  function where(rx:RegExp){
    const rows=nets.filter(n=>n.endpoints.some(e=>e.componentId===part.id&&rx.test(e.pinName||'')));
    if(rows.length!==1)return;
    const n=rows[0];
    if(!n.endpoints.some(e=>e.componentId!==part.id&&ix.components.has(e.componentId)&&!ix.components.get(e.componentId)?.excluded))return;
    return n;
  }
  const vin=where(/^V?IN$/i),out=where(/^V?OUT$/i),ref=where(/^(?:GND|VSS)[@_]?\d*$/i);
  const sense=where(/^(?:V?SENSE\+?|\+SENSE|VSNS)$/i);
  if(!vin||!out||!ref||sense!==out||new Set([vin.id,out.id,ref.id]).size!==3)return;
  if(!/^(?:GND|0V|VSS|PGND)$/i.test(ref.name)||[vin,out].some(x=>/^(?:GND|VSS|PGND|0V)$/i.test(x.name)))return;
  return {title:'稳压与电源转换',job:'把输入电源转换给后级，输出采样端在图上与输出同网',
    basis:'模块标识与输出采样接线',doc:undefined,verify:'核对输出采样和使能条件。仅凭这些连接不能判断升压、降压方向或实际电压。'};
}

// Identify a breakout by what is actually wired. Package names on their own,
// one pad attached to a named signal, or a shared bus cannot prove fan-out.
function breakout(ix:CircuitIndex,part:Component,facts:PinFact[]){
  const name=part.model.toUpperCase().trim();
  const desc=(part.description||'').trim();
  const viaBoard=part.boardFootprint&&/(?:SPARK[_-]?CORE|PHOTON|FEATHER|ARDUINO|TEENSY|RPI|PICO|MICROBIT|IT?SYBITSY|XIAO|NANO|ESP32)/i.test(name+' '+part.value);
  const board=viaBoard||/\b(?:footprint|socket|header|through.holes?) (?:for |of )?(?:an? )?(?:[\w. -]{1,48} )?(?:board|module|shield|teensy|feather|arduino|raspberry pi)\b/i.test(desc) ||
    /(?:^|[_-])(?:ALL[_-]PINS|BOARD[_-]SOCKET|BREAKOUT[_-]PADS|MODULE[_-]HEADER)(?:$|[_-])/.test(name);
  const footprint=/^(?:SMD|S?SOIC|T?SSOP|SO|DIP|QF[NP]|TQFP|MSOP|DFN|SOT)[-_ ]?(\d{1,3})[A-Z]?$/.exec(name);
  if(!board && (!footprint||facts.length<4))return;
  let method:string;
  if(board){
    if(facts.length<(viaBoard?3:6) || !facts.some(f=>/^(?:GND|VSS|3V3|VCC|VIN|5V)\b/i.test(f.label)))return;
    if(viaBoard){
      // A stackable footprint may have many unused pins. Inspect their labels
      // to identify the interface, but cite only nets with a real peer.
      const names=ix.netsFor(part.id).flatMap(n=>n.endpoints.filter(p=>p.componentId===part.id).map(p=>p.pinName||''));
      const io=/^(?:GPIO|IO|D|A|P)\d+/i;
      if(names.filter(l=>io.test(l)).length<4 || !facts.some(f=>io.test(f.label)) ||
        !facts.some(f=>/^(?:GND|VSS)\b/i.test(f.label))||!facts.some(f=>/^(?:3V3|VCC|VIN|5V)\b/i.test(f.label)))return;
    }
    method='库中板卡引脚定义';
  }else{
    if(!footprint||Number(footprint[1])!==facts.length||part.value&&part.value.toUpperCase()!==name)return;
    const nets=ix.netsFor(part.id),opposite=new Set<string>();
    if(nets.length!==facts.length||!facts.every(p=>/^(?:P(?:AD)?\$?)?\d+$/i.test(p.label||p.pin)))return;
    for(const n of nets){
      if(n.endpoints.length!==2)return;
      const peer=n.endpoints.find(p=>p.componentId!==part.id);
      const other=peer&&ix.components.get(peer.componentId);
      if(!peer||!other||other.excluded||! /^(?:PERFHOLE|PAD|SINGLEPAD|TESTPAD|SOLDERPAD|PTH|HEADER|PINHD|PINHEADER|CONN)(?:$|[-_ ])/i.test(other.model))return;
      opposite.add(peer.componentId+'\n'+peer.pin);
    }
    if(opposite.size!==nets.length)return;
    method='逐脚核对焊盘与引出端';
  }
  const title=board&&/ARDUINO.*(?:VIAS|SHIELD)/.test(name)?'扩展板接口':'接口转接与引脚引出';
  return {title,job:board?'把外接板卡的信号引到本板，实际功能取决于插装模块':'把每个焊盘单独引到连接点，无法由这些线确定待装器件的型号',
     basis:method,verify:topics['接口转接与引脚引出'],doc:undefined};
}

export function chipInsight(ix:CircuitIndex,part:Component){
  const facts=observedPins(ix,part);
  if(facts.length<2)return;
  const lines=facts.slice(0,4).map(f=>part.ref+'.'+f.pin+(f.label&&f.label!==f.pin?' ('+f.label+')':'')+' → '+f.name+' → '+f.peer);
  const info=breakout(ix,part,facts)??identifyChip(part)??converter(ix,part)??pinSignature(part,facts);
  if (!info || facts.length<3) return {lines};
  const topic=info.title;
  const normal=topic==='低功耗蓝牙通信' && /NRF5/i.test(part.model)?'低功耗蓝牙微控制器':topic;
  const guess=info.basis==='引脚组合推测';
  const beginner=(guess?'从引脚组合看，它可能用于':'按'+info.basis+'，这个器件用于')+normal+'。典型作用是'+info.job+'。留空会断开它与周边器件的连接。';
  const engineer=part.ref+(guess?' 从接线推测可能用于':' 的标称用途为')+normal+'。'+lines.slice(0,2).join('，')+'。图上能确认接线，不能确认当前工作状态。'+info.verify;
  if(info.basis==='逐脚核对焊盘与引出端'||info.basis==='库中板卡引脚定义'){
    const direct=info.basis==='逐脚核对焊盘与引出端';
    return {info,lines,beginner:'这里做'+topic+'。'+info.job+'。'+(direct?'焊盘留空，铜线仍然相连。':'板卡未插入时，不能依赖板卡提供功能。'),
      engineer:part.ref+' 用于'+topic+'。'+lines.slice(0,2).join('，')+'。'+(direct?'已逐一核对 '+facts.length+' 个独立的焊盘网络。':'库中定义了板卡接点。')+info.verify};
  }
  return {info,lines,beginner,engineer};
}
