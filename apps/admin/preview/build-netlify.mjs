import {spawnSync} from 'node:child_process';
import {readFileSync,statSync,rmSync,cpSync} from 'node:fs';
import {resolve} from 'node:path';
const target=process.env.ASTRALINK_PREVIEW_TARGET||'admin';
if(!['admin','author'].includes(target))throw Error('ASTRALINK_PREVIEW_TARGET must be admin or author.');
if(!process.env.npm_execpath)throw Error('Run npm run build:netlify.');
const run=spawnSync(process.execPath,[process.env.npm_execpath,'run','build:preview','--',target],{stdio:'inherit'});
if(run.status!==0)throw Error('Preview build failed.');
if(target==='author'){rmSync('dist',{recursive:true,force:true});cpSync('dist-author','dist',{recursive:true});}
const html=readFileSync('dist/index.html','utf8');
const scripts=[...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/g)].map(m=>m[1]);
if(!scripts.length||scripts.some(p=>!/^\/assets\/[a-zA-Z0-9_.-]+\.js$/.test(p)||!statSync(resolve('dist',p.slice(1))).isFile()))throw Error('Compiled JavaScript asset missing; refusing to publish.');
if(!statSync('dist/brand/astralink-horizontal.svg').isFile())throw Error('Brand asset missing.');
console.log('Verified static '+target+' preview: dist/index.html and '+scripts.join(', '));
