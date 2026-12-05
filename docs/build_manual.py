from pathlib import Path
import base64, json, shutil, html, os, re
from docx import Document
from docx.shared import Inches,Pt,RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT,WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

ROOT=Path(__file__).resolve().parents[1];IMAGES=ROOT/'app/public/manual-images';OUTPUT=Path(os.environ.get('MOTOR_MANUAL_OUTPUT',str(ROOT/'release')));OUTPUT.mkdir(parents=True,exist_ok=True)
sections=[]
def section(title,blocks):sections.append((title,blocks))
def p(s):return ('p',s)
def img(name,caption,width=6.75):return ('img',name,caption,width)
def table(headers,rows,widths=None):return ('table',headers,rows,widths)
def steps(items):return ('steps',items)
def note(s):return ('note',s)

section('01 开始之前与快速连接',[
p('这份说明书用于 Windows 10 或 Windows 11 的 64 位电脑，以及 ESP32 S3 Super Mini。独立版只提供电机测试，不需要安装 Node.js 或 JEF 主工具。首次打开会在本机释放运行文件，随后显示 JEF 开屏动画。'),
img('network','电脑可以连接 5 GHz 或网线，ESP32 S3 连接 2.4 GHz；两端需要能在局域网内互访。'),
steps(['确认电机、驱动器和开发板已正确接线，机构没有顶住限位。先使用空载或可观察的受控机构。','确认 ESP32 已连接使用者的 2.4 GHz 路由器，电脑接入同一局域网。','双击 JEF 电机测试.exe，等待开屏结束；可点击右下角“跳过”。','点击“扫描设备”，选择发现的设备。扫描不到时，直接填入设备 IP 地址。','输入设备控制密码 11112222，勾选“记住密码”，点击“连接设备”。','核对固件版本、减速比和每圈脉冲数，再选择模式启动。连接本身不会启动电机。']),
note('新开发板或更换路由器时，可使用第 14 节的 USB 烧录功能写入配套固件和当地 Wi-Fi 配置。')])

section('02 ESP32 S3 引脚与驱动器接线',[
p('下图是当前固件的信号接线参考，适用于已验证支持 3.3 V 输入的驱动器，采用共阴极直连。图中模块引脚位置为信号示意，请按开发板实际 GPIO 丝印接线，不要按图中的空间位置找针脚。'),
img('wiring','固件默认 GPIO4 为脉冲，GPIO5 为方向，GPIO6 为使能。',5.8),
table(['开发板端','驱动器端或用途'],[['GPIO4','PUL+，脉冲输入正端'],['GPIO5','DIR+，方向输入正端'],['GPIO6','ENA+ 或 ENB+，使能输入正端'],['GND','PUL−、DIR−、ENA− 或 ENB− 并接'],['USB','给 ESP32 开发板供电'],['GPIO48','当前固件配置的板载 RGB 灯，通常无需外接线']],[1.2,5.55]),
p('驱动器电源端接其额定外部电源；电机绕组接 A+、A−、B+、B−，线色和相序按电机资料确认。ESP32 的 3.3 V 端不能给电机或驱动器主功率部分供电。'),
note('当前固件定义 GPIO6 低电平使能、高电平脱机；从脱机恢复后至少等待 300 ms 才发脉冲。若使用共阳极、MOS 或三极管反相接口，请保留已验证的线束，并重新核对这一实际逻辑。不能把 5 V 或驱动器母线电压接入 GPIO。')])

section('03 扫描设备与连接密码',[
img('connection','连接区域示意图，截图使用虚拟设备和演示数据。'),
steps(['点击“扫描设备”，等待扫描动画结束。设备显示名称来自网络端口公告或已保存信息。','在扫描结果中选择目标设备并使用其地址；也可以直接输入局域网 IPv4，例如 192.168.1.50。','设备控制密码默认 11112222。它对应固件中的 OTA_PASSWORD，OTA 上传默认也使用同一密码。','勾选“记住密码”后，密码由当前 Windows 用户加密保存。刷新或重新打开会恢复信息，但不会自动启动电机。','连接后按钮变为“断开设备”；点击只断开软件面板，电机不会因为软件断开而自动停止。']),
table(['项目','说明'],[['设备控制密码','默认 11112222；以该设备固件的实际配置为准'],['OTA 上传密码','默认 11112222，与本套固件控制密码相同'],['Wi-Fi 密码','由所在路由器决定，不是软件的统一默认密码'],['网络频段','ESP32 S3 仅支持 2.4 GHz Wi-Fi；电脑可用 2.4 GHz、5 GHz 或网线'],['设备 IP','通常由路由器 DHCP 分配，重启或换网络后可能变化；可在路由器按设备 MAC 绑定地址']],[1.55,5.2]),
p('扫描依赖局域网组播发现。访客网络、AP 隔离、不同 VLAN、VPN 或防火墙可能阻止发现；扫描不到时可尝试手动 IP。单击连接只查询状态，不会自动执行上次运动。')])

section('04 认识独立电机测试界面',[
img('panel','独立版主界面上半部，全部数据为合成演示值。'),
table(['区域','用途'],[['连接区域','扫描设备、ESP 烧录、IP、控制密码及连接按钮'],['公共动作区','Wi-Fi 信号、驱动状态、估算角度、平滑回零、复位和急停'],['三种模式','自动摇摆、指定角度、连续旋转；同一时间只运行一种模式'],['当前运行','速度、角度模拟、使能状态、资源、待机与看门狗信息'],['三阶段曲线','拖动加速和减速分界，或输入两项百分比自动算第三项'],['高级设置与日志','减速比、每圈脉冲、脱机、零点校准及设备运行记录']],[1.5,5.25]),
p('顶栏可切换明暗主题、查看版本说明及使用说明。鼠标悬浮在参数名称上可查看解释。顶部会显示独立版版本、电机页面版本与设备固件版本；版本号本身不需要相同，功能不兼容时会提示要上传的固件版本。')])

section('05 自动摇摆与柔和逐级增幅',[
p('自动摇摆以本次上电确定的软件零点为中心，默认在 −78° 与 +78° 之间左右运动。首次从零点到一侧端点，后续从一侧端点到另一侧端点；经过中间零点时正常通过，端点附近完成加减速。'),
steps(['先核对单侧最大摆角，默认 78°。有 ±78° 机械限位时，设置不得超过实际限位范围。','选择 A 至 E 档，分别为 25、30、35、40、45 RPM；或输入 1.0 至 100.0 RPM，精度 0.1。','需要普通递增时打开幅度递增，默认从左侧 30° 开始，每次换向增加 5°，直到最大幅度。','需要更柔和起步时打开“柔和逐级摇摆”，默认起始幅度 20°，每次增幅仍使用上方增量。','点击“启动 / 应用并启动”。停止时修改曲线并应用只改参数，不会自行启动。']),
table(['柔和参数','默认值与范围'],[['设定完整周期','1.00 s；0.10 至 5.00 s，精度 0.01 s'],['起始幅度','20°；可设 0 至当前最大幅度，界面允许上限 90°'],['每次增幅','5°；1 至 10°，每个半程增加一次'],['最高输出速度','35 RPM；所有模式的 RPM 均指减速箱后的输出轴'],['加速度保护','1000 °/s²；1 至 100000，越小通常越柔和'],['加速度变化率保护','100000 °/s³；1 至 1000000'],['回零时间下限','1.00 s；0.10 至 10.00 s']],[1.8,4.95]),
note('完整周期表示左端点到右端点再回左端点。若所设周期过短，固件会延长规划实际周期以遵守最高 RPM 和保护上限。实际周期比设定值长不代表速度设置失效。起始幅度设 0 时，第一段使用增幅值。')])

section('06 三阶段时间曲线怎么调',[
img('motion','上图为单次半程的速度时间示意，下图为逐级增大幅度示意。'),
p('三阶段比例表示输出轴单次半程的时间分配，默认加速 30%、匀速 40%、减速 30%。它不是转过角度的比例。三项合计必须为 100%。'),
steps(['直接拖动曲线上的分界点，松开后自动应用参数。电机停止时保持停止；运行中在允许的零速端点生效。','也可先选“自动计算”哪一段，再输入其余两项，软件自动补足总和。','三个阶段均可设置 0 至 100%。加速或减速设 0 意味着跳过对应过渡，可能增加起步或换向丢步。','柔和模式同样使用三阶段设置，但过渡会做平滑处理。运行中修改柔和参数可能先平滑回零再按新配置启动。']),
note('最高输出轴速度始终优先。短距离运动可能达不到所设最高 RPM；不要靠提高 RPM 来补偿机械限位、驱动电流、减速比或每圈脉冲设置错误。')])

section('07 指定角度与连续旋转',[
table(['模式','设定内容','操作与结束行为'],[['指定角度','目标 0 至 360°；独立最高 RPM 1.0 至 100.0','拖动滑块时实时下发目标；数字输入后按回车，或点击转到指定角度。到位保持使能。'],['连续旋转','RPM 1.0 至 100.0；时长 0.1 至 3600 s；正转或反转','点击开始后按指定方向连续旋转；到时停在当前位置并保持使能。']],[1.15,2.25,3.35]),
steps(['切换模式前，确认机构允许新的运动范围。三种模式不能同时运行。','指定角度的 360° 表示相对原始零点转满一圈的累计位置；不会把 360° 当成 0°。','连续模式累计转过多圈后，平滑回零会沿累计位置返回原始零点，不按 360° 取最短方向。','在指定角度位置启动自动摇摆时，会先回到原始零点，再开始对称摇摆。']),
note('婴儿床摆臂有物理限位时，不能直接试转完整一圈或连续转动。这两种模式适合拆离限位机构后的电机台架。请先确认机械允许的行程，再选择模式。'),
p('拖动滑块会合并连续变化的目标，优先发送最新值，避免积压大量过期位置。到达目标后保持使能；若需降低待机发热，可使用平滑回零停机或在满足条件时脱机。'),
p('软件没有编码器反馈，指针与角度来自已输出脉冲的估算。真实电机如果丢步、被外力移动或传动打滑，显示值可能仍正常，需要重新检查机构并校准零点。')])

section('08 回零复位急停与默认值',[
img('controls','公共动作区从左至右为信号与状态、平滑回零、复位、急停。'),
table(['动作','会发生什么'],[['平滑回零','按累计位置和运动曲线回到原始软件零点，再停止并脱机。滑块同步归零。'],['复位','先回到原始零点，再恢复下表默认运动参数；控制密码和路由器配置不因此重置。'],['急停','立即停止脉冲并使驱动脱机，不做平滑回零。可能失去保持力，必须重新确认并校准零点。'],['高级设置中的零点确认','在停止且已脱机时手动摆正机构，再确认当前位置为零点。它不能推算断电前位置。']],[1.7,5.05]),
table(['复位项目','恢复值'],[['最高速度与时间比例','35 输出 RPM；加速 30% / 匀速 40% / 减速 30%'],['减速比与每圈脉冲','15∶1；800 脉冲/电机圈'],['最大单侧摆角与增幅','78°；5°，关闭普通递增'],['柔和模式','关闭；周期 1.00 s；起始幅度 20°；保护参数恢复默认'],['联网待机','3 min，只有联网、停止且脱机后计时']],[2.1,4.65]),
note('软件零点并非断电记忆的物理绝对零点。普通上电沿用“上电位置视为零点”的约定；异常复位后会锁定零点，必须手动确认。未增加绝对位置传感器前，软件无法知道断电后的真实朝向。')])

section('09 减速比脉冲数与速度换算',[
p('全部速度都指减速箱后的最终输出轴。默认减速比为 15∶1，表示电机轴转 15 圈，输出轴转 1 圈。软件减速比可设 1 至 50，最多三位小数；必须与实际减速机构一致。'),
table(['设置','含义与操作'],[['减速比','默认 15；在零点、停止且脱机时修改，并点击应用。错误比例会让角度和速度整体失准。'],['每圈脉冲','默认 800；可设 200 至 51200 的整数，表示驱动器每电机轴一圈所需脉冲数。'],['驱动器拨码','应与软件脉冲数一致。软件输入 800 不会替你改变驱动器实体拨码。'],['输出速度','例如输出轴 35 RPM、减速比 15∶1，对应电机轴 525 RPM。'],['脉冲频率示例','上述设置为 800 脉冲/电机圈时，平均脉冲频率约 7000 Hz。'],['回零与新参数','修改传动参数前先按旧参数回零，避免已有累计位置与新参数混用。']],[1.6,5.15]),
p('默认 78° 输出轴摆角对应电机轴 1170°。从 −78° 到 +78° 是 156° 输出轴行程；三阶段加减速按这一单次半程计算。'),
note('设定 100 输出 RPM 只代表软件允许的上限，并不保证所有电机、驱动器、电源和负载都能达到。台架调试应根据实物逐步加速，发现丢步时核对扭矩、电流、供电及加速时间。')])

section('10 指示灯与 Wi Fi 信号',[
img('led','当前固件的 RGB 灯效。板载电源灯可能常亮，不受这一逻辑控制。'),
p('本套固件配置 RGB 灯引脚为 GPIO48。不同 Super Mini 板卡可能更换灯类型或引脚，如果灯效与此表完全不符，需要先核对板卡资料和固件配置。'),
table(['信号格数','设备接收强度 RSSI'],[['4 格','−55 dBm 或更强'],['3 格','−67 至 −56 dBm'],['2 格','−75 至 −68 dBm'],['1 格','−85 至 −76 dBm'],['0 格','低于 −85 dBm，或暂无有效数据']],[1.2,5.55]),
p('图标下方显示实时 dBm 数值，越接近 0 表示接收信号越强。比如 −40 dBm 比 −80 dBm 强。灰格为实心，未连接或状态过期时显示横线。这个值表示 ESP32 到路由器的接收信号，不等同于网络延迟或可用带宽。')])

section('11 当前运行日志与联网待机',[
p('当前运行区域显示指令速度、累计估算角度、旋转模拟、驱动状态、双核占用和内部堆内存。CPU 使用率来自空闲任务统计，电机脉冲轮询可能使某个核心占用很高；单看使用率不能判断是否真实丢步。'),
table(['功能','使用方式'],[['运行日志','在页面中查看滚动日志，可暂停、继续、清空页面和跟随滚动；清空显示不会清除设备缓冲。'],['自动待机','默认 3 min；可设置 0 至 1440 min，精度 0.1 min，设 0 关闭。'],['进入条件','Wi-Fi 已连接、电机停止且脱机，且没有待处理运动或 OTA。单纯查询状态和日志不会唤醒。'],['待机行为','保持无线在线，使用无线节电和 CPU 降频；不是断网深睡。RGB 灯绿色常亮。'],['操作唤醒','控制命令先恢复工作频率再执行；休眠和唤醒本身不改变电机使能电平。'],['看门狗','电机与网络任务独立监测，超时阈值约 15 s；异常重启后保持脱机并要求确认零点。']],[1.5,5.25]),
p('状态刷新健康时目标为每秒 10 次，资源通常每秒采样，日志每秒增量读取。网络波动时，短暂失败会自动退避重试，旧实时值清空并暂停新运动；连续失联才显示中断。恢复后只恢复状态连接，不重放运动指令。'),
note('软件急停依赖网络命令送达，不是硬件断电急停。关闭软件、电脑休眠、拔掉电脑网线或断开面板，都不会保证正在运行的电机自动停止。退出前应主动回零停机并确认已脱机。')])

section('12 固件准备与 Wi Fi OTA 更新',[
p('EXE 内置 1.17.4 USB 恢复固件，首次配置可按第 14 节操作。正常联网的 1.17.3 设备可直接连接。'),
steps(['如已有配套源码，可在 Arduino IDE 打开并管理固件。','全新开发板也可在源码顶部填写 2.4 GHz Wi-Fi 参数后编译。已有 USB 烧录写入的 Wi-Fi 配置时，固件优先读取板上的配置。','配套源码包含支持 OTA 的 partitions.csv。保留该文件，首次上传或改变分区时使用 USB。','模块连接 Wi-Fi 后，指示灯从红闪变为随机呼吸。电脑接入同一局域网，在本软件扫描并连接。','以后通过 Arduino IDE 网络端口更新时，先平滑回零停机并确认脱机，再选择相应网络端口，上传且输入 OTA 密码。','上传成功后等待设备重启并重新联网，再用面板核对固件版本、引脚电平和参数。若更新内容改变后台接口，请遵循对应版本说明。']),
note('OTA 上传会替换应用程序。新的程序必须继续保留 Wi-Fi、OTA、电机接口和本套控制逻辑，才能继续无线更新及使用面板。把程序完全改成普通 LED 示例后，可能需要 USB 恢复配套固件。'),
p('网络端口未显示时，先检查模块是否已接入 2.4 GHz 网络、电脑和模块是否互通，以及路由器是否允许发现。主机名是发现标识，IP 仍可能变化；建议在路由器设置 DHCP 地址保留。')])

section('13 常见问题与发送给朋友',[
table(['现象','先检查什么'],[['扫描不到设备','确认 RGB 灯已进入联网状态；排除访客隔离或 VPN；尝试手动 IP。'],['强信号但偶尔重试','RSSI 不能代表整个链路。先检查路由器、网络隔离、电脑网络和是否多处同时控制；界面会自动恢复查询。'],['密码错误','控制密码默认 11112222，但以固件实际配置为准。运动复位不会重置密码。'],['角度不准确或丢步','核对实际减速比、驱动拨码与软件脉冲数；再查供电、负载、限位和加速时间。'],['脱机启动少走一段','核对 GPIO6 低使能、高脱机；固件 1.17.3 使能后等待至少 300 ms。仍有偏差需实测驱动建立时间。'],['按钮灰色','查看参数解释和更新提醒；检查连接、固件能力、零点有效性、是否回零或 OTA 中。'],['内嵌页面打不开','使用程序提供的“在浏览器中打开电机测试”，并保持程序窗口运行。'],['待机电机微热','脱机不等于供电母线断电。先测实际温升、线圈电流和驱动状态，按硬件额定条件评估。']],[1.7,5.05]),
p('发送给朋友：可发送 JEF 电机测试.exe 和任一版说明书。EXE 内已包含 Node 运行时、独立面板和离线 HTML 使用说明；朋友无需安装你的主工具。默认使用系统 WebView2，缺少或加载异常时可使用浏览器备用入口。'),
p('数据位置：电脑有 D 盘时使用 D:\\JEF Assistant\\MotorTest。没有 D 盘时，在 EXE 所在文件夹旁建立 JEFMotorTestData。密码只在当前 Windows 用户下加密保存，分享包不含作者已保存的设备信息。清理数据前先退出本程序，不要删除其他 JEF 主工具目录。'),
p('测试范围：分享包经过合成设备界面、协议、扫描、密码存储与包内容校验；没有代替朋友的真实驱动器、接线和负载验证。首次连接后先核对引脚和机械行程，再从低速、短行程开始。')])

sections.append(('14 ESP32 USB 烧录与恢复',[
    p('适用于 ESP32-S3 Super Mini 原生 USB 串口及至少 4 MB Flash。EXE 内置恢复固件 1.17.4。已有正常联网的 1.17.3 设备可直接使用。'),
    img('usb-flash','ESP 烧录弹窗。图中的串口、网络名称和密码均为演示数据。',4.65),
    steps(['断开电机驱动器供电。用 USB 数据线连接 ESP32，点击“ESP 烧录”，选中扫描到的串口。若无法进入烧录模式，按住 BOOT、点按 RESET、松开 BOOT，再扫描一次。',
           '从 Windows 已保存的 Wi-Fi 中选择一个启用了 2.4 GHz 的网络。Windows 允许时自动填入密码，也可手输。浏览器备用模式使用手动填写。设备名可留空。',
           '确认串口和驱动器断电状态，点击“开始烧录”。等待写入和校验完成。开发板重启后，电脑和 ESP32 需在同一局域网内互通。',
           '回到面板点击“扫描设备”，使用默认控制密码 11112222 连接。OTA 默认密码也是 11112222。']),
]))

doc=Document();sec=doc.sections[0];sec.page_width=Inches(8.5);sec.page_height=Inches(11);sec.top_margin=Inches(.67);sec.bottom_margin=Inches(.65);sec.left_margin=Inches(.77);sec.right_margin=Inches(.77)
styles=doc.styles
for name in ['Normal','Title','Subtitle','Heading 1','Heading 2']:
    st=styles[name];st.font.name='Microsoft YaHei';st._element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'),'Microsoft YaHei')
    fonts=st._element.get_or_add_rPr().rFonts
    for attr in ['asciiTheme','hAnsiTheme','eastAsiaTheme','cstheme']:
        fonts.attrib.pop(qn('w:'+attr),None)
    fonts.set(qn('w:cs'),'Microsoft YaHei')
styles['Normal'].font.size=Pt(10.5);styles['Normal'].paragraph_format.line_spacing=1.18;styles['Normal'].paragraph_format.space_after=Pt(6)
styles['Title'].font.size=Pt(28);styles['Title'].font.color.rgb=RGBColor(0,0,0);styles['Title'].font.bold=True
styles['Subtitle'].font.size=Pt(13);styles['Subtitle'].font.color.rgb=RGBColor.from_string('516278')
styles['Subtitle'].font.italic=False
styles['Heading 1'].font.size=Pt(18);styles['Heading 1'].font.color.rgb=RGBColor(0,0,0);styles['Heading 1'].paragraph_format.space_before=Pt(0);styles['Heading 1'].paragraph_format.space_after=Pt(12)
styles['Heading 2'].font.size=Pt(12);styles['Heading 2'].font.color.rgb=RGBColor(0,0,0)
for name in ['Title','Heading 1','Heading 2']:
    styles[name].font.name='SimHei';styles[name].font.bold=False
    styles[name]._element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'),'SimHei')
    styles[name]._element.get_or_add_rPr().rFonts.set(qn('w:cs'),'SimHei')
for st in styles:
    pr=st._element.find(qn('w:pPr'))
    if pr is not None:
        for border in list(pr.findall(qn('w:pBdr'))):pr.remove(border)
header=sec.header.paragraphs[0];header.text='JEF  /  电机测试独立版使用说明';header.runs[0].font.size=Pt(8);header.runs[0].font.color.rgb=RGBColor.from_string('708094')
footer=sec.footer.paragraphs[0];footer.alignment=WD_ALIGN_PARAGRAPH.RIGHT
footer.add_run('JEF Motor Test 1.4.1    |    ')
field=OxmlElement('w:fldSimple');field.set(qn('w:instr'),'PAGE');footer._p.append(field)
for run in footer.runs:run.font.size=Pt(8);run.font.color.rgb=RGBColor.from_string('708094')

def add_table(headers,rows,widths=None):
    t=doc.add_table(rows=1,cols=len(headers));t.alignment=WD_TABLE_ALIGNMENT.CENTER;t.autofit=False
    if widths:
        for c,w in zip(t.columns,widths):c.width=Inches(w)
    for i,h in enumerate(headers):t.rows[0].cells[i].text=h
    for row in rows:
        for cell,value in zip(t.add_row().cells,row):cell.text=value
    for ri,row in enumerate(t.rows):
        trPr=row._tr.get_or_add_trPr();keep=OxmlElement('w:cantSplit');trPr.append(keep)
        if ri==0:repeat=OxmlElement('w:tblHeader');trPr.append(repeat)
        for ci,cell in enumerate(row.cells):
            if widths:cell.width=Inches(widths[ci])
            cell.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER;pr=cell._tc.get_or_add_tcPr()
            shd=OxmlElement('w:shd');shd.set(qn('w:fill'),'20384D' if ri==0 else 'F2F6FA' if ri%2==0 else 'FFFFFF');pr.append(shd)
            borders=OxmlElement('w:tcBorders')
            for edge in ['top','left','bottom','right']:
                el=OxmlElement('w:'+edge);el.set(qn('w:val'),'single');el.set(qn('w:sz'),'5');el.set(qn('w:color'),'D9D9D9');borders.append(el)
            pr.append(borders);margin=OxmlElement('w:tcMar')
            for edge in ['top','bottom','left','right']:
                el=OxmlElement('w:'+edge);el.set(qn('w:w'),'80');el.set(qn('w:type'),'dxa');margin.append(el)
            pr.append(margin)
            for paragraph in cell.paragraphs:
                paragraph.paragraph_format.space_after=Pt(1);paragraph.paragraph_format.line_spacing=1.1
                if ci==0:paragraph.alignment=WD_ALIGN_PARAGRAPH.CENTER
                for run in paragraph.runs:
                    run.font.size=Pt(9.5);run.font.bold=ri==0
                    if ri==0:run.font.color.rgb=RGBColor(255,255,255)
    gap=doc.add_paragraph();gap.paragraph_format.line_spacing=Pt(3);gap.paragraph_format.space_before=Pt(0);gap.paragraph_format.space_after=Pt(4)

doc.add_paragraph('JEF 电机测试使用说明书','Title');doc.add_paragraph('独立便携版 1.4.1  图文操作手册','Subtitle')
doc.add_paragraph('这份手册帮助你完成 ESP32 S3 接线、局域网连接、运动参数设置和故障排查。软件仅包含电机测试，保留 JEF 开屏动画，适合发送给朋友使用。')
doc.add_picture(str(IMAGES/'startup.png'),width=Inches(5.8))
add_table(['项目','本次发行'],[['软件','JEF 电机测试独立版 1.4.1'],['电机页面','1.30.3'],['配套固件','内置 USB 恢复固件 1.17.4，兼容 1.17.3'],['默认设备控制与 OTA 密码','11112222'],['发布日期','2026 年 11 月 25 日']],[2.0,4.75])
doc.add_paragraph('先看快速开始与接线，再按实际机构选择运动模式。所有 RPM 均指减速箱后的输出轴速度。',style='Normal')

htmlparts=['<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>JEF 电机测试使用说明</title><style>body{font:16px/1.75 "Microsoft YaHei",sans-serif;background:#f6f8fb;color:#203246;margin:0}main{max-width:980px;margin:auto;background:white;padding:32px}h1,h2{line-height:1.3;color:#111}h2{margin-top:36px}table{width:100%;border-collapse:collapse;margin:18px 0}th,td{border:1px solid #d9d9d9;padding:10px;text-align:left}th{background:#20384d;color:white}tr:nth-child(even){background:#f2f6fa}img{width:100%;height:auto;display:block}figcaption{color:#63748b;font-size:13px}aside{background:#fff2db;border-left:4px solid #dc9b32;padding:12px 16px;margin:16px 0}nav{display:flex;flex-wrap:wrap;gap:8px 20px;font-size:14px}a{color:#187064}li{margin-bottom:8px}figure{margin:20px 0}</style></head><body><main><h1>JEF 电机测试使用说明书</h1><p>独立版 1.4.1 · 电机页面 1.30.3 · 内置 USB 恢复固件 1.17.4</p><p>设备控制与 OTA 默认密码均为 <strong>11112222</strong>。所有 RPM 均指减速箱后的输出轴。</p><nav>']
for i,(title,blocks) in enumerate(sections):htmlparts.append(f'<a href="#s{i}">{html.escape(title)}</a>')
htmlparts.append('</nav>')
for i,(title,blocks) in enumerate(sections):
    heading=doc.add_paragraph(title,'Heading 1');heading.paragraph_format.page_break_before=True;htmlparts.append(f'<section id="s{i}"><h2>{html.escape(title)}</h2>')
    for block in blocks:
        kind=block[0]
        if kind=='p':doc.add_paragraph(block[1]);htmlparts.append('<p>'+html.escape(block[1])+'</p>')
        elif kind=='note':
            paragraph=doc.add_paragraph();paragraph.paragraph_format.space_before=Pt(4);run=paragraph.add_run('请注意  ');run.bold=True;paragraph.add_run(block[1]);shd=OxmlElement('w:shd');shd.set(qn('w:fill'),'FFF2DC');paragraph._p.get_or_add_pPr().append(shd);htmlparts.append('<aside>'+html.escape(block[1])+'</aside>')
        elif kind=='steps':
            htmlparts.append('<ol>')
            for n,s in enumerate(block[1],1):
                paragraph=doc.add_paragraph();paragraph.paragraph_format.left_indent=Inches(.16);paragraph.paragraph_format.first_line_indent=Inches(-.16);paragraph.add_run(str(n)+'  ').bold=True;paragraph.add_run(s);htmlparts.append('<li>'+html.escape(s)+'</li>')
            htmlparts.append('</ol>')
        elif kind=='table':
            add_table(block[1],block[2],block[3]);htmlparts.append('<table><thead><tr>'+''.join('<th>'+html.escape(s)+'</th>' for s in block[1])+'</tr></thead><tbody>')
            for row in block[2]:htmlparts.append('<tr>'+''.join('<td>'+html.escape(s)+'</td>' for s in row)+'</tr>')
            htmlparts.append('</tbody></table>')
        elif kind=='img':
            doc.add_picture(str(IMAGES/(block[1]+'.png')),width=Inches(block[3]));caption=doc.add_paragraph(block[2]);caption.paragraph_format.space_after=Pt(8)
            for run in caption.runs:run.font.size=Pt(8.5);run.font.color.rgb=RGBColor.from_string('63748B')
            htmlparts.append('<figure><img src="/manual-images/'+block[1]+'.png" alt="'+html.escape(block[2])+'"><figcaption>'+html.escape(block[2])+'</figcaption></figure>')
    htmlparts.append('</section>')
htmlparts.append('</main></body></html>')
output=OUTPUT/'JEF电机测试使用说明书.docx';doc.save(output)
manual_text=''.join(htmlparts)
manual=ROOT/'app/public/manual.html';manual.write_text(manual_text,encoding='utf-8')
offline=re.sub(r'src="/manual-images/([^"/]+\.png)"',lambda m:'src="data:image/png;base64,'+base64.b64encode((IMAGES/m[1]).read_bytes()).decode('ascii')+'"',manual_text)
(OUTPUT/'JEF电机测试使用说明书.html').write_text(offline,encoding='utf-8')
dest=ROOT/'app/public/manual-images';dest.mkdir(exist_ok=True)
for file in IMAGES.glob('*.png'):shutil.copyfile(file,dest/file.name)
(ROOT/'docs/manual-content.json').write_text(json.dumps(sections,ensure_ascii=False,indent=2),encoding='utf-8')
quick='''JEF 电机测试独立版 1.4.1
电机页面 1.30.3；内置 USB 恢复固件 1.17.4，可继续控制 1.17.3。

只需发送 JEF 电机测试.exe 和 JEF电机测试使用说明书.html。
双击 EXE 显示 JEF 开屏动画，右上角“使用说明”可打开内置离线图文手册。
Windows 10/11 64位；无需安装 Node.js。内嵌窗口异常时使用程序提供的浏览器入口，保持程序运行。

快速开始：ESP32接入2.4GHz路由器 -> 电脑同一局域网 -> 扫描或输入IP -> 输入11112222并记住密码 -> 核对参数 -> 启动。
设备控制与OTA默认密码均为11112222，以实际固件配置为准。路由器Wi-Fi密码由使用者自己配置。

默认GPIO4=PUL+，GPIO5=DIR+，GPIO6=ENA+/ENB+，GND接三路输入负端。
仅适用于已验证支持3.3V的共阴极直连。已有共阳极或反相接口必须核对实际极性，详见说明书。
GPIO6低使能、高脱机，使能后至少等待300ms发脉冲。RGB灯配置GPIO48。

默认输出轴35RPM、减速比15:1、800脉冲/电机圈、摆角±78°、三阶段30/40/30。
有机械限位时不要测试整圈和连续模式。角度来自脉冲估算，没有编码器反馈。
关闭软件和断开网络不会自动停机。退出前先平滑回零并确认脱机；急停后须重新确认零点。

数据优先在 D:\\JEF Assistant\\MotorTest；没有D盘时在EXE旁JEFMotorTestData。
恢复固件随 EXE 提供。打开“ESP 烧录”可选 USB 串口和 Windows 已保存的 2.4 GHz Wi-Fi。烧录后电脑和 ESP32 需在同一局域网内互通。
'''
(ROOT/'使用说明.txt').write_text(quick,encoding='utf-8-sig');(OUTPUT/'使用说明.txt').write_text(quick,encoding='utf-8-sig')
print(str(output))
