"""Find glitches in a rendered video: frames whose change from the previous frame is out of line with its neighbours
(scrambled frames, pops, loop jumps). Cuts inside the footage are flagged too; look at each flagged frame.
    python3 scripts/scan-jumps.py out/advent-day1.mp4 [more.mp4]"""
import subprocess, numpy as np, sys
bad=0
for f in sys.argv[1:]:
    raw=subprocess.run(["ffmpeg","-v","error","-i",f,"-vf","scale=108:192","-f","rawvideo","-pix_fmt","gray","-"],capture_output=True).stdout
    a=np.frombuffer(raw,np.uint8).reshape(-1,192,108).astype(float); df=np.abs(np.diff(a,axis=0)).mean(axis=(1,2)); print(f,len(a),"frames")
    for i in range(1,len(df)-1):
        m=(df[i-1]+df[i+1])/2
        if abs(df[i]-m)>2.5 and abs(df[i]-m)>0.35*max(m,1): print("  jump at",i+1,round(df[i-1],1),round(df[i],1),round(df[i+1],1)); bad+=1
print("flagged",bad)
