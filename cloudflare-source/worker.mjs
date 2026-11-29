const json=(v,status=200,headers={})=>Response.json(v,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const encoder=new TextEncoder();
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(s)));
const token=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
async function digest(key,e){if(!e.KEY_PEPPER)throw new Error('Key service not configured');const k=await crypto.subtle.importKey('raw',encoder.encode(e.KEY_PEPPER),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',k,encoder.encode(key)));}
const eq=(a,b)=>{if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0};
const stmt=(e,s,...p)=>e.DB.prepare(s).bind(...p);
const cookie=r=>r.headers.get('Cookie')?.match(/(?:^|;\s*)cookbook_session=([a-f0-9]{64})(?:;|$)/)?.[1];
async function auth(r,e){const t=cookie(r);if(!t)return null;const k=await stmt(e,'SELECT k.id,k.role,k.label,k.hash FROM sessions s JOIN editor_keys k ON k.id=s.key_id WHERE s.hash=? AND s.expires>? AND k.active=1',await hash(t),Date.now()).first();if(!k||(k.role==='admin'&&(!e.ADMIN_KEY||!eq(k.hash,await digest(e.ADMIN_KEY,e)))))return null;return {id:k.id,role:k.role,label:k.label};}
async function limit(r,e,kind,max){const bucket=kind+':'+await hash(r.headers.get('CF-Connecting-IP')||'unknown');const now=Date.now();const x=await stmt(e,'INSERT INTO rate_limits(bucket,attempts,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN expires<? THEN 1 ELSE attempts+1 END,expires=CASE WHEN expires<? THEN excluded.expires ELSE expires END RETURNING attempts',bucket,now+900000,now,now).first();return x.attempts<=max;}
const categories=new Set(['Appetizers','Beverages','Breakfast','Desserts','Main Courses','Miscellaneous','Side Dishes','Slow Cooker','Soups']);
class Invalid extends Error{constructor(message,status=400){super(message);this.status=status;}}
function clean(v,old){const str=(x,n)=>String(x??'').trim().slice(0,n);const lines=x=>(Array.isArray(x)?x:String(x??'').split(/\n/)).map(y=>str(y,4000)).filter(Boolean).slice(0,200);const title=str(v.title,200),category=str(v.category,100),ingredients=lines(v.ingredients),directions=lines(v.directions);if(!title||!categories.has(category)||!ingredients.length||!directions.length)throw new Invalid('Title, category, ingredients and directions are required.');const result={...old,title,category,contributor:str(v.contributor,150)||null,ingredients,directions,yield:str(v.yield,200),notes:str(v.notes,4000),submitted_by:str(v.submitted_by,150),slug:old?.slug||(title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,150)||'recipe')+'-'+crypto.randomUUID(),...(old?{}:{date_added:new Date().toISOString().slice(0,10)})};if(Object.hasOwn(v,'alternative')){if(v.alternative===null){delete result.alternative;}else{const a=v.alternative;if(!a||typeof a!=='object'||Array.isArray(a))throw new Invalid('Invalid alternative version.');const alternative={title:str(a.title,200)||'Modified version',contributor:str(a.contributor,150),yield:str(a.yield,200),ingredients:lines(a.ingredients).length?lines(a.ingredients):ingredients,directions:lines(a.directions).length?lines(a.directions):directions,notes:str(a.notes,4000)};if(!alternative.title||!alternative.ingredients.length||!alternative.directions.length)throw new Invalid('Alternative name, ingredients and directions are required.');result.alternative=alternative;}}if(JSON.stringify(result).length>70000)throw new Invalid('Recipe text is too large.',413);return result;}
async function readBody(r,cap=900000){if(Number(r.headers.get('Content-Length')||0)>cap)throw new Invalid('Request too large',413);if(!r.body)throw new Invalid('Missing request body');const reader=r.body.getReader();let len=0;const chunks=[];for(;;){const {value,done}=await reader.read();if(done)break;len+=value.length;if(len>cap){await reader.cancel();throw new Invalid('Request too large',413);}chunks.push(value);}const bytes=new Uint8Array(len);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}try{const v=JSON.parse(new TextDecoder().decode(bytes));if(!v||typeof v!=='object'||Array.isArray(v))throw Error();return v;}catch{throw new Invalid('Invalid JSON');}}
const FILE_BUDGET=9400000000,TEXT_BUDGET=20000000,SITE_RESERVE=100000000,CLASS_A_DAILY=28000,CLASS_B_DAILY=290000,BACKUPS_DAILY=3;
async function reserveFileOps(e,a=0,b=0,backups=0){
  const day=new Date().toISOString().slice(0,10);
  const row=await stmt(e,`INSERT INTO daily_file_usage(day,class_a,class_b,backups) VALUES(?,?,?,?)
  ON CONFLICT(day) DO UPDATE SET class_a=class_a+excluded.class_a,class_b=class_b+excluded.class_b,backups=backups+excluded.backups
  WHERE class_a+excluded.class_a<=? AND class_b+excluded.class_b<=? AND backups+excluded.backups<=?
  RETURNING day`,day,a,b,backups,CLASS_A_DAILY,CLASS_B_DAILY,BACKUPS_DAILY).first();
  if(!row)throw new Invalid(backups?'The daily backup limit has been reached. Try again tomorrow.':'The cookbook has reached its daily file allowance. Please try again tomorrow.',429);
}

async function getSettings(e){const row=await e.DB.prepare('SELECT photos_enabled FROM cookbook_settings WHERE id=1').first();return {photos_enabled:row?.photos_enabled===1};}
async function guardedPut(e,key,bytes,options){
  await reserveFileOps(e,1,0,key.startsWith('backups/')?1:0);
  try{await stmt(e,'INSERT INTO managed_objects(object_key,bytes,created_at) VALUES(?,?,?)',key,bytes.byteLength,Date.now()).run();}
  catch(err){if(String(err.message).includes('Cookbook file storage limit reached'))throw new Invalid('File storage is nearly full. Please try without a photo or ask an administrator.',507);throw err;}
  await e.BUCKET.put(key,bytes,{...options,storageClass:'Standard'});
}
async function deleteManaged(e,key){await e.BUCKET.delete(key);await stmt(e,'DELETE FROM managed_objects WHERE object_key=?',key).run();}
async function cleanupStorage(e){
  const old=await stmt(e,"SELECT object_key FROM managed_objects WHERE object_key LIKE 'backups/%' AND created_at<? ORDER BY created_at LIMIT 100",Date.now()-30*86400000).all();
  const orphans=await stmt(e,`WITH refs(photo) AS (
      SELECT json_extract(body,'$.photo') FROM recipes UNION SELECT json_extract(body,'$.photo') FROM revisions UNION
      SELECT json_extract(body,'$.photo') FROM submissions UNION SELECT json_extract(before_body,'$.photo') FROM published_changes WHERE before_body IS NOT NULL
    ) SELECT object_key FROM managed_objects WHERE object_key LIKE 'photos/%' AND created_at<? AND NOT EXISTS(SELECT 1 FROM refs WHERE photo=substr(object_key,8)) LIMIT 100`,Date.now()-7*86400000).all();
  const keys=[...old.results,...orphans.results].map(x=>x.object_key);
  for(let i=0;i<keys.length;i+=50){const chunk=keys.slice(i,i+50);await e.BUCKET.delete(chunk);await e.DB.prepare('DELETE FROM managed_objects WHERE object_key IN ('+chunk.map(()=>'?').join(',')+')').bind(...chunk).run();}
}
async function applyPhoto(v,body,e){if((v.photo_data||v.remove_photo===true)&&!(await getSettings(e)).photos_enabled)throw new Invalid('Recipe photos are turned off. Please submit without photo changes.',403);if(v.remove_photo===true)delete body.photo;if(v.photo_data){if(typeof v.photo_data!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v.photo_data))throw new Invalid('Choose a JPEG photo.');let bytes;try{bytes=Uint8Array.from(atob(v.photo_data.split(',')[1]),c=>c.charCodeAt(0));}catch{throw new Invalid('Invalid photo');}if(bytes.length>600000||bytes.length<4||bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)throw new Invalid('Invalid or oversized JPEG photo',413);const id=crypto.randomUUID();await guardedPut(e,'photos/'+id,bytes,{httpMetadata:{contentType:'image/jpeg'}});body.photo=id;return id;}return null;}
async function publish(e,body,base,id){const s=body.slug,raw=JSON.stringify(body),pending=id?' AND EXISTS(SELECT 1 FROM submissions WHERE id=? AND status=\'pending\')':'',params=id?[id]:[];const q=base?stmt(e,'UPDATE recipes SET body=?,revision=revision+1 WHERE slug=? AND revision=?'+pending+' RETURNING slug',raw,s,base,...params):stmt(e,'INSERT INTO recipes(slug,body,revision) SELECT ?,?,1 WHERE 1=1'+pending+' ON CONFLICT DO NOTHING RETURNING slug',s,raw,...params);const log=base?stmt(e,'INSERT INTO published_changes(slug,before_body,after_revision,title) SELECT slug,body,revision+1,? FROM recipes WHERE slug=? AND revision=?'+pending,body.title,s,base,...params):stmt(e,'INSERT INTO published_changes(slug,before_body,after_revision,title) SELECT ?,NULL,1,? WHERE NOT EXISTS(SELECT 1 FROM recipes WHERE slug=?)'+pending,s,body.title,s,...params);const results=await e.DB.batch([log,q,...(id?[stmt(e,"UPDATE submissions SET status='approved',body=? WHERE id=? AND status='pending' AND changes()=1",raw,id)]:[])]);return results[1].results.length===1;}
async function snapshot(e){const tables=['recipes','revisions','submissions','published_changes','cookbook_settings','analytics_daily'];const results=await e.DB.batch(tables.map(t=>e.DB.prepare('SELECT * FROM '+t)));return {version:1,created_at:new Date().toISOString(),...Object.fromEntries(tables.map((t,i)=>[t,results[i].results]))};}
async function backup(e){await cleanupStorage(e);const data=await snapshot(e);const day=data.created_at.slice(0,10);const bytes=encoder.encode(JSON.stringify(data));await guardedPut(e,'backups/'+day+'-'+crypto.randomUUID()+'.json',bytes,{httpMetadata:{contentType:'application/json'}});return day;}
const assetTypes={'/home-screen-guide.png':'image/png','/cookbook-icon.png':'image/png','/':'text/html; charset=utf-8','/index.html':'text/html; charset=utf-8','/app.js':'application/javascript; charset=utf-8','/styles.css':'text/css; charset=utf-8','/cookbook.pdf':'application/pdf','/cookbook-reading-order.pdf':'application/pdf'};
const assetSecurity={'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'SAMEORIGIN','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"};
async function serveAsset(r,e,p){
  if(e.ASSETS)return e.ASSETS.fetch(r);
  if(!Object.hasOwn(assetTypes,p))return new Response('Not found',{status:404});
  if(!['GET','HEAD'].includes(r.method))return new Response('Method not allowed',{status:405,headers:{Allow:'GET, HEAD'}});
  const key='site/'+(p==='/'?'index.html':p.slice(1));await reserveFileOps(e,0,r.method==='HEAD'?1:2);const meta=await e.BUCKET.head(key);if(!meta)return new Response('Asset unavailable',{status:503});
  const headers=new Headers({...assetSecurity,'Content-Type':assetTypes[p],'Cache-Control':p==='/'||p.endsWith('.html')?'no-cache':'public, max-age=86400','ETag':meta.httpEtag,'Accept-Ranges':'bytes','Content-Length':String(meta.size)});
  if(r.headers.get('If-None-Match')===meta.httpEtag&&!r.headers.has('Range')){headers.delete('Content-Length');return new Response(null,{status:304,headers});}
  if(r.method==='HEAD')return new Response(null,{headers});
  let range,status=200;const value=r.headers.get('Range');
  if(value&&(!r.headers.has('If-Range')||r.headers.get('If-Range')===meta.httpEtag)){
    const m=/^bytes=(\d*)-(\d*)$/.exec(value);let start,end;
    if(m&&m[1]){start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),meta.size-1):meta.size-1;}
    else if(m&&m[2]){start=Math.max(0,meta.size-Number(m[2]));end=meta.size-1;}
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=meta.size||end<start){headers.set('Content-Range','bytes */'+meta.size);headers.delete('Content-Length');return new Response(null,{status:416,headers});}
    range={offset:start,length:end-start+1};status=206;headers.set('Content-Length',String(range.length));headers.set('Content-Range',`bytes ${start}-${end}/${meta.size}`);
  }
  const object=await e.BUCKET.get(key,range?{range}:undefined);if(!object)return new Response('Asset unavailable',{status:503});return new Response(object.body,{status,headers});
}
// Anonymous, bounded daily aggregates; no visitor identifier is transmitted or stored.
async function recordAnalytics(e,v){
  const day=new Date().toISOString().slice(0,10);
  const bump=(kind,slug='')=>stmt(e,"INSERT INTO analytics_daily(day,kind,slug,hits) VALUES(?,?,?,1) ON CONFLICT(day,kind,slug) DO UPDATE SET hits=hits+1 WHERE hits<10000",day,kind,slug);
  if(v.kind==='page'){
    const q=[bump('page')];if(v.first===true)q.push(bump('browser'));await e.DB.batch(q);
  }else if(v.kind==='recipe'&&typeof v.slug==='string'&&v.slug.length<=200&&/^[a-z0-9][a-z0-9-]*$/.test(v.slug)){
    await stmt(e,"INSERT INTO analytics_daily(day,kind,slug,hits) SELECT ?,'recipe',slug,1 FROM recipes WHERE slug=? ON CONFLICT(day,kind,slug) DO UPDATE SET hits=hits+1 WHERE hits<10000",day,v.slug).run();
  }else throw new Invalid('Invalid analytics event.');
  return json({ok:true});
}
async function analyticsReport(e){
  const queries=[
    "SELECT day,kind,sum(hits) AS hits FROM analytics_daily WHERE day>=date('now','-29 days') GROUP BY day,kind ORDER BY day",
    "SELECT r.slug,json_extract(r.body,'$.title') AS title,sum(a.hits) AS hits FROM analytics_daily a JOIN recipes r ON r.slug=a.slug WHERE a.kind='recipe' AND a.day>=date('now','-29 days') GROUP BY r.slug ORDER BY hits DESC,title LIMIT 5",
    "SELECT count(*) AS recipes,count(DISTINCT nullif(trim(json_extract(body,'$.contributor')),'')) AS contributors,coalesce(sum(json_type(body,'$.alternative')='object'),0) AS alternatives,count(DISTINCT json_extract(body,'$.category')) AS categories,coalesce(sum(CASE WHEN json_extract(body,'$.date_added')>=date('now','-29 days') THEN 1 ELSE 0 END),0) AS added_30 FROM recipes",
    "SELECT count(*) AS total,coalesce(sum(active=1),0) AS active,(SELECT count(DISTINCT k.id) FROM editor_keys k JOIN sessions s ON s.key_id=k.id WHERE k.role='editor' AND k.active=1 AND s.expires>?) AS signed_in FROM editor_keys WHERE role='editor'",
    "SELECT status,count(*) AS hits FROM submissions GROUP BY status",
    "SELECT count(*) AS published_30 FROM published_changes WHERE created_at>=date('now','-29 days') AND undone_at IS NULL",
    "SELECT min(day) AS first_day FROM analytics_daily"
  ];
  const r=await e.DB.batch(queries.map((q,i)=>i===3?stmt(e,q,Date.now()):e.DB.prepare(q)));
  return json({day:new Date().toISOString().slice(0,10),first_day:r[6].results[0]?.first_day??null,daily:r[0].results,top:r[1].results,collection:r[2].results[0],editors:r[3].results[0],submissions:Object.fromEntries(r[4].results.map(x=>[x.status,x.hits])),activity:r[5].results[0]});
}
async function handle(r,e){const u=new URL(r.url),p=u.pathname,m=r.method;
if(p.startsWith('/photos/')&&m==='GET'){const id=p.slice(8);if(!/^[a-f0-9-]{36}$/.test(id))return new Response('Not found',{status:404});const pub=await stmt(e,"SELECT 1 AS ok FROM recipes WHERE json_extract(body,'$.photo')=? LIMIT 1",id).first();if(!pub&&!await auth(r,e))return new Response('Not found',{status:404});await reserveFileOps(e,0,1);const o=await e.BUCKET.get('photos/'+id);if(!o)return new Response('Not found',{status:404});return new Response(o.body,{headers:{'Content-Type':'image/jpeg','X-Content-Type-Options':'nosniff','Cache-Control':pub?'public, max-age=300':'private, no-store'}});}
if(!p.startsWith('/api/')&&p!='/data/recipes.json')return serveAsset(r,e,p);
if(!['GET','POST'].includes(m))return json({error:'Method not allowed'},405);
if(m==='POST'&&(r.headers.get('Origin')!==u.origin||!r.headers.get('Content-Type')?.startsWith('application/json')))return json({error:'Invalid request'},403);
if(m==='POST'&&(!e.ADMIN_KEY||!e.KEY_PEPPER))return json({error:'The cookbook is available to browse. Contributions will open after administrator setup.'},503);
if(p==='/api/transition-health'&&m==='GET'){const cors={'Access-Control-Allow-Origin':'https://hyperlimn.github.io'};try{await reserveFileOps(e,0,3);const [row,...assets]=await Promise.all([e.DB.prepare('SELECT 1 AS ok FROM recipes LIMIT 1').first(),...['site/index.html','site/app.js','site/styles.css'].map(key=>e.BUCKET.head(key))]);const ok=!!row&&assets.every(asset=>asset&&asset.size>0);return json({ok},ok?200:503,cors);}catch{return json({ok:false},503,cors);}}
if(p==='/api/settings'&&m==='GET')return json(await getSettings(e));
if(p==='/api/analytics/event'&&m==='POST')return recordAnalytics(e,await readBody(r,1024));
const a=await auth(r,e);
if(p==='/data/recipes.json'&&m==='GET'){const {results}=await e.DB.prepare('SELECT body,revision FROM recipes').all();if(!results.length)return json({error:'Catalog has not been imported'},503);const recipes=results.map(x=>({...JSON.parse(x.body),revision:x.revision})).sort((a,b)=>a.title.localeCompare(b.title));return json({recipes,contributors:[...new Set(recipes.map(x=>x.contributor).filter(Boolean))]});}
if(p==='/api/session'&&m==='GET')return json({user:a});
const v=m==='POST'?await readBody(r):{};
if(p==='/api/login'&&m==='POST'){if(!await limit(r,e,'login',8))return json({error:'Try again in 15 minutes'},429);if(typeof v.key!=='string'||v.key.length>256||(v.key.length<4&&!eq(v.key,e.ADMIN_KEY)))return json({error:'Invalid key'},401);const h=await digest(v.key,e);let k;if(e.ADMIN_KEY&&eq(h,await digest(e.ADMIN_KEY,e))){await e.DB.batch([stmt(e,"DELETE FROM sessions WHERE key_id='administrator' AND EXISTS(SELECT 1 FROM editor_keys WHERE id='administrator' AND hash<>?)",h),stmt(e,"INSERT INTO editor_keys(id,label,salt,hash,role,active) VALUES('administrator','Administrator','hmac-v1',?,'admin',1) ON CONFLICT(id) DO UPDATE SET hash=excluded.hash,active=1",h)]);k={id:'administrator',role:'admin',label:'Administrator'};}else{k=await stmt(e,"SELECT id,role,label FROM editor_keys WHERE hash=? AND active=1 AND role='editor'",h).first();}if(!k)return json({error:'Invalid key'},401);const t=token();await stmt(e,'INSERT INTO sessions VALUES(?,?,?)',await hash(t),k.id,Date.now()+365*86400000).run();return json({user:{role:k.role,label:k.label}},200,{'Set-Cookie':`cookbook_session=${t}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=31536000`});}
if(p==='/api/logout'&&m==='POST'){const t=cookie(r);if(t)await stmt(e,'DELETE FROM sessions WHERE hash=?',await hash(t)).run();return json({},200,{'Set-Cookie':'cookbook_session=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0'});}
if(p==='/api/submit'&&m==='POST'){if(!a&&!await limit(r,e,'submit',10))return json({error:'Submission limit reached'},429);const old=v.slug?await stmt(e,'SELECT * FROM recipes WHERE slug=?',v.slug).first():null;if(v.slug&&!old)return json({error:'Recipe not found'},404);if(old&&Number(v.revision)!==old.revision)return json({error:'Recipe changed; reload and try again'},409);const body=clean(v,old?JSON.parse(old.body):null),base=old?.revision||0;const photo=await applyPhoto(v,body,e);if(a){if(await publish(e,body,base))return json({published:true});if(photo)await deleteManaged(e,'photos/'+photo);return json({error:'Revision conflict'},409);}await stmt(e,'INSERT INTO submissions(id,slug,body,base_revision) VALUES(?,?,?,?)',crypto.randomUUID(),body.slug,JSON.stringify(body),base).run();return json({published:false});}
if(!a)return json({error:'Editor access required'},401);
if(p==='/api/pending-count'&&m==='GET'){const row=await e.DB.prepare("SELECT count(*) AS count FROM submissions WHERE status='pending'").first();return json({count:row.count});}
if(p==='/api/pending'&&m==='GET'){const {results}=await e.DB.prepare("SELECT * FROM submissions WHERE status='pending' ORDER BY created_at").all();return json(results.map(x=>({...x,body:JSON.parse(x.body)})));}
if(p==='/api/review'&&m==='POST'){const x=await stmt(e,"SELECT * FROM submissions WHERE id=? AND status='pending'",v.id).first();if(!x)return json({error:'Not pending'},404);if(v.action==='decline'){const result=await stmt(e,"UPDATE submissions SET status='declined' WHERE id=? AND status='pending'",x.id).run();return result.meta.changes?json({ok:true}):json({error:'Already reviewed'},409);}if(v.action!=='approve')return json({error:'Invalid action'},400);const old=JSON.parse(x.body),body=v.body?clean(v.body,old):old;if(!(await getSettings(e)).photos_enabled){const current=x.base_revision?await stmt(e,'SELECT body FROM recipes WHERE slug=?',x.slug).first():null;const existing=current?JSON.parse(current.body).photo:null;if((body.photo||null)!==(existing||null))return json({error:'This request includes a photo change. Turn on recipe photos before approving it.'},403);}const photo=v.body?await applyPhoto(v.body,body,e):null;if(await publish(e,body,x.base_revision,x.id))return json({ok:true});if(photo)await deleteManaged(e,'photos/'+photo);return json({error:'Recipe changed since submission. Compare with the current recipe, then decline and resubmit the corrected version.'},409);}
if(p==='/api/undo'&&m==='GET'){
  const last=await e.DB.prepare('SELECT c.seq,c.title,c.before_body IS NULL AS is_new,c.undone_at,c.after_revision,r.revision AS current_revision FROM published_changes c LEFT JOIN recipes r ON r.slug=c.slug ORDER BY c.seq DESC LIMIT 1').first();
  return json({change:last&&!last.undone_at&&last.current_revision===last.after_revision?{seq:last.seq,title:last.title,is_new:!!last.is_new}:null});
}
if(p==='/api/undo'&&m==='POST'){
  if(!Number.isSafeInteger(v.seq)||v.seq<=0)return json({error:'Choose a change to undo.'},400);
  const last=await stmt(e,'SELECT * FROM published_changes WHERE seq=? AND undone_at IS NULL AND seq=(SELECT MAX(seq) FROM published_changes)',v.seq).first();
  if(!last)return json({error:'The latest change has changed. Please try again.'},409);
  const guard=' AND EXISTS(SELECT 1 FROM published_changes WHERE seq=? AND undone_at IS NULL AND seq=(SELECT MAX(seq) FROM published_changes))';
  const undo=last.before_body===null?stmt(e,'DELETE FROM recipes WHERE slug=? AND revision=?'+guard+' RETURNING slug',last.slug,last.after_revision,last.seq):stmt(e,'UPDATE recipes SET body=?,revision=revision+1 WHERE slug=? AND revision=?'+guard+' RETURNING slug',last.before_body,last.slug,last.after_revision,last.seq);
  const results=await e.DB.batch([undo,stmt(e,'UPDATE published_changes SET undone_at=CURRENT_TIMESTAMP WHERE seq=? AND undone_at IS NULL AND changes()=1',last.seq)]);
  if(results[0].results.length!==1||results[1].meta.changes!==1)return json({error:'The recipe has changed. Please refresh and try again.'},409);
  return json({ok:true,title:last.title,removed:last.before_body===null});
}
if(p==='/api/history'&&m==='GET'){const {results}=await stmt(e,'SELECT * FROM revisions WHERE slug=? ORDER BY revision DESC',u.searchParams.get('slug')).all();return json(results.map(x=>({...x,body:JSON.parse(x.body)})));}
if(a.role!=='admin')return json({error:'Admin access required'},403);
if(p==='/api/analytics'&&m==='GET')return analyticsReport(e);
if(p==='/api/settings'&&m==='POST'){if(typeof v.photos_enabled!=='boolean')return json({error:'Choose on or off.'},400);await stmt(e,'UPDATE cookbook_settings SET photos_enabled=? WHERE id=1',v.photos_enabled?1:0).run();return json(await getSettings(e));}
if(p==='/api/storage'&&m==='GET'){const guard=await e.DB.prepare('SELECT managed_bytes,text_bytes FROM storage_guard WHERE id=1').first();await reserveFileOps(e,1);const site=await e.BUCKET.list({prefix:'site/'});const daily=await stmt(e,'SELECT class_a,class_b,backups FROM daily_file_usage WHERE day=?',new Date().toISOString().slice(0,10)).first();return json({...guard,...daily,class_a_budget:CLASS_A_DAILY,class_b_budget:CLASS_B_DAILY,backups_budget:BACKUPS_DAILY,file_budget:FILE_BUDGET,text_budget:TEXT_BUDGET,site_reserve:SITE_RESERVE,site_bytes:site.objects.reduce((sum,x)=>sum+x.size,0),backup_days:30});}
if(p==='/api/keys'&&m==='GET'){const {results}=await e.DB.prepare("SELECT id,label,role,active FROM editor_keys ORDER BY role,label").all();return json(results);}
if(p==='/api/keys'&&m==='POST'){if(v.id){await e.DB.batch([stmt(e,"UPDATE editor_keys SET active=0 WHERE id=? AND role='editor'",v.id),stmt(e,"DELETE FROM sessions WHERE key_id IN (SELECT id FROM editor_keys WHERE id=? AND role='editor')",v.id)]);return json({ok:true});}if(typeof v.key!=='string'||v.key.length<4||v.key.length>256||!String(v.label||'').trim())return json({error:'Name and unique key of at least 4 characters required'},400);const h=await digest(v.key,e);if(e.ADMIN_KEY&&eq(h,await digest(e.ADMIN_KEY,e)))return json({error:'Choose a different key'},409);const existing=await stmt(e,'SELECT id FROM editor_keys WHERE hash=?',h).first();if(existing)return json({error:'Key already exists; choose a new one'},409);await stmt(e,'INSERT INTO editor_keys(id,label,salt,hash,role) VALUES(?,?,?,?,?)',crypto.randomUUID(),String(v.label).trim().slice(0,100),'hmac-v1',h,'editor').run();return json({ok:true});}
if(p==='/api/backup'&&m==='GET')return json(await snapshot(e),200,{'Content-Disposition':'attachment; filename="spencer-cookbook-backup.json"'});
if(p==='/api/backup'&&m==='POST')return json({day:await backup(e)});
return json({error:'Not found'},404);}
export default {async fetch(r,e){try{return await handle(r,e);}catch(err){if(err instanceof Invalid)return json({error:err.message},err.status);if(String(err.message).includes('Cookbook text storage limit reached'))return json({error:'The cookbook text storage is nearly full. Download a backup and ask an administrator for help.'},507);console.error('Cookbook request failed:',err.message);return json({error:'Request failed. Please try again.'},500);}},async scheduled(_event,e){await e.DB.batch([stmt(e,'DELETE FROM sessions WHERE expires<=?',Date.now()),stmt(e,'DELETE FROM rate_limits WHERE expires<=?',Date.now()),e.DB.prepare("DELETE FROM daily_file_usage WHERE day<date('now','-45 days')"),e.DB.prepare("DELETE FROM analytics_daily WHERE day<date('now','-89 days')")]);await backup(e);}};
