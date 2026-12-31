// A fixed destination keeps credentials out of URLs and prevents arbitrary forwarding.
module.exports=async (req,res)=>{
 res.setHeader('Cache-Control','private, no-store')
 const {id,offset}=req.query||{}
 const authorization=req.headers.authorization||''
 if(req.method!=='GET')return res.status(405).end()
 if(typeof id!=='string'||!(/^[a-zA-Z0-9]{22}$/).test(id)||typeof offset!=='string'||!(/^\d{1,5}$/).test(offset)||Number(offset)>10000)return res.status(400).end()
 if(!/^Bearer [\w-]{64}$/.test(authorization))return res.status(401).end()
 try{
  const r=await fetch('https://resso-playlists-219fca868e.vercel.app/api/playlist?'+new URLSearchParams({id,offset}),{headers:{Authorization:authorization},redirect:'error',signal:AbortSignal.timeout(13000)})
  if(!r.ok)return res.status(r.status).end()
  const {name,total,offset:start,tracks}=await r.json()
  if(!Array.isArray(tracks))return res.status(502).end()
  res.json({name,total,offset:start,tracks:tracks.map(t=>t?{title:t.title,artist:t.artist,duration:t.duration}:null)})
 }catch{res.status(502).end()}
}
