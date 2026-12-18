import {menu, times, purposes, orderStatuses, reservationStatuses} from '../../public/data.js';

const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
class ApiError extends Error{constructor(message,status=400){super(message);this.status=status}}
const err=(msg,status=400)=>{throw new ApiError(msg,status)};
const reference=prefix=>prefix+'-'+Array.from(crypto.getRandomValues(new Uint8Array(9)),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
function str(v,label,max,required=true){if(v===null||v===undefined)v='';if(typeof v!=='string')err('Invalid '+label+'.');v=v.trim();if(v.length>max||required&&!v)err('Enter a valid '+label+'.');return v}
function phone(v){v=str(v,'phone number',20);if(!/^\+?[\d ()-]{7,20}$/.test(v)||v.replace(/\D/g,'').length<7||v.replace(/\D/g,'').length>15)err('Enter a valid phone number.');return v}
function integer(v,min,max,label){if(!Number.isInteger(v)||v<min||v>max)err('Invalid '+label+'.');return v}
function today(d=new Date()){return new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Kolkata'}).format(d)}
function validDate(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T12:00:00Z'))||new Date(v+'T12:00:00Z').toISOString().slice(0,10)!==v||v<today()||v>today(new Date(Date.now()+60*864e5)))err('Select a valid date within the next 60 days.');return v}
function bodyName(b){return str(b.name,'name',80)}
function bodyNotes(b){return str(b.notes,'notes',500,false)}
async function body(request){
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))err('Expected JSON.',415);
 if(Number(request.headers.get('content-length'))>16000)err('Request is too large.',413);
 const t=await request.text();if(t.length>16000)err('Request is too large.',413);
 let obj;try{obj=JSON.parse(t)}catch{err('Invalid JSON.')};if(!obj||typeof obj!=='object'||Array.isArray(obj))err('Invalid request.');return obj;
}
async function getMenu(db){
 const result=await db.prepare('SELECT id,price,available,featured FROM menu_overrides').all();
 const map=new Map(result.results.map(x=>[x.id,x]));
 return menu.map(x=>{const o=map.get(x.id);return o?{...x,price:o.price,available:!!o.available,featured:!!o.featured}:x});
}
async function checkAdmin(request,env){
 if(typeof env.ADMIN_PASSWORD!=='string'||env.ADMIN_PASSWORD.length<16)err('Staff access is not configured.',503);
 const given=request.headers.get('authorization')||'';
 if(!given.startsWith('Bearer '))err('Staff authentication required.',401);
 const enc=new TextEncoder();const a=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(given.slice(7))));const b=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(env.ADMIN_PASSWORD)));
 let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];if(diff)err('Incorrect staff password.',401);
}
const unpackOrder=r=>({...r,items:JSON.parse(r.items)});
function isRef(x,prefix){return typeof x==='string'&&new RegExp('^'+prefix+'-[0-9A-F]{18}$').test(x)}
function sameOrigin(req){const origin=req.headers.get('origin');if(origin&&origin!==new URL(req.url).origin)err('Cross-origin request blocked.',403)}
export async function onRequest({request,env}){
 try{
  const url=new URL(request.url),path=url.pathname.split('/api/').pop().replace(/\/$/,''),method=request.method,db=env.DB;
  if(!['GET','POST','PATCH'].includes(method))return json({error:'Method not allowed.'},405);
  if(method!=='GET')sameOrigin(request);
  if(path==='health'&&method==='GET'){
   if(!db)return json({ready:false,error:'Database binding is missing.'},503);
   try{await db.prepare('SELECT id FROM menu_overrides LIMIT 1').all();return json({ready:true})}catch{return json({ready:false,error:'Database schema is not set up.'},503)}
  }
  if(!db)err('Database is not configured.',503);
  if(path==='menu'&&method==='GET')return json(await getMenu(db));
  if(path==='order'&&method==='POST'){
   const b=await body(request),name=bodyName(b),tel=phone(b.phone),notes=bodyNotes(b);
   if(!Array.isArray(b.items)||!b.items.length||b.items.length>30)err('Add at least one available menu item.');
   const current=await getMenu(db),ids=new Set(),items=[];
   for(const item of b.items){if(!item||typeof item!=='object'||ids.has(item.id))err('Invalid order items.');const product=current.find(x=>x.id===item.id);if(!product?.available)err('An item is unavailable. Refresh the menu.');ids.add(item.id);items.push({id:product.id,name:product.name,price:product.price,quantity:integer(item.quantity,1,20,'quantity')})}
   const total=items.reduce((s,x)=>s+x.price*x.quantity,0),ref=reference('ORD');
   await db.prepare('INSERT INTO orders (ref,name,phone,notes,items,total) VALUES (?,?,?,?,?,?)').bind(ref,name,tel,notes,JSON.stringify(items),total).run();
   return json({ref,status:'Pending',total},201);
  }
  if(path==='reservation'&&method==='POST'){
   const b=await body(request),name=bodyName(b),tel=phone(b.phone),date=validDate(b.date),notes=bodyNotes(b);
   if(!times.includes(b.time))err('Select a valid reservation time.');
   if(Date.parse(date+'T'+b.time+':00+05:30')<=Date.now())err('Choose a reservation time in the future.');
   if(!purposes.includes(b.purpose))err('Select a valid occasion.');
   const guests=integer(b.guests,1,8,'guest count'),ref=reference('RES');
   await db.prepare('INSERT INTO reservations (ref,name,phone,date,time,guests,purpose,notes) VALUES (?,?,?,?,?,?,?,?)').bind(ref,name,tel,date,b.time,guests,b.purpose,notes).run();
   return json({ref,status:'Pending'},201);
  }
  if(path==='contact'&&method==='POST'){
   const b=await body(request),name=bodyName(b),email=str(b.email,'email',150),subject=str(b.subject,'subject',100),message=str(b.message,'message',1500);
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))err('Enter a valid email.');
   await db.prepare('INSERT INTO messages (ref,name,email,subject,message) VALUES (?,?,?,?,?)').bind(reference('MSG'),name,email,subject,message).run();
   return json({ok:true},201);
  }
  if(path.startsWith('track/')&&method==='GET'){
   const ref=path.slice(6).toUpperCase();
   if(isRef(ref,'ORD')){const row=await db.prepare('SELECT ref,status,items,total FROM orders WHERE ref=?').bind(ref).first();if(row)return json(unpackOrder(row));}
   if(isRef(ref,'RES')){const row=await db.prepare('SELECT ref,status,date,time,guests FROM reservations WHERE ref=?').bind(ref).first();if(row)return json(row);}
   err('No request found. Check your reference.',404);
  }
  if(path.startsWith('admin/')){
   await checkAdmin(request,env);
   if(path==='admin/login'&&method==='POST')return json({ok:true});
   if(path==='admin/data'&&method==='GET'){
    const [orderRows,resRows,msgRows,current]=await Promise.all([db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 1000').all(),db.prepare('SELECT * FROM reservations ORDER BY created_at DESC LIMIT 1000').all(),db.prepare('SELECT * FROM messages ORDER BY created_at DESC LIMIT 1000').all(),getMenu(db)]);
    return json({orders:orderRows.results.map(unpackOrder),reservations:resRows.results,messages:msgRows.results,menu:current});
   }
   if(path==='admin/status'&&method==='PATCH'){
    const b=await body(request);let sql;
    if(b.type==='order'&&isRef(b.ref,'ORD')&&orderStatuses.includes(b.status))sql='UPDATE orders SET status=? WHERE ref=?';
    else if(b.type==='reservation'&&isRef(b.ref,'RES')&&reservationStatuses.includes(b.status))sql='UPDATE reservations SET status=? WHERE ref=?';
    else err('Invalid status update.');
    const result=await db.prepare(sql).bind(b.status,b.ref).run();if(!result.meta.changes)err('Request not found.',404);return json({ok:true});
   }
   if(path==='admin/menu'&&method==='PATCH'){
    const b=await body(request);if(!menu.some(x=>x.id===b.id))err('Menu item not found.',404);
    const price=integer(b.price,1,10000,'price');if(typeof b.available!=='boolean'||typeof b.featured!=='boolean')err('Invalid menu settings.');
    await db.prepare('INSERT INTO menu_overrides (id,price,available,featured) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET price=excluded.price,available=excluded.available,featured=excluded.featured').bind(b.id,price,+b.available,+b.featured).run();
    return json({ok:true});
   }
  }
  return json({error:'Not found.'},404);
 }catch(error){if(error instanceof ApiError)return json({error:error.message},error.status);console.error('Café API failure:',error?.name||'Unknown');return json({error:'The café service could not complete your request.'},500)}
}
