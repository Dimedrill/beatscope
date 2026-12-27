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
      if(m>=5&&r.bpm>0)votes.push([Math.abs(fit-r.bpm)<1.5?fit:r.bpm,1+Math.min(1,r.confidence/4)])
      for(const a of [ticks,r.estimates,r.bpmIntervals])a.delete()
      const other=e.PercivalBpmEstimator(v,1024,2048,128,128,210,55,44100).bpm
      if(other>0)votes.push([other,1])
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
