"""One table of all the uses, shuffled within each word, on disk for the fits to share."""
import numpy as np, time
from load import *
t0=time.time()
told,near,mean,word,text=load()
rng=np.random.default_rng(1)
order=rng.permutation(len(word)); order=order[np.argsort(word[order],kind='stable')]
np.save('told.npy',told); np.save('near.npy',near[order]); np.save('mean.npy',mean[order]); np.save('text.npy',text[order])
V=len(words()); start=np.searchsorted(word[order],np.arange(V+1)); np.save('start.npy',start)
n=np.diff(start); print(told.shape,len(word),'uses; per word: least',n.min(),'tenth',np.percentile(n,10),'median',np.median(n),time.time()-t0)
