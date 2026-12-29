import numpy as np, os, json
HERE=os.path.dirname(os.path.abspath(__file__))
DIM,COUNT,PLACES=96,44,6
KIND=np.dtype([('word','<u4'),('near','<u4',6),('mean','i1',DIM)])
TEXTS=['c4','wiki','gut']
def words(): return open(f'{HERE}/words.txt').read().split('\n')[:-1]
def load(sub=''):
    told=[];near=[];mean=[];word=[];text=[];first=0
    for t,name in enumerate(TEXTS):
        d=f'{HERE}{sub}/{name}'
        v=np.fromfile(f'{d}/rows.vector',np.int8).reshape(-1,DIM)
        s=np.fromfile(f'{d}/rows.share',np.uint8).reshape(-1,COUNT).astype(np.int8)
        told.append(np.concatenate([v,s],1))
        u=np.memmap(f'{d}/uses.bin',KIND,'r')
        near.append(u['near'].astype(np.int32)+first); mean.append(np.array(u['mean'])); word.append(np.array(u['word']).astype(np.int32)); text.append(np.full(len(u),t,np.int8))
        first+=len(v)
    return np.concatenate(told),np.concatenate(near),np.concatenate(mean),np.concatenate(word),np.concatenate(text)
def pairs(least=7.0):
    W={w:i for i,w in enumerate(words())}
    out=[]
    for l in open(f'{HERE}/kin.tsv'):
        r,c,cost,fr,fc,k=l.rstrip('\n').split('\t')
        u=int(fc)/10-int(cost)*0.24
        if u>=least and r in W and c in W: out.append((W[r],W[c],int(cost),int(fr),int(fc),k,u))
    return out
