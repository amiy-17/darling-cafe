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
