// Match the onset envelope over several beats to refine a steady tempo.
function refine(y,t){
  if(!t)return t
  const env=[]
  for(let i=0;i+220<y.length;i+=220){
    let s=0
    for(let j=i;j<i+220;j++)s+=y[j]*y[j]
    env.push(Math.sqrt(s))
  }
  const flux=env.map((a,i)=>Math.max(0,a-(env[i-1]??a)))
  const period=60*44100/220/t
  const count=Math.min(12,Math.floor(flux.length/period*.55))
  if(count<3)return t
  const lag=count*period
  let best=.18,answer=t
  for(let k=Math.floor(lag*.977);k<=lag*1.023;k++){
    let xy=0,xx=0,yy=0
    for(let i=k;i<flux.length;i++){
      const a=flux[i],b=flux[i-k]
      xy+=a*b;xx+=a*a;yy+=b*b
    }
    const score=xy/Math.sqrt(xx*yy)
    if(score>best){best=score;answer=t*lag/k}
  }
  return Math.abs(Math.round(answer)-answer)<.12?Math.round(answer):answer
}
function hasHarmony(y,e){
  // Ignore weak side lobes. A single pitch class cannot establish a mode.
  const bins=new Float64Array(12), size=8192
  for(let i=0;i+size<=y.length;i+=size){
    const frame=e.arrayToVector(y.subarray(i,i+size))
    const win=e.Windowing(frame,true,size,'hann').frame
    const spec=e.Spectrum(win,size).spectrum
    const peaks=e.SpectralPeaks(spec,.00001,1800,12,75,'magnitude',44100)
    const {frequencies:f,magnitudes:m}=peaks
    for(let j=0;j<m.size();j++){
      if(m.get(j)<m.get(0)*.15)break
      const pitch=Math.round(69+12*Math.log2(f.get(j)/440))
      bins[pitch%12]+=m.get(j)
    }
    for(const v of [f,m,spec,win,frame])v.delete()
  }
  bins.sort()
  return bins[9]>bins[11]*.055
}
function analyze(x,e,progress=()=>{}){
  const sr=44100, keys={}, votes=[]
  const n=Math.min(5,Math.max(1,Math.floor(x.length/(sr*15))))
  const size=Math.min(28*sr,Math.floor(x.length/n))
  if(size<sr*5)return {}
  for(let i=0;i<n;i++){
    progress(i+1,n)
    const start=Math.floor((i+.5)*x.length/n-size/2)
    const y=x.subarray(start,start+size)
    let energy=0
    for(const a of y)energy+=a*a
    if(energy/y.length<1e-9)continue
    const v=e.arrayToVector(y)
    try{
      const r=e.RhythmExtractor2013(v,208,'multifeature',55)
      const ticks=r.ticks,m=ticks.size()
      // Fit a line to the central beat grid to reduce quantization error.
      let xy=0,xx=0
      for(let j=1;j<m-1;j++){
        const d=j-(m-1)/2
        xy+=d*ticks.get(j)
        xx+=d*d
      }
      const fit=60*xx/xy
      if(m>=5&&r.bpm>0)votes.push([refine(y,Math.abs(fit-r.bpm)<1.5?fit:r.bpm),1+Math.min(1,r.confidence/4)])
      for(const a of [ticks,r.estimates,r.bpmIntervals])a.delete()
      const other=e.PercivalBpmEstimator(v,1024,2048,128,128,210,55,44100).bpm
      if(other>0)votes.push([refine(y,other),1])
      if(!hasHarmony(y,e))continue
      for(const profile of ['bgate','edma','krumhansl']){
        const k=e.KeyExtractor(v,true,4096,2048,36,3500,60,45,.2,profile,44100)
        const label=k.key+(k.scale==='minor'?' минор':' мажор')
        if(k.strength>.25)keys[label]=(keys[label]||0)+k.strength**2
      }
    }finally{v.delete()}
  }
  const ranked=Object.entries(keys).sort((a,b)=>b[1]-a[1])
  const score=t=>votes.reduce((s,[u,w])=>s+w*(Math.abs(u/t-1)<.018?1:Math.min(Math.abs(2*u/t-1),Math.abs(u/t/2-1))<.018?.45:0),0)
  const best=votes.sort((a,b)=>score(b[0])-score(a[0]))[0]?.[0]
  const near=votes.filter(([v])=>Math.abs(v/best-1)<.018).sort((a,b)=>a[0]-b[0])
  let mass=near.reduce((s,v)=>s+v[1],0)/2
  const tempo=near.find(v=>(mass-=v[1])<=0)?.[0]
  return {tempo:tempo&&Math.round(tempo*10)/10,weak:near.length<votes.length*.6,
    key:ranked[0]?.[0],alternative:ranked[1]?.[1]>ranked[0]?.[1]*.32?ranked[1][0]:null}
}
if(typeof module!=='undefined')module.exports=analyze


