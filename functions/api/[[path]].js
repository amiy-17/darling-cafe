import {hashPassword,verifyPassword,authLimit,issueSession,session,revokeSession,ownerPassword} from '../lib/auth.js';
import {menu, categories, times, purposes, orderStatuses, reservationStatuses} from '../../public/data.js';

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
async function body(request,limit=16000){
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))err('Expected JSON.',415);
 if(Number(request.headers.get('content-length'))>limit)err('Request is too large.',413);
 const t=await request.text();if(t.length>limit)err('Request is too large.',413);
 let obj;try{obj=JSON.parse(t)}catch{err('Invalid JSON.')};if(!obj||typeof obj!=='object'||Array.isArray(obj))err('Invalid request.');return obj;
}
async function getMenu(db,includeArchived=false){
 const [result,custom,details,stock]=await Promise.all([
  db.prepare('SELECT * FROM menu_overrides').all(),
  db.prepare('SELECT id,name,category,description,price,plant,featured,available,photo_base64 IS NOT NULL AS has_photo FROM custom_products ORDER BY created_at DESC').all(),
  db.prepare('SELECT id,name,category,description,plant,photo_changed,photo_base64 IS NOT NULL AS has_photo,archived FROM product_details').all(),
  db.prepare('SELECT * FROM inventory').all()
 ]);
 const map=new Map(result.results.map(x=>[x.id,x])),detailMap=new Map(details.results.map(x=>[x.id,x])),stockMap=new Map(stock.results.map(x=>[x.id,x]));
 const dynamic=custom.results.map(x=>({id:x.id,name:x.name,category:x.category,description:x.description,price:x.price,plant:!!x.plant,featured:!!x.featured,available:!!x.available,hasPhoto:!!x.has_photo,custom:true,image:null}));
 return [...menu,...dynamic].map(x=>{
  const o=map.get(x.id),d=detailMap.get(x.id),i=stockMap.get(x.id);
  const product={...x,...(o?{price:o.price,available:!!o.available,featured:!!o.featured}:{}),...(d?{name:d.name,category:d.category,description:d.description,plant:!!d.plant,archived:!!d.archived,...(d.photo_changed?{hasPhoto:!!d.has_photo,customPhoto:true}:{} )}:{}),stock:i?.quantity??null,lowStock:i?.reorder_level??5};
  product.manualAvailable=product.available;
  product.available=product.manualAvailable&&!product.archived&&product.stock!==0;
  return product;
 }).filter(x=>includeArchived||!x.archived);
}
const publicMenu=rows=>rows.map(({stock,lowStock,manualAvailable,archived,...x})=>x);
const unpackOrder=r=>({...r,items:JSON.parse(r.items)});
const email=v=>{v=str(v,'email',150).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))err('Enter a valid email.');return v};
const password=v=>{if(typeof v!=='string'||v.length<12||v.length>128)err('Choose a password of 12–128 characters.');return v};
const loginPassword=v=>{if(typeof v!=='string'||!v||v.length>128)err('Incorrect email or password.',401);return v};
const roles=['manager','cashier','kitchen'];
const can=(actor,...allowed)=>{if(actor.role!=='owner'&&!allowed.includes(actor.role))err('You do not have permission for this action.',403)};
async function throttle(db,request,scope,limit=12,seconds=900){if(!await authLimit(db,request,scope,limit,seconds))err('Too many attempts. Try again later.',429)}
async function staffAccess(request,env){
 const actor=await session(env.DB,request,'staff');
 if(actor)return actor;
 // Preserve compatibility with the owner's existing secret-based admin access.
 if(await ownerPassword(request,env))return {id:'owner',name:'Owner',role:'owner'};
 await throttle(env.DB,request,'invalid-admin',30);
 err('Staff authentication required or session expired.',401);
}
function parsePhoto(value){
 if(value===null||value===undefined||value==='')return null;
 if(typeof value!=='string'||value.length>360000||!(/^[A-Za-z0-9+/]+={0,2}$/).test(value))err('Upload a smaller, valid product image.');
 let bytes;try{bytes=atob(value)}catch{err('Invalid image.')}
 if(bytes.length<16||bytes.slice(0,4)!=='RIFF'||bytes.slice(8,12)!=='WEBP')err('Only processed WebP photos are supported.');
 return value;
}
function productInput(b,current,id){
 const name=str(b.name,'product name',80),categoryInput=str(b.category,'category',40),description=str(b.description,'description',350);
 if(categoryInput.toLowerCase()==='all')err('Choose a category name other than All.');
 if(current.some(x=>x.id!==id&&!x.archived&&x.name.toLowerCase()===name.toLowerCase()))err('A product with this name already exists.',409);
 const category=[...categories,...current.map(x=>x.category)].find(x=>x.toLowerCase()===categoryInput.toLowerCase())||categoryInput;
 const price=integer(b.price,1,10000,'price');if(typeof b.plant!=='boolean'||typeof b.available!=='boolean'||typeof b.featured!=='boolean')err('Invalid menu settings.');
 return {name,category,description,price,plant:+b.plant,available:+b.available,featured:+b.featured};
}
const override=(db,id,price,available,featured)=>db.prepare('INSERT INTO menu_overrides(id,price,available,featured) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET price=excluded.price,available=excluded.available,featured=excluded.featured').bind(id,price,available,featured);
const ordersQuery='SELECT o.*,c.table_number,b.total AS billed_total,b.paid_at,b.payment_method FROM orders o LEFT JOIN order_context c ON c.ref=o.ref LEFT JOIN bills b ON b.ref=o.ref';
function dateRange(url){
 const end=url.searchParams.get('end')||today(),start=url.searchParams.get('start')||today(new Date(Date.now()-29*864e5));
 if(![start,end].every(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d)||start>end||Date.parse(end)-Date.parse(start)>365*864e5)err('Choose a valid range of up to 366 days.');
 return {start,end};
}
function isRef(x,prefix){return typeof x==='string'&&new RegExp('^'+prefix+'-[0-9A-F]{18}$').test(x)}
function sameOrigin(req){const origin=req.headers.get('origin');if(origin&&origin!==new URL(req.url).origin)err('Cross-origin request blocked.',403)}
export async function onRequest({request,env}){
 try{
  const url=new URL(request.url),path=url.pathname.split('/api/').pop().replace(/\/$/,''),method=request.method,db=env.DB;
  if(!['GET','POST','PATCH'].includes(method))return json({error:'Method not allowed.'},405);
  if(method!=='GET')sameOrigin(request);
  if(path==='health'&&method==='GET'){
   if(!db)return json({ready:false,error:'Database binding is missing.'},503);
   try{await db.prepare('SELECT id FROM menu_overrides LIMIT 1').all();await db.prepare('SELECT id FROM custom_products LIMIT 1').all();await db.prepare('SELECT id FROM inventory LIMIT 1').all();return json({ready:true})}catch{return json({ready:false,error:'Database schema is not set up.'},503)}
  }
  if(!db)err('Database is not configured.',503);
  if(path==='menu'&&method==='GET')return json(publicMenu(await getMenu(db)));
  if(path.startsWith('product-image/')&&method==='GET'){
   const id=path.slice('product-image/'.length);if(!menu.some(x=>x.id===id)&&!/^product-[0-9a-f]{18}$/.test(id))err('Image not found.',404);
   const detail=await db.prepare('SELECT photo_base64,photo_changed,archived FROM product_details WHERE id=?').bind(id).first();
   if(detail?.archived)err('Image not found.',404);
   const row=detail?.photo_changed?detail:await db.prepare('SELECT photo_base64 FROM custom_products WHERE id=?').bind(id).first();
   if(!row?.photo_base64)err('Image not found.',404);
   const bytes=Uint8Array.from(atob(row.photo_base64),c=>c.charCodeAt(0));
   return new Response(bytes,{headers:{'content-type':'image/webp','cache-control':'no-cache','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
  }
  if(path==='tables'&&method==='GET')return json((await db.prepare('SELECT number FROM cafe_tables WHERE active=1 ORDER BY number').all()).results.map(x=>x.number));
  if(path==='customer/register'&&method==='POST'){
   await throttle(db,request,'registration',10,3600);
   const b=await body(request),name=bodyName(b),tel=phone(b.phone),mail=email(b.email),pass=password(b.password);
   if(await db.prepare('SELECT id FROM customers WHERE email=?').bind(mail).first())err('An account with this email already exists.',409);
   const id=reference('CUS'),hash=await hashPassword(pass);
   try{await db.prepare('INSERT INTO customers(id,name,phone,email,salt,password_hash) VALUES(?,?,?,?,?,?)').bind(id,name,tel,mail,hash.salt,hash.password_hash).run()}catch(e){if(String(e).includes('UNIQUE'))err('An account with this email already exists.',409);throw e}
   return json({token:await issueSession(db,id,'customer')},201);
  }
  if(path==='customer/login'&&method==='POST'){
   await throttle(db,request,'customer-login');
   const b=await body(request),mail=email(b.email),pass=loginPassword(b.password),row=await db.prepare('SELECT * FROM customers WHERE email=?').bind(mail).first();
   if(!await verifyPassword(pass,row))err('Incorrect email or password.',401);
   return json({token:await issueSession(db,row.id,'customer')});
  }
  if(path.startsWith('customer/')){
   const actor=await session(db,request,'customer');if(!actor)err('Please sign in again.',401);
   if(path==='customer/logout'&&method==='POST'){await revokeSession(db,request);return json({ok:true})}
   if(path==='customer/profile'&&method==='GET'){
    const rows=await db.prepare(ordersQuery+' WHERE c.customer_id=? ORDER BY o.created_at DESC LIMIT 100').bind(actor.id).all();
    return json({customer:actor,orders:rows.results.map(({name,phone,...r})=>unpackOrder(r))});
   }
  }
  if(path==='order'&&method==='POST'){
   await throttle(db,request,'orders',60,3600);
   const b=await body(request),name=bodyName(b),tel=phone(b.phone),notes=bodyNotes(b);
   const customer=await session(db,request,'customer');
   if(request.headers.has('authorization')&&!customer)err('Please sign in again or sign out to order as a guest.',401);
   const table=b.table===null||b.table===undefined?null:integer(b.table,1,12,'table number');
   if(table&&!await db.prepare('SELECT number FROM cafe_tables WHERE number=? AND active=1').bind(table).first())err('This table is not accepting orders.',409);
   if(!Array.isArray(b.items)||!b.items.length||b.items.length>30)err('Add at least one available menu item.');
   const current=await getMenu(db),ids=new Set(),items=[];
   for(const item of b.items){if(!item||typeof item!=='object'||ids.has(item.id))err('Invalid order items.');const product=current.find(x=>x.id===item.id);if(!product?.available)err('An item is unavailable. Refresh the menu.');ids.add(item.id);const quantity=integer(item.quantity,1,20,'quantity');if(product.stock!==null&&quantity>product.stock)err(product.name+' has only '+product.stock+' left.',409);items.push({id:product.id,name:product.name,price:product.price,quantity})}
   const total=items.reduce((s,x)=>s+x.price*x.quantity,0),ref=reference('ORD');
   try{await db.batch([
    db.prepare('INSERT INTO orders(ref,name,phone,notes,items,total) VALUES(?,?,?,?,?,?)').bind(ref,name,tel,notes,JSON.stringify(items),total),
    db.prepare('INSERT INTO order_context(ref,customer_id,table_number) VALUES(?,?,?)').bind(ref,customer?.id||null,table)
   ])}catch(e){if(/stock_unavailable|table_inactive/.test(String(e)))err('Stock or table availability changed. Refresh and try again.',409);throw e}
   return json({ref,status:'Pending',total,table_number:table},201);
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
   if(isRef(ref,'ORD')){const row=await db.prepare('SELECT o.ref,o.status,o.items,o.total,c.table_number,b.total AS billed_total,b.paid_at FROM orders o LEFT JOIN order_context c ON c.ref=o.ref LEFT JOIN bills b ON b.ref=o.ref WHERE o.ref=?').bind(ref).first();if(row)return json(unpackOrder(row));}
   if(isRef(ref,'RES')){const row=await db.prepare('SELECT ref,status,date,time,guests FROM reservations WHERE ref=?').bind(ref).first();if(row)return json(row);}
   err('No request found. Check your reference.',404);
  }
  if(path==='admin/login'&&method==='POST'){
   const b=await body(request);
   if(b.email){
    await throttle(db,request,'staff-login');
    const mail=email(b.email),pass=loginPassword(b.password),row=await db.prepare('SELECT * FROM staff_accounts WHERE email=?').bind(mail).first();
    if(!await verifyPassword(pass,row)||!row.active)err('Incorrect email or password.',401);
    return json({ok:true,role:row.role,token:await issueSession(db,row.id,'staff')});
   }
   if(!await ownerPassword(request,env)){await throttle(db,request,'invalid-admin',30);err('Incorrect owner password.',401)}
   return json({ok:true,role:'owner',token:await issueSession(db,'owner','owner')});
  }
  if(path.startsWith('admin/')){
   const actor=await staffAccess(request,env);
   if(path==='admin/logout'&&method==='POST'){await revokeSession(db,request);return json({ok:true})}
   if(path==='admin/data'&&method==='GET'){
    const management=['owner','manager'].includes(actor.role),kitchen=actor.role==='kitchen';
    const [orderRows,resRows,msgRows,current]=await Promise.all([
     db.prepare(ordersQuery+(kitchen?" WHERE o.status NOT IN ('Completed','Cancelled')":"")+' ORDER BY o.created_at DESC LIMIT 1000').all(),
     kitchen?{results:[]}:db.prepare('SELECT * FROM reservations ORDER BY created_at DESC LIMIT 1000').all(),
     management?db.prepare('SELECT * FROM messages ORDER BY created_at DESC LIMIT 1000').all():{results:[]},
     management?getMenu(db,true):getMenu(db)
    ]);
    return json({actor,orders:orderRows.results.map(x=>kitchen?{ref:x.ref,name:'Kitchen order',table_number:x.table_number,notes:x.notes,items:JSON.parse(x.items).map(i=>({name:i.name,quantity:i.quantity})),status:x.status,created_at:x.created_at}:unpackOrder(x)),reservations:resRows.results,messages:msgRows.results,menu:management?current:publicMenu(current)});
   }
   if(path==='admin/status'&&method==='PATCH'){
    const b=await body(request);let sql;
    if(b.type==='order'&&isRef(b.ref,'ORD')&&orderStatuses.includes(b.status)){
     if(actor.role==='kitchen'&&!['Preparing','Ready'].includes(b.status))err('Kitchen may only update preparation status.',403);
     sql=actor.role==='kitchen'?"UPDATE orders SET status=? WHERE ref=? AND status IN ('Accepted','Preparing','Ready')":"UPDATE orders SET status=? WHERE ref=?";
    }else if(b.type==='reservation'&&isRef(b.ref,'RES')&&reservationStatuses.includes(b.status)){can(actor,'manager','cashier');sql='UPDATE reservations SET status=? WHERE ref=?'}
    else err('Invalid status update.');
    try{const result=await db.prepare(sql).bind(b.status,b.ref).run();if(!result.meta.changes)err('Request not found or transition unavailable.',404)}
    catch(e){if(/cancelled_order|paid_order|completed_order/.test(String(e)))err('Cancelled and completed orders are final; paid orders cannot be cancelled.',409);throw e}
    return json({ok:true});
   }
   if(path==='admin/products'&&method==='POST'){
    can(actor,'manager');
    const b=await body(request,400000),current=await getMenu(db,true),p=productInput(b,current);
    if(current.length>=500)err('The menu has reached its 500-product limit.',409);
    if(current.some(x=>x.name.toLowerCase()===p.name.toLowerCase()))err('This product already exists, possibly in the archive.',409);
    const id='product-'+reference('P').slice(2).toLowerCase(),photo=parsePhoto(b.photo);
    await db.prepare('INSERT INTO custom_products(id,name,category,description,price,plant,featured,available,photo_base64) VALUES (?,?,?,?,?,?,?,?,?)').bind(id,p.name,p.category,p.description,p.price,p.plant,p.featured,p.available,photo).run();
    return json({id,ok:true},201);
   }
   if(path==='admin/products'&&method==='PATCH'){
    can(actor,'manager');const b=await body(request,400000),current=await getMenu(db,true),existing=current.find(x=>x.id===b.id);
    if(!existing)err('Product not found.',404);
    const old=await db.prepare('SELECT photo_base64,photo_changed FROM product_details WHERE id=?').bind(b.id).first();
    const archiveOnly=typeof b.archived==='boolean'&&b.name===undefined;
    const p=archiveOnly?{...existing,available:+existing.manualAvailable,featured:+existing.featured,plant:+existing.plant}:productInput(b,current,b.id);
    const archived=typeof b.archived==='boolean'?b.archived:!!existing.archived;
    if(!archived&&current.some(x=>x.id!==b.id&&!x.archived&&x.name.toLowerCase()===p.name.toLowerCase()))err('A product with this name already exists.',409);
    const changed=b.photo!==undefined,photo=changed?parsePhoto(b.photo):old?.photo_base64??null;
    await db.batch([db.prepare('INSERT INTO product_details(id,name,category,description,plant,photo_base64,photo_changed,archived) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,category=excluded.category,description=excluded.description,plant=excluded.plant,photo_base64=excluded.photo_base64,photo_changed=excluded.photo_changed,archived=excluded.archived').bind(b.id,p.name,p.category,p.description,p.plant,photo,changed?1:old?.photo_changed??0,+archived),override(db,b.id,p.price,p.available,p.featured)]);
    return json({ok:true});
   }
   if(path==='admin/menu'&&method==='PATCH'){
    can(actor,'manager');const b=await body(request);if(!(await getMenu(db,true)).some(x=>x.id===b.id))err('Menu item not found.',404);
    const price=integer(b.price,1,10000,'price');if(typeof b.available!=='boolean'||typeof b.featured!=='boolean')err('Invalid menu settings.');
    await override(db,b.id,price,+b.available,+b.featured).run();return json({ok:true});
   }
   if(path==='admin/inventory'&&method==='PATCH'){
    can(actor,'manager');const b=await body(request),p=(await getMenu(db,true)).find(x=>x.id===b.id);if(!p)err('Product not found.',404);
    const qty=b.quantity===null?null:integer(b.quantity,0,100000,'stock quantity'),low=integer(b.lowStock,0,10000,'low-stock threshold');
    // Prevent overwriting deductions that happened after the screen was loaded.
    const expected=b.expected===null?null:integer(b.expected,0,100000,'previous stock');
    let result;try{result=await db.prepare('INSERT INTO inventory(id,quantity,reorder_level) SELECT ?,?,? WHERE ? IS NULL OR EXISTS(SELECT 1 FROM inventory WHERE id=? AND quantity IS ?) ON CONFLICT(id) DO UPDATE SET quantity=excluded.quantity,reorder_level=excluded.reorder_level WHERE inventory.quantity IS ?').bind(b.id,qty,low,expected,b.id,expected,expected).run()}catch(e){if(String(e).includes('stock_allocated'))err('Finish or cancel open orders before turning off tracking for this product.',409);throw e}
    if(!result.meta.changes)err('Stock has changed. Refresh and try again.',409);
    return json({ok:true});
   }
   if(path==='admin/staff'&&method==='GET'){can(actor);return json((await db.prepare('SELECT id,name,email,role,active FROM staff_accounts ORDER BY name').all()).results)}
   if(path==='admin/staff'&&method==='POST'){
    can(actor);const b=await body(request),name=bodyName(b),mail=email(b.email),pass=password(b.password);
    if(!roles.includes(b.role))err('Invalid staff role.');
    if(await db.prepare('SELECT id FROM staff_accounts WHERE email=?').bind(mail).first())err('This staff email already exists.',409);
    const h=await hashPassword(pass),id=reference('STF');
    await db.prepare('INSERT INTO staff_accounts(id,name,email,role,salt,password_hash) VALUES(?,?,?,?,?,?)').bind(id,name,mail,b.role,h.salt,h.password_hash).run();
    return json({ok:true,id},201);
   }
   if(path==='admin/staff'&&method==='PATCH'){
    can(actor);const b=await body(request),existing=await db.prepare('SELECT id FROM staff_accounts WHERE id=?').bind(b.id).first();
    if(!existing)err('Staff account not found.',404);if(!roles.includes(b.role)||typeof b.active!=='boolean')err('Invalid staff settings.');
    const statements=[db.prepare('UPDATE staff_accounts SET role=?,active=? WHERE id=?').bind(b.role,+b.active,b.id),db.prepare("DELETE FROM auth_sessions WHERE kind='staff' AND account_id=?").bind(b.id)];
    if(b.password){const h=await hashPassword(password(b.password));statements.push(db.prepare('UPDATE staff_accounts SET salt=?,password_hash=? WHERE id=?').bind(h.salt,h.password_hash,b.id))}
    await db.batch(statements);return json({ok:true});
   }
   if(path==='admin/tables'&&method==='GET'){can(actor,'manager');return json((await db.prepare('SELECT * FROM cafe_tables ORDER BY number').all()).results)}
   if(path==='admin/tables'&&method==='PATCH'){can(actor,'manager');const b=await body(request),number=integer(b.number,1,12,'table');if(typeof b.active!=='boolean')err('Invalid table setting.');await db.prepare('UPDATE cafe_tables SET active=? WHERE number=?').bind(+b.active,number).run();return json({ok:true})}
   if(path.startsWith('admin/bill/')&&method==='GET'){
    can(actor,'manager','cashier');const ref=path.slice(11);if(!isRef(ref,'ORD'))err('Order not found.',404);
    const order=await db.prepare(ordersQuery+' WHERE o.ref=?').bind(ref).first();if(!order)err('Order not found.',404);
    const bill=await db.prepare('SELECT * FROM bills WHERE ref=?').bind(ref).first();return json({order:unpackOrder(order),bill});
   }
   if(path==='admin/bill'&&method==='POST'){
    can(actor,'manager','cashier');const b=await body(request),order=await db.prepare('SELECT * FROM orders WHERE ref=?').bind(b.ref).first();
    if(!order||order.status==='Cancelled')err('Order not found or cancelled.',404);
    const subtotal=order.total*100,discount=integer(b.discount,0,subtotal,'discount (paise)'),taxRate=integer(b.taxRate,0,10000,'tax rate'),tax=Math.round((subtotal-discount)*taxRate/10000),total=subtotal-discount+tax;
    const payment=b.method||null;if(payment&&!['Cash','UPI','Card','Other'].includes(payment))err('Invalid payment method.');
    const result=await db.prepare("INSERT INTO bills(ref,subtotal,discount,tax_rate,tax,total,payment_method,paid_at) VALUES(?,?,?,?,?,?,?,CASE WHEN ? IS NOT NULL THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE NULL END) ON CONFLICT(ref) DO UPDATE SET subtotal=excluded.subtotal,discount=excluded.discount,tax_rate=excluded.tax_rate,tax=excluded.tax,total=excluded.total,payment_method=excluded.payment_method,paid_at=excluded.paid_at,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE bills.paid_at IS NULL").bind(b.ref,subtotal,discount,taxRate,tax,total,payment,payment).run();
    if(!result.meta.changes)err('A paid bill cannot be changed.',409);
    return json({ok:true,bill:await db.prepare('SELECT * FROM bills WHERE ref=?').bind(b.ref).first()});
   }
   if(path==='admin/sales'&&method==='GET'){
    can(actor,'manager');const {start,end}=dateRange(url),day="date(o.created_at,'+05:30')",paidDay="date(b.paid_at,'+05:30')";
    const [daily,top,paid]=await Promise.all([
     db.prepare('SELECT '+day+" AS day,COUNT(*) AS orders,SUM(CASE WHEN status='Completed' THEN total ELSE 0 END) AS completed,SUM(CASE WHEN status='Cancelled' THEN 1 ELSE 0 END) AS cancelled FROM orders o WHERE "+day+' BETWEEN ? AND ? GROUP BY day ORDER BY day').bind(start,end).all(),
     db.prepare("SELECT json_extract(j.value,'$.name') AS name,SUM(json_extract(j.value,'$.quantity')) AS units,SUM(json_extract(j.value,'$.quantity')*json_extract(j.value,'$.price')) AS value FROM orders o,json_each(o.items) j WHERE o.status='Completed' AND "+day+' BETWEEN ? AND ? GROUP BY name ORDER BY units DESC LIMIT 10').bind(start,end).all(),
     db.prepare('SELECT '+paidDay+' AS day,COUNT(*) AS count,SUM(b.total) AS collected FROM bills b WHERE b.paid_at IS NOT NULL AND '+paidDay+' BETWEEN ? AND ? GROUP BY day ORDER BY day').bind(start,end).all()
    ]);return json({start,end,daily:daily.results,top:top.results,paid:paid.results});
   }
  }
  return json({error:'Not found.'},404);
 }catch(error){if(error instanceof ApiError)return json({error:error.message},error.status);console.error('Café API failure:',error?.name||'Unknown');return json({error:'The café service could not complete your request.'},500)}
}
