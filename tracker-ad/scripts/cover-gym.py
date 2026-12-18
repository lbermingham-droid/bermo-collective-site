# Replaces the old phone in the stock gym photo with the reel's current phone (body and
# screen together, so the screen always sits true in its frame), lit to match the photo.
# Photo: https://www.pexels.com/photo/person-holding-black-smartphone-3912952/ (Pexels licence), saved as <work>/stock/big.jpg at w=4000.
# Phone: npx remotion still src/index.ts PhoneFlat <work>/cov/phone-flat.png --image-format=png
# Run: python3 scripts/cover-gym.py <work folder>   -> <work>/cov/gym-comp.png
import sys, numpy as np
from PIL import Image, ImageFilter, ImageChops
S=sys.argv[1]
OX,OY=2500,1050
quad=[(114,223),(554,148),(728,1008),(290,1064)]          # outer corners of the old phone's case, TL TR BR BL
if len(sys.argv)>2: quad=[tuple(map(float,p.split(','))) for p in sys.argv[2:6]]
photo=Image.open(S+'/stock/big.jpg').convert('RGB')
ph=Image.open(S+'/cov/phone-flat.png').convert('RGBA').crop((40,40,1140,2211))
a=np.asarray(ph).astype(float)/255; rgb=a[...,:3]
rgb=0.035+rgb*0.90; rgb=rgb*np.array([0.97,0.95,1.0])*0.95+np.array([0.55,0.35,0.85])*0.03   # the room's light
ph=Image.fromarray((np.clip(np.dstack([rgb,a[...,3]]),0,1)*255).astype('uint8'),'RGBA')
fw,fh=ph.size; SS=2
dst=[((x+OX)*SS,(y+OY)*SS) for x,y in quad]; src=[(0,0),(fw,0),(fw,fh),(0,fh)]
A=[];B=[]
for (X,Y),(x,y) in zip(dst,src):
    A.append([X,Y,1,0,0,0,-x*X,-x*Y]); A.append([0,0,0,X,Y,1,-y*X,-y*Y]); B+=[x,y]
co=np.linalg.solve(np.array(A,float),np.array(B,float))
xs=[p[0] for p in dst]; ys=[p[1] for p in dst]
bx=(int(min(xs))-8,int(min(ys))-8,int(max(xs))+8,int(max(ys))+8)
a_,b_,c_,d_,e_,f_,g_,h_=co; x0,y0=bx[0],bx[1]; den=1+g_*x0+h_*y0
co2=(a_/den,b_/den,(c_+a_*x0+b_*y0)/den,d_/den,e_/den,(f_+d_*x0+e_*y0)/den,g_/den,h_/den)
w=ph.transform((bx[2]-bx[0],bx[3]-bx[1]),Image.PERSPECTIVE,co2,Image.BICUBIC)
w=w.resize((w.width//SS,w.height//SS),Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.9))
rng=np.random.default_rng(3); arr=np.asarray(w).astype(float); arr[...,:3]+=rng.normal(0,3.0,(w.height,w.width,1))
w=Image.fromarray(np.clip(arr,0,255).astype('uint8'),'RGBA')
px,py=bx[0]//SS,bx[1]//SS
glow=Image.new('L',photo.size,0); glow.paste(w.getchannel('A'),(px,py)); glow=glow.filter(ImageFilter.GaussianBlur(34))
photo=Image.composite(ImageChops.screen(photo,Image.new('RGB',photo.size,(36,50,150))),photo,glow.point(lambda v:int(v*0.45)))
photo.paste(w,(px,py),w)
photo.crop((2500,1050,3500,2250)).save(S+'/phone-zoom2.jpg',quality=92)
photo.save(S+'/cov/gym-comp.png')
