// Optional web UI additions. The existing media element and player remain in app.js.
;(() => {
'use strict'
const langs=['Telugu','Hindi','English','Tamil','Malayalam','Punjabi']
const prefs=state.extras??={rules:[],dates:{},days:{},languages:langs.slice(0,5),lyrics:true,size:23,offset:{}}
const add=(key,text,cls='pill')=>'<button type="button" class="'+cls+'" data-extra="'+esc(key)+'">'+esc(text)+'</button>'
const sec=(n,html,b='')=>'<section>'+title(n,b)+html+'</section>'
const options=(pairs,value)=>pairs.map(([v,t])=>'<option value="'+esc(v)+'" '+(String(v)===String(value)?'selected':'')+'>'+esc(t)+'</option>').join('')
const language=k=>String(songs[k]?.language||'Unknown').toLowerCase().replace(/^./,x=>x.toUpperCase())
const credits=k=>unique(songs[k].artist.split(/,\s*/).filter(Boolean))
const uuid=x=>/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x)
const brand='<img class="word" src="/assets/images/logo.svg" alt="relaxify">'
const oldRender=render,oldPlayer=player,oldResults=results,oldMenu=menu,oldLyricTick=lyricTick
let period='All',lastSample,marked=false,savedAt=0,collection,lookupID=0
function persistTime(){
 if(!song||!Number.isFinite(audio.currentTime))return
 prefs.position={key:song,time:audio.currentTime}
 savedAt=Date.now();save()
}
const dateKey=d=>[d.getFullYear(),d.getMonth()+1,d.getDate()].join('/')
function today(){
 const day=dateKey(new Date())
 return prefs.days[day]??={secs:0,plays:{},hours:Array(24).fill(0)}
}
audio.addEventListener('loadedmetadata',()=>{
 if(!song)return
 if(Number.isFinite(audio.duration))songs[song].duration=Math.round(audio.duration)
 if(audio.paused&&prefs.position?.key===song&&prefs.position.time<audio.duration-1)audio.currentTime=prefs.position.time
})
audio.addEventListener('loadstart',()=>{marked=false;lastSample=null})
audio.addEventListener('playing',()=>{
 if(!song||marked)return
 marked=true
 const d=today()
 d.plays[song]=(d.plays[song]||0)+1
 d.hours[new Date().getHours()]++
 prefs.dates[song]=Date.now();save()
})
audio.addEventListener('timeupdate',()=>{
 const delta=audio.currentTime-lastSample
 if(!audio.paused&&!audio.seeking&&lastSample!=null&&delta>0&&delta<3)today().secs+=delta
 lastSample=audio.currentTime
 if(Date.now()-savedAt>10000)persistTime()
})
audio.addEventListener('seeking',()=>lastSample=null)
audio.addEventListener('pause',persistTime)
window.addEventListener('pagehide',()=>{if(!audio.paused)persistTime()})
let periodOffset=0
function reportPeriod(){
 const start=new Date()
 start.setHours(0,0,0,0)
 if(period==='Week')start.setDate(start.getDate()-(start.getDay()+6)%7)
 if(period==='Month')start.setDate(1)
 if(period==='Year')start.setMonth(0,1)
 function shift(d,n){
  const date=new Date(d)
  if(period==='Year')date.setFullYear(date.getFullYear()+n)
  else if(period==='Month')date.setMonth(date.getMonth()+n)
  else date.setDate(date.getDate()+n*(period==='Week'?7:1))
  return date
 }
 const from=shift(start,periodOffset),until=shift(from,1)
 const bars=Array(period==='Day'?24:period==='Year'?12:Math.round((until-from)/86400000)).fill(0)
 const last=new Date(until-1)
 const date=d=>d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})
 const caption=period==='Day'?date(from):period==='Year'?from.getFullYear():period==='Month'?from.toLocaleDateString(undefined,{month:'long',year:'numeric'}):date(from)+' – '+date(last)
 const label=i=>period==='Day'?i+':00':period==='Year'?new Date(2000,i,1).toLocaleDateString(undefined,{month:'short'}):new Date(from.getFullYear(),from.getMonth(),from.getDate()+i).toLocaleDateString(undefined,{day:'numeric',month:'short'})
 return {from,until,bars,caption,label}
}
function graph({bars,caption,label},days){
 if(period==='All')return '<p>'+days+' active days</p>'
 const max=Math.max(1,...bars)
 const heading='Track starts by '+(period==='Year'?'month':period==='Day'?'hour':'day')
 return '<div class="line report">'+add('earlier','‹ Earlier')+'<b>'+caption+'</b>'+(periodOffset<0?add('later','Later ›'):'<small>Current</small>')+'</div><div class="graph"><div class="line"><b>'+heading+'</b><small>'+days+' active days</small></div><div class="bars">'+bars.map((v,i)=>'<button data-count="'+esc(label(i)+' · '+v+' plays')+'" aria-label="'+esc(label(i)+' · '+v+' plays')+'"><i style="height:'+Math.max(2,100*v/max)+'%"></i></button>').join('')+'</div><div class="line"><small>'+label(0)+'</small><small id="barDetail"></small><small>'+label(bars.length-1)+'</small></div></div>'
}
main.addEventListener('click',e=>{
 const bar=e.target.closest('[data-count]')
 if(bar)$('#barDetail').textContent=bar.dataset.count
})
function extraHome(where){
 const playlists=Object.entries(state.lists)
 const content=playlists.length?'<div class="catalog">'+playlists.map(([key,p])=>'<button class="suggest" data-a="'+esc(key)+'">'+(p.items.length?art(p.items[0]):icon('list-music'))+'<b>'+esc(p.name)+'</b><small>'+p.items.filter(canPlay).length+' playable</small></button>').join('')+'</div>':btn('new','circle-plus','Create your first playlist','pill')
 where.insertAdjacentHTML('afterend',sec('Your playlists',content,add('import','Import','active')))
 where.insertAdjacentHTML('afterend','<section id="discovery" hidden></section>')
 fillDiscovery()
}
function fillDiscovery(){
 const panel=$('#discovery')
 if(!panel)return
 const excluded=new Set([...state.recent,...state.blocked].map(k=>titleKey(songs[k]?.title||'')))
 const choices=distinct(prefs.languages.flatMap(l=>charts.get(l)||[])).filter(t=>!excluded.has(titleKey(t.title)))
 const offset=choices.length?(Math.floor(Date.now()/86400000)+(prefs.discoveryOffset||0))%choices.length:0
 choices.push(...choices.splice(0,offset))
 panel.hidden=!choices.length
 if(choices.length)panel.innerHTML=title('Discover Mix',add('refreshMix','Refresh','active'))+cards(choices.slice(0,20))
}
function voice(){
 const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition
 if(!Recognition)return
 if(!confirm('Start voice search? Your browser may send speech to its recognition service.'))return
 const mic=new Recognition()
 mic.lang=navigator.language
 mic.onresult=e=>{
  const phrase=e.results[0][0].transcript.trim()
  query=phrase.replace(/^play\s+/i,'')
  if(view!=='search')return
  $('#query').value=query;remember();results()
  const matches=all().filter(k=>songs[k].local&&[songs[k].title,songs[k].title+' by '+songs[k].artist].some(x=>norm(x)===norm(query)))
  if(/^play\s+/i.test(phrase)&&matches.length===1)play(matches[0],matches)
 }
 mic.onerror=()=>notify('Voice search unavailable. Type your search instead.')
 mic.start();notify('Listening…')
}
async function removeLocal(k){
 if(song===k)return notify('Switch tracks before removing the current copy.')
 if(!songs[k]?.local||!confirm('Remove this offline audio copy? Playlist entries and likes will stay.'))return
 await new Promise((resolve,reject)=>{
  const tx=db.transaction('audio','readwrite')
  tx.objectStore('audio').delete(k)
  tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)
 })
 songs[k].local=false
 queue=queue.filter(canPlay);qi=queue.indexOf(song);state.queue=queue
 if(collection?.name==='Offline music')collection.keys=collection.keys.filter(i=>i!==k)
 save();render();notify('Offline copy removed')
}
function toolsForView(){
 if(view==='settings'){
  const version=document.querySelector('meta[name=release]').content
  main.insertAdjacentHTML('beforeend',sec('About','<p>relaxify web · '+esc(version.slice(0,8))+'</p><p>Library data stays in this browser. Use the same site address to access it.</p>'))
 }
 if(view==='search'){
  $('#query').insertAdjacentHTML('afterend','<div class="line searchActions">'+add('cancelQuery','Cancel','active')+(window.SpeechRecognition||window.webkitSpeechRecognition?add('voice','Voice search'):'')+'</div>')
 }
 if(view==='queue'&&['resume','next'].includes(shortcut)){
  $('main header').insertAdjacentHTML('afterend',shortcut==='resume'?btn('toggle','play','Resume','primary'):btn('next','skip-forward','Next song','primary'))
 }
 if(view==='recent')$('main header').insertAdjacentHTML('afterend',add('history','Clear history'))
 const playButton=$('main [data-a="playlist"]')
 if(playButton&&view!=='queue'&&list.filter(canPlay).length>1)playButton.insertAdjacentHTML('beforebegin',add('shuffleSet','Shuffle','active'))
 if(view==='settings'||view==='collection'&&collection?.name==='Offline music'){
  const panel=document.createElement('p')
  panel.className='usage'
  main.append(panel)
  panel.textContent=all().filter(k=>songs[k].local).length+' offline tracks'
  navigator.storage?.estimate?.().then(({usage})=>{if(usage)panel.textContent+=' · '+(usage/1048576).toFixed(1)+' MB of site data'}).catch(()=>{})
 }
}
function artistControls(panel){
 const albums=unique(artistSet.map(t=>t.album).filter(Boolean))
 const local=artistSet.map(match).filter(k=>songs[k]?.local)
 panel.insertAdjacentHTML('afterbegin','<div class="filters">'+add('artistTracks','Songs')+add('artistAlbums','Albums ('+albums.length+')')+(local.length?add('artistLocal','Play library matches ('+local.length+')'):'')+'</div><div class="albumPanel" hidden>'+albums.map((a,i)=>add('artistAlbum:'+i,a)).join('')+'</div>')
}
function timerDisplay(){
 const label=$('.full [data-a="timer"]')
 if(!label||!sleep)return
 const left=Math.max(0,Math.ceil((sleep-Date.now())/1000))
 label.lastChild.textContent=' '+fmt(left)
}
setInterval(()=>{if(sleep&&!document.hidden&&!full.hidden)timerDisplay()},1000)
async function moreResults(target,term,page){
 target.disabled=true
 try{
  const data=await metadata('search/songs',{query:term,page,limit:20})
  if(!target.isConnected||query.trim()!==term)return
  const fresh=searchSongs(data.results.map(record).filter(Boolean),target.parentElement,true)
  if(fresh.length)target.insertAdjacentHTML('beforebegin',cards(fresh))
  if(data.results.length<20||(page+1)*20>=data.total)target.replaceWith('End of available results')
  else target.dataset.extra='moreResults:'+(page+1)
 }catch{target.textContent='Retry loading more'}
 finally{target.disabled=false}
}


function dna(){
 const report=reportPeriod()
 const {from,until,bars}=report
 let days=0
 const totals=new Map(),hours=Array(24).fill(0),artists=new Map(),languages=new Map(),tracks=new Map()
 const inc=(m,k,n)=>m.set(k,(m.get(k)||0)+n)
 let seconds=0,count=0
 for(const [day,d] of Object.entries(prefs.days)){
  const [y,m,n]=day.split('/').map(Number)
  const date=new Date(y,m-1,n)
  if(period!=='All'&&(date<from||date>=until))continue
  const starts=Object.values(d.plays).reduce((a,b)=>a+b,0)
  if(starts)days++
  if(period==='Day')d.hours.forEach((v,i)=>bars[i]+=v)
  else if(period!=='All')bars[period==='Year'?m-1:Math.round((date-from)/86400000)]+=starts
  seconds+=d.secs
  d.hours.forEach((v,i)=>hours[i]+=v)
  for(const [k,n] of Object.entries(d.plays))inc(totals,k,n)
 }
 if(period==='All')for(const [k,n] of Object.entries(state.counts))totals.set(k,Math.max(n,totals.get(k)||0))
 for(const [k,n] of totals){
  if(!songs[k])continue
  count+=n;inc(tracks,songs[k].title,n);inc(languages,language(k),n)
  for(const a of credits(k))inc(artists,a,n)
 }
 function chart(name,map,percent=false){
  const top=[...map].sort((a,b)=>b[1]-a[1]).slice(0,10)
  return sec(name,top.map(([key,n])=>'<div class="rank"><span>'+esc(key)+'</span><b>'+(percent?Math.round(n*100/count)+'%':n)+'</b><i style="width:'+n*100/top[0][1]+'%"></i></div>').join(''))
 }
 const most=hours.indexOf(Math.max(...hours))
 return '<div class="filters">'+['Day','Week','Month','Year','All'].map(x=>add('period:'+x,x,'pill '+(x===period?'active':''))).join('')+'</div>'+
 graph(report,days)+'<div class="metrics">'+[['Plays',count],['Minutes',Math.floor(seconds/60)],['Peak hour',hours[most]?most+':00':'—']].map(([t,n])=>'<div><small>'+t+'</small><h2>'+n+'</h2></div>').join('')+'</div><p>Listening time and hourly data start with this update.</p>'+
 (count?chart('Top artists',artists)+chart('Top songs',tracks)+chart('Language mix',languages,true):'<p>No listening activity in this period.</p>')+
 btn('recent','list-music','Listening history','active')+add('week','Last seven days')
}
function ruleItems(r){
 return state.recent.filter(k=>songs[k]&&(!r.likedOnly||state.likes.includes(k))&&(!r.days||prefs.dates[k]>=Date.now()-86400000*r.days)&&(!r.language||norm(r.language)===norm(language(k)))&&norm(songs[k].artist).includes(norm(r.artist))&&(!r.length||(r.length===1?songs[k].duration>0&&songs[k].duration<240:songs[k].duration>=240)))
}
function editRule(key){
 const r=prefs.rules.find(x=>x.id===key)||{id:id()}
 menu('Smart playlist','<form id="smart"><label>Name<input required maxlength="80" name="name" value="'+esc(r.name)+'"></label><label>Artist contains<input name="artist" value="'+esc(r.artist)+'"></label><label>Language<select name="language">'+options(['',...unique([...langs,...state.recent.map(language)])].map(x=>[x,x||'Any']),r.language)+'</select></label><label>Played<select name="days">'+options([[0,'In history'],[7,'Last 7 days'],[30,'Last 30 days']],r.days)+'</select></label><label>Length<select name="length">'+options([[0,'Any'],[1,'Under 4 minutes'],[2,'4 minutes or more']],r.length)+'</select></label><label class="check"><input type="checkbox" name="likedOnly" '+(r.likedOnly?'checked':'')+'>Liked songs only</label><p id="preview"></p><button class="primary">Save</button></form>')
 const form=$('#smart')
 function read(){
  const data=Object.fromEntries(new FormData(form))
  return {...data,id:r.id,name:data.name.trim(),likedOnly:!!data.likedOnly,length:+data.length,days:+data.days}
 }
 form.oninput=()=>$('#preview').textContent=ruleItems(read()).length+' matching tracks'
 form.oninput()
 form.onsubmit=e=>{e.preventDefault();const next=read();if(!next.name)return
 prefs.rules=[next,...prefs.rules.filter(x=>x.id!==r.id)];save();go('rule:'+r.id)}
}
function mixes(){
 const blocked=new Set(state.blocked.map(k=>norm(songs[k]?.title)))
 const groups=new Map(),seen=new Set()
 for(const k of state.recent){
  const key=norm(songs[k].title)
  if(blocked.has(key)||seen.has(key))continue
  seen.add(key)
  const name=language(k)
  if(!groups.has(name))groups.set(name,[])
  groups.get(name).push(k)
 }
 return groups
}
function library(){
 return sec('Smart playlists',prefs.rules.map(r=>tile('rule:'+r.id,'list-music',r.name,ruleItems(r).length+' tracks','purple')).join('')||'<p>Filter your listening history by artist, language, likes, date and length.</p>',add('smart','+ New','active'))+
 sec('Daily mixes',[...mixes()].map(([n,keys])=>'<button class="row mixrow" data-extra="mix:'+esc(n)+'">'+art(keys[0])+'<b class="grow">'+esc(n)+' Mix</b>'+keys.length+icon('chevron-right')+'</button>').join('')||'<p>Your language mixes grow as you listen.</p>')+
 add('import','Import playlist')+add('local','Offline music')
}
window._navRestore=s=>{collection=s.collection;albumKeys=s.albumKeys;artistPanel=s.artistPanel;artistName=s.artistName}
function openSet(name,keys,album=false){const snap={collection,albumKeys,artistPanel,artistName};albumKeys=album?keys:null;collection={name,keys};go('collection',{snap})}
function showSet(name,keys,actions=''){
 $('main h1').textContent=name
 main.querySelectorAll(':scope > :not(header)').forEach(x=>x.remove())
 main.insertAdjacentHTML('beforeend',title(keys.length+' tracks',keys.some(canPlay)?btn('playlist','play','Play all','primary'):'')+actions+rows(keys))
}
function settings(){
 const checks=langs.map(n=>'<label class="check"><input type="checkbox" data-language="'+n+'" '+(prefs.languages.includes(n)?'checked':'')+'>'+n+'</label>').join('')
 return localSettings()+sec('Home languages','<div class="grid">'+checks+'</div>')+sec('Lyrics',add('lyrics','Text size, timing & automatic lyrics'))+
 sec('Listening activity',btn('dna','audio-lines','Music DNA','pill')+add('blocked','Not interested')+add('resetStats','Reset statistics'))+
 sec('Storage & privacy',add('local','Offline music')+add('cache','Clear search cache')+add('history','Clear recent history'))+
 sec('Transfer library',add('import','Import playlist')+add('iosbackup','Export iOS backup')+'<p>iOS backups include supported providers and rules. Local and catalog-only playlist entries transfer as unmatched. Use Export library above to keep all favorites and history. Audio stays on this device.</p>')
}
function extras(k){
 const s=songs[k]
 return (s.local?add('removeLocal:'+k,'Remove offline copy'):'')+add('share:'+k,'Share song')+ (s.album?add('album:'+k,'More from album'):'')+
 (s.artist?add('by:'+k,'Artist playlist'):'')+add('language:'+k,'Set language')+
 (canPlay(k)&&song&&k!==song?add('end:'+k,'Add to end of queue'):'')
}
menu=function(name,body){
 oldMenu(name,body)
 const option=$('dialog [data-a^="append:"]')
 if(option)modal.insertAdjacentHTML('beforeend',extras(option.dataset.a.slice(7)))
 if($('dialog [data-a="sleep:60"]'))modal.insertAdjacentHTML('beforeend',btn('sleep:90','moon','90 minutes'))
}
function queueTools(){
 $('main header').insertAdjacentHTML('afterend',add('clearQueue','Keep current only')+add('saveSet','Save playlist'))
 main.querySelectorAll('.row').forEach((row,i)=>{
  const controls=document.createElement('div');controls.className='sequence'
  controls.innerHTML=(i?add('up:'+i,'Move up'):'')+(i<queue.length-1?add('down:'+i,'Move down'):'')+(queue[i]!==song?add('drop:'+i,'Remove'):'')
  row.after(controls)
 })
}
function updateQueue(){qi=queue.indexOf(song);state.queue=queue;save();render()}
function logo(){
 document.querySelectorAll('aside strong,main header strong,.full strong').forEach(el=>{if(!el.querySelector('img'))el.innerHTML=brand})
}
render=function(){
 if(view==='artistPage'&&artistPanel?.isConnected)return
 oldRender();logo()
 if(view==='library')main.insertAdjacentHTML('beforeend',library())
 if(view==='settings')main.insertAdjacentHTML('beforeend',settings())
 if(view==='queue')queueTools()
 if(view==='dna'){
  const header=$('main header');main.replaceChildren(header);main.insertAdjacentHTML('beforeend',dna())
 }
 if(view==='collection'&&collection)showSet(collection.name,collection.keys,add('saveSet','Save playlist'))
 if(view.startsWith('rule:')){
  const r=prefs.rules.find(x=>x.id===view.slice(5))
  if(r)showSet(r.name,ruleItems(r),add('smart:'+r.id,'Edit')+add('removeRule:'+r.id,'Delete rule')+add('saveSet','Save copy'))
 }
 if(state.lists[view]){
  const p=state.lists[view]
  if(p.items.length>1)main.querySelectorAll('.row').forEach((row,i)=>{
   const controls=document.createElement('div');controls.className='sequence'
   controls.innerHTML=(i?add('moveUp:'+i,'Move up'):'')+(i<p.items.length-1?add('moveDown:'+i,'Move down'):'')
   row.after(controls)
  })
  $('main header').insertAdjacentHTML('afterend',add('rename','Rename')+add('deleteList','Delete playlist')+add('import:'+view,'Add track list'))
  if(p.unmatched?.length)main.insertAdjacentHTML('beforeend',sec('Unavailable',p.unmatched.map(t=>'<p>'+esc(t.title)+' · '+esc(t.artist)+'</p>').join('')+add('repair','Match again')+add('catalogRepair','Search catalog for missing songs')))
 }
 toolsForView()
 if(view==='home')homeExtras()
 if(view==='artistPage'&&artistPanel&&!artistPanel.isConnected){$('main h1').textContent=artistName;main.replaceChildren($('main header'),artistPanel)}
}

const online=new Map(),pending=new Set()
let lyricTimer
function lyricsOptions(){
 menu('Lyrics','<form id="lyricSettings"><label class="check"><input name="auto" type="checkbox" '+(prefs.lyrics?'checked':'')+'>Automatic lyrics</label><p>Looks up track and artist information on LRCLIB. Imported lyrics take priority.</p><label>Text size<select name="size">'+options([17,19,21,23,25,28,32,36].map(n=>[n,n+' px']),prefs.size)+'</select></label>'+(song?'<label>Timing offset in seconds<input type="number" min="-60" max="60" step="0.1" value="'+(prefs.offset[song]||0)+'" name="offset"></label>':'')+'<button class="primary">Save</button></form>'+(song?btn('lrc','upload','Import LRC')+add('retryLyrics','Retry')+(songs[song].lines?add('removeLyrics','Remove imported copy'):''):''))
 const timing=$('#lyricSettings [name=offset]')
 if(timing){
  const reset=document.createElement('button')
  reset.type='button';reset.textContent='Reset timing';reset.onclick=()=>timing.value=0
  timing.after(reset)
 }
 $('#lyricSettings').onsubmit=e=>{
  e.preventDefault()
  const f=new FormData(e.target)
  prefs.lyrics=!!f.get('auto');prefs.size=Number(f.get('size'))
  if(song)prefs.offset[song]=Number(f.get('offset'))
  if(!prefs.lyrics)online.clear()
  save();modal.close();player()
 }
}
async function loadLyrics(k){
 const t=songs[k]
 if(!t||t.lines||online.has(k)||pending.has(k)||!prefs.lyrics||!navigator.onLine)return
 pending.add(k)
 try{
  const params=new URLSearchParams({track_name:t.title,artist_name:t.artist.split(',')[0]})
  if(t.album)params.set('album_name',t.album)
  if(t.duration)params.set('duration',Math.round(t.duration))
  const r=await fetch('https://lrclib.net/api/get?'+params,{signal:AbortSignal.timeout(9000),credentials:'omit'})
  let data=r.ok?await r.json():{}
  if(!data.syncedLyrics&&!data.plainLyrics&&prefs.lyrics){
   const title=t.title.replace(/\s*\(?from\s+["'].*$/i,'').trim()
   const artist=t.artist.split(',')[0].trim()
   const search=await fetch('https://lrclib.net/api/search?'+new URLSearchParams({track_name:title,artist_name:artist}),{signal:AbortSignal.timeout(9000),credentials:'omit'})
   if(!search.ok)throw Error()
   data=(await search.json()).filter(x=>titleKey(x.trackName||'')===titleKey(title)&&norm(x.artistName).includes(norm(artist))&&(!t.duration||Math.abs(x.duration-t.duration)<5))
    .sort((a,b)=>Number(!!b.syncedLyrics)-Number(!!a.syncedLyrics)||Math.abs(a.duration-t.duration)-Math.abs(b.duration-t.duration))[0]||{}
  }
  const lines=String(data.syncedLyrics||'').split(/\r?\n/).flatMap(line=>Array.from(line.matchAll(/\[(\d+):([\d.]+)\]/g),m=>({time:+m[1]*60+parseFloat(m[2]),text:line.replace(/\[[^\]]+\]/g,'').trim()}))).filter(l=>l.text&&Number.isFinite(l.time)).sort((a,b)=>a.time-b.time)
  if(prefs.lyrics)online.set(k,lines.length?lines:data.plainLyrics?[{time:0,text:data.plainLyrics}]:[])
 }catch{online.set(k,[])}
 finally{pending.delete(k);if(k===song&&!full.hidden){lastLine=-2;tick()}}
}
lyricTick=function(t){
 const track=songs[song],lines=online.get(song)
 if(!track)return
 const use=prefs.lyrics&&!track.lines&&lines?.length
 // Reuse the existing synchronizer without saving online text in a backup.
 if(use)track.lines=lines
 try{oldLyricTick(t+(prefs.offset[song]||0))}
 finally{if(use)delete track.lines}
 const box=$('#lines')
 if(box&&!track.lines&&!use&&!box.querySelector('[data-extra]')){
  box.insertAdjacentHTML('afterbegin',add('retryLyrics',pending.has(song)?'Finding lyrics…':prefs.lyrics?'Try online lyrics again':'Lyrics settings'))
 }
}
player=function(){
 oldPlayer();logo()
 full.classList.toggle('reading',expanded)
 const expand=$('.lyrics [data-a="expand"]')
 if(expand&&expanded){expand.textContent='Done';expand.setAttribute('aria-label','Close expanded lyrics')}
 document.body.classList.toggle('running',!audio.paused)
 if(!song||full.hidden)return
 timerDisplay()
 full.style.setProperty('--lyricSize',prefs.size+'px')
 $('.lyrics .line')?.insertAdjacentHTML('beforeend',add('lyrics','Aa','active'))
 $('.full .group')?.nextElementSibling?.insertAdjacentHTML('beforeend',add('share:'+song,'Share','active'))
 clearTimeout(lyricTimer);lyricTimer=setTimeout(()=>loadLyrics(song),200)
}
const catalogData=new Map(),artistNames=new Map(),charts=new Map()
async function metadata(path,params){
 const response=await fetch(API_BASE+'/api/'+path+'?'+new URLSearchParams(params),{credentials:'omit',signal:AbortSignal.timeout(9500)})
 if(!response.ok)throw Error('Catalog unavailable')
 const result=(await response.json()).data
 indexStreams(result?.songs||result?.results)
 if(!result)throw Error('Empty response')
 return result
}
function record(x){
 if(!/^[\w-]+$/.test(x.id)||!x.name)return
 const t={title:cleanName(x.name),artist:cleanName(x.artists?.primary?.map(a=>a.name).join(', ')||x.artists?.all?.map(a=>a.name).join(', ')),album:cleanName(x.album?.name),duration:+x.duration||0,language:String(x.language||''),cover:httpsOnly(x.image?.at(-1)?.url),permalink:safeLink(x.url)?x.url:'',id:String(x.id),provider:'Catalog',rank:Number(x.playCount)||0}
 catalogData.set(t.id,t);return t
}
// Artist playlists saved by earlier web builds already carry catalog IDs.
for(const t of Object.values(songs)){
 if(t.provider==='Catalog'&&!t.local&&/^[\w-]+$/.test(t.sourceId||''))t.provider='JioSaavn'
}
function catalogKey(t){
 const k=all().find(i=>songs[i].sourceId===t.id)||match(t)||id()
 if(!songs[k]?.local&&!isSaavn(songs[k])){
  songs[k]={...songs[k],...t,sourceId:t.id,provider:'JioSaavn',link:t.permalink||t.link||''}
 }
 return k
}
const recordingKey=t=>titleKey(t.title.split(/\s*(?:\||\(|\[| - | feat\.? | ft\.? )/i)[0])
const filmName=t=>t.title.match(/\bfrom\s+["']([^"']+)/i)?.[1]||''
const film=t=>norm(filmName(t))
playRelated=async t=>{
 remember()
 const key=catalogKey(t)
 if(key===song&&!audio.paused){full.hidden=false;player();return}
 const artist=t.artist.split(',')[0].trim(),movie=film(t)
 const start=play(key,[key],false,'',true)
 const job=relatedPending={serial,advance:false}
 try{
  const requests=[artist,filmName(t)].filter(Boolean).map(query=>metadata('search/songs',{query,page:0,limit:24}).then(d=>d.results.map(record).filter(Boolean)).catch(()=>[]))
  const [results]=await Promise.all([Promise.all(requests),start])
  if(job.serial!==serial||song!==key||queue.length!==1)return
  const blocked=new Set(state.blocked.map(i=>songs[i]).filter(Boolean).map(recordingKey))
  const seen=new Set([recordingKey(t),...blocked])
  const saved=new Map(all().filter(canPlay).map(i=>[songs[i],i]))
  for(const candidate of [...results.flat(),...saved.keys()]){
   const name=recordingKey(candidate)
   if(!name||seen.has(name))continue
   const sameArtist=artist&&candidate.artist.split(',').some(a=>norm(a)===norm(artist))
   if(!sameArtist&&!(movie&&(film(candidate)===movie||norm(candidate.album)===movie)))continue
   const i=candidate.provider==='Catalog'?catalogKey(candidate):saved.get(candidate)
   if(i&&canPlay(i)&&!queue.includes(i)){queue.push(i);seen.add(name)}
   if(queue.length>=25)break
  }
  state.queue=queue;save()
  if(view==='queue')render()
 }finally{
  if(relatedPending===job){
   relatedPending=null
   if(job.advance&&job.serial===serial&&song===key)step(1)
  }
 }
}
const titleKey=t=>norm(t.replace(/\s*(?:\(?from\s+["']|\|\s*official).*$/i,''))
function distinct(items){
 const seen=new Set(),times=new Map()
 return items.filter(t=>{
  const key=titleKey(t.title),short=key.replace(/(.)\1+/gu,'$1')
  if(!key||seen.has(key)||t.duration&&Math.abs(times.get(short)-t.duration)<3)return false
  seen.add(key);if(t.duration)times.set(short,t.duration);return true
 })
}
function cards(items){
 return '<div class="catalog">'+items.map(t=>'<div class="release"><button class="grow" data-extra="record:'+esc(t.id)+'"><img loading="lazy" src="'+esc(t.cover||'/assets/images/icon.png')+'" alt=""><b>'+esc(t.title)+'</b><small>'+esc(t.artist)+'</small></button></div>').join('')+'</div>'
}
let observer,artistDelay
function homeExtras(){
 const where=$('#catalog')
 if(!where)return
 extraHome(where)
 observer?.disconnect()
 const blocked=new Set([...state.blocked,...state.recent].map(k=>titleKey(songs[k]?.title||'')))
 const top=unique(state.recent.flatMap(credits)).slice(0,10)
 const recommended=all().filter(k=>!blocked.has(titleKey(songs[k].title))&&credits(k).some(n=>top.includes(n))).sort((a,b)=>day(a)-day(b)).slice(0,20)
 if(recommended.length)where.insertAdjacentHTML('beforebegin',sec('Made for you','<div class="catalog">'+recommended.map(k=>'<button class="suggest" data-extra="playSong:'+k+'">'+info(k)+'</button>').join('')+'</div>'))
 observer=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){observer.unobserve(e.target);chartPage(e.target)}}),{rootMargin:'180px'})
 for(const lang of prefs.languages){
  const panel=document.createElement('section');panel.dataset.chart=lang;panel.innerHTML=title('Top 20 '+lang)+'<p>Finding tracks…</p>'
  main.append(panel);observer.observe(panel)
 }
}
async function chartPage(panel){
 const lang=panel.dataset.chart
 try{
  if(!charts.has(lang)){
   let a=[]
   for(const suffix of ['hits','music','songs']){
    if(!panel.isConnected) return
    const data=await metadata('search/songs',{query:lang+' '+suffix,limit:40,page:0})
    a=distinct([...a,...data.results.map(record).filter(t=>t&&(!t.language||norm(t.language)===norm(lang)))].sort((a,b)=>b.rank-a.rank)).slice(0,20)
    if(a.length===20||!data.results.length)break
   }
   if(!a.length)throw Error()
   charts.set(lang,a)
  }
  const a=charts.get(lang)
  fillDiscovery()
  panel.innerHTML=title('Top 20 '+lang,add('chart:'+lang,'View all','active'))+cards(a)+'<small>'+a.length+' available songs</small>'
 }catch{panel.innerHTML=title('Top 20 '+lang)+add('retryChart:'+lang,'Retry chart')}
}
let searchGeneration=0
results=function(){
 oldResults()
 clearTimeout(artistDelay)
 const term=query.trim(),box=$('#results'),generation=++searchGeneration
 if(term.length<2)return
 artistDelay=setTimeout(async()=>{
  const search=kind=>metadata('search/'+kind,{query:term,limit:10}).then(d=>d.results.filter(x=>/^[\w-]+$/.test(x.id)&&x.name)).catch(()=>[])
  const [albums,artists]=await Promise.all([search('albums'),search('artists')])
  if(!box.isConnected||generation!==searchGeneration||query.trim()!==term)return
  const exact=albums.filter(x=>norm(cleanName(x.name))===norm(term))
  if(exact.length){
   box.querySelector('.libraryArtists')?.remove()
   box.insertAdjacentHTML('afterbegin',sec('Albums','<div class="catalog">'+exact.map(x=>{
    const info=[x.language,x.year].filter(Boolean).join(' · ')
    return '<div class="release"><button class="grow" data-extra="soundtrack:'+x.id+'"><img alt="" src="'+esc(httpsOnly(x.image?.at(-1)?.url)||'/assets/images/icon.png')+'"><b>'+esc(cleanName(x.name))+'</b><small style="text-transform:capitalize">'+esc(info)+'</small></button></div>'
   }).join('')+'</div>'))
   if(!artists.length)return
   // Keep namesake artists accessible without presenting the movie as an artist.
  }
  if(artists.length){
   const links=artists.slice(0,5).map(x=>{
    artistNames.set(String(x.id),cleanName(x.name));return add('artist:'+x.id,cleanName(x.name))
   }).join('')
   if(exact.length)box.insertAdjacentHTML('beforeend','<details><summary>Other artist matches</summary>'+links+'</details>')
   else box.insertAdjacentHTML('afterbegin',sec('Artist playlists',links))
  }
 },420)
}
async function soundtrack(id){
 const generation=searchGeneration
 remember()
 const album=await metadata('albums',{id})
 if(generation!==searchGeneration||view!=='search')return
 const tracks=artistSongs(album.songs.map(record).filter(Boolean),true)
 if(!tracks.length)return notify('No songs available for this album.')
 const keys=unique(tracks.map(catalogKey))
 save();openSet(cleanName(album.name),keys,true)
}
function artistCredit(x,key,name){
 const credits=x.artists||{}
 const performers=credits.primary?.length?credits.primary:(credits.all||[]).filter(c=>c.role==='primary_artists')
 return performers.some(c=>c.id?String(c.id)===String(key):norm(cleanName(c.name))===norm(name))
}
const variant=/\b(?:acoustic|unplugged|instrumental|remix|reprise|slowed|sped up|nightcore|reverb|cover|lo[ -]?fi|live|alternate|remaster(?:ed)?|radio edit|8d audio|rendition)\b/i
function artistTitle(title){
 const base=title.replace(/\s*\|.*$/,'').replace(/\s*[\[(]([^\])]+)[\])]/g,(part,label)=>variant.test(label)||/^(?:feat\.?|ft\.?|version)\b/i.test(label)?'':part)
 const stripped=base.replace(/\s+[-–—]\s+(.+)$/,(part,label)=>variant.test(label)?'':part).replace(/\s+(?:unplugged|acoustic|instrumental|cover|remix|reprise|lo[ -]?fi)(?: version)?$/i,'')
 return titleKey(stripped)||titleKey(title)
}
function artistSongs(items,byArtist=false){
 const keys=new Map(),output=[]
 for(const t of items){
  const key=artistTitle(t.title)
  if(!key)continue
  const candidates=[key]
  if(/^[a-z]+$/.test(key)){
   // Only repeated vowels and adjacent transpositions, never arbitrary short-title edits.
   if(key.length>=4)candidates.push(key.replace(/([aeiou])\1+/g,'$1'))
   if(key.length>=7)for(let i=1;i<key.length-1;i++){
    if(/[aeiou]/.test(key[i])&&/[aeiou]/.test(key[i+1]))candidates.push(key.slice(0,i)+key[i+1]+key[i]+key.slice(i+2))
   }
  }
  const prefix=byArtist?norm(t.artist.split(',')[0])+':':''
  const known=candidates.map(k=>prefix+k).find(k=>keys.has(k))
  const index=known===undefined?output.length:keys.get(known)
  if(!output[index]||(variant.test(output[index].title)&&!variant.test(t.title)))output[index]=t
  keys.set(prefix+key,index)
  if(/^[a-z]{4,}$/.test(key))keys.set(prefix+key.replace(/([aeiou])\1+/g,'$1'),index)
 }
 return output
}
// Keep the first visible result stable when another page arrives.
searchSongs=function(records,out,append=false){
 const previous=append?out.searchTracks||[]:[]
 const term=norm(query)
 const credited=t=>t.artist.split(',').some(a=>norm(a)===term)
 if(!append)out.artistQuery=records.some(credited)&&!records.some(t=>norm(t.title)===term)
 if(out.artistQuery)records=records.filter(credited)
 const merged=artistSongs([...previous,...records],true)
 const fresh=merged.slice(previous.length)
 out.searchTracks=[...previous,...fresh]
 const section=$('.searchLibrary')
 if(section){
  const local=[...section.querySelectorAll('.row')].map(row=>{
   const key=row.querySelector('[data-a^="track:"]').dataset.a.slice(6)
   return {...songs[key],row}
  })
  const remaining=new Set(artistSongs([...out.searchTracks,...(out.artistQuery?local.filter(credited):local)],true).slice(out.searchTracks.length))
  for(const t of local)t.row.hidden=!remaining.has(t)
  section.hidden=!remaining.size
 }
 return fresh
}
let artistToken=0,artistSet=[],artistPanel,artistName
async function artistPage(key){
 const name=artistNames.get(key),token=++artistToken
 const snap={collection,albumKeys,artistPanel,artistName};artistPanel=null;artistName=name;remember();go('artistPage',{snap})
 $('main h1').textContent=name
 main.replaceChildren($('main header'))
 const panel=artistPanel=document.createElement('section');main.append(panel)
 const seen=new Set(),a=[]
 panel.textContent='Finding songs…'
 let completed=false
 try{
  for(let page=0;panel.isConnected&&artistToken===token;page++){
   const d=await metadata('artists/'+key+'/songs',{page,limit:20})
   if(!panel.isConnected||artistToken!==token)return
   const start=seen.size
   for(const x of d.songs){
    if(seen.has(x.id))continue
    seen.add(x.id)
    if(!artistCredit(x,key,name))continue
    const t=record(x);if(t)a.push(t)
   }
   if(!d.songs.length||seen.size===start||seen.size>=d.total||(!d.total&&d.songs.length<20)){completed=true;break}
   panel.textContent='Loading artist playlist · '+seen.size+' tracks'
  }
 }catch{}
 if(!panel.isConnected||artistToken!==token)return
 artistSet=artistSongs(a)
 panel.innerHTML=title(artistSet.length+' unique tracks',artistSet.length?add('saveArtist','Save playlist','active'):'')+
 (!completed?add('artist:'+key,'Incomplete · Retry'):'')+'<div class="artistrows">'+artistSet.map(t=>'<div class="row"><button class="grow mixrow" data-extra="record:'+esc(t.id)+'"><img loading="lazy" alt="" class="art" src="'+esc(t.cover||'/assets/images/icon.png')+'"><span class="grow"><b>'+esc(t.title)+'</b><small>'+esc(t.artist)+'</small></span>'+icon('play')+'</button>'+'<button data-extra="recordOptions:'+esc(t.id)+'" aria-label="Song options">'+icon('ellipsis')+'</button>'+'</div>').join('')+'</div>'
 artistControls(panel)
}

function saveList(name,keys,key=id(),unmatched=[]){
 const existing=state.lists[key]
 state.lists[key]={...existing,name,items:unique([...(existing?.items||[]),...keys]),unmatched}
 save();go(key)
}
function sameRecording(t,candidate){
 const artists=String(t.artist||'').split(/,\s*/).map(norm).filter(Boolean)
 return titleKey(t.title)===titleKey(candidate.title)&&(!artists.length||candidate.artist.split(/,\s*/).some(x=>artists.includes(norm(x))))&&(!t.duration||!candidate.duration||Math.abs(t.duration-candidate.duration)<6)
}
function matchTrack(t){
 return all().find(k=>canPlay(k)&&sameRecording(t,songs[k]))
}
async function resolvePlaylist(tracks,progress,signal){
 let next=0,done=0,limited=false
 const results=new Map()
 async function worker(){
  while(next<tracks.length&&!signal.aborted&&!limited){
   const t=tracks[next++]
   if(!t.unavailable&&t.title&&!matchTrack(t)){
    try{
     const query=[t.title.split(/\s+\(From /i)[0],String(t.artist||'').split(',')[0]].join(' ').trim()
     const r=await fetch(API_BASE+'/api/search/songs?'+new URLSearchParams({query,page:0,limit:12}),{credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])})
     if(r.status===429)limited=true
     if(r.ok){
      for(const x of (await r.json()).data?.results||[]){
       const candidate=record(x)
       if(candidate&&sameRecording(t,candidate)){
        results.set(t,candidate)
        break
       }
      }
     }
    }catch{if(signal.aborted)return}
   }
   progress.textContent='Matching '+(++done)+' of '+tracks.length
  }
 }
 await Promise.all(Array.from({length:4},worker))
 return results
}
function importTracks(name,tracks,key,results=new Map()){
 const matched=[],unmatched=[]
 for(const t of tracks){
  let k=!t.unavailable&&matchTrack(t)
  const hit=results.get(t)
  if(!k&&hit){
   k=all().find(i=>songs[i].sourceId===hit.id&&!songs[i].local)||id()
   songs[k]={...songs[k],...hit,provider:'JioSaavn',sourceId:hit.id,link:hit.permalink}
  }
  if(k)matched.push(k)
  else unmatched.push({id:id(),title:String(t.title),artist:String(t.artist||''),duration:t.duration||null,unavailable:!!t.unavailable})
 }
 saveList(name,matched,key,unique([...(state.lists[key]?.unmatched||[]).filter(t=>!tracks.includes(t)),...unmatched]))
 notify(unique(matched).length+' matched · '+unmatched.length+' unavailable')
}
function importForm(key){
 const existing=state.lists[key]
 menu('Import playlist','<form id="tracks"><label>Name<input name="name" maxlength="100" value="'+esc(existing?.name)+'" placeholder="Playlist name"></label><label>Track list<textarea name="tracks" rows="5" placeholder="Track title - Artist&#10;One per line"></textarea></label><details><summary>Public Spotify link</summary><input name="url" type="url" placeholder="https://open.spotify.com/playlist/…"><input name="code" type="password" autocomplete="off" placeholder="Pairing code"><p>Use your own public playlist. The code goes to your linked playlist server for this request only.</p></details><p id="progress">Spotify imports search your library and send missing titles and artists to the catalog. Unmatched tracks are kept for later.</p><button class="primary">Import</button></form>')
 const form=$('#tracks'),progress=$('#progress'),token=++lookupID
 form.insertAdjacentHTML('beforeend',add('cancelImport','Cancel import','active'))
 form.onsubmit=async e=>{
  e.preventDefault()
  const abort=new AbortController()
  const stop=()=>abort.abort()
  modal.addEventListener('close',stop,{once:true})
  const f=new FormData(form),url=f.get('url').trim()
  let name=f.get('name').trim()
  const tracks=[]
  try{
   form.querySelector('button').disabled=true
   if(url){
    const keyID=url.match(/^https:\/\/open\.spotify\.com\/(?:intl-[\w-]+\/)?playlist\/([A-Za-z0-9]{22})(?:[/?#]|$)/)?.[1]
    if(!keyID||!/^[\w-]{64}$/.test(f.get('code').trim()))throw Error('Check the playlist link and 64-character pairing code.')
    let total
    do{
     const r=await fetch('/api/playlist?id='+keyID+'&offset='+tracks.length,{headers:{Authorization:'Bearer '+f.get('code').trim()},cache:'no-store',redirect:'error',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(16000)])})
     if(!r.ok)throw Error('Playlist server returned '+r.status+'. Check pairing and playlist visibility.')
     const page=await r.json()
     if(!form.isConnected||!modal.open||token!==lookupID)return
     total??=page.total
     if(!Number.isInteger(total)||total<0||total>10000||page.total!==total||page.offset!==tracks.length||!Array.isArray(page.tracks)||(!page.tracks.length&&total)||tracks.length+page.tracks.length>total)throw Error('Invalid playlist page.')
     name||=page.name
     tracks.push(...page.tracks.map(t=>t||{title:'Unavailable item',unavailable:true}))
     progress.textContent='Read '+tracks.length+' of '+total
    }while(tracks.length<total)
   }else for(const line of f.get('tracks').split(/\n/)){
    const [title,...artist]=line.trim().split(/\s+[-–—]\s+|\t/)
    if(title)tracks.push({title,artist:artist.join(' - ')})
   }
   if(!tracks.length)throw Error('Enter a track list or Spotify link.')
   const results=url?await resolvePlaylist(tracks,progress,abort.signal):new Map()
   if(abort.signal.aborted||!form.isConnected||!modal.open||token!==lookupID)return
   importTracks(String(name||'Imported playlist'),tracks,key||undefined,results)
  }catch(err){progress.textContent=err.message}
  finally{modal.removeEventListener('close',stop);form.querySelector('button').disabled=false;form.elements.code.value=''}
 }
}
function exportIOS(){
 const meta=k=>{
  const s=songs[k]
  return {id:String(s.sourceId||k),title:s.title,artist:s.artist,album:s.album||'',duration:Math.round(s.duration)||null,language:s.language,thumbnailURL:s.cover||'',permalink:s.link,provider:s.provider||'local'}
 }
 const supported=k=>['JioSaavn','Audius','YouTube'].includes(songs[k].provider)
 const history=state.recent.filter(supported)
 const lastPlayed={}
 for(const [k,when] of Object.entries(prefs.dates))if(songs[k]&&supported(k)){
  const t=meta(k);lastPlayed[t.provider+'-'+t.id]=when/1000-978307200
 }
 const backup={version:1,favorites:state.likes.filter(supported).map(meta),history:history.slice(0,100).map(meta),older:history.slice(100).map(meta),rules:prefs.rules,lastPlayed,playlists:Object.entries(state.lists).map(([playlistID,p])=>({id:playlistID,name:p.name,songs:p.items.filter(supported).map(meta),unmatched:[...(p.unmatched||[]),...p.items.filter(k=>!supported(k)).map(meta)].map(t=>({id:uuid(t.id)?t.id:id(),title:t.title,artist:String(t.artist||''),duration:Number(t.duration)||null,unavailable:!!t.unavailable}))}))}
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([JSON.stringify(backup)],{type:'application/json'}));link.download='relaxify-iOS.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}
const backupInput=$('#backup'),baseImport=backupInput.onchange
backupInput.onchange=async e=>{
 const file=e.target.files[0]
 if(!file)return
 let b
 try{
  b=JSON.parse(await file.text())
  if(b.version!==1||![b.favorites,b.history,b.playlists,b.older||[],b.rules||[]].every(Array.isArray)||b.playlists.some(p=>!Array.isArray(p.songs)))throw Error()
  if([...b.favorites,...b.history,...(b.older||[]),...b.playlists.flatMap(p=>p.songs)].some(t=>!t||typeof t.title!=='string'))throw Error()
 }catch{notify('Choose a valid relaxify backup.');e.target.value='';return}
 await baseImport(e)
 for(const r of b.rules||[])if(r&&uuid(r.id)&&typeof r.name==='string'&&!prefs.rules.some(x=>x.id===r.id))prefs.rules.push({id:r.id,name:r.name,artist:String(r.artist||''),language:String(r.language||''),days:Number(r.days)||0,likedOnly:!!r.likedOnly,length:Number(r.length)||0})
 for(const p of b.playlists){
  const dest=Object.values(state.lists).find(x=>x.name===p.name)
  if(dest&&Array.isArray(p.unmatched))dest.unmatched=Array.from(new Map([...(dest.unmatched||[]),...p.unmatched.filter(t=>t&&typeof t.title==='string')].map(t=>[norm(t.title)+':'+norm(t.artist),t])).values())
 }
 state.recent=unique([...state.recent,...(b.older||[]).map(addMeta)])
 for(const t of [...b.history,...(b.older||[]),...b.favorites,...b.playlists.flatMap(p=>p.songs)]){
  const k=match(t);if(!k)continue
  if(Number(t.duration)>0)songs[k].duration=Number(t.duration)
  if(t.language)songs[k].language=String(t.language)
  if(safeLink(t.permalink))songs[k].link=t.permalink
  const when=b.lastPlayed?.[t.provider+'-'+t.id]
  if(Number.isFinite(when))prefs.dates[k]=Math.max((when+978307200)*1000,prefs.dates[k]||0)
 }
 save();render()
}
function askName(name,value,callback){
 menu(name,'<form><input required maxlength="100" aria-label="Playlist name" value="'+esc(value)+'"><button class="primary">Save</button></form>')
 $('dialog form').onsubmit=e=>{e.preventDefault();const text=$('dialog input').value.trim();if(text){modal.close();callback(text)}}
}
async function act(action,k,recordID){
 switch(action){
 case 'earlier':periodOffset--;render();break
 case 'later':periodOffset=Math.min(0,periodOffset+1);render();break
 case 'artistAlbums':case 'artistTracks':
  $('.albumPanel').hidden=action!=='artistAlbums'
  $('.artistrows').hidden=action==='artistAlbums'
  break
 case 'artistAlbum':{
  const album=unique(artistSet.map(t=>t.album).filter(Boolean))[Number(k)]
  const keys=artistSet.filter(t=>t.album===album).map(catalogKey)
  save();openSet(album,keys,true);break
 }
 case 'artistLocal':{
  const keys=unique(artistSet.map(match).filter(i=>songs[i]?.local))
  if(keys.length)play(keys[0],keys,false,'',true)
  break
 }
 case 'moreResults':return moreResults($('#catalog [data-extra^="moreResults:"]'),query.trim(),Number(k))
 case 'refreshMix':prefs.discoveryOffset=(prefs.discoveryOffset||0)+1;save();fillDiscovery();break
 case 'shuffleSet':{
  const keys=list.filter(canPlay)
  if(keys.length){state.shuffle=true;play(keys[Math.floor(Math.random()*keys.length)],list,false,'',true)}
  break
 }
 case 'removeLocal':return removeLocal(k)
 case 'voice':return voice()
 case 'cancelQuery':query='';$('#query').value='';$('#query').blur();results();break
 case 'output':{const device=await navigator.mediaDevices.selectAudioOutput();await audio.setSinkId(device.deviceId);break}
 case 'airplay':audio.webkitShowPlaybackTargetPicker();break
 case 'smart':return editRule(k)
 case 'removeRule':if(confirm('Delete this smart rule?')){prefs.rules=prefs.rules.filter(x=>x.id!==k);save();go('library')}break
 case 'moveUp':case 'moveDown':{
  const items=state.lists[view].items,i=Number(k),j=i+(action==='moveUp'?-1:1)
  if(items[j]){[items[i],items[j]]=[items[j],items[i]];save();render()}
  break
 }
 case 'rename':return askName('Rename playlist',state.lists[view].name,name=>{state.lists[view].name=name;save();render()})
 case 'deleteList':if(confirm('Delete this playlist? Your tracks will stay in the library.')){delete state.lists[view];save();go('library')}break
 case 'saveSet':{const keys=list.slice();return askName('Save playlist',$('main h1').textContent,name=>saveList(name,keys))}
 case 'mix':openSet(k+' Mix',mixes().get(k).sort((a,b)=>day(a)-day(b)));break
 case 'week':openSet('Last seven days',ruleItems({days:7}));break
 case 'period':periodOffset=0;period=k;render();break
 case 'local':openSet('Offline music',all().filter(i=>songs[i].local));break
 case 'blocked':openSet('Not interested',state.blocked);break
 case 'language':{const n=prompt('Song language',songs[k].language||'');if(n?.trim()){songs[k].language=n.trim();save();render()}break}
 case 'lyrics':return lyricsOptions()
 case 'retryLyrics':if(!prefs.lyrics)return lyricsOptions();online.delete(song);return loadLyrics(song)
 case 'removeLyrics':if(confirm('Remove the imported lyrics for this track?')){delete songs[song].lines;save();player()}break
 case 'share':{const t=songs[k],text=t.title+' — '+t.artist+(safeLink(t.link)?' '+t.link:'')
 if(navigator.share)await navigator.share({text});else{await navigator.clipboard.writeText(text);notify('Song details copied')}break}
 case 'end':if(navigation.album&&!queue.includes(k))return notify('This queue is limited to the album.');queue=queue.filter(x=>x!==k);queue.push(k);updateQueue();break
 case 'clearQueue':queue=song?[song]:[];updateQueue();break
 case 'drop':if(queue[+k]!==song)queue.splice(+k,1);updateQueue();break
 case 'up':case 'down':{const i=+k,j=i+(action==='up'?-1:1);if(queue[j])[queue[i],queue[j]]=[queue[j],queue[i]];updateQueue();break}
 case 'details':menu(songs[k].title,(recordID?add('record:'+recordID,'Play','primary'):add('playSong:'+k,'Play','primary'))+btn('append:'+k,'list-plus','Add to playlist')+btn('like:'+k,'heart',state.likes.includes(k)?'Unlike':'Like')+btn('block:'+k,'x',state.blocked.includes(k)?'Include in mix':'Not interested')+(safeLink(songs[k].link)?'<a class="tile" href="'+esc(songs[k].link)+'" rel="noopener noreferrer" target="_blank">Official page ↗</a>':''));break
 case 'record':{
  const t=catalogData.get(k)
  if(!t)return
  if(view!=='artistPage')return playRelated(t)
  const keys=unique(artistSet.map(catalogKey)),i=catalogKey(t)
  if(song===i&&!audio.paused){rebindCurrent(keys);full.hidden=false;player();return}
  return play(i,keys,false,'',true)
 }
 case 'playSong':{const s=songs[k];if(!s)return;return isSaavn(s)&&s.sourceId?playRelated({...s,id:s.sourceId}):play(k,[k])}
 case 'recordOptions':{const i=catalogKey(catalogData.get(k));save();return act('details',i,k)}
 case 'soundtrack':return soundtrack(k)
 case 'artist':return artistPage(k)
 case 'saveArtist':{const tracks=artistSet.slice();return askName('Save artist playlist',$('main h1').textContent,n=>saveList(n,tracks.map(catalogKey)))}
 case 'by':{const a=credits(k)[0];openSet(a,all().filter(i=>credits(i).includes(a)));break}
 case 'album':openSet(songs[k].album,all().filter(i=>norm(songs[i].album)===norm(songs[k].album)),true);break
 case 'chart':{const items=charts.get(k).map(catalogKey);save();openSet('Top 20 '+k,items);break}
 case 'retryChart':return chartPage($('[data-chart="'+k+'"]'))
 case 'iosbackup':return exportIOS()
 case 'cancelImport':lookupID++;break
 case 'import':return importForm(k)
 case 'catalogRepair':{
  const key=view,p=state.lists[key],tracks=p.unmatched,token=++lookupID
  const controller=new AbortController()
  menu('Search catalog','<p id="resolveProgress">Matching songs…</p>'+add('cancelImport','Cancel'))
  modal.addEventListener('close',()=>controller.abort(),{once:true})
  const hits=await resolvePlaylist(tracks,$('#resolveProgress'),controller.signal)
  if(modal.open&&!controller.signal.aborted&&lookupID===token&&state.lists[key]===p&&view===key)importTracks(p.name,tracks,key,hits)
  break
 }
 case 'repair':{const p=state.lists[view];importTracks(p.name,p.unmatched,view);break}
 case 'cache':catalogCache.clear();charts.clear();artistNames.clear();online.clear();notify('Search and chart cache cleared');break
 case 'history':if(confirm('Clear recent listening history and history-based mixes?')){state.recent=[];prefs.dates={};save();render()}break
 case 'resetStats':if(confirm('Reset listening statistics?')){prefs.days={};state.counts={};save();render()}break
 }
}
document.addEventListener('click',e=>{
 const target=e.target.closest('[data-extra]')
 if(!target)return
 e.stopImmediatePropagation();e.preventDefault()
 const [action,...args]=target.dataset.extra.split(':')
 if(modal.open)modal.close()
 act(action,args.join(':')).catch(err=>{if(err.name!=='AbortError')notify(err.message)})
},true)
document.addEventListener('change',e=>{
 const lang=e.target.dataset.language
 if(!lang)return
 if(!e.target.checked&&prefs.languages.length===1){e.target.checked=true;return}
 prefs.languages=e.target.checked?unique([...prefs.languages,lang]):prefs.languages.filter(x=>x!==lang);save()
})

// Local files only. Do not attach a Web Audio source node to the shared player.
let fade,normalToken=0,normalVolume=null
const levels=new Map()
function endFade(){
 if(!fade)return
 const f=fade;fade=null
 clearInterval(f.interval)
 f.tail?.pause()
 if(f.url)URL.revokeObjectURL(f.url)
 if(f.target===song)audio.volume=normalVolume??f.volume
}
async function normalizeLocal(){
 const k=song,token=++normalToken
 if(fade?.switching)return
 if(normalVolume!==null){audio.volume=normalVolume;normalVolume=null}
 if(!prefs.normalize||!songs[k]?.local||!window.OfflineAudioContext)return
 try{
  if(!levels.has(k)){
   const file=await storage('audio',k)
   if(!file||file.size>32000000||token!==normalToken)return
   const ctx=new OfflineAudioContext(1,1,12000)
   const data=await ctx.decodeAudioData(await file.arrayBuffer())
   const samples=data.getChannelData(0)
   let sum=0
   for(let n=0;n<samples.length;n+=8)sum+=samples[n]**2
   const rms=Math.sqrt(sum*8/samples.length)
   levels.set(k,rms>0.001?Math.min(1,.115/rms):1)
  }
  if(token!==normalToken||k!==song||!prefs.normalize||fade)return
  normalVolume=audio.volume;audio.volume=normalVolume*levels.get(k)
 }catch{/* Decoding support varies. Keep the original volume. */}
}
audio.addEventListener('loadstart',normalizeLocal)
audio.addEventListener('pause',()=>{if(!fade?.switching)endFade()})
audio.addEventListener('seeking',()=>{if(!fade?.switching)endFade()})
audio.addEventListener('timeupdate',async()=>{
 if(!song||!songs[song]?.local||audio.paused||audio.seeking||state.shuffle||state.repeat||sleep||fade||!Number.isFinite(audio.duration))return
 const seconds=audio.duration-audio.currentTime
 if(!navigation.bounded&&prefs.related&&seconds<12&&qi===queue.length-1){
  const current=credits(song).map(norm)
  const next=all().find(k=>songs[k].local&&!queue.includes(k)&&!state.blocked.includes(k)&&credits(k).some(n=>current.includes(norm(n))&&norm(n)!=='unknownartist'))
  if(next){queue.push(next);state.queue=queue;save()}
 }
 const target=queue[qi+1]
 if(!prefs.fade||prefs.normalize&&normalVolume!==null&&audio.volume===0||!songs[target]?.local||seconds>prefs.fade||seconds<.8||audio.duration<2*prefs.fade)return
 const f=fade={from:song,target,volume:audio.volume}
 try{
  const file=await storage('audio',song)
  if(fade!==f||song!==f.from||audio.paused||!file)return
  f.url=URL.createObjectURL(file);f.tail=new Audio(f.url)
  f.tail.volume=0
  if(f.tail.volume!==0)return
  f.tail.currentTime=audio.currentTime
  await f.tail.play()
  if(fade!==f||song!==f.from||audio.paused||queue[qi+1]!==target)return
  f.switching=true
  f.tail.volume=f.volume
  f.volume=normalVolume??f.volume;normalVolume=null
  audio.volume=0
  await play(target,queue,false,"forward")
  f.switching=false
  if(song!==target||fade!==f||audio.paused){audio.volume=f.volume;return}
  const start=performance.now(),duration=Math.max(.1,f.tail.duration-f.tail.currentTime)*1000
  f.interval=setInterval(()=>{
   if(fade!==f)return
   if(song!==target||audio.paused||f.tail.ended)return endFade()
   const p=Math.min(1,(performance.now()-start)/duration)
   f.tail.volume=f.volume*(1-p);audio.volume=f.volume*p
   if(p===1){endFade();if(prefs.normalize)normalizeLocal()}
  },60)
 }catch{if(f.switching)audio.volume=f.volume}
 finally{if(fade===f&&!f.interval)endFade()}
})
function localSettings(){
 const checkbox=(key,text,on)=>'<label class="check"><input type="checkbox" data-setting="'+key+'" '+(on?'checked':'')+'>'+text+'</label>'
 return sec('Playback controls','<label>Audio quality<select id="quality">'+options([['high','High'],['standard','Standard'],['dataSaver','Data saver']],prefs.quality||'high')+'</select></label>'+checkbox('shuffle','Shuffle',state.shuffle)+
 (navigator.mediaDevices?.selectAudioOutput&&audio.setSinkId?add('output','Choose audio output'):'')+
 (audio.webkitShowPlaybackTargetPicker?add('airplay','AirPlay'):'')+
 '<p>Imported files play at their original quality.</p>')+
 sec('Local transitions','<label>Crossfade<select id="fade">'+options(Array.from({length:13},(_,i)=>i).map(x=>[x,x?x+' seconds':'Off']),prefs.fade||0)+'</select></label>'+
 checkbox('normalize','Level loud tracks',prefs.normalize)+checkbox('related','Autoplay related songs',prefs.related)+
 '<p>Crossfade runs between consecutive local tracks in order, where browser volume control is supported. Leveling analyzes files up to 32 MB.</p>')
}
document.addEventListener('change',e=>{
 if(e.target.id==='quality'){prefs.quality=e.target.value;streamCache.clear();save();notify('Quality applies to the next track')}
 if(e.target.id==='fade'){prefs.fade=Number(e.target.value);endFade();save()}
 const key=e.target.dataset.setting
 if(!key)return
 if(key==='shuffle'){state.shuffle=e.target.checked;player()}
 else prefs[key]=e.target.checked
 if(key==='normalize')normalizeLocal()
 save()
})

// Only the transport header owns this gesture. Lyrics, seek and album art keep native scrolling.
let headerDrag
full.addEventListener('pointerdown',e=>{
 if(!e.isPrimary||e.button!==0)return
 const artwork=!!e.target.closest('.full > .art')
 if(!artwork&&!e.target.closest('.full > .line:first-child'))return
 headerDrag={artwork,id:e.pointerId,x:e.clientX,y:e.clientY}
})
window.addEventListener('pointercancel',()=>{headerDrag=null})
window.addEventListener('pointerup',e=>{
 if(headerDrag?.id!==e.pointerId)return
 const dx=e.clientX-headerDrag.x,dy=e.clientY-headerDrag.y
 const artwork=headerDrag.artwork
 headerDrag=null
 if(artwork){
  if(!full.hidden&&Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.7)step(dx<0?1:-1)
  return
 }
 if(full.hidden||dy<48||dy<1.5*Math.abs(dx))return
 full.hidden=true;expanded=false
 player()
 full.scrollTop=0
 const suppress=event=>{event.preventDefault();event.stopImmediatePropagation()}
 document.addEventListener('click',suppress,{capture:true,once:true})
 setTimeout(()=>document.removeEventListener('click',suppress,true),320)
})
document.addEventListener('keydown',event=>{
 if(modal.open||full.hidden||event.key!=='Escape')return
 if(expanded)expanded=false
 else full.hidden=true
 player();full.scrollTop=0
})
// Match the iOS mini-player skip gestures without stealing timeline scrubs.
let miniDrag
foot.addEventListener('pointerdown',e=>{
 if(e.isPrimary&&e.target.closest('[data-a="full"]'))miniDrag={id:e.pointerId,x:e.clientX,y:e.clientY}
})
foot.addEventListener('pointercancel',()=>miniDrag=null)
window.addEventListener('pointerup',e=>{
 if(!miniDrag||miniDrag.id!==e.pointerId)return
 const dx=e.clientX-miniDrag.x,dy=e.clientY-miniDrag.y
 miniDrag=null
 if(Math.abs(dx)>60&&Math.abs(dx)>1.7*Math.abs(dy)){
  const stop=event=>{event.preventDefault();event.stopImmediatePropagation()}
  foot.addEventListener('click',stop,{once:true,capture:true})
  setTimeout(()=>foot.removeEventListener('click',stop,true),300)
  step(dx<0?1:-1)
 }
})
const shortcut=new URLSearchParams(location.search).get('action')
if(['library','search'].includes(shortcut))go(shortcut)
else if(['resume','next','queue'].includes(shortcut))go('queue')
else render()
if(song)player()
})()

