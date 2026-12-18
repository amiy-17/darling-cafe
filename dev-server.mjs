import {createServer} from 'node:http';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {onRequest} from './functions/api/[[path]].js';
const demo=process.argv.includes('--demo');
const port=Number(process.env.PORT||8788);
const secret=process.env.ADMIN_PASSWORD;
if(!demo&&!secret){console.error('Set ADMIN_PASSWORD (at least 16 characters) before starting live local mode, or run npm run demo.');process.exit(1)}
const db=new DatabaseSync(demo?':memory:':(process.env.DB_FILE||'darling-local.sqlite'));
for(const f of readdirSync('migrations').filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync('migrations/'+f,'utf8'));
export function adapter(db){
 return {prepare(sql){let bindings=[];return {bind(...args){bindings=args;return this},execute(){return {meta:db.prepare(sql).run(...bindings)}},async all(){return {results:db.prepare(sql).all(...bindings)}},async first(){return db.prepare(sql).get(...bindings)||null},async run(){return this.execute()}}},async batch(statements){db.exec('BEGIN');try{const out=statements.map(s=>s.execute());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}}
}
const env={DB:adapter(db),ADMIN_PASSWORD:secret};
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.svg':'image/svg+xml','.json':'application/json'};
const root=resolve('public');
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://'+req.headers.host);
  if(url.pathname.startsWith('/api/')&&!demo){
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const headers=new Headers();for(const [k,v] of Object.entries(req.headers))if(v!==undefined)headers.set(k,Array.isArray(v)?v.join(','):v);
   const r=await onRequest({request:new Request(url,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})}),env});
   res.writeHead(r.status,Object.fromEntries(r.headers));return res.end(Buffer.from(await r.arrayBuffer()));
  }
  const p=resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
  if(!(p.startsWith(root+sep))||!existsSync(p)||!MIME[extname(p)]){res.writeHead(404,{'content-type':'text/plain'});return res.end('Not found')}
  res.writeHead(200,{'content-type':MIME[extname(p)]});res.end(readFileSync(p));
 }catch(e){res.writeHead(500);res.end('Server error')}
});
server.listen(port,'127.0.0.1',()=>console.log('Darling’s Cafe running at http://localhost:'+port+' ('+(demo?'browser demo':'local SQLite')+')'));
