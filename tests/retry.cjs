const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const code=fs.readFileSync(__dirname+'/../docs/app.js','utf8')
async function check(first,count,success){
 let calls=0
 const ctx={api:'',until:0,msg(){},pause(){},console,AbortSignal,
   setTimeout(cb,ms){assert.equal(ms,3000);cb()},
   async fetch(){calls++;if(first instanceof Error)throw first
     return calls===1?first:new Response('mock',{headers:{'Content-Type':'audio/mpeg'}})}
 }
 vm.runInNewContext(code.slice(code.indexOf('async function importAudio'),code.indexOf('function run(')),ctx)
 const result=ctx.importAudio('sample')
 if(success)assert.equal((await result).size,4)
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
