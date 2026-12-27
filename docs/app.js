const $=q=>document.querySelector(q), msg=t=>$('#status').textContent=t
const audio=$('audio'), file=$('#file'),url=$('#url'),go=$('#go'),save=$('#save')
let local=false, format='MP3', track,selected,base,filename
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
const intro=$('main p').textContent
function mode(v){
 reset();local=v;$('#local').classList.toggle('on',v);$('#tube').classList.toggle('on',!v)
 $('#urlbox').hidden=v;$('#drop').hidden=!v;url.disabled=v
 $('.row').hidden=save.hidden=v
 audio.controlsList?.toggle('nodownload',v)
 $('main p').textContent=v?'Узнай BPM и тональность своего файла':intro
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
function updateQuality(){
 const label=$('#quality')
 label.hidden=local||!previous
 if(label.hidden)return
 const mp3=previous.blob.type==='audio/mpeg'
 const output=format==='WAV'?'WAV · 16 бит · 44,1 кГц':mp3?'MP3 без перекодирования':'MP3 · 320 кбит/с'
 label.textContent=(mp3?'Источник MP3':'Источник M4A')+' → '+output
}
for(const btn of document.querySelectorAll('.formats button'))btn.onclick=()=>{
 $('.formats .on').classList.remove('on');btn.classList.add('on');format=btn.textContent;updateQuality();save.textContent='Скачать '+format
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

 if(previous?.id!==id){
   msg('Жду очередь и получаю аудио… После простоя запуск может занять до двух минут.')
   previous={id,...await importAudio(id)}
 }
 base=previous.title||'BeatScope-'+id
 return previous.blob
}
function fileStem(title,id,{tempo,key}){
 const suffix=[tempo&&tempo+' BPM',key].filter(Boolean).map(s=>' - '+s).join('')
 const clean=title.replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]+/g,' ')
   .replace(/\s+/g,' ').trim().replace(/^[. ]+|[. ]+$/g,'')
 // Leave room for the analysis and extension even with multibyte titles.
 const utf8=new TextEncoder()
 let name='',bytes=utf8.encode(suffix).length
 for(const char of clean){
   bytes+=utf8.encode(char).length
   if(bytes>235)break
   name+=char
 }
 name=name.replace(/[. ]+$/g,'')||'BeatScope-'+id
 if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name))name='_'+name
 return name+suffix
}
async function importAudio(id,retry=true){
 let r,reason
 try{
   r=await fetch(api+'/api/audio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id}),signal:AbortSignal.timeout(340000)})
   if(r.ok){
     const data=await r.blob()
     if(data.size&&!data.type.startsWith('text/')){
       let title=''
       try{title=decodeURIComponent(r.headers.get('X-Video-Title')||'').trim()}catch{}
       return {blob:data,title}
     }
     reason='invalid_audio'
   }else{
     const detail=await r.json().catch(()=>({}))
     reason=detail?.error
     if(r.status===429||reason==='rate_limited'){
       pause(Number(r.headers.get('Retry-After'))||detail?.retryAfter||60)
       throw 'Слишком много запросов. После паузы нажми «Анализировать».'
     }
   }
 }catch(e){
   if(typeof e==='string')throw e
   reason='network'
 }
 const transient=reason?['network','timeout','actor_error','download_error','invalid_audio','source_error'].includes(reason):[408,500,502,503,504].includes(r.status)
 if(retry&&transient){
   console.warn('Import retry',r?.status,reason)
   msg('Временный сбой. Повторю запрос через 3 секунды…')
   await new Promise(resolve=>setTimeout(resolve,3000))
   if(Date.now()<until)throw 'Дождись окончания паузы.'
   msg('Вторая попытка… Получаю аудио.')
   return importAudio(id,false)
 }
 const explanation={
     network:'Нет связи с сервером загрузки.',
     timeout:'Сервер загрузки не успел ответить.',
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
   if(!local)filename=fileStem(base,previous.id,r)
   msg(r.tempo||r.key?'':'Недостаточно данных. Попробуй фрагмент с мелодией и ударными от 15 секунд.')
   $('#bpm').textContent=r.tempo?r.tempo+' BPM':'—'
   $('#alt').textContent=r.tempo?(r.weak?'Проверь также ':'Другой счёт · ')+ +(r.tempo*(r.tempo>=110?.5:2)).toFixed(2)+' BPM':''
   $('#key').textContent=r.key||'—'
   $('#second').textContent=r.alternative?'Возможно '+r.alternative:r.key?'':'Недостаточно гармонических данных'
   $('#title').textContent=base;audio.src=URL.createObjectURL(blob)
   updateQuality();save.textContent='Скачать '+format;$('article').hidden=false
   $('article').scrollIntoView({behavior:'smooth',block:'nearest'})
 }catch(e){msg(typeof e==='string'?e:'Не получилось прочитать аудио. Попробуй MP3 или WAV.');if(!local){const b=document.createElement('button');b.textContent='Выбрать файл с устройства';b.className='fallback';b.onclick=()=>{mode(true);file.click()};document.getElementById('status').append(b)}console.error(e)}
 finally{lock(false)}
}
save.onclick=async()=>{
 if(local||busy||!track)return
 lock(true);msg('Подготовка файла…')
 try{
   const ch=Array.from({length:Math.min(2,track.numberOfChannels)},(_,i)=>track.getChannelData(i))
   const a=document.createElement('a')
   const original=!local&&format==='MP3'&&previous?.blob.type==='audio/mpeg'
   a.href=URL.createObjectURL(original?previous.blob:await run({format,ch}));a.download=filename+'.'+format.toLowerCase();a.click()
   setTimeout(()=>URL.revokeObjectURL(a.href),60000);msg('')
 }catch{msg('Не удалось сохранить файл. Попробуй другой формат.')}finally{lock(false)}
}
function show(html){$('#info').innerHTML=html;$('dialog').showModal()}
$('#close').onclick=()=>$('dialog').close()
$('#help').onclick=()=>show('<h2>Как это работает</h2>Выбери свой файл или укажи ссылку на доступный ролик до 10 минут. Нажми «Анализировать». После анализа можно прослушать запись. Для ссылок YouTube доступно скачивание MP3 (320 кбит/с) или WAV (16 бит, 44,1 кГц). Если доступен только MP3, он сохраняется без перекодирования. WAV не восстанавливает детали, потерянные при сжатии.<br><br>Для точности используй запись с чётким ритмом и гармонией. Темп 70 и 140 BPM может описывать один бит при разном счёте. Если тональность меняется, проверь куплет и припев отдельно.')
$('#about').onclick=()=>show('<h2>Обработка данных</h2>Анализ и экспорт выполняются на устройстве. Для импорта сервер временно загружает ролик, извлекает звук и удаляет временные файлы. Сайт передаёт публичную ссылку в Apify загрузчику coder2077. Ссылка и результат могут сохраняться в истории Apify. Не вводи приватные ссылки. Хостинг может вести журналы запросов.<br><br>Анализ · <a href="https://essentia.upf.edu/">Essentia</a><br>MP3 · <a href="https://lame.sourceforge.net/">LAME</a><br><a href="https://github.com/Dimedrill/beatscope">Исходный код и лицензии</a>')
const motion=matchMedia('(prefers-reduced-motion: reduce)')
let frame,last=-Infinity
function animate(now){
 if(document.hidden)return
 if(now-last>=32){
   draw(motion.matches?0:now/1000)
   last=now
 }
 if(!motion.matches)frame=requestAnimationFrame(animate)
}
function restart(){
 cancelAnimationFrame(frame)
 last=-Infinity
 animate(performance.now())
}
function draw(time){
 const c=$('canvas'),g=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight
 const scale=Math.min(devicePixelRatio,2)
 if(c.width!==Math.round(w*scale)||c.height!==Math.round(h*scale)){
   c.width=Math.round(w*scale);c.height=Math.round(h*scale)
   g.setTransform(scale,0,0,scale,0,0)
 }
 g.clearRect(0,0,w,h)
 const count=w<750?44:76
 for(let side of [0,1]){
   const glow=g.createRadialGradient(w*side,h*.54,0,w*side,h*.54,w*.32)
   glow.addColorStop(0,'#a4fc3619');glow.addColorStop(1,'#a4fc3600')
   g.fillStyle=glow;g.fillRect(0,0,w,h)
   for(let j=0;j<count;j++){
     let f=j/count
     g.beginPath()
     for(let x=0;x<w*.46;x+=4){
       const t=x/w*14
       const y=.53+.19*Math.sin(t*1.35+f*2.7+side*2.8-2.1+time*.49)+.09*Math.sin(t*2.3-f*3+side-time*.68)+.18*(f-.5)
       g.lineTo(side?w-x:x,h*(.54+(y-.54)*(1-x/w*2)))
     }
     g.strokeStyle='rgba(186,255,68,'+((w<750?.16:.34)*(.35+.65*Math.sin(f*3.14)))+')'
     g.lineWidth=.8;g.stroke()
   }
 }
}
motion.addEventListener('change',restart)
document.addEventListener('visibilitychange',restart)
addEventListener('resize',restart)
restart()
