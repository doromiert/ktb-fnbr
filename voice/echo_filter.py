"""Estimate speaker delay and sparse room reflections from a bounded voice turn."""
import numpy as np

def clean(mic,reference):
    if min(len(mic),len(reference))<6400:
        return mic
    x=np.frombuffer(reference,dtype='<i2').astype(float)
    y=np.frombuffer(mic,dtype='<i2').astype(float)
    if np.max(np.abs(x))<64:
        return mic
    # Fit on differenced audio to keep bass and sustained notes from dominating.
    x-=x.mean()
    dx=np.diff(x,prepend=0.)
    dy=np.diff(y,prepend=0.)
    size=1 << (len(x)+len(y)-1).bit_length()
    ref=np.fft.rfft(dx,size).conj()
    # Allow for different PipeWire startup times and up to 600ms of wireless lag.
    lags=np.arange(-min(1600,len(x)//3),min(9600,len(y)//2))
    power=np.r_[0.,np.cumsum(dx*dx)]
    energy=power[np.minimum(len(x),len(y)-lags)]-power[np.maximum(0,-lags)]
    if energy.max()<1.:return mic
    norm=np.sqrt(np.maximum(energy,energy.max()*.1))
    out=y.copy()
    for i in range(12):
        corr=np.fft.irfft(np.fft.rfft(dy,size)*ref,size)[lags]
        score=np.abs(corr)/norm
        k=score.argmax()
        if score[k] < (.065 if not i else .035)*np.sqrt(np.sum(dy*dy)) or energy[k]<1:
            break
        lag=lags[k]
        gain=np.clip(corr[k]/energy[k],-3.,3.)
        a,b=max(0,lag),max(0,-lag)
        count=min(len(x)-b,len(y)-a)
        dy[a:a+count]-=gain*dx[b:b+count]
        out[a:a+count]-=gain*x[b:b+count]
    # Avoid amplifying a bad fit, e.g. after a device switch.
    if np.sum(out*out)>=np.sum(y*y):return mic
    return np.clip(np.rint(out),-32768,32767).astype('<i2').tobytes()
