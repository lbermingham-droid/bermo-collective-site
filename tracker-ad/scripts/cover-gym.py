# Puts the app screen on the phone in the stock gym photo used by the CoverGym still,
# as a current all-screen phone, lit to match the photo.
# Photo: https://www.pexels.com/photo/person-holding-black-smartphone-3912952/ (Pexels licence), saved as $S/stock/big.jpg at w=4000.
# Screen: npx remotion still src/index.ts SiteClip $S/cov/screen.png --frame=360
# Run: python3 scripts/cover-gym.py <working folder> <output jpg>
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops
S, OUT = sys.argv[1], sys.argv[2]
quad=[(168,222),(545,190),(706,985),(300,1040)]   # phone face corners TL TR BR BL, relative to OX,OY
OX,OY=2500,1050
photo=Image.open(S+'/stock/big.jpg').convert('RGB')
scr=Image.open(S+'/cov/screen.png').convert('RGB')
w,h=scr.size; bez=20; r=150
# screen in the photo's light: lifted blacks, a little less contrast, a touch of the room's violet
a=np.asarray(scr).astype(float)/255
a=0.04+a*0.90; a=a*np.array([0.97,0.95,1.0]); a=a*0.94+np.array([0.55,0.35,0.85])*0.035
scr=Image.fromarray((np.clip(a,0,1)*255).astype('uint8'))
face=Image.new('RGB',(w+2*bez,h+2*bez),(5,5,7))
m=Image.new('L',scr.size,0); ImageDraw.Draw(m).rounded_rectangle((0,0,w-1,h-1),r,fill=255)
face.paste(scr,(bez,bez),m)
d=ImageDraw.Draw(face)                                   # dynamic island with a lens
iw,ih=330,96; ix=(face.width-iw)//2; iy=bez+34
d.rounded_rectangle((ix,iy,ix+iw,iy+ih),ih//2,fill=(2,2,3)); d.ellipse((ix+iw-78,iy+26,ix+iw-34,iy+70),fill=(14,18,34))
fw,fh=face.size
# glass: a soft reflection of the lights behind the camera, strongest at the top left, and a darker far edge
gl=Image.new('L',face.size,0); g=ImageDraw.Draw(gl)
g.polygon([(0,0),(fw*0.62,0),(fw*0.10,fh*0.55),(0,fh*0.62)],fill=255)
gl=gl.filter(ImageFilter.GaussianBlur(170))
face=Image.composite(Image.new('RGB',face.size,(214,205,255)),face,gl.point(lambda v:int(v*0.20)))
sh=Image.linear_gradient('L').rotate(90,expand=True).resize(face.size)      # left bright -> right dark
face=Image.composite(Image.new('RGB',face.size,(0,0,10)),face,sh.point(lambda v:int((255-v)*0.14)))
fm=Image.new('L',face.size,0); ImageDraw.Draw(fm).rounded_rectangle((0,0,fw-1,fh-1),r+bez,fill=255)
SS=2
dst=[((x+OX)*SS,(y+OY)*SS) for x,y in quad]; src=[(0,0),(fw,0),(fw,fh),(0,fh)]
A=[];B=[]
for (X,Y),(x,y) in zip(dst,src):
    A.append([X,Y,1,0,0,0,-x*X,-x*Y]); A.append([0,0,0,X,Y,1,-y*X,-y*Y]); B+=[x,y]
co=np.linalg.solve(np.array(A,float),np.array(B,float))
xs=[p[0] for p in dst]; ys=[p[1] for p in dst]
bx=(int(min(xs))-8,int(min(ys))-8,int(max(xs))+8,int(max(ys))+8)
def warp(img):
    a,b,c,d_,e,f,g_,hh=co; x0,y0=bx[0],bx[1]; den=1+g_*x0+hh*y0
    co2=(a/den,b/den,(c+a*x0+b*y0)/den,d_/den,e/den,(f+d_*x0+e*y0)/den,g_/den,hh/den)
    return img.transform((bx[2]-bx[0],bx[3]-bx[1]),Image.PERSPECTIVE,co2,Image.BICUBIC)
wf=warp(face); wm=warp(fm); bw,bh=wf.size
wf=wf.resize((bw//SS,bh//SS),Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.9)); wm=wm.resize((bw//SS,bh//SS),Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.0))
# the photo's own grain, so the screen is not cleaner than the picture around it
rng=np.random.default_rng(3); n=rng.normal(0,3.2,(wf.height,wf.width,1))
wf=Image.fromarray(np.clip(np.asarray(wf).astype(float)+n,0,255).astype('uint8'))
px,py=bx[0]//SS,bx[1]//SS
# the screen's blue light on the hand and case next to it
glow=Image.new('L',photo.size,0); glow.paste(wm,(px,py)); glow=glow.filter(ImageFilter.GaussianBlur(38))
photo=Image.composite(ImageChops.screen(photo,Image.new('RGB',photo.size,(40,56,170))),photo,glow.point(lambda v:int(v*0.55)))
photo.paste(wf,(px,py),wm)
photo.crop((2500,1050,3500,2250)).save(S+'/phone-zoom2.jpg',quality=92)
photo.save(OUT if OUT.endswith('.png') else S+'/cov/gym-comp.png')
