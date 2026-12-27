const $=q=>document.querySelector(q), msg=t=>$('#status').textContent=t
const audio=$('audio'), file=$('#file'),url=$('#url'),go=$('#go'),save=$('#save')
let local=false, format='MP3', track,selected,base
const pages=location.hostname.endsWith('.github.io')
const api=pages?'https://beatscope-dimedrill.onrender.com':''
let busy=false,previous=null,until=0,timer
const pauseKey='beatscope.pause'
try{until=Number(localStorage.getItem(pauseKey))||0}catch{}
const countdown=document.createElement('div')
countdown.id='countdown'
go.after(countdown)
function refresh(){
 clearTimeout(timer)
 const left=Math.max(0,Math.ceil((until-Date.now())/1000))
 go.disabled=busy||(!local&&left>0)
 countdown.hidden=local||!left
 if(!countdown.hidden){
   const clock=[Math.floor(left/60),left%60].map(v=>String(v).padStart(2,'0')).join(':')
   countdown.textContent='Следующая попытка через '+clock+' · Файлы доступны сейчас'
   timer=setTimeout(refresh,1000)
 }
}
function pause(seconds){
 until=Date.now()+seconds*1000
 try{localStorage.setItem(pauseKey,String(until))}catch{}
 refresh()
}
addEventListener('storage',e=>{if(e.key===pauseKey){until=Number(e.newValue)||0;refresh()}})
function reset(){
 msg('');track=null;audio.pause();URL.revokeObjectURL(audio.src);audio.removeAttribute('src');$('article').hidden=true
}
function mode(v){
 reset();local=v;$('#local').classList.toggle('on',v);$('#tube').classList.toggle('on',!v)
 $('#urlbox').hidden=v;$('#drop').hidden=!v;url.disabled=v
 $('#notice').textContent=v?'Файл обрабатывается в браузере и остаётся на устройстве.':'Используй только свои видео или те, которые разрешено скачивать.'
 refresh()
}
$('#local').onclick=()=>mode(true)
$('#tube').onclick=()=>mode(false)
mode(false)
url.oninput=reset
$('#paste').onclick=async()=>{
 try{url.value=(await navigator.clipboard.readText()).trim();reset()}catch{url.focus();msg('Вставь ссылку вручную из буфера обмена.')}
}
function pick(f){if(f&&!go.disabled){reset();selected=f;$('#name').textContent=f.name}}
file.onchange=()=>pick(file.files[0])
$('#drop').ondragover=e=>e.preventDefault()
$('#drop').ondrop=e=>{e.preventDefault();pick(e.dataTransfer.files[0])}
for(const btn of document.querySelectorAll('.formats button'))btn.onclick=()=>{
 $('.formats .on').classList.remove('on');btn.classList.add('on');format=btn.textContent;save.textContent='Скачать '+format
}
function lock(v){
 busy=v
 for(const el of document.querySelectorAll('section button,section input'))el.disabled=v
 url.disabled=v||local
 refresh()
}
async function source(){
 if(local){
   if(!selected)throw 'Выбери файл для анализа.'
   if(selected.size>80*1024**2)throw 'Максимальный размер файла — 80 МБ.'
   base=selected.name.replace(/\.[^.]+$/,'')
   return selected
 }
 let u
 try{u=new URL(url.value)}catch{throw 'Вставь ссылку на видео YouTube.'}
 const host=u.hostname.replace(/^(www|m|music)\./,'')
 const id=host==='youtu.be'?u.pathname.slice(1):host==='youtube.com'?(u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1]):''
 if(!/^[\w-]{11}$/.test(id||''))throw 'Нужна ссылка на один ролик YouTube.'

 base='BeatScope-'+id
 if(previous?.id===id)return previous.blob
 msg('Жду очередь и получаю аудио… После простоя запуск может занять до двух минут.')
 const r=await fetch(api+'/api/audio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id}),signal:AbortSignal.timeout(340000)}).catch(()=>null)
 if(!r?.ok){
   const detail=r && await r.json().catch(()=>({}))
   const reason=detail?.error
   if(r?.status===429||reason==='rate_limited'){
     pause(Number(r.headers.get('Retry-After'))||detail?.retryAfter||60)
     throw reason==='rate_limited'?'YouTube временно ограничил запросы. После паузы нажми «Анализировать».':'Очередь заполнена. Повтори попытку после паузы.'
   }
   const explanation={
     quota:'Исчерпан бесплатный лимит загрузок.',
     access:'Сервис загрузки требует настройки доступа.',
     verification:'YouTube требует подтверждения входа на сервере.',
     denied:'YouTube отклонил запрос сервера.',
     limits:'Нужен ролик до 10 минут с аудиодорожкой до 32 МБ.',
     format:'У ролика нет доступной дорожки M4A.',
     private:'Ролик закрыт для общего доступа.',
     unavailable:'Ролик недоступен на YouTube.'
   }
   throw (explanation[reason]||'Не удалось получить аудио с YouTube.')+' Можно выбрать «Загрузить файл» и открыть оригинал, в том числе MP4.'
 }
 const blob=await r.blob()
 previous={id,blob}
 return blob
}
function run(data){
 return new Promise((ok,fail)=>{
   const w=new Worker('worker.js?v=2')
   w.onerror=e=>{console.error(e.message);w.terminate();fail('Ошибка обработки. Попробуй более короткий файл.')}
   w.onmessage=({data})=>{if(data.msg)return msg(data.msg);w.terminate();ok(data.result)}
   w.postMessage(data,data.x?[data.x.buffer]:[])
 })
}
$('form').onsubmit=async ev=>{
 ev.preventDefault()
 if(busy||(!local&&Date.now()<until))return
 reset();lock(true)
 try{
   const blob=await source()
   msg('Читаю аудиодорожку…')
   track=await new OfflineAudioContext(2,1,44100).decodeAudioData(await blob.arrayBuffer())
   if(track.duration>600)throw 'Выбери запись до 10 минут.'
   const x=track.getChannelData(0).slice()
   if(track.numberOfChannels>1){
     const y=track.getChannelData(1)
     for(let i=0;i<x.length;i++)x[i]=(x[i]+y[i])/2
   }
   const r=await run({x})
   msg(r.tempo||r.key?'':'Недостаточно данных. Попробуй фрагмент с мелодией и ударными от 15 секунд.')
   $('#bpm').textContent=r.tempo?r.tempo+' BPM':'—'
   $('#alt').textContent=r.tempo?(r.weak?'Проверь также ':'Другой счёт · ')+ +(r.tempo*(r.tempo>=110?.5:2)).toFixed(2)+' BPM':''
   $('#key').textContent=r.key||'—'
   $('#second').textContent=r.alternative?'Возможно '+r.alternative:r.key?'':'Недостаточно гармонических данных'
   $('#title').textContent=base;audio.src=URL.createObjectURL(blob)
   save.textContent='Скачать '+format;$('article').hidden=false
   $('article').scrollIntoView({behavior:'smooth',block:'nearest'})
 }catch(e){msg(typeof e==='string'?e:'Не получилось прочитать аудио. Попробуй MP3 или WAV.');if(!local){const b=document.createElement('button');b.textContent='Выбрать файл с устройства';b.className='fallback';b.onclick=()=>{mode(true);file.click()};document.getElementById('status').append(b)}console.error(e)}
 finally{lock(false)}
}
save.onclick=async()=>{
 lock(true);msg('Подготовка файла…')
 try{
   const ch=Array.from({length:Math.min(2,track.numberOfChannels)},(_,i)=>track.getChannelData(i))
   const a=document.createElement('a')
   const original=!local&&format==='MP3'&&previous?.blob.type==='audio/mpeg'
   a.href=URL.createObjectURL(original?previous.blob:await run({format,ch}));a.download=base+'.'+format.toLowerCase();a.click()
   setTimeout(()=>URL.revokeObjectURL(a.href),60000);msg('')
 }catch{msg('Не удалось сохранить файл. Попробуй другой формат.')}finally{lock(false)}
}
function show(html){$('#info').innerHTML=html;$('dialog').showModal()}
$('#close').onclick=()=>$('dialog').close()
$('#help').onclick=()=>show('<h2>Как это работает</h2>Выбери свой файл или укажи ссылку на доступный ролик до 10 минут. Нажми «Анализировать». После анализа можно прослушать запись и скачать MP3 (из ссылки — исходный MP3, при конвертации — 320 кбит/с) или WAV (16 бит, 44,1 кГц).<br><br>Для точности используй запись с чётким ритмом и гармонией. Темп 70 и 140 BPM может описывать один бит при разном счёте. Если тональность меняется, проверь куплет и припев отдельно.')
$('#about').onclick=()=>show('<h2>Обработка данных</h2>Анализ и экспорт выполняются на устройстве. Для импорта сервер передаёт публичную ссылку в Apify загрузчику coder2077. Ссылка и результат могут сохраняться в истории Apify. Не вводи приватные ссылки. Хостинг может вести журналы запросов.<br><br>Анализ · <a href="https://essentia.upf.edu/">Essentia</a><br>MP3 · <a href="https://lame.sourceforge.net/">LAME</a><br><a href="https://github.com/Dimedrill/beatscope">Исходный код и лицензии</a>')
function draw(){
 const c=$('canvas'),g=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight
 c.width=w*2;c.height=h*2;g.scale(2,2)
 for(let side of [0,1]){
   const glow=g.createRadialGradient(w*side,h*.54,0,w*side,h*.54,w*.32)
   glow.addColorStop(0,'#a4fc3619');glow.addColorStop(1,'#a4fc3600')
   g.fillStyle=glow;g.fillRect(0,0,w,h)
   for(let j=0;j<90;j++){
     let f=j/90
     g.beginPath()
     for(let x=0;x<w*.46;x+=2){
       const t=x/w*14
       const y=.53+.19*Math.sin(t*1.35+f*2.7+side*2.8-2.1)+.09*Math.sin(t*2.3-f*3+side)+.18*(f-.5)
       g.lineTo(side?w-x:x,h*(.54+(y-.54)*(1-x/w*2)))
     }
     g.strokeStyle='rgba(186,255,68,'+((w<750?.06:.32)*(.35+.65*Math.sin(f*3.14)))+')'
     g.lineWidth=.8;g.stroke()
   }
 }
}
onresize=draw;draw()
