"""fit.py <name> <size> <bend 0|1> <seconds> [warm]   one shared model of which word a place calls for"""
import sys, time, json, numpy as np, scipy.sparse as sp
from load import *
name,d,bend,secs=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),float(sys.argv[4])
told=np.load('told.npy'); near=np.load('near.npy',mmap_mode='r'); mean=np.load('mean.npy',mmap_mode='r'); start=np.load('start.npy')
near=np.array(near); mean=np.array(mean)
P=pairs(); V=len(start)-1; n=np.diff(start); test=np.maximum((n//6),np.minimum(n,1))
R=np.array([p[0] for p in P]); C=np.array([p[1] for p in P])
ok=(n[R]-test[R]>=8)&(n[C]-test[C]>=8); R,C=R[ok],C[ok]; P=[p for p,k in zip(P,ok) if k]
F=PLACES*(DIM+COUNT)+DIM
rng=np.random.default_rng(5)
A=(rng.normal(0,0.05,(F,d))).astype(np.float32); U=rng.normal(0,0.05,(V,d)).astype(np.float32); b=np.zeros(V,np.float32); a0=np.full(d,0.1,np.float32)
mA=np.zeros_like(A); vA=np.zeros_like(A); m0=np.zeros_like(a0); v0=np.zeros_like(a0); gU=np.full_like(U,1e-3); gb=np.full_like(b,1e-3)
B=6144; t=0; t0=time.time(); run=0.7; log=0
def feats(ix):
    x=told[near[ix].ravel()].reshape(len(ix),-1)
    return np.concatenate([x,mean[ix]],1).astype(np.float32)*(1/127)
while True:
    el=time.time()-t0
    if el>secs: break
    lr=0.004*max(0.05,1-el/secs); lu=0.08*max(0.05,1-el/secs)
    k=rng.integers(0,len(R),B); flip=rng.random(B)<0.5
    w=np.where(flip,C[k],R[k]); o=np.where(flip,R[k],C[k])
    ix=start[w]+test[w]+(rng.random(B)*(n[w]-test[w])).astype(np.int64)
    X=feats(ix); H=X@A
    if bend: H+=a0; on=H>0; H*=on
    D=U[w]-U[o]; s=(H*D).sum(1)+b[w]-b[o]
    p=1/(1+np.exp(np.clip(s,-30,30))); loss=-np.log(np.maximum(1-p,1e-9)).mean(); run=run*0.98+loss*0.02
    g=p.astype(np.float32)
    GH=-(g[:,None]*D)
    if bend: GH*=on
    gA=X.T@GH/B+1e-5*A; g0=GH.mean(0)
    t+=1
    mA+=0.1*(gA-mA); vA+=0.001*(gA*gA-vA); A-=lr*(mA/(1-0.9**t))/(np.sqrt(vA/(1-0.999**t))+1e-7)
    if bend: m0+=0.1*(g0-m0); v0+=0.001*(g0*g0-v0); a0-=lr*(m0/(1-0.9**t))/(np.sqrt(v0/(1-0.999**t))+1e-7)
    S=sp.csr_matrix((np.concatenate([g,-g]),(np.concatenate([w,o]),np.arange(2*B)%B)),shape=(V,B))
    rows=np.unique(np.concatenate([w,o])); S=S[rows]
    GU=-(S@H)+2e-3*U[rows]; Gb=-np.asarray(S.sum(1)).ravel()
    gU[rows]+=GU*GU; gb[rows]+=Gb*Gb
    U[rows]-=lu*GU/np.sqrt(gU[rows]); b[rows]-=lu*Gb/np.sqrt(gb[rows])
np.savez(f'model.{name}.npz',A=A,U=U,b=b,a0=a0,bend=bend)
print(name,'steps',t,'uses',t*B,'loss',round(float(run),4),flush=True)
