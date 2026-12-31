'use strict'
const API_BASE='https://jiosaavn-api-nine-fawn.vercel.app'
const $=s=>document.querySelector(s),main=$('main'),foot=$('footer'),full=$('article'),modal=$('dialog')
let audio=$('#audio'),crossfade
// Only the active deck drives the queue, media controls and listening history.
const audioListeners=[]
function onAudio(type,handler){
 audioListeners.push([type,handler])
 audio.addEventListener(type,handler)
}
function activateAudio(next){
 if(audio===next)return
 for(const [type,handler] of audioListeners){
  audio.removeEventListener(type,handler)
  next.addEventListener(type,handler)
 }
 audio=next
}
const esc=t=>String(t??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" class="'+k+'">'+icons[k]+'</svg>'
const btn=(a,k,t='',c='',label='')=>'<button class="'+c+'" data-a="'+esc(a)+'" aria-label="'+esc(label||t||a.split(':')[0])+'">'+(k?icon(k):'')+esc(t)+'</button>'
const title=(t,b='')=>'<div class="line"><h2>'+esc(t)+'</h2>'+b+'</div>'
const tile=(a,k,t,n,c='')=>'<button class="tile" data-a="'+esc(a)+'"><span class="art '+c+'">'+icon(k)+'</span><span class="grow"><b>'+esc(t)+'</b><small>'+esc(n)+'</small></span>'+icon('chevron-right')+'</button>'
let region='Hindi',catalogTimer,lookup
const catalogCache=new Map(),releases=new Map(),streamCache=new Map()
const isSaavn=s=>s?.provider==='JioSaavn'&&/^[a-z0-9_-]+$/i.test(s?.sourceId||'')
const canPlay=k=>isSaavn(songs[k])
function cleanName(x){return String(x||'').replaceAll('&amp;','&').replaceAll('&#039;',"'").replaceAll('&apos;',"'").replaceAll('&quot;','"').replaceAll('&lt;','<').replaceAll('&gt;','>')}
function safeLink(x){return /^https:\/\/(www\.)?jiosaavn\.com\/song\//i.test(x||'')}
function httpsOnly(x){try{const u=new URL(x);return u.protocol==='https:'?u.href:''}catch{return ''}}
function pickAudioUrl(assets){
 if(!Array.isArray(assets))return ''
 const quality=state.extras?.quality
 const rates=quality==='standard'?[160,96,48,12,320]:quality==='dataSaver'?[48,96,12,160,320]:[320,160,96,48,12]
 for(const rate of rates){
  const q=rate+'kbps'
  const match=assets.find(a=>a?.quality===q&&httpsOnly(a?.url))
  if(match)return httpsOnly(match.url)
 }
 return assets.map(a=>httpsOnly(a?.url)).find(Boolean)||''
}
function indexStreams(items){
 const now=Date.now()
 for(const x of items||[]){
  if(!x?.id||!/^[a-z0-9_-]+$/i.test(x.id))continue
  const url=pickAudioUrl(x.downloadUrl)
  if(url)streamCache.set(x.id,{url,expiry:now+300000})
 }
}
async function resolveStream(sourceId,refresh=false){
 if(!/^[a-z0-9_-]+$/i.test(sourceId||''))throw Error('Invalid track ID.')
 if(!refresh){
  const hit=streamCache.get(sourceId)
  if(hit&&hit.expiry>Date.now())return hit.url
  streamCache.delete(sourceId)
 }
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000)
 try{
  const r=await fetch(API_BASE+'/api/songs/'+encodeURIComponent(sourceId),{signal:controller.signal,credentials:'omit',cache:'no-store'})
  if(!r.ok)throw Error('API returned HTTP '+r.status)
  const json=await r.json()
  const list=Array.isArray(json?.data)?json.data:[json?.data].filter(Boolean)
  indexStreams(list)
  const found=list.find(x=>x?.id===sourceId)
  const url=pickAudioUrl(found?.downloadUrl)
  if(!url)throw Error('No playable stream URL for this track.')
  return url
 }finally{clearTimeout(timeout)}
}
function upsertRelease(t){
 let i=all().find(j=>songs[j].sourceId===t.id||(t.link&&songs[j].link===t.link))||match(t)||id()
 songs[i]={...songs[i],...t,sourceId:t.id,provider:'JioSaavn'}
 save()
 return i
}
function release(t){
 const k=t.id,liked=state.likes.some(i=>songs[i]?.sourceId===k||(t.link&&songs[i]?.link===t.link))
 const playing=songs[song]?.sourceId===k&&!audio.paused
 return '<div class="release"><button class="grow" data-a="saavn:'+esc(k)+'"><img loading="lazy" alt="" src="'+esc(t.cover)+'"><b>'+esc(t.title)+'</b><small>'+esc(t.artist)+'</small><em>'+(playing?'Playing':'Stream ▸')+'</em></button>'+btn('favorite:'+k,'heart','',liked?'active':'','Like '+t.title)+'</div>'
}
function discover(){
 clearTimeout(catalogTimer)
 const home=view==='home',term=home?region+' songs':query.trim()
 const box=$('#catalog')
 if(!box)return
 box.innerHTML=title(home?'Discover music':'Songs')+(home?'<div class="filters">'+['Hindi','Telugu','English','Tamil','Malayalam','Punjabi'].map(x=>btn('region:'+x,'',x,'pill '+(region===x?'active':''))).join('')+'</div>':'')+'<div class="matches"></div>'
 const out=box.querySelector('.matches')
 function show(records){
 const count=records.length
 if(!home&&out.isConnected)records=searchSongs(records,out)
 out.innerHTML=records.length?'<div class="catalog '+(home?'':'vertical')+'">'+records.map(release).join('')+'</div>':'<p>No catalog matches. Try another title or artist.</p>'
 if(!home&&count===20)out.insertAdjacentHTML('beforeend','<button class="pill" data-extra="moreResults:1">Load more</button>')
 }
 if(catalogCache.has(term))return show(catalogCache.get(term))
 if(lookup?.term===term){lookup.result.then(show,fail);return}
 function fail(){if(!out.isConnected||lookup?.term!==term)return;out.innerHTML='<p>Catalog unavailable. Check your connection.</p>'+btn('retry','search','Try again')}
 out.innerHTML='<p>Finding songs…</p>'
 catalogTimer=setTimeout(()=>{
 lookup?.controller.abort()
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10500)
 const result=fetch(API_BASE+'/api/search/songs?'+new URLSearchParams({query:term,page:0,limit:20}),{signal:controller.signal,credentials:'omit'}).then(r=>r.json()).then(json=>{
 const raw=json?.data?.results||[]
 indexStreams(raw)
 const a=raw.filter(x=>/^[a-z0-9_-]+$/i.test(x.id)).map(x=>({id:x.id,duration:Number(x.duration)||0,title:cleanName(x.name),artist:cleanName(x.artists?.primary?.map(a=>a.name).join(', ')||x.artists?.all?.map(a=>a.name).join(', ')),album:cleanName(x.album?.name),link:safeLink(x.url)?x.url:'',language:String(x.language||''),cover:x.image?.filter(i=>/^https:\/\/[\w.-]+\.saavncdn\.com\//.test(i.url)).at(-1)?.url||'/assets/images/icon.png'}))
 for(let t of a)releases.set(t.id,t)
 if(catalogCache.size>=30)catalogCache.delete(catalogCache.keys().next().value)
 catalogCache.set(term,a);return a
 }).finally(()=>{clearTimeout(timeout);if(lookup?.controller===controller)lookup=null})
 lookup={term,result,controller};result.then(show,fail)
 },home?0:350)
}
document.addEventListener('click',e=>{if(e.target.closest('[data-catalog]'))remember()})

const dbOpen=indexedDB.open('relaxify-library',1)
dbOpen.onupgradeneeded=()=>{for(let k of ['audio','art'])dbOpen.result.createObjectStore(k)}
let db,view='home',list=[],song,queue=[],qi=0,query='',timer,toastTimer,expanded=false,lyricsFor,arts={},sleep=0,serial=0,navStack=[]
let state=JSON.parse(localStorage.getItem('relaxify1')||'null')||{songs:{},likes:[],recent:[],lists:{},searches:[],repeat:0,shuffle:false,counts:{},blocked:[]}
const songs=state.songs,all=()=>Object.keys(songs).reverse(),id=()=>crypto.randomUUID(),unique=a=>[...new Set(a)],fmt=n=>isFinite(n)?Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0'):'0:00'
function notify(t){let o=$('output');o.hidden=false;o.textContent=t;clearTimeout(toastTimer);toastTimer=setTimeout(()=>o.hidden=true,3500)}
let storageFailed=false
function save(){try{localStorage.setItem('relaxify1',JSON.stringify(state));storageFailed=false}catch{storageFailed=true;notify('Browser storage full. Export your library. Free up space and try again.')}}
function storage(table,key,value){return new Promise((ok,no)=>{let tx=db.transaction(table,value?'readwrite':'readonly'),st=tx.objectStore(table),req=value?st.put(value,key):st.get(key);tx.oncomplete=()=>ok(req.result);tx.onabort=()=>no(tx.error)})}
function norm(t){return String(t||'').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu,'')}
function match(t){return all().find(k=>norm(songs[k].title)===norm(t.title)&&norm(songs[k].artist)===norm(t.artist))}
function addMeta(t){let k=match(t)||id();if(!songs[k])songs[k]={sourceId:String(t.id||k),provider:String(t.provider||''),title:String(t.title||'Untitled'),artist:String(t.artist||'Unknown artist'),album:String(t.album||''),language:String(t.language||''),cover:String(t.cover||t.thumbnailURL||'')};return k}
$('#backup').onchange=async e=>{try{let b=JSON.parse(await e.target.files[0].text());if(b.version!==1||!Array.isArray(b.playlists))throw Error()
 state.likes=unique([...state.likes,...b.favorites.map(addMeta)]);state.recent=unique([...state.recent,...b.history.map(addMeta)])
 for(let p of b.playlists){let key=Object.keys(state.lists).find(k=>state.lists[k].name===p.name)||id();state.lists[key]={...state.lists[key],name:String(p.name),items:unique([...(state.lists[key]?.items||[]),...p.songs.map(addMeta)])}}
 save();go('library');notify('Library merged.')}catch{notify('Choose a relaxify JSON library backup.')}e.target.value=''}
function art(k){
 const src=arts[k]||httpsOnly(songs[k]?.cover)
 return src?'<img alt="" class="art" src="'+esc(src)+'">':'<span class="art" style="background:hsl('+parseInt(k.slice(0,3),16)%360+' 43% 39%)">'+icon('audio-lines')+'</span>'
}
function info(k){const s=songs[k];if(!s)return '';return art(k)+'<span class="grow"><b>'+esc(s.title)+'</b><small>'+esc(s.artist)+'</small></span>'}
function rows(a){a=(a||[]).filter(k=>songs[k]);list=a;return a.map(k=>'<div class="row"><button class="grow '+(song===k?'active':'')+'" data-a="track:'+esc(k)+'">'+info(k)+'</button>'+btn('like:'+k,'heart','',state.likes.includes(k)?'active':'','Like '+songs[k].title)+btn('track:'+k,canPlay(k)?(song===k&&!audio.paused?'pause':'play'):'search','','',canPlay(k)?'Play or pause':'Search for song')+btn('options:'+k,'ellipsis','','','Song options')+'</div>').join('')||'<div class="empty">'+icon('file-music')+'<h3>Nothing here yet</h3><p>Find songs in Search.</p>'+btn('search','search','Search songs','primary')+'</div>'}
const search=()=>btn('search','search','','round'),tabs={home:'Home',search:'Search',library:'Library',settings:'Settings'}
function go(v,opts={}){if(!opts.back&&view!==v){navStack.push({view,query,scroll:window.scrollY,snap:opts.snap??null});if(navStack.length>30)navStack.shift()}if(opts.reset)navStack=[];view=v;query=opts.query??'';full.hidden=true;modal.close();if(opts.back&&opts.snap&&window._navRestore)window._navRestore(opts.snap);window.scrollTo(0,opts.scroll||0);render();player()}
function goBack(){const prev=navStack.pop();if(prev)return go(prev.view,{back:true,query:prev.query,scroll:prev.scroll,snap:prev.snap});go('library',{back:true,reset:true})}
function render(){
 $('nav').innerHTML=Object.keys(tabs).map(k=>btn(k,k==='home'?'house':k,tabs[k],view===k?'active':'')).join('')
 $('#side').innerHTML='<label>Playlists</label>'+btn('new','circle-plus','New playlist')+Object.entries(state.lists).map(([k,p])=>btn(k,'list-music',p.name)).join('')
 let grid='<div class="grid">'+tile('likes','heart','Liked songs',state.likes.length+' tracks')+tile('recent','list-music','Recently played',state.recent.length+' tracks','blue')+tile('all','file-music','All songs',all().length+' tracks','purple')+'</div>'
 let home=view==='home',lib=view==='library',p=state.lists[view]
 let name=tabs[view]||p?.name||({all:'All songs',likes:'Liked songs',recent:'Recently played',mix:'Daily mix',queue:'Queue',dna:'Music DNA'})[view]||view.slice(7)
 let header='<header>'+(home?'<div><strong>relaxify.</strong><p>Discover music</p></div>':(tabs[view]?'':btn('back','chevron-left','','round','Back'))+'<h1 class="grow">'+esc(name)+'</h1>')+(lib||view==='search'?'':search())+'</header>'
 let body=''
 if(home||lib){
 let hero='<div class="hero"><div><label>RELAXIFY • DISCOVER</label><h2>'+(all().length?'Back to<br>your sound.':'Find your<br>next song.')+'</h2>'+(all().some(canPlay)?btn('playall','play','Play library','primary'):btn('search','search','Search songs','primary'))+'</div></div>'
 body=(home?hero+'<section id="catalog"></section><section>'+title('Your library',btn('library','','View all','active')):'')+grid+(home?'</section>':'')
 if(home)body+='<section>'+title('Recently played',state.recent.length?btn('recent','','View all','active'):'')+(state.recent.length?rows(state.recent.slice(0,6)):'<div class="empty">'+icon('audio-lines')+'<h3>Your listening history starts here</h3><p>Play a song to see it here, or bring over your saved playlists.</p>'+btn('backup','import','Import library','pill')+'</div>')+'</section>'
 else body+='<section>'+title('Playlists',btn('new','plus','New','active'))+'<div class="grid">'+Object.entries(state.lists).map(([k,p])=>tile(k,'list-music',p.name,p.items.length+' tracks','purple')).join('')+tile('backup','import','Import library','relaxify JSON backup','blue')+'</div></section><section>'+title('Made for you')+'<div class="grid">'+tile('mix','shuffle','Daily mix','From listening history')+tile('dna','audio-lines','Music DNA','Your most played','blue')+'</div></section>'
 }else if(view==='search')body='<input type="search" aria-label="Search library" placeholder="Song, album or artist" id="query" value="'+esc(query)+'"><div id="results"></div>'
 else if(view==='settings')body=title('Music & streaming')+'<p>Stream directly from your hosted API over HTTPS. Clearing website data removes your local library. JSON backups contain playlists and track details only.</p><section class="grid">'+tile('backup','import','Import library','Merge a JSON backup','purple')+tile('export','download','Export library','Save track lists','blue')+'</section><section>'+title('Playback')+btn('timer','timer',sleep?'Cancel sleep timer':'Sleep timer','pill')+'<p>Start playback before switching apps or locking the screen. Background controls depend on your browser and device.</p></section><section>'+title('Offline')+'<p>Open this website once online, then add it to your Home Screen. Streaming requires an active internet connection. Local audio playback is disabled.</p></section>'
 else{
 let a=p?.items||({likes:state.likes,recent:state.recent,all:all(),queue,dna:state.recent.filter(k=>songs[k]).sort((a,b)=>(state.counts[b]||0)-(state.counts[a]||0)),mix:state.recent.filter(k=>!state.blocked.includes(k)).sort((a,b)=>day(a)-day(b))})[view]||all().filter(k=>songs[k].artist.toLowerCase().split(/, */).includes(view.slice(7).toLowerCase()))
 body=title(a.length+' tracks',a.some(canPlay)?btn('playlist','play','Play all','primary'):'')+(p?btn('populate:'+view,'plus','Add songs','active'):'')+(a.some(k=>!canPlay(k))?'<p>Tap an unavailable song to search for it.</p>':'')+rows(a)
 }
 main.innerHTML=header+body
 if(home)discover()
 if(view==='search'){results();$('#query').oninput=e=>{query=e.target.value;results()};$('#query').onkeydown=e=>{if(e.key==='Enter'){remember();e.target.blur()}}}
}
function day(k){return Math.sin(parseInt(k.slice(0,6),16)+Math.floor(Date.now()/86400000))}
function results(){let q=norm(query),a=all().filter(k=>songs[k]&&[songs[k].title,songs[k].artist,songs[k].album].some(x=>norm(x).includes(q)))
 let artists=unique(a.flatMap(k=>songs[k].artist.split(/, */))).filter(n=>norm(n).includes(q)).slice(0,5)
 $('#results').innerHTML=q?'<section id="catalog"></section>'+(artists.length?'<section class="libraryArtists">'+title('Artists')+artists.map(n=>btn('artist:'+n,'list-music',n,'pill')).join('')+'</section>':'')+'<section class="searchLibrary">'+title('Your library')+(a.length?rows(a):'')+'</section>':title('Recent searches',btn('clear','','Clear','active'))+state.searches.map(q=>btn('query:'+q,'search',q,'pill')).join('')+'<section>'+title('All songs')+rows(all())+'</section>';if(q)discover()}
function remember(){if(query.trim()){state.searches=unique([query.trim(),...state.searches.filter(x=>norm(x)!==norm(query))]).slice(0,7);save()}}
let url,playRelated,relatedPending,searchSongs,albumKeys
let pendingActions=0
async function play(...args){pendingActions++;try{return await startTrack(...args)}finally{pendingActions--}}
async function startTrack(k,a,restore=false,move='',bounded=fromCollection()){
 if(!canPlay(k))return notify('This track is unavailable.')
 const album=view==='collection'&&a===albumKeys
 crossfade?.cancel()
 if(!restore)crossfade?.unlock()
 let token=++serial
 try{
  const src=await resolveStream(songs[k].sourceId,restore)
  if(token!==serial)return
  audio.pause()
  crossfade?.selectDeck()
  audio.src=src
  setCurrent(k,a,restore,move,bounded,album)
  const active=audio
  if(!restore)active.play().catch(()=>{if(token===serial&&active===audio&&!active.error)notify('Tap play to start streaming.')})
  render();player()
 }catch(e){if(token===serial)notify(e?.message||'Could not play this track.')}
}
function setCurrent(k,a,restore,move,bounded,album){
 queue=unique(a.filter(canPlay));qi=queue.indexOf(k);if(qi<0){queue=[k];qi=0}
 if(!restore){
  if(move==='forward'&&state.shuffle&&state.repeat===1&&!navigation.album&&!navigation.future.length&&
     queue.every(i=>navigation.visited.includes(i)))navigation.visited=[song]
  if(move)movedTo(k,move)
  else {startOrder(queue,k,bounded,album);if(album)state.repeat=0}
 }
 song=k;expanded=false
 if(!restore){state.recent=unique([k,...state.recent]);state.counts[k]=(state.counts[k]||0)+1;state.queue=queue;state.current=k;save()}
 const artwork=arts[k]||httpsOnly(songs[k].cover)||location.origin+'/assets/images/icon.png'
 if('mediaSession' in navigator)navigator.mediaSession.metadata=new MediaMetadata({title:songs[k].title,artist:songs[k].artist,album:songs[k].album,artwork:[{src:artwork}]})
}
// Navigation state belongs to the queue, not the screen currently being viewed.
const navigation=state.navigation??={past:[],future:[],visited:[],bounded:false}
function startOrder(items,key,bounded,album=false){
 navigation.album=album
 const index=items.indexOf(key)
 navigation.past=state.shuffle?[]:items.slice(0,Math.max(0,index))
 navigation.future=[]
 navigation.visited=[key]
 navigation.bounded=bounded
}
function movedTo(key,move){
 if(move==='back'){
  navigation.past.pop()
  navigation.future.push(song)
 }else{
  if(song&&song!==key)navigation.past.push(song)
  if(navigation.future.at(-1)===key)navigation.future.pop()
  else navigation.future=[]
 }
 navigation.past=navigation.past.slice(-1000)
 if(!navigation.visited.includes(key))navigation.visited.push(key)
}
// Peeking for a transition must not consume shuffle history or change the queue.
function nextTrack(){
 const future=navigation.future.findLast(k=>k!==song&&queue.includes(k))
 if(future)return future
 if(state.shuffle){
  let choices=queue.filter(k=>k!==song&&!navigation.visited.includes(k))
  if(!navigation.album&&!choices.length&&state.repeat===1)
   choices=queue.length===1?queue:queue.filter(k=>k!==song)
  return choices[Math.floor(Math.random()*choices.length)]
 }
 if(navigation.album)return queue.slice(qi+1).find(i=>!navigation.visited.includes(i))
 return queue[qi+1]||(state.repeat===1?queue[0]:null)
}
function step(n,end=false){
 if(!song)return
 crossfade?.cancel()
 if(end&&!navigation.album&&state.repeat===2){audio.currentTime=0;audio.play().catch(()=>notify('Tap play to continue.'));return}
 const path=n<0?navigation.past:navigation.future
 while(path.length&&(!queue.includes(path.at(-1))||path.at(-1)===song))path.pop()
 const target=n<0?path.at(-1):nextTrack()
 if(n<0&&!target){audio.currentTime=0;return}
 if(!target&&n>0&&relatedPending?.serial===serial){relatedPending.advance=true;return}
 if(!target){if(!end)notify('End of queue');player();return}
 play(target,queue,false,n<0?'back':'forward')
}
function fromCollection(){
 return !!state.lists[view]||view.startsWith('rule:')||view.startsWith('artist:')||
  ['collection','mix','likes','recent','all','dna'].includes(view)
}
function rebindCurrent(source){
 if(!source&&!fromCollection())return
 const items=unique((source||list).filter(canPlay))
 if(!items.includes(song))return
 const album=view==='collection'&&list===albumKeys&&!source
 if(album!==navigation.album||!navigation.bounded||items.length!==queue.length||items.some((k,i)=>queue[i]!==k)){
  queue=items;qi=items.indexOf(song);state.queue=items
  startOrder(items,song,true,album);state.repeat=0;save()
 }
}
function toggle(){if(audio.paused)audio.play().catch(()=>notify('Playback unavailable. Try again.'));else audio.pause()}
function bar(){return '<div class="track"><svg class="timeline-cat" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 53"><path d="M22 39Q-2 36 9 20" stroke="#fff1df" stroke-width="7" fill="none" stroke-linecap="round"/><g fill="#fff5e8"><ellipse cx="35" cy="35" rx="20" ry="10"/><rect x="20" y="37" width="8" height="14" rx="4"/><rect x="43" y="37" width="8" height="14" rx="4"/><path d="M35 20L36 3Q38 0 46 10L57 10Q66 0 67 4L68 20Z"/><ellipse cx="51" cy="22" rx="19" ry="14"/></g><path fill="#ff93ae" d="M38 13L39 6L44 11M59 11L65 6L65 14M37 32Q49 39 59 35Q47 46 37 32"/><g fill="#392037"><circle cx="44" cy="20" r="2.3"/><circle cx="60" cy="20" r="2.3"/><path d="M49 23Q52 21 55 23L52 26Z"/></g><path stroke="#ff749d" stroke-width="3" stroke-linecap="round" d="M40 25h4M60 25h4"/></svg><input aria-label="Playback position" type="range" min="0" max="1000" value="0"></div>'}
function tick(){
 let d=audio.duration||0,t=audio.currentTime||0
 for(let el of document.querySelectorAll('.track')){el.style.setProperty('--pos',(d?t/d*100:0)+'%');el.querySelector('input').value=d?t/d*1000:0}
 if(!full.hidden&&song){$('#elapsed').textContent=fmt(t);$('#left').textContent='−'+fmt(d-t);lyricTick(t)}
 if(sleep&&Date.now()>=sleep){sleep=0;audio.pause()}
}
let lastLine=-2
function lyricTick(t){
 const lines=songs[song]?.lines||[],el=$('#lines')
 if(!el)return
 let i=lines.findLastIndex(l=>l.time<=t)
 if(i===lastLine)return
 lastLine=i
 if(!lines.length){el.innerHTML=btn('lrc','upload','Import LRC or text');return}
 if(!expanded||!el.querySelector('[data-a^="seek:"]'))el.innerHTML=lines.map((l,j)=>expanded||j>=Math.max(i-2,0)&&j<=Math.max(i,0)+2?btn('seek:'+l.time,'',l.text,'','Lyric '+(j+1)): '').join('')
 el.querySelector('.active')?.classList.remove('active')
 let line=el.querySelector('[data-a="seek:'+lines[i]?.time+'"]')
 if(line){line.classList.add('active');if(expanded)el.scrollTop=line.offsetTop-el.offsetTop-el.clientHeight/2}
}
function player(){
 if(!song)return
 let s=songs[song],like=btn('like:'+song,'heart','',state.likes.includes(song)?'active':'','Like song'),controls=btn('prev','skip-back','','','Previous song')+btn('toggle',audio.paused?'play':'pause','',full.hidden?'':'primary',audio.paused?'Play':'Pause')+btn('next','skip-forward','','','Next song')
 foot.hidden=false;document.body.style.setProperty('--bar','108px')
 foot.innerHTML='<div class="player"><button class="grow" data-a="full">'+info(song)+'</button><div class="desktop">'+like+'</div>'+controls+'<div class="desktop">'+btn('queue','list-music','','','Queue')+'</div></div>'+bar()
 if(!full.hidden){
 full.style.setProperty('--tint','hsl('+parseInt(song.slice(0,3),16)%360+' 40% 26%)')
 full.innerHTML='<div class="full"><div class="line">'+btn('close','chevron-down')+'<strong>relaxify.</strong>'+btn('options:'+song,'ellipsis')+'</div>'+art(song)+title(s.title,like)+'<p>'+esc(s.artist)+'</p><br>'+bar()+'<div class="line"><small id="elapsed"></small><small id="left"></small></div><div class="group">'+btn('shuffle','shuffle','',state.shuffle?'active':'')+controls+btn('repeat',state.repeat===2?'repeat-1':'repeat','',state.repeat?'active':'')+'</div><div class="line">'+btn('timer','moon',sleep?'Timer on':'Sleep timer')+btn('queue','list-music','Queue')+'</div><div class="lyrics">'+title('Lyrics',btn('lrc','upload')+btn('expand','expand'))+'<div id="lines" class="'+(expanded?'scroll':'')+'"></div></div></div>'
 let image=$('.full>img')
 if(image){image.crossOrigin='anonymous';image.onload=()=>{try{let c=document.createElement('canvas').getContext('2d');c.drawImage(image,0,0,1,1);let rgb=[...c.getImageData(0,0,1,1).data].slice(0,3).map(v=>Math.round(20+v*.38));if(image.isConnected)full.style.setProperty('--tint','rgb('+rgb.join(',')+')')}catch{}}}
 lastLine=-2}
 tick()
}
onAudio('ended',()=>step(1,true))
for(const event of ['play','pause'])onAudio(event,()=>{if('mediaSession'in navigator)navigator.mediaSession.playbackState=audio.paused?'paused':'playing';player();if(view!=='search')render()})
let _preloadedFor=''
onAudio('timeupdate',()=>{
 tick()
 const nextKey=queue[qi+1]
 if(nextKey&&nextKey!==_preloadedFor&&isSaavn(songs[nextKey])&&Number.isFinite(audio.duration)&&audio.duration-audio.currentTime<25){
  _preloadedFor=nextKey
  resolveStream(songs[nextKey].sourceId).catch(()=>{})
 }
})
onAudio('error',()=>{
 if(!crossfade?.recover())notify('Stream expired or unavailable. Tap again to retry.')
})
document.addEventListener('input',e=>{if(e.target.type==='range'&&isFinite(audio.duration))audio.currentTime=audio.duration*e.target.value/1000})
if(navigator.mediaSession){
 // iOS can reset Now Playing controls when a new audio source starts.
 // Keep timeline scrubbing, but give the two skip buttons to the queue.
 const actions={
  seekbackward:null,
  seekforward:null,
  play:()=>audio.play(),
  pause:()=>audio.pause(),
  seekto:e=>{if(Number.isFinite(e.seekTime))audio.currentTime=e.seekTime},
  previoustrack:()=>step(-1),
  nexttrack:()=>step(1)
 }
 const bindControls=()=>{
  for(const [action,handler] of Object.entries(actions)){
   try{navigator.mediaSession.setActionHandler(action,handler)}
   catch{} // Unsupported actions must not block the remaining controls.
  }
 }
 bindControls()
 onAudio('playing',bindControls)
}
function menu(name,body){modal.innerHTML=title(name,btn('dismiss','x'))+body;if(!modal.open)modal.showModal()}
$('#lrc').onchange=async e=>{let k=lyricsFor,f=e.target.files[0];if(!f)return;let text=await f.text();e.target.value=''
 let lines=text.split(/\r?\n/).flatMap(line=>[...line.matchAll(/\[(\d+):([\d.]+)\]/g)].map(m=>({time:+m[1]*60+parseFloat(m[2]),text:line.replace(/\[[^\]]+\]/g,'').trim()}))).sort((a,b)=>a.time-b.time)
 if(!k||!songs[k])return;songs[k].lines=lines.length?lines:[{time:0,text}];save();player()}
document.onclick=e=>{
 let a=e.target.closest('button')?.dataset.a;if(!a)return
 let [act,...args]=a.split(':'),k=args.join(':'),s=songs[k]
 if(modal.open)modal.close()
 switch(act){
 case 'dismiss':break
 case 'backup':$('#'+act).click();break
 case 'export':{let link=document.createElement('a'),meta=k=>({id:songs[k].sourceId||k,title:songs[k].title,artist:songs[k].artist,album:songs[k].album,thumbnailURL:songs[k].cover||'',provider:songs[k].provider||'local'})
 link.href=URL.createObjectURL(new Blob([JSON.stringify({version:1,favorites:state.likes.map(meta),history:state.recent.map(meta),playlists:Object.entries(state.lists).map(([id,p])=>({id,name:p.name,songs:p.items.map(meta)}))})],{type:'application/json'}));link.download='relaxify-library.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);break}
 case 'saavn':{const t=releases.get(k);if(t)playRelated(t);break}
 case 'track':remember();if(k===song)rebindCurrent();if(!canPlay(k)){go('search');query=s.title+' '+s.artist;render();break}if(view==='search'&&isSaavn(s)&&e.target.closest('button').classList.contains('grow')){playRelated({...s,id:s.sourceId});break}if(k===song&&!audio.paused){if(e.target.closest('button').classList.contains('grow')){full.hidden=false;player()}else audio.pause()}else if(k===song)toggle();else if(view==='queue')play(k,queue,false,'forward');else play(k,list);break
 case 'playall':case 'playlist':{let a=act==='playall'?all():list;play(a.find(canPlay),a,false,'',true);break}
 case 'like':state.likes=state.likes.includes(k)?state.likes.filter(x=>x!==k):[k,...state.likes];save();render();player();break
 case 'toggle':toggle();break
 case 'prev':case 'next':step(act==='prev'?-1:1);break
 case 'full':case 'close':full.hidden=act==='close';if(full.hidden)expanded=false;player();full.scrollTop=0;break
 case 'repeat':if(navigation.album){notify('Album playback stops after the last song.');break}state.repeat=(state.repeat+1)%3;save();player();break
 case 'shuffle':state.shuffle=!state.shuffle;save();player();break
 case 'timer':if(sleep){sleep=0;clearTimeout(timer);notify('Timer cancelled');player();render()}else menu('Sleep timer',[15,30,45,60].map(n=>btn('sleep:'+n,'moon',n+' minutes')).join(''));break
 case 'sleep':clearTimeout(timer);sleep=Date.now()+k*60000;timer=setTimeout(()=>{sleep=0;audio.pause();player()},k*60000);player();render();break
 case 'expand':expanded=!expanded;player();full.scrollTop=0;break
 case 'lrc':lyricsFor=song;$('#lrc').click();break
 case 'seek':if(Number.isFinite(Number(k)))audio.currentTime=Number(k);break
 case 'region':region=k;discover();break
 case 'retry':discover();break
 case 'favorite':{let t=releases.get(k);if(!t)break;remember();let i=upsertRelease(t)
 state.likes=state.likes.includes(i)?state.likes.filter(x=>x!==i):[i,...state.likes];save();render();break}
 case 'clear':state.searches=[];save();results();break
 case 'query':query=k;$('#query').value=k;results();break
 case 'artist':remember();go(a);break
 case 'options':menu(s.title,btn('append:'+k,'list-plus','Add to playlist')+(canPlay(k)?btn('nextup:'+k,'skip-forward','Play next'):'')+btn('block:'+k,'x',state.blocked.includes(k)?'Include in mix':'Not interested')+(state.lists[view]?btn('remove:'+k,'x','Remove from playlist'):'')+(safeLink(s.link)?'<a class="tile" target="_blank" rel="noopener noreferrer" href="'+esc(s.link)+'">Official page ↗</a>':'')+btn('artist:'+s.artist.split(',')[0],'list-music',s.artist.split(',')[0]));break
 case 'remove':state.lists[view].items=state.lists[view].items.filter(x=>x!==k);save();render();break
 case 'block':state.blocked=state.blocked.includes(k)?state.blocked.filter(x=>x!==k):[...state.blocked,k];save();render();break
 case 'nextup':if(navigation.album&&!queue.includes(k)){notify('This queue is limited to the album.');break}if(!canPlay(k)||song===k)break;if(!song){play(k,[k]);break}queue=queue.filter(x=>x!==k);qi=queue.indexOf(song);queue.splice(qi+1,0,k);navigation.future=[k];state.queue=queue;save();render();notify('Added next');break
 case 'append':menu('Add to playlist',btn('new:'+k,'plus','New playlist')+Object.entries(state.lists).map(([i,p])=>btn('put:'+i+':'+k,'list-music',p.name)).join(''));break
 case 'populate':menu('Add songs',all().filter(i=>!state.lists[k].items.includes(i)).map(i=>btn('put:'+k+':'+i,'plus',songs[i].title)).join('')||btn('search','search','Search songs'));break
 case 'put':{let p=state.lists[args[0]];p.items=unique([...p.items,args[1]]);save();render();notify('Added to '+p.name);break}
 case 'new':menu('New playlist','<form><input placeholder="Playlist name" required maxlength="80"><button type="submit" class="primary">Create playlist</button></form>');$('dialog form').onsubmit=e=>{e.preventDefault();let name=$('dialog input').value.trim();if(!name)return;let i=id();state.lists[i]={name,items:k?[k]:[]};save();go(i)};break
 case 'back':goBack();break
default:go(a,tabs[a]?{reset:true}:{});if(a==='search')$('#query').focus()
 }}
dbOpen.onsuccess=async()=>{db=dbOpen.result;await Promise.all(all().map(async k=>{let pic=await storage('art',k);if(pic)arts[k]=URL.createObjectURL(pic)}));render();if(state.current&&canPlay(state.current))play(state.current,state.queue,true)}
dbOpen.onerror=()=>notify('Allow browser storage to use your music library.')
render()
