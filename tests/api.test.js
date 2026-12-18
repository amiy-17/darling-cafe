import assert from 'node:assert/strict';
import {test,before,after} from 'node:test';
import {spawn} from 'node:child_process';
const password='test-only-password-at-least-16';
const port=18879, base='http://127.0.0.1:'+port+'/api/';
let child,orderRef,reservationRef;
before(async()=>{
 child=spawn(process.execPath,['dev-server.mjs'],{cwd:process.cwd(),env:{...process.env,PORT:String(port),DB_FILE:':memory:',ADMIN_PASSWORD:password},stdio:['ignore','pipe','inherit']});
 await new Promise((resolve,reject)=>{child.stdout.on('data',d=>{if(d.toString().includes('running'))resolve()});child.on('exit',code=>reject(Error('Server exited '+code)));setTimeout(()=>reject(Error('Server start timeout')),5000).unref()});
});
after(()=>{child?.kill()});
async function request(path,method='GET',data,auth=false,headers={}){
 const r=await fetch(base+path,{method,headers:{'content-type':'application/json',...(auth?{authorization:'Bearer '+password}:{}),...headers},...(data!==undefined?{body:JSON.stringify(data)}:{})});
 return {status:r.status,body:await r.json()}
}
test('health check, menu catalogue and protected staff data',async()=>{
 assert.equal((await request('health')).body.ready,true);
 const r=await request('menu');assert.equal(r.status,200);assert.equal(r.body.length,24);assert.equal(r.body.find(x=>x.id==='latte').price,100);
 assert.equal((await request('admin/data')).status,401);
 assert.equal((await request('admin/login','POST',{},true)).status,200);
});
test('checkout calculates authoritative prices, rejects invalid quantities, hides PII',async()=>{
 const customer={name:'Example Customer',phone:'9999999999',notes:'Test only',items:[{id:'latte',quantity:2,price:1}]};
 const rejected=await request('order','POST',{...customer,items:[{id:'latte',quantity:-2}]});assert.equal(rejected.status,400);
 const accepted=await request('order','POST',customer);assert.equal(accepted.status,201);assert.equal(accepted.body.total,200);orderRef=accepted.body.ref;
 const track=await request('track/'+orderRef);assert.equal(track.body.status,'Pending');assert.equal(track.body.items[0].price,100);assert.equal(track.body.phone,undefined);
 assert.equal((await request('admin/status','PATCH',{type:'order',ref:orderRef,status:'Ready'},true)).status,200);
 assert.equal((await request('track/'+orderRef)).body.status,'Ready');
});
test('reservations validate date and allow staff confirmation',async()=>{
 const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
 const customer={name:'Fictional Visitor',phone:'9999999999',date,time:'14:00',guests:4,purpose:'Casual visit',notes:''};
 assert.equal((await request('reservation','POST',{...customer,date:'2000-01-01'})).status,400);
 const r=await request('reservation','POST',customer);assert.equal(r.status,201);reservationRef=r.body.ref;
 const track=await request('track/'+reservationRef);assert.equal(track.body.guests,4);assert.equal(track.body.name,undefined);
 assert.equal((await request('admin/status','PATCH',{type:'reservation',ref:reservationRef,status:'Confirmed'},true)).status,200);
 assert.equal((await request('track/'+reservationRef)).body.status,'Confirmed');
});
test('staff changes menu price and availability; sold-out items cannot be ordered',async()=>{
 const update={id:'latte',price:140,available:false,featured:false};
 assert.equal((await request('admin/menu','PATCH',update)).status,401);
 assert.equal((await request('admin/menu','PATCH',update,true)).status,200);
 const item=(await request('menu')).body.find(x=>x.id==='latte');assert.equal(item.price,140);assert.equal(item.available,false);
 assert.equal((await request('order','POST',{name:'Test',phone:'9999999999',items:[{id:'latte',quantity:1}]})).status,400);
});
test('contact messages saved in protected dashboard and cross-origin submissions rejected',async()=>{
 const details={name:'Test',email:'test@example.com',subject:'Demo',message:'Fictional message'};
 assert.equal((await request('contact','POST',details,false,{origin:'https://example.org'})).status,403);
 assert.equal((await request('contact','POST',details)).status,201);
 const dashboard=await request('admin/data','GET',undefined,true);
 assert.equal(dashboard.status,200);assert.equal(dashboard.body.orders.length,1);assert.equal(dashboard.body.reservations.length,1);assert.equal(dashboard.body.messages[0].subject,'Demo');
});

test('staff can create a new product, expose its category and order it; stock control also applies',async()=>{
 const product={name:'Test Chocolate Cake',category:'Desserts',description:'A fictional test cake.',price:185,plant:true,featured:true,available:true,photo:null};
 assert.equal((await request('admin/products','POST',product)).status,401);
 assert.equal((await request('admin/products','POST',{...product,price:0},true)).status,400);
 const created=await request('admin/products','POST',product,true);assert.equal(created.status,201);
 const id=created.body.id;assert.match(id,/^product-[a-f0-9]{18}$/);
 const newItem=(await request('menu')).body.find(x=>x.id===id);
 assert.equal(newItem.name,product.name);assert.equal(newItem.category,'Desserts');assert.equal(newItem.price,185);assert.equal(newItem.available,true);assert.equal(newItem.custom,true);assert.equal(newItem.hasPhoto,false);
 assert.equal((await request('admin/products','POST',product,true)).status,409);
 const order=await request('order','POST',{name:'Fictional Customer',phone:'9999999999',items:[{id,quantity:2}]});
 assert.equal(order.status,201);assert.equal(order.body.total,370);
 assert.equal((await request('admin/menu','PATCH',{id,price:199,available:false,featured:false},true)).status,200);
 assert.equal((await request('menu')).body.find(x=>x.id===id).available,false);
 assert.equal((await request('order','POST',{name:'Test',phone:'9999999999',items:[{id,quantity:1}]})).status,400);
 assert.equal((await request('admin/menu','PATCH',{id,price:199,available:true,featured:false},true)).status,200);
 assert.equal((await request('menu')).body.find(x=>x.id===id).available,true);
});

test('product photo is uploaded securely and served as separate WebP',async()=>{
 const {readFile}=await import('node:fs/promises');
 const photo=(await readFile('public/assets/espresso-coffee.webp')).toString('base64');
 const product={name:'Photo Test',category:'Coffee',description:'A fictional photo test.',price:100,plant:true,featured:false,available:true,photo};
 assert.equal((await request('admin/products','POST',{...product,photo:'PHN2Zz4='},true)).status,400);
 const created=await request('admin/products','POST',product,true);assert.equal(created.status,201);
 const id=created.body.id;const item=(await request('menu')).body.find(x=>x.id===id);
 assert.equal(item.hasPhoto,true);assert.equal(item.photo_base64,undefined);assert.equal(item.photo,undefined);
 const image=await fetch(base+'product-image/'+id);assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/webp');assert.deepEqual(Buffer.from(await image.arrayBuffer()).toString('base64'),photo);
});

let stockId='espresso',customerToken,managerToken,kitchenToken,cashierToken,tableOrder;
const authHeader=token=>({authorization:'Bearer '+token});
test('edit original products, archive/restore, preserve original order snapshots and photos',async()=>{
 const p=(await request('menu')).body.find(x=>x.id==='espresso');
 const edited={...p,id:p.id,name:'Espresso Classic',description:'Updated espresso description',category:'Specialty Coffee',price:95,plant:true,featured:true,available:true};
 assert.equal((await request('admin/products','PATCH',edited,true)).status,200);
 let newItem=(await request('menu')).body.find(x=>x.id===p.id);assert.equal(newItem.name,'Espresso Classic');assert.equal(newItem.price,95);assert.equal(newItem.image,p.image);
 assert.equal((await request('admin/products','PATCH',{id:p.id,archived:true},true)).status,200);
 assert.equal((await request('menu')).body.find(x=>x.id===p.id),undefined);
 assert.equal((await request('admin/products','PATCH',{id:p.id,archived:false},true)).status,200);
 assert.equal((await request('menu')).body.find(x=>x.id===p.id).name,'Espresso Classic');
 assert.equal((await request('track/'+orderRef)).body.items[0].name,'Café Latte');
});
test('inventory reserves atomically, prevents overselling and restores once on cancellation',async()=>{
 assert.equal((await request('admin/inventory','PATCH',{id:stockId,expected:null,quantity:3,lowStock:2},true)).status,200);
 const customer={name:'Fictional buyer',phone:'9999999999',items:[{id:stockId,quantity:2}]};
 const outcomes=await Promise.all([request('order','POST',customer),request('order','POST',customer)]);
 assert.equal(outcomes.filter(x=>x.status===201).length,1);assert.equal(outcomes.filter(x=>x.status===409).length,1);
 const ref=outcomes.find(x=>x.status===201).body.ref;
 const stock=async()=>(await request('admin/data','GET',undefined,true)).body.menu.find(x=>x.id===stockId).stock;
 assert.equal(await stock(),1);
 assert.equal((await request('admin/inventory','PATCH',{id:stockId,expected:3,quantity:6,lowStock:2},true)).status,409);
 assert.equal((await request('admin/status','PATCH',{type:'order',ref,status:'Cancelled'},true)).status,200);
 assert.equal(await stock(),3);
 assert.equal((await request('admin/status','PATCH',{type:'order',ref,status:'Cancelled'},true)).status,200);
 assert.equal(await stock(),3);
 assert.equal((await request('admin/status','PATCH',{type:'order',ref,status:'Accepted'},true)).status,409);
});
test('customer registration, separate login, private order history and table ordering',async()=>{
 const profile={name:'Demo Guest',phone:'9999999999',email:'guest@example.com',password:'Demo-customer-long-password'};
 const reg=await request('customer/register','POST',profile);assert.equal(reg.status,201);customerToken=reg.body.token;
 assert.equal((await request('customer/profile')).status,401);
 assert.equal((await request('admin/data','GET',undefined,false,authHeader(customerToken))).status,401);
 const login=await request('customer/login','POST',{email:profile.email,password:profile.password});assert.equal(login.status,200);
 assert.equal((await request('customer/login','POST',{email:profile.email,password:'wrong'})).status,401);
 const customer={name:profile.name,phone:profile.phone,table:2,items:[{id:stockId,quantity:1}]};
 assert.equal((await request('admin/tables','PATCH',{number:2,active:false},true)).status,200);
 assert.equal((await request('order','POST',customer,false,authHeader(customerToken))).status,409);
 assert.equal((await request('admin/tables','PATCH',{number:2,active:true},true)).status,200);
 const order=await request('order','POST',customer,false,authHeader(customerToken));assert.equal(order.status,201);tableOrder=order.body.ref;
 const me=await request('customer/profile','GET',undefined,false,authHeader(customerToken));assert.equal(me.body.orders.length,1);assert.equal(me.body.orders[0].table_number,2);assert.equal(me.body.customer.password_hash,undefined);
 const another=await request('customer/register','POST',{...profile,email:'other@example.com'});assert.equal(another.status,201);
 assert.equal((await request('customer/profile','GET',undefined,false,authHeader(another.body.token))).body.orders.length,0);
 assert.equal((await request('track/'+tableOrder)).body.table_number,2);
 assert.equal((await request('customer/logout','POST',{},false,authHeader(login.body.token))).status,200);
 assert.equal((await request('customer/profile','GET',undefined,false,authHeader(login.body.token))).status,401);
});
test('individual role permissions, kitchen redaction and staff revocation',async()=>{
 const accounts={};
 for(const role of ['manager','cashier','kitchen']){
  const email=role+'@example.com',pw='Staff-password-'+role+'-test';
  const r=await request('admin/staff','POST',{name:role,email,password:pw,role},true);assert.equal(r.status,201);accounts[role]=r.body.id;
  const log=await request('admin/login','POST',{email,password:pw});assert.equal(log.status,200);assert.equal(log.body.role,role);accounts[role+'Token']=log.body.token;
 }
 ({managerToken,kitchenToken,cashierToken}=accounts);
 const kitchen=await request('admin/data','GET',undefined,false,authHeader(kitchenToken));assert.equal(kitchen.status,200);assert.equal(kitchen.body.orders.find(o=>o.ref===tableOrder).phone,undefined);assert.equal(kitchen.body.orders.find(o=>o.ref===tableOrder).total,undefined);assert.deepEqual(kitchen.body.messages,[]);
 assert.equal((await request('admin/staff','GET',undefined,false,authHeader(managerToken))).status,403);
 assert.equal((await request('admin/inventory','PATCH',{id:stockId,expected:2,quantity:9,lowStock:2},false,authHeader(cashierToken))).status,403);
 assert.equal((await request('admin/status','PATCH',{type:'order',ref:tableOrder,status:'Cancelled'},false,authHeader(kitchenToken))).status,403);
 assert.equal((await request('admin/status','PATCH',{type:'order',ref:tableOrder,status:'Accepted'},false,authHeader(cashierToken))).status,200);
 assert.equal((await request('admin/status','PATCH',{type:'order',ref:tableOrder,status:'Preparing'},false,authHeader(kitchenToken))).status,200);
 assert.equal((await request('admin/status','PATCH',{type:'order',ref:tableOrder,status:'Ready'},false,authHeader(kitchenToken))).status,200);
 const staff=await request('admin/staff','GET',undefined,true);assert.equal(staff.body.find(x=>x.role==='kitchen').password_hash,undefined);
 assert.equal((await request('admin/staff','PATCH',{id:accounts.kitchen,role:'kitchen',active:false},true)).status,200);
 assert.equal((await request('admin/data','GET',undefined,false,authHeader(kitchenToken))).status,401);
});
test('billing uses integer paise, restricts access and locks recorded payments; sales report reconciles',async()=>{
 const auth=authHeader(cashierToken),details=await request('admin/bill/'+tableOrder,'GET',undefined,false,auth);assert.equal(details.status,200);assert.equal(details.body.order.total,95);
 assert.equal((await request('admin/bill','POST',{ref:tableOrder,discount:9501,taxRate:500},false,auth)).status,400);
 const bill=await request('admin/bill','POST',{ref:tableOrder,discount:500,taxRate:500,method:'Cash'},false,auth);assert.equal(bill.status,200);assert.equal(bill.body.bill.subtotal,9500);assert.equal(bill.body.bill.tax,450);assert.equal(bill.body.bill.total,9450);assert.ok(bill.body.bill.paid_at);
 assert.equal((await request('admin/bill','POST',{ref:tableOrder,discount:0,taxRate:0},false,auth)).status,409);
 assert.equal((await request('admin/status','PATCH',{type:'order',ref:tableOrder,status:'Cancelled'},false,auth)).status,409);
 assert.equal((await request('admin/status','PATCH',{type:'order',ref:tableOrder,status:'Completed'},false,auth)).status,200);
 assert.equal((await request('admin/sales','GET',undefined,false,auth)).status,403);
 const sales=await request('admin/sales','GET',undefined,false,authHeader(managerToken));assert.equal(sales.status,200);
 assert.equal(sales.body.paid.reduce((n,x)=>n+x.collected,0),9450);assert.equal(sales.body.top.find(x=>x.name==='Espresso Classic').units,1);
});
