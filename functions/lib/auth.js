const enc=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
function equal(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
export async function hashPassword(password,salt=random(16)){
 const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:100000,hash:'SHA-256'},key,256);
 return {salt,password_hash:hex(bits)};
}
export async function verifyPassword(password,row){const h=await hashPassword(password,row?.salt||'dummy-salt-for-unknown-account');return !!row&&equal(h.password_hash,row.password_hash)}
export async function authLimit(db,request,scope,limit=12,seconds=900){
 const now=Math.floor(Date.now()/1000),ip=request.headers.get('CF-Connecting-IP')||'local';
 const key=await digest(scope+'|'+ip);
 const row=await db.prepare('INSERT INTO auth_limits(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING count').bind(key,now+seconds,now,now).first();
 return row.count<=limit;
}
export async function issueSession(db,id,kind){
 const token='session_'+random(32),now=Math.floor(Date.now()/1000);
 await db.batch([db.prepare('DELETE FROM auth_sessions WHERE expires<=?').bind(now),db.prepare('DELETE FROM auth_limits WHERE expires<=?').bind(now),db.prepare('INSERT INTO auth_sessions(token_hash,account_id,kind,expires) VALUES(?,?,?,?)').bind(await digest(token),id,kind,now+(kind==='customer'?86400:28800))]);
 return token;
}
export const bearer=request=>(request.headers.get('authorization')||'').match(/^Bearer (.{1,220})$/)?.[1]||'';
export async function session(db,request,kind){
 const token=bearer(request);if(!/^session_[0-9a-f]{64}$/.test(token))return null;
 const row=await db.prepare('SELECT account_id,kind FROM auth_sessions WHERE token_hash=? AND expires>?').bind(await digest(token),Math.floor(Date.now()/1000)).first();
 if(!row)return null;
 if(kind==='staff'&&row.kind==='owner')return {id:'owner',name:'Owner',role:'owner'};
 if(kind==='staff'&&row.kind==='staff')return db.prepare('SELECT id,name,email,role FROM staff_accounts WHERE id=? AND active=1').bind(row.account_id).first();
 if(kind==='customer'&&row.kind==='customer')return db.prepare('SELECT id,name,email,phone FROM customers WHERE id=?').bind(row.account_id).first();
 return null;
}
export async function revokeSession(db,request){const token=bearer(request);if(/^session_[0-9a-f]{64}$/.test(token))await db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await digest(token)).run()}
export async function ownerPassword(request,env){
 const given=bearer(request);return typeof env.ADMIN_PASSWORD==='string'&&env.ADMIN_PASSWORD.length>=16&&!!given&&equal(await digest(given),await digest(env.ADMIN_PASSWORD));
}
