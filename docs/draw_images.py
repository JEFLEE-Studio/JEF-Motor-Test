from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import math
ROOT=Path(__file__).resolve().parents[1]/'app/public/manual-images';ROOT.mkdir(exist_ok=True)
S=2
FONT='C:/Windows/Fonts/msyh.ttc'
def canvas(w,h):
    im=Image.new('RGB',(w*S,h*S),'#f7f9fc');return im,ImageDraw.Draw(im)
def font(n):return ImageFont.truetype(FONT,n*S)
def text(d,xy,t,n=20,fill='#243447',anchor=None):d.text((xy[0]*S,xy[1]*S),t,font=font(n),fill=fill,anchor=anchor)
def box(d,r,fill='#ffffff',outline='#cdd7e4',radius=14,width=2):d.rounded_rectangle(tuple(x*S for x in r),radius*S,fill,outline,width*S)
def line(d,pts,fill='#52637d',width=3):d.line([(x*S,y*S) for x,y in pts],fill=fill,width=width*S,joint='curve')
def arrow(d,start,end,fill='#52637d',width=3):
    line(d,[start,end],fill,width);a=math.atan2(end[1]-start[1],end[0]-start[0]);l=10
    p=[end,(end[0]-l*math.cos(a-.5),end[1]-l*math.sin(a-.5)),(end[0]-l*math.cos(a+.5),end[1]-l*math.sin(a+.5))]
    d.polygon([(x*S,y*S) for x,y in p],fill=fill)

im,d=canvas(1200,720)
text(d,(40,24),'ESP32 S3 与驱动器接线示意',31)
text(d,(40,74),'适用驱动器输入支持 3.3 V 的共阴极直连接法  按 GPIO 丝印接线',20,'#62718a')
box(d,(55,134,400,548),fill='#eaf4ff',outline='#93b6dd');text(d,(86,160),'ESP32 S3 Super Mini',26)
box(d,(65,220,186,325),fill='#29405a',outline='#29405a');text(d,(82,248),'ESP32 S3',20,'#ffffff')
labels=[('GPIO4','PUL+',274,'#2674bd'),('GPIO5','DIR+',334,'#b37a11'),('GPIO6','ENA+ / ENB+',394,'#18896f'),('GND','PUL−  DIR−  ENA−',474,'#5c6878')]
box(d,(750,134,1135,548));text(d,(782,160),'步进电机驱动器',26)
for gpio,pin,y,color in labels:
    text(d,(220,y-15),gpio,22,color);d.ellipse((365*S,(y-6)*S,377*S,(y+6)*S),fill=color)
    arrow(d,(378,y),(772,y),color,4);text(d,(482,y-28),'脉冲' if gpio=='GPIO4' else '方向' if gpio=='GPIO5' else '使能' if gpio=='GPIO6' else '三路负端并接 GND',17,color)
    text(d,(790,y-15),pin,21,color)
text(d,(76,568),'USB 给开发板供电',21);text(d,(755,568),'驱动器单独接额定电源',21)
text(d,(755,603),'A+ / A− / B+ / B− 接电机两相绕组',18)
box(d,(40,638,1160,699),fill='#fff1df',outline='#e0b876',radius=9)
text(d,(60,653),'GPIO6 低电平使能  高电平脱机  使能后至少等待 300 ms 再发脉冲',21)
im.save(ROOT/'wiring.png')

im,d=canvas(1200,590)
text(d,(40,24),'用可编程 RGB 指示灯判断状态',31)
states=[('未连接 Wi-Fi','红灯闪烁','亮 100 ms  灭 100 ms','#e44c58'),('已连接且停止','随机 RGB 呼吸','单色约 2 秒  颜色重叠 70%','#28a48a'),('正在运动','红绿蓝交替','每 100 ms 切换一种颜色','#6277d7'),('联网待机','绿色常亮','保持联网  电机维持脱机','#2fa770')]
for i,(title,mode,detail,color) in enumerate(states):
    y=98+i*114;box(d,(40,y,1160,y+95))
    d.ellipse((65*S,(y+23)*S,111*S,(y+69)*S),fill=color)
    text(d,(136,y+16),title,23);text(d,(136,y+52),mode,19,color);text(d,(410,y+35),detail,23)
    if i==0:
        for j in range(8):box(d,(865+j*31,y+34,887+j*31,y+61),fill=color if j%2==0 else '#d7dee8',outline=None,radius=4)
    if i==2:
        for j,c in enumerate(['#e44c58','#30aa78','#417ddb']*3):box(d,(845+j*29,y+34,867+j*29,y+61),fill=c,outline=None,radius=4)
text(d,(44,561),'观察 RGB 灯而非电源灯  部分板卡灯引脚不同  本固件配置为 GPIO48',17,'#62718a')
im.save(ROOT/'led.png')

im,d=canvas(1200,510)
text(d,(40,24),'电脑和 ESP32 在同一局域网中通信',31)
nodes=[((45,165,365,340),'ESP32 S3','连接 2.4 GHz Wi-Fi','#eaf4ff'),((450,165,750,340),'同一路由器','允许局域网互访','#e9f7f2'),((835,165,1155,340),'Windows 电脑','2.4 GHz / 5 GHz / 网线','#f4eefd')]
for r,title,sub,color in nodes:box(d,r,fill=color);text(d,((r[0]+r[2])/2,217),title,26,anchor='mm');text(d,((r[0]+r[2])/2,279),sub,19,anchor='mm')
arrow(d,(365,247),(450,247));arrow(d,(750,247),(835,247))
box(d,(55,386,1145,472),fill='#ffffff');text(d,(80,404),'扫描依赖局域网组播  扫描不到时可手动输入 IP',23);text(d,(80,441),'访客网络  AP 隔离  VPN 或防火墙策略可能阻止发现或访问',19,'#62718a')
im.save(ROOT/'network.png')

im,d=canvas(1200,630)
text(d,(40,24),'三阶段时间与柔和增幅示意',31)
x0,x1,y0,yp=110,1100,310,115
line(d,[(x0,yp),(x0,y0),(x1,y0)],width=2)
coords=[(x0,y0),(x0+.3*(x1-x0),yp),(x0+.7*(x1-x0),yp),(x1,y0)]
line(d,coords,'#18896f',5)
for fraction,label in [(0,'0%'),(.3,'30%'),(.7,'70%'),(1,'100%')]:
    x=x0+fraction*(x1-x0);text(d,(x,337),label,18,anchor='mm')
text(d,(250,85),'加速 30%',23);text(d,(548,85),'匀速 40%',23);text(d,(900,85),'减速 30%',23)
text(d,(40,152),'速',20);text(d,(40,184),'度',20);text(d,(1000,366),'单次半程时间',18)
text(d,(70,410),'柔和增幅  先从小幅开始  每次换向按设定角度增加  达到最大幅度后保持',20)
pts=[]
for k in range(601):
    x=100+k*1.65;amp=min(60,10+k*.11);y=521+amp*math.sin(k/600*8*math.pi);pts.append((x,y))
line(d,[(100,521),(1110,521)],'#c5cfdd',2);line(d,pts,'#2674bd',3)
text(d,(70,601),'最高 RPM 优先  周期过短时固件会延长实际周期  不通过持续提速追赶时间',17,'#62718a')
im.save(ROOT/'motion.png')
print('四张接线与状态示意图已生成。')
