const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const PORT=process.env.PORT||3000, DB=path.join(__dirname,'data.json');
let db={users:{},messages:[],guests:0,site:{name:'Noxi hub',icon:null},reviews:[]};
try{db=JSON.parse(fs.readFileSync(DB,'utf8'))}catch(e){}
const save=()=>{try{fs.writeFileSync(DB,JSON.stringify(db))}catch(e){}};
const sessions={};
const hash=(pw,salt)=>crypto.scryptSync(pw,salt,32).toString('hex');
const esc=s=>String(s).slice(0,500);
function send(res,code,obj){res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj))}
function body(req,cb){let d='';req.on('data',c=>{d+=c;if(d.length>4e5)req.destroy()});req.on('end',()=>{try{cb(JSON.parse(d||'{}'))}catch(e){cb({})}})}
const seen={};function auth(req){const t=(req.headers.authorization||'').replace('Bearer ','');const u=sessions[t]||null;if(u)seen[t]=Date.now();return u}
function onlineCount(){const now=Date.now();return Object.values(seen).filter(x=>now-x<30000).length}
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://x');
 if(u.pathname==='/'||u.pathname==='/index.html'){res.writeHead(200,{'Content-Type':'text/html'});return res.end(fs.readFileSync(path.join(__dirname,'public','index.html')))}
 if(u.pathname==='/api/register'&&req.method==='POST')return body(req,b=>{
   const name=esc(b.username||'').trim().slice(0,24),pw=String(b.password||'');
   if(name.length<3||pw.length<4)return send(res,400,{error:'Username needs 3+ characters, password 4+.'});
   if(db.users[name.toLowerCase()])return send(res,400,{error:'That username is taken.'});
   const salt=crypto.randomBytes(16).toString('hex');
   db.users[name.toLowerCase()]={name,salt,hash:hash(pw,salt)};save();
   const t=crypto.randomBytes(24).toString('hex');sessions[t]=name;send(res,200,{token:t,username:name});});
 if(u.pathname==='/api/login'&&req.method==='POST')return body(req,b=>{
   const rec=db.users[String(b.username||'').trim().toLowerCase()];
   if(!rec||rec.hash!==hash(String(b.password||''),rec.salt))return send(res,401,{error:'Wrong username or password.'});
   const t=crypto.randomBytes(24).toString('hex');sessions[t]=rec.name;send(res,200,{token:t,username:rec.name});});
 if(u.pathname==='/api/guest'&&req.method==='POST'){db.guests++;save();
   const name=db.guests===1?'guest guy idk':'guest guy idk '+db.guests;
   const t=crypto.randomBytes(24).toString('hex');sessions[t]=name;return send(res,200,{token:t,username:name});}
 if(u.pathname==='/api/messages'&&req.method==='GET'){if(!auth(req))return send(res,401,{error:'login'});
   return send(res,200,{messages:db.messages.slice(-100),online:onlineCount()});}
 if(u.pathname==='/api/messages'&&req.method==='POST'){const me=auth(req);if(!me)return send(res,401,{error:'login'});
   return body(req,b=>{const text=esc(b.text||'').trim();if(!text)return send(res,400,{error:'empty'});
     const rec=db.users[me.toLowerCase()];db.messages.push({user:(rec&&rec.display)||me,text,time:Date.now(),pfp:rec?rec.pfp||null:null});db.messages=db.messages.slice(-500);save();send(res,200,{ok:true});});}
 if(u.pathname==='/api/pfp'&&req.method==='POST'){const me=auth(req);if(!me)return send(res,401,{error:'login'});
   return body(req,b=>{const rec=db.users[me.toLowerCase()];if(!rec)return send(res,400,{error:'guests cannot save a profile picture'});
     const p=String(b.pfp||'');if(p.length>300000||!/^data:image\/(png|jpeg|webp|gif);base64,/.test(p))return send(res,400,{error:'image too big or wrong type'});
     rec.pfp=p;save();send(res,200,{ok:true});});}
 if(u.pathname==='/api/site'&&req.method==='GET')return send(res,200,db.site||{name:'Noxi hub',icon:null});
 if(u.pathname==='/api/site'&&req.method==='POST'){const me=auth(req);
   if(!me||me.toLowerCase()!=='noxi')return send(res,403,{error:'Only the founder (Noxi) can edit the site name/icon.'});
   return body(req,b=>{db.site=db.site||{};if(b.name)db.site.name=String(b.name).slice(0,40);
     if(b.icon!==undefined){const p=String(b.icon||'');if(p&& (p.length>300000||!/^data:image\/(png|jpeg|webp|gif|svg\+xml);/.test(p)))return send(res,400,{error:'icon too big/wrong type'});db.site.icon=p||null}
     save();send(res,200,db.site);});}
 if(u.pathname==='/api/reviews'&&req.method==='GET')return send(res,200,{reviews:(db.reviews||[]).slice(-100)});
 if(u.pathname==='/api/reviews'&&req.method==='POST'){const me=auth(req);if(!me)return send(res,401,{error:'login'});
   return body(req,b=>{const stars=Math.max(1,Math.min(5,+b.stars||5));
     db.reviews=db.reviews||[];db.reviews.push({user:(db.users[me.toLowerCase()]||{}).display||me,stars,feedback:esc(b.feedback||''),idea:esc(b.idea||''),time:Date.now()});
     db.reviews=db.reviews.slice(-500);save();send(res,200,{ok:true});});}
 if(u.pathname==='/api/profile'&&req.method==='POST'){const me=auth(req);if(!me)return send(res,401,{error:'login'});
   return body(req,b=>{const rec=db.users[me.toLowerCase()];if(!rec)return send(res,400,{error:'guests cannot change name — make an account'});
     if(b.display!==undefined)rec.display=String(b.display).slice(0,32)||rec.name;
     if(b.username&&b.username.trim().toLowerCase()!==me.toLowerCase()){
       const nn=b.username.trim().slice(0,24);
       if(nn.length<3)return send(res,400,{error:'username needs 3+ characters'});
       if(db.users[nn.toLowerCase()])return send(res,400,{error:'that username is taken'});
       delete db.users[me.toLowerCase()];rec.name=nn;db.users[nn.toLowerCase()]=rec;
       Object.keys(sessions).forEach(k=>{if(sessions[k]===me)sessions[k]=nn});}
     save();send(res,200,{username:rec.name,display:rec.display||rec.name});});}
 res.writeHead(404);res.end('not found');
});
server.listen(PORT,()=>console.log('Noxi hub on',PORT));
