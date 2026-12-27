var exports={}
importScripts('analyze.js?v=2')
function encode(ch,format){
 const n=ch.length,len=ch[0].length
 const pcm=x=>Math.round(Math.max(-1,Math.min(1,x))*32767)
 if(format==='MP3'){
   importScripts('vendor/lamejs.iife.js')
   const encoder=new lamejs.Mp3Encoder(n,44100,320),parts=[]
   for(let i=0;i<len;i+=11520){
     parts.push(encoder.encodeBuffer(...ch.map(a=>Int16Array.from(a.subarray(i,i+11520),pcm))))
     if(i%115200===0)postMessage({msg:'Кодирование MP3 · '+Math.floor(100*i/len)+'%'})
   }
   return new Blob([...parts,encoder.flush()],{type:'audio/mpeg'})
 }
 const bytes=len*n*2,buf=new ArrayBuffer(44+bytes),view=new DataView(buf)
 const str=(i,s)=>[...s].forEach((a,j)=>view.setUint8(i+j,a.charCodeAt(0)))
 str(0,'RIFF');str(8,'WAVEfmt ');str(36,'data')
 for(const [i,v] of [[4,bytes+36],[16,16],[24,44100],[28,88200*n],[40,bytes]])view.setUint32(i,v,true)
 for(const [i,v] of [[20,1],[22,n],[32,n*2],[34,16]])view.setUint16(i,v,true)
 for(let i=0;i<len;i++)for(let j=0;j<n;j++)view.setInt16(44+2*(n*i+j),pcm(ch[j][i]),true)
 return new Blob([buf],{type:'audio/wav'})
}
onmessage=({data})=>{
 if(data.format)return postMessage({result:encode(data.ch,data.format)})
 importScripts('vendor/essentia-wasm.umd.js','vendor/essentia.js-core.umd.min.js')
 const e=new Essentia(Module)
 postMessage({result:analyze(data.x,e,(i,n)=>postMessage({msg:'Анализ ритма и гармонии · '+i+' из '+n}))})
}

