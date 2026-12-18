# Puts the app screen on the phone in the stock gym photo used by the CoverGym still.
# Photo: https://www.pexels.com/photo/person-holding-black-smartphone-3912952/ (Pexels licence), saved as stock/big.jpg at w=4000.
# Screen: npx remotion still src/index.ts SiteClip cov/screen.png --frame=360
# Run: python3 scripts/cover-gym.py 168,222 545,190 706,985 300,1040   (phone face corners, TL TR BR BL, relative to 2500,1050)
# Then crop (2080,193,3400,2540), resize to 1080x1920, save as public/clips/cover-gym.jpg. Set S to your working folder.
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops
S='/tmp/claude-0/s/023759149768/scratchpad'
quad=[tuple(map(float,p.split(','))) for p in sys.argv[1:5]]   # TL TR BR BL in zoom coords
OX,OY=2500,1050
photo=Image.open(S+'/stock/big.jpg').convert('RGB')
scr=Image.open(S+'/cov/screen.png').convert('RGB')
SS=2  # supersample
w,h=scr.size
# rounded mask + thin black bezel in screen space
bez=26; r=150
face=Image.new('RGB',(w+2*bez,h+2*bez),(6,6,8)); face.paste(scr,(bez,bez))
m=Image.new('L',scr.size,0); ImageDraw.Draw(m).rounded_rectangle((0,0,w-1,h-1),r,fill=255)
inner=Image.new('RGB',scr.size,(6,6,8)); inner.paste(scr,(0,0),m); face.paste(inner,(bez,bez))
# soft diagonal glass sheen


fw,fh=face.size
fm=Image.new('L',face.size,0); ImageDraw.Draw(fm).rounded_rectangle((0,0,fw-1,fh-1),r+bez,fill=255)
dst=[((x+OX)*SS,(y+OY)*SS) for x,y in quad]; src=[(0,0),(fw,0),(fw,fh),(0,fh)]
A=[];B=[]
for (X,Y),(x,y) in zip(dst,src):
    A.append([X,Y,1,0,0,0,-x*X,-x*Y]); A.append([0,0,0,X,Y,1,-y*X,-y*Y]); B+= [x,y]
co=np.linalg.solve(np.array(A,float),np.array(B,float))
xs=[p[0] for p in dst]; ys=[p[1] for p in dst]
bx=(int(min(xs))-8,int(min(ys))-8,int(max(xs))+8,int(max(ys))+8)
size=(photo.width*SS,photo.height*SS)
# warp only within bbox: shift coefficients
def warp(img,resample):
    a,b,c,d,e,f,g,hh=co; x0,y0=bx[0],bx[1]
    co2=(a,b,c+a*x0+b*y0,d,e,f+d*x0+e*y0,g,hh)
    den=1+g*x0+hh*y0
    co2=(a/den,b/den,(c+a*x0+b*y0)/den,d/den,e/den,(f+d*x0+e*y0)/den,g/den,hh/den)
    return img.transform((bx[2]-bx[0],bx[3]-bx[1]),Image.PERSPECTIVE,co2,resample)
wf=warp(face,Image.BICUBIC); wm=warp(fm,Image.BICUBIC)
bw,bh=wf.size
wf=wf.resize((bw//SS,bh//SS),Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.7)); wm=wm.resize((bw//SS,bh//SS),Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.8))
photo.paste(wf,(bx[0]//SS,bx[1]//SS),wm)
photo.crop((2500,1050,3500,2250)).save(S+'/phone-zoom2.jpg',quality=92)
photo.save(S+'/cov/gym-comp.png')
