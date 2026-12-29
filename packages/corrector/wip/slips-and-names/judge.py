"""judge.py <name>...   how many slips each model would catch, at the rate of wrong marks each pair may have"""
import sys, json, numpy as np
from load import *
told=np.load('told.npy'); near=np.load('near.npy',mmap_mode='r'); mean=np.load('mean.npy',mmap_mode='r'); start=np.load('start.npy'); text=np.load('text.npy',mmap_mode='r')
P=pairs(); n=np.diff(start); test=np.maximum((n//6),np.minimum(n,1)); W=words()
missed={(m[0],m[1]):m[3] for m in json.load(open('/tmp/slips_missed_pairs.json'))}
rng=np.random.default_rng(3)
P=[p for p in P if n[p[0]]>=12 and n[p[1]]>=12]
lt=[p for p in P if (W[p[0]],W[p[1]]) in missed]; rest=[P[i] for i in rng.choice(len(P),900,False)]
def feats(ix): return np.concatenate([told[near[ix].ravel()].reshape(len(ix),-1),mean[ix]],1).astype(np.float32)/127
def bar(lead,rate):
    lead=np.sort(lead)[::-1]; m=len(lead)
    if m*rate>=20: return float(lead[int(m*rate)])
    k=min(max(20,m//50),m-1)
    if k<1: return 1e9
    past=max(float((lead[:k]-lead[k]).mean()),0.13)
    return float(lead[k])+past*float(np.log(k/m/rate))
cache={}
def H(M,w,name):
    key=(name,w)
    if key not in cache:
        ix=np.arange(start[w],start[w]+test[w]); X=feats(ix); h=X@M['A']
        if M['bend']: h=np.maximum(h+M['a0'],0)
        cache[key]=(h,np.array(text[ix]))
    return cache[key]
for name in sys.argv[1:]:
    M=dict(np.load(f'model.{name}.npz')); cache.clear()
    res={}
    for tag,Q in (('missed',lt),('any',rest)):
        num=den=0; plain=[]; auc=[]
        for p in Q:
            r,c=p[0],p[1]
            hr,tr=H(M,r,name); hc,tc=H(M,c,name)
            du=M['U'][c]-M['U'][r]; db=M['b'][c]-M['b'][r]
            lr=hr@du+db; lc=hc@du+db
            lr_ed=lr[tr>0] if (tr>0).sum()>=12 else lr
            rate=min(0.0015,5e-5*2**((p[4]-p[3])/10))
            q=float((lc>bar(lr_ed,rate)).mean()); plain.append(q)
            wt=missed.get((W[r],W[c]),1); num+=q*wt; den+=wt
            auc.append(float((lc[:,None]>lr[None,:300]).mean()))
        res[tag]=(num/den,np.mean(plain),np.mean(auc),den)
    print(name,{k:tuple(round(float(x),3) for x in v) for k,v in res.items()},flush=True)
