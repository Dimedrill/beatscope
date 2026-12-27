const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const code=fs.readFileSync(__dirname+'/../docs/app.js','utf8')
const stem=vm.runInNewContext(code.slice(code.indexOf('function fileStem'),code.indexOf('async function importAudio'))+';fileStem',{TextEncoder})
const analysis={tempo:140.5,key:'F# минор'}
assert.equal(stem('Бит: "Ночь" / Demo','id',analysis),'Бит Ночь Demo - 140.5 BPM - F# минор')
assert.equal(stem('NUL','id',{}),'_NUL')
assert.equal(stem('???','id',{tempo:92}),'BeatScope-id - 92 BPM')
const long=stem('🎵'.repeat(100),'id',analysis)
assert.ok(Buffer.byteLength(long)<240 && long.endsWith(' - 140.5 BPM - F# минор'))
async function check(first,count,success){
 let calls=0
 const ctx={api:'',until:0,msg(){},pause(){},console,AbortSignal,
   setTimeout(cb,ms){assert.equal(ms,3000);cb()},
   async fetch(){calls++;if(first instanceof Error)throw first
     return calls===1?first:new Response('mock',{headers:{'Content-Type':'audio/mpeg'}})}
 }
 vm.runInNewContext(code.slice(code.indexOf('async function importAudio'),code.indexOf('function run(')),ctx)
 const result=ctx.importAudio('sample')
 if(success)assert.equal((await result).blob.size,4)
 else await assert.rejects(result)
 assert.equal(calls,count)
}
;(async()=>{
 await check(new TypeError(),2,false)
 await check(new Response('',{status:503}),2,true)
 await check(new Response('{"error":"download_error"}',{status:502}),2,true)
 for(const error of ['quota','access','limits','unavailable','private','rate_limited']){
   await check(new Response(JSON.stringify({error}),{status:error==='rate_limited'?429:502}),1,false)
 }
 console.log('PASS retry policy')
})()
