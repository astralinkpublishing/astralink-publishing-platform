// Dependency-free localhost preview of synthetic builds. Not a production server.
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {stat,realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,relative,isAbsolute,extname,sep} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.json':'application/json; charset=utf-8','.woff2':'font/woff2'};
const inside=(base,path)=>{const r=relative(base,path);return r!== '..'&&!r.startsWith('..'+sep)&&!isAbsolute(r)};
async function start(folder,port,label){
 const base=await realpath(resolve(root,folder));await stat(resolve(base,'index.html'));await stat(resolve(base,'.ppms-synthetic'));
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  if(req.headers.host!=='127.0.0.1:'+port){res.writeHead(403).end('Local preview only');return}
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return}
  try{
   const path=decodeURIComponent(new URL(req.url,'http://127.0.0.1:'+port).pathname);
   const requested=resolve(base,'.'+(path==='/'?'/index.html':path));
   if(!inside(base,requested)){res.writeHead(403).end();return}
   const actual=await realpath(requested);if(!inside(base,actual)){res.writeHead(403).end();return}
   const info=await stat(actual);const type=mime[extname(actual)];if(!info.isFile()||!type){res.writeHead(404).end();return}
   res.writeHead(200,{'Content-Type':type,'Content-Length':info.size});
   if(req.method==='HEAD'){res.end();return}const stream=createReadStream(actual);stream.on('error',()=>res.destroy());stream.pipe(res);
  }catch{res.writeHead(404).end('Not found')}
 });
 await new Promise((ok,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',ok)});
 console.log(label+': http://127.0.0.1:'+port+'/');return server;
}
const servers=[];
try {
  servers.push(await start('dist', 4173, 'Admin Panel'));
  servers.push(await start('dist-author', 4174, 'Author Portal'));
  if (process.argv.includes('--browser-tests')) {
    servers.push(await start('dist-preview-offline/billing-fixture', 4175, 'Billing test fixture'));
  }
  console.log('Invented demo records only. Press Ctrl+C to stop.');
} catch (error) {
  console.error('Cannot start preview: ' + error.message);
  for (const server of servers) server.close();
  process.exitCode = 1;
}
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{for(const s of servers)s.close();});
