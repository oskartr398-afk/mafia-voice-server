#!/usr/bin/env python3
"""Original, transparent Mafia Aqua cosmetic artwork. No external assets."""
from PIL import Image,ImageDraw,ImageFilter
from math import sin,cos,pi
from pathlib import Path
S=3; N=256; C=128
OUT=Path(__file__).resolve().parents[1]/"public"/"cosmetics"
OUT.mkdir(exist_ok=True)
PAL={
"classic":("#452b20","#b88b5b","#ffe1a4","#856343"),
"gold":("#3e2912","#d7aa51","#fff1b4","#f5c96c"),
"aqua":("#063946","#209eae","#d3ffff","#3eedff"),
"crimson":("#270e20","#a81d3e","#ffb4be","#ff4969"),
"titan":("#222c50","#6b76a9","#e3eaff","#a6b9ff"),
"inferno":("#4a140c","#e56a24","#fff1a4","#ffac3f"),
"royal":("#301b49","#9062bf","#f6daff","#db9bff"),
"dragon":("#083831","#228e69","#c4ffdb","#54e8a4"),
"storm":("#162650","#4b71e7","#e0f6ff","#7bceff"),
"legendary":("#523010","#e9ad3b","#fff5c7","#ffcf58"),
"founder":("#33131e","#bb8741","#fff4c7","#eb4356"),
}
def xy(x,y):return (round(x*S),round(y*S))
def polar(r,a):return C+r*cos(a*pi/180),C+r*sin(a*pi/180)
def points(radius,angles):return [polar(radius,a) for a in angles]
def ps(seq):return [xy(*p) for p in seq]
def rgb(h):return tuple(int(h[i:i+2],16) for i in (1,3,5))
def rgba(h,a=255):return (*rgb(h),a)
def lerp(a,b,t):return tuple(int(x+(y-x)*t) for x,y in zip(a,b))
def bounds(cx,cy,rx,ry):return xy(cx-rx,cy-ry)+xy(cx+rx,cy+ry)
class Art:
 def __init__(self,p):
  self.p=p;self.im=Image.new("RGBA",(N*S,N*S));self.d=ImageDraw.Draw(self.im)
  stops=[(0,p[0]),(.19,p[1]),(.32,p[2]),(.42,p[1]),(.57,p[0]),(.69,p[1]),(.84,p[2]),(1,p[0])]
  self.metal=Image.new("RGBA",self.im.size)
  md=ImageDraw.Draw(self.metal)
  for yy in range(N*S):
   q=yy/(N*S-1)
   for (a,x),(b,y) in zip(stops,stops[1:]):
    if a<=q<=b:
     md.line((0,yy,N*S,yy),fill=(*lerp(rgb(x),rgb(y),(q-a)/(b-a)),255));break
 def poly(self,p,fill,outline=None,w=1):
  self.d.polygon(ps(p),fill=fill)
  if outline:self.line(p+[p[0]],outline,w)
 def line(self,p,color,w=1):
  self.d.line(ps(p),fill=color,width=max(1,round(w*S)),joint="curve")
 def ell(self,x,y,rx,ry,fill=None,outline=None,w=1):self.d.ellipse(bounds(x,y,rx,ry),fill=fill,outline=outline,width=max(1,round(w*S)))
 def arc(self,r,a,b,color,w=1,center=(C,C)):
  if b<a:b+=360
  p=[(center[0]+r*cos(i*pi/180),center[1]+r*sin(i*pi/180)) for i in [a+(b-a)*j/max(1,int((b-a)/2)) for j in range(max(1,int((b-a)/2))+1)]]
  self.line(p,color,w)
 def metalshape(self,p,inner=0):
  mask=Image.new("L",self.im.size);d=ImageDraw.Draw(mask);d.polygon(ps(p),fill=255)
  if inner:d.ellipse(bounds(C,C,inner,inner),fill=0)
  self.im.paste(self.metal,(0,0),mask);self.d=ImageDraw.Draw(self.im)
  self.line(p+[p[0]],self.p[0],2.6);self.line(p+[p[0]],self.p[2],.9)
 def band(self,r,w):
  mask=Image.new("L",self.im.size);d=ImageDraw.Draw(mask);d.ellipse(bounds(C,C,r,r),fill=255);d.ellipse(bounds(C,C,r-w,r-w),fill=0)
  self.im.paste(self.metal,(0,0),mask);self.d=ImageDraw.Draw(self.im)
  self.ell(C,C,r,r,outline=self.p[0],w=2);self.ell(C,C,r-2,r-2,outline=self.p[2],w=1);self.ell(C,C,r-w,r-w,outline=self.p[2],w=1)
 def gem(self,x,y,r,angle=0):
  p=[(x+r*cos((angle+a)*pi/180),y+r*sin((angle+a)*pi/180)) for a in [-90,0,90,180]]
  self.poly(p,self.p[3],self.p[2],1.3);self.poly([p[0],p[3],(x,y)],self.p[2]);self.poly([p[1],p[2],(x,y)],self.p[0]);self.line([p[0],(x,y),p[2]],self.p[2],.8)
 def rivet(self,x,y,r=3):
  self.ell(x,y,r,r,self.p[0],self.p[2],.8);self.ell(x-1,y-1,r*.37,r*.37,self.p[2])
 def finish(self,filename,hole):
  # Keep the center completely transparent so the player's own portrait is never covered.
  alpha=self.im.getchannel("A");ImageDraw.Draw(alpha).ellipse(bounds(C,C,hole,hole),fill=0);self.im.putalpha(alpha)
  self.im.resize((N,N),Image.Resampling.LANCZOS).save(OUT/filename,"WEBP",quality=91,method=6)
def frame(key):
 a=Art(PAL[key]);dark,mid,hi,accent=a.p
 if key=="classic":
  a.band(99,13)
  for ang in [-45,45,135,225]:
   x,y=polar(96,ang);a.rivet(x,y,4)
  for ang in range(0,360,15):a.line([polar(91,ang),polar(94,ang)],mid,1)
 elif key=="gold":
  verts=points(113,[-112.5,-67.5,-22.5,22.5,67.5,112.5,157.5,202.5])
  a.metalshape(verts,87);a.band(95,8)
  for ang in [-90,0,90,180]:
   p=[polar(107,ang-12),polar(118,ang-7),polar(118,ang+7),polar(107,ang+12),polar(99,ang+7),polar(99,ang-7)]
   a.metalshape(p);x,y=polar(108,ang);a.gem(x,y,5,ang)
  for ang in [-135,-45,45,135]:x,y=polar(103,ang);a.rivet(x,y,3)
 elif key=="aqua":
  a.metalshape(points(112,[-90,-30,30,90,150,210]),87);a.band(94,8)
  for ang in [-90,-30,30,90,150,210]:
   p=[polar(96,ang-12),polar(108,ang-16),polar(122,ang),polar(107,ang+9),polar(98,ang+11)]
   a.poly(p,mid,hi,1);a.poly([p[0],p[2],p[3]],accent);a.line([p[0],p[2]],hi,1.4)
  for ang in [-60,60,180]:a.arc(100,ang-17,ang+17,hi,2.1)
 elif key=="crimson":
  a.metalshape(points(118,[-90,-43,0,43,90,137,180,223]),87);a.band(95,8)
  for ang in [-135,-45,45,135]:
   p=[polar(92,ang-25),polar(107,ang-12),polar(124,ang-4),polar(115,ang+5),polar(99,ang+23)]
   a.poly(p,dark,hi,1);a.poly([p[1],p[2],p[3]],accent);a.line([p[0],p[2]],mid,2)
  for ang in [-90,0,90,180]:x,y=polar(103,ang);a.gem(x,y,8,ang)
 elif key=="titan":
  gear=[]
  for i in range(16):
   ang=i*22.5;gear.extend([polar(r,ang+delta) for r,delta in [(100,-10),(100,-7),(114,-6),(114,6),(100,7),(100,10)]])
  a.metalshape(gear,87);a.band(96,9)
  for ang in range(0,360,45):
   x,y=polar(104,ang);a.rivet(x,y,4)
   a.arc(98,ang-12,ang+12,dark,2.2)
  for ang in [-90,0,90,180]:
   a.line([polar(99,ang-9),polar(108,ang),polar(99,ang+9)],hi,2)
 elif key=="inferno":
  a.band(99,12)
  for i in range(14):
   ang=-90+i*360/14;r=120 if i%3==0 else 112
   p=[polar(92,ang-13),polar(104,ang-17),polar(r,ang-8),polar(105,ang+1),polar(115,ang+8),polar(98,ang+14)]
   a.poly(p,mid,dark,1.4);a.poly([p[0],p[2],p[3],p[5]],accent);a.line([p[0],p[2]],hi,1.4)
  a.arc(100,195,345,hi,2)
 elif key=="royal":
  a.band(98,12)
  for side in [-1,1]:
   for i in range(5):
    ang=(-135 if side<0 else -45)+side*i*14
    p=[polar(96,ang-10),polar(113,ang-7),polar(120,ang+2),polar(106,ang+9),polar(97,ang+7)]
    a.metalshape(p);x,y=polar(109,ang);a.gem(x,y,4)
  a.metalshape([(95,44),(90,19),(105,28),(116,12),(128,31),(140,12),(151,28),(166,19),(161,44),(145,42),(128,38),(111,42)])
  for x,y,r in [(128,29,8),(105,32,4),(151,32,4),(128,226,9)]:a.gem(x,y,r)
  a.arc(105,10,162,hi,2)
 elif key=="dragon":
  a.band(98,12)
  for i in range(22):
   ang=i*360/22
   p=[polar(92,ang-11),polar(112,ang-12),polar(121 if i%4==0 else 111,ang+2),polar(102,ang+12),polar(93,ang+9)]
   a.poly(p,mid,dark,1.5);a.poly([p[1],p[2],p[3]],accent);a.line([p[0],p[2]],hi,1)
  for side in [-1,1]:
   p=[(128+side*x,y) for x,y in [(49,57),(83,38),(114,18),(100,50),(111,70),(77,88),(63,72)]]
   a.metalshape(p);a.gem(128+side*82,59,5)
  a.gem(128,224,7)
 elif key=="storm":
  a.band(97,11)
  for ang in [-145,-55,35,125]:
   p=[polar(93,ang-22),polar(111,ang-16),polar(102,ang-4),polar(124,ang+3),polar(109,ang+5),polar(105,ang+20),polar(93,ang+9)]
   a.poly(p,mid,dark,1);a.line([p[0],p[1],p[2],p[3],p[4],p[5]],accent,4);a.line([p[0],p[1],p[2],p[3],p[4],p[5]],hi,1.1)
  for ang in [-90,0,90,180]:x,y=polar(100,ang);a.gem(x,y,5)
 else:
  a.band(99,12)
  for side in [-1,1]:
   for i in range(5):
    ang=(-5+i*18) if side>0 else (185-i*18)
    # Art-deco gilded wing feathers.
    p=[polar(92,ang-12),polar(104,ang-20),polar(124,ang-25),polar(118,ang+1),polar(103,ang+13),polar(93,ang+10)]
    a.metalshape(p);a.line([p[0],p[2]],hi,1)
  if key=="founder":
   a.metalshape([(128,3),(148,27),(141,48),(128,40),(115,48),(108,27)])
   a.gem(128,26,14)
   for ang in [-45,45,135,225]:x,y=polar(103,ang);a.gem(x,y,7,ang)
  else:
   a.metalshape([(91,45),(84,19),(108,31),(111,9),(128,26),(145,9),(148,31),(172,19),(165,45),(143,43),(128,41),(112,43)])
   for x,y,r in [(128,31,6),(105,36,4),(151,36,4)]:a.gem(x,y,r)
   for ang in [-40,40,140,220]:x,y=polar(106,ang);a.gem(x,y,6,ang)
  a.gem(128,226,10);a.arc(101,48,132,hi,2)
 a.finish("frame-"+key+".webp",86)
def ring(key):
 a=Art(PAL[key]);dark,mid,hi,accent=a.p
 # Effects live outside the portrait; every rank has a genuinely different contour.
 if key=="classic":
  for ang in [0,90,180,270]:
   a.arc(105,ang+8,ang+67,mid,2.2)
   x,y=polar(108,ang);a.rivet(x,y,3.5)
 elif key=="gold":
  for ang in range(0,360,30):
   p=[polar(103,ang-9),polar(113,ang),polar(103,ang+9),polar(99,ang)]
   a.poly(p,dark,hi,1);a.line([p[0],p[1],p[2]],accent,2)
  a.arc(106,0,360,mid,1)
 elif key=="aqua":
  for base in [0,180]:
   p=[polar(107+5*sin(i*pi/32),base+i*5.4) for i in range(32)]
   a.line(p,mid,7);a.line(p,accent,4);a.line(p,hi,1.2)
   for ang in [base+25,base+70,base+120]:x,y=polar(116,ang);a.ell(x,y,2.8,2.8,accent,hi,.6)
 elif key=="crimson":
  for ang in [-90,0,90,180]:
   p=[polar(102,ang-33),polar(114,ang-20),polar(114,ang+10),polar(102,ang+28)]
   a.line(p,dark,7);a.line(p,accent,3);a.line([polar(112,ang-10),polar(122,ang),polar(112,ang+10)],hi,1.5)
 elif key=="titan":
  for ang in range(0,360,60):
   p=[polar(101,ang-25),polar(112,ang-18),polar(112,ang+18),polar(101,ang+25)]
   a.line(p,mid,6);a.line(p,hi,1.5);x,y=polar(115,ang);a.rivet(x,y,3.6)
 elif key=="inferno":
  for base in [-95,25,145]:
   for i in range(24):
    ang=base+i*3.7;radius=105+4*sin(i*pi/24)
    a.arc(radius,ang,ang+4,mid,1.5+i*.24)
    if i>12:a.arc(radius,ang,ang+4,accent,1+i*.10)
   for i in range(3):
    ang=base+62+i*9
    p=[polar(103,ang-7),polar(119,ang-11),polar(111,ang+1),polar(118,ang+5),polar(104,ang+9)]
    a.poly(p,accent,mid,.9);a.line([p[0],p[1]],hi,1.2)
 elif key=="royal":
  for ang in range(0,360,45):
   a.arc(104,ang-17,ang+17,mid,2.5)
   x,y=polar(112,ang);a.gem(x,y,6 if ang%90==0 else 4,ang)
   x,y=polar(101,ang);a.ell(x,y,2,2,hi)
 elif key=="dragon":
  for ang in range(0,360,20):
   p=[polar(102,ang-10),polar(113,ang-7),polar(119,ang+3),polar(106,ang+10)]
   a.poly(p,mid,dark,.9);a.line([p[0],p[2]],hi,1.3)
  for ang in [-45,135]:
   x,y=polar(114,ang);a.gem(x,y,7,ang)
 elif key=="storm":
  for base in [-120,0,120]:
   p=[polar(107+[-1,8,-4,11,-1,6,-3,5][i%8],base+i*7.7) for i in range(15)]
   a.line(p,mid,7);a.line(p,accent,3.2);a.line(p,hi,1.2)
 elif key=="founder":
  for ang in [-90,0,90,180]:
   a.arc(106,ang-30,ang+30,mid,4)
   a.arc(108,ang-26,ang+26,hi,1.3)
   p=[polar(102,ang-14),polar(116,ang-6),polar(121,ang),polar(116,ang+6),polar(102,ang+14)]
   a.poly(p,dark,hi,1);x,y=polar(112,ang);a.gem(x,y,7,ang)
  for ang in [-135,-45,45,135]:x,y=polar(107,ang);a.ell(x,y,3,3,accent,hi,.7)
 else:
  for ang in range(0,360,22):
   p=[polar(103,ang-6),polar(121 if ang%44==0 else 114,ang),polar(103,ang+6)]
   a.poly(p,mid,hi,1);a.line([p[0],p[1]],accent,1.4)
  for ang in [-90,0,90,180]:x,y=polar(108,ang);a.gem(x,y,6,ang)
  a.arc(102,0,360,hi,1.4)
 a.finish("ring-"+key+".webp",98)
for key in PAL:frame(key);ring(key)
print("Generated",len(list(OUT.glob("*.webp"))),"cosmetics")
