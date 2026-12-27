const analyze=require('../docs/analyze')
const E=require('../docs/vendor/essentia.js-core.umd.min')
const e=new E(require('../docs/vendor/essentia-wasm.umd'))
const assert=require('node:assert/strict')
assert.ok(!analyze(new Float32Array(441000),e).tempo)
for(const [tempo,root,third,label] of [[90,57,3,'A минор'],[120,60,4,'C мажор'],[140,62,3,'D минор'],[165,55,4,'G мажор']]){
 const x=Float32Array.from({length:44100*18},(_,i)=>{
   const t=i/44100,beat=t%(60/tempo)
   return .55*Math.sin(beat*420)*Math.exp(-beat*38)+[0,third,7,12].reduce((s,j)=>s+.1*Math.sin(t*2*Math.PI*440*2**((root+j-69)/12)),0)*Math.exp(-beat*2)
 })
 const r=analyze(x,e)
 console.log(tempo,label,r)
 if(![1,.5,2].some(f=>Math.abs(r.tempo*f-tempo)<1)||label!==r.key)process.exitCode=1
}


const tone=Float32Array.from({length:441000},(_,i)=>Math.sin(i*.062)*Math.exp(-(i%22050)/800))
const result=analyze(tone,e)
assert.equal(result.tempo,120)
assert.ok(!result.key)
