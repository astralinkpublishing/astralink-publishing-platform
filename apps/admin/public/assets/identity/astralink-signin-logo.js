
'use strict';
const svg=document.getElementById('logo'), NS='http://www.w3.org/2000/svg', $=id=>document.getElementById(id), defs=svg.querySelector('defs');
const make=(tag,attrs={},parent=svg)=>{let e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);parent.appendChild(e);return e};
const clamp=x=>Math.max(0,Math.min(1,x)), p=(t,a,b)=>clamp((t-a)/(b-a)), smooth=x=>x*x*(3-2*x), ease=x=>1-Math.pow(1-x,3), lerp=(a,b,x)=>a+(b-a)*x, opacity=(e,v)=>e.style.opacity=String(clamp(v)), trans=(e,v)=>e.setAttribute('transform',v), hide=e=>opacity(e,0);
const original={swoosh:$('swoosh'),book:$('book-pages'),star:$('central-eight-point-star'),stars:$('six-small-stars'),word:$('wordmark-editable'),pub:$('publishing'),accent:$('wordmark-i-accent')};
const originalTransforms=new Map();for(const e of svg.querySelectorAll('[transform]'))originalTransforms.set(e,e.getAttribute('transform'));
const base=e=>originalTransforms.get(e)||'';
function gradient(id,stops,attrs={}){const g=make('linearGradient',{id,x1:'0%',x2:'100%',...attrs},defs);for(const [offset,color,alpha] of stops)make('stop',{offset,'stop-color':color,'stop-opacity':alpha},g);return g}
gradient('fx-shimmer',[['0%','#ffffff',0],['36%','#f3bd91',0],['48%','#fff0d8',.7],['52%','#fff8eb',.9],['65%','#f3bd91',0],['100%','#ffffff',0]],{gradientUnits:'objectBoundingBox',x1:'0%',y1:'0%',x2:'100%',y2:'65%'});
const glow=make('radialGradient',{id:'fx-glow'},defs);for(const [o,c,a] of [['0%','#fff0d8',.8],['22%','#f5be91',.37],['60%','#e99e65',.09],['100%','#e99e65',0]])make('stop',{offset:o,'stop-color':c,'stop-opacity':a},glow);
const blueGlow=make('radialGradient',{id:'fx-blue-glow'},defs);for(const [o,c,a] of [['0%','#d5edff',.75],['28%','#5aa9ff',.4],['100%','#1876da',0]])make('stop',{offset:o,'stop-color':c,'stop-opacity':a},blueGlow);
const filter=make('filter',{id:'fx-soft',x:'-100%',y:'-100%',width:'300%',height:'300%'},defs);make('feGaussianBlur',{stdDeviation:5},filter);
function clipShape(id,d){const c=make('clipPath',{id,clipPathUnits:'userSpaceOnUse'},defs);make('path',{d},c);return c}
clipShape('fx-star-clip',$('path55').getAttribute('d'));clipShape('fx-ink-clip',$('path48').getAttribute('d'));
const effects=make('g',{id:'temporary-cinematic-effects','pointer-events':'none'});
const trails=make('g',{},effects);const glowStar=make('circle',{cx:275,cy:73,r:55,fill:'url(#fx-glow)'},effects);
// The source star falls independently; the five satellites enter laterally.
const stars=Array.from(original.stars.children), positions=[[275,73],[275,139],[382,195],[418,286],[375,370],[275,421]], origins=[[275,24],[905,15],[975,115],[1010,286],[985,470],[905,595]], begins=[0,2.00,2.12,2.24,2.36,2.48];
const arrival=stars.map((e,i)=>{let [x,y]=positions[i],[sx,sy]=origins[i];
  let d;
  if(i===0){
    d=`M${x} ${sy} L${x} ${y}`;
  }else{
    const c1x=sx-180, c1y=sy+(286-sy)*.20;
    const c2x=x+150, c2y=y+(286-y)*.42;
    d=`M${sx} ${sy} C${c1x} ${c1y} ${c2x} ${c2y} ${x} ${y}`;
  }
  let path=make('path',{d,fill:'none',stroke:'none'},defs);
  let trail=make('path',{d,fill:'none',stroke:'#E99E65','stroke-width':i===0?2.8:2.15,'stroke-linecap':'round'},trails);
  let bloom=make('path',{d,fill:'none',stroke:'#F5BE91','stroke-width':i===0?9:7.5,'stroke-linecap':'round',filter:'url(#fx-soft)'},trails);
  return{e,path,trail,bloom,x,y,len:path.getTotalLength()}
});
const fallingHalo=make('circle',{r:35,fill:'url(#fx-glow)'},effects);
// Swept fluid front, clipped to original vector silhouette. Variable width follows the actual curve.
const guide=make('path',{d:'M244 74 C174 136 107 227 90 306 C68 382 126 432 184 468 C230 496 264 543 275 582',fill:'none'},defs),L=guide.getTotalLength();
const mask=make('mask',{id:'fx-ink-mask',maskUnits:'userSpaceOnUse',maskContentUnits:'userSpaceOnUse',x:-350,y:-45,width:1250,height:985},defs);const maskPath=make('path',{fill:'white'},mask);const maskFull=make('rect',{x:-350,y:-45,width:1250,height:985,fill:'white',opacity:0},mask);original.swoosh.setAttribute('mask','url(#fx-ink-mask)');
const liquidGlow=make('circle',{r:28,fill:'url(#fx-blue-glow)'},effects);const liquidTip=make('ellipse',{rx:3,ry:7,fill:'#D9EFFF'},effects);const copperTip=make('circle',{r:3.6,fill:'#F7C49A'},effects);
const bridge=make('path',{d:'M275 73 Q258 65 244 74',fill:'none',stroke:'#E99E65','stroke-width':2.2,'stroke-linecap':'round'},effects);
const inkSheen=make('g',{'clip-path':'url(#fx-ink-clip)','mask':'url(#fx-ink-mask)'},effects);const inkBand=make('rect',{x:-150,y:-200,width:170,height:1000,fill:'url(#fx-shimmer)'},inkSheen);
const starSweep=make('g',{'clip-path':'url(#fx-star-clip)'},effects);const starBand=make('rect',{x:0,y:95,width:145,height:370,fill:'url(#fx-shimmer)'},starSweep);
const starBloom=make('circle',{cx:275,cy:286,r:94,fill:'url(#fx-glow)'},effects);
const impact=make('circle',{cx:275,cy:582,r:48,fill:'url(#fx-glow)'},effects);
const bookParts=Array.from(original.book.children);const wordParts=Array.from($('main-wordmark-text').children).filter(e=>e!==original.accent);const letters=Array.from(original.pub.children).filter(e=>!e.id.startsWith('publishing-rule'));const rules=Array.from(original.pub.children).filter(e=>e.id.startsWith('publishing-rule'));
// Separate, local-space reveal clips retain all original path coordinates.
const wordClips=wordParts.map((e,i)=>{const b=e.getBBox(),c=make('clipPath',{id:'fx-word-'+i},defs),rect=make('rect',{x:b.x-2,y:b.y-4,width:0,height:b.height+8},c);e.setAttribute('clip-path',`url(#fx-word-${i})`);return{rect,b}});
const ruleClips=rules.map((e,i)=>{const b=e.getBBox(),c=make('clipPath',{id:'fx-rule-'+i},defs),rect=make('rect',{x:b.x,y:b.y-4,width:0,height:b.height+8},c);e.setAttribute('clip-path',`url(#fx-rule-${i})`);return{rect,b}});
const acBox=original.accent.getBBox();const acMatrix=original.accent.getCTM(); // its parent-space transform is kept unchanged
const accentWrap=make('g',{},original.accent.parentNode);original.accent.parentNode.insertBefore(accentWrap,original.accent);accentWrap.appendChild(original.accent);
const acTransform=base(original.accent);const acMatch=acTransform.match(/translate\(([-\d.]+)[ ,]+([-\d.]+)\)/);const acX=acMatch?+acMatch[1]:0,acY=acMatch?+acMatch[2]:0;
const accentGlow=make('circle',{cx:acX,cy:acY,r:24,fill:'url(#fx-blue-glow)'},accentWrap);accentWrap.insertBefore(accentGlow,original.accent);
// Edge-only highlights: independent stroke paths, no changes to the original star fills.
const edgeLayer=make('g',{id:'final-edge-glints','pointer-events':'none'},svg);
function glintPath(d,transform,stroke,width,parent){
 const e=make('path',{d,transform,fill:'none',stroke,'stroke-width':width,'stroke-linejoin':'round','stroke-linecap':'round',pathLength:100,'stroke-dasharray':'22 78',opacity:0},parent);
 return e;
}
const smallEdges=stars.map(e=>glintPath($('sparkle').getAttribute('d'),base(e),'#FFF0D4',.095,edgeLayer));
const mainEdge=glintPath($('path55').getAttribute('d'),'','#FFF1D7',2.5,edgeLayer);
const dotEdge=glintPath(original.accent.getAttribute('d'),acTransform,'#A3CFFF',1.5,accentWrap);
function edgeFlash(e,a,b,t,offset=0){
 const u=p(t,a,b),pulse=Math.pow(Math.sin(Math.PI*u),1.4);
 e.setAttribute('stroke-dashoffset',String(offset-90*u));
 opacity(e,pulse*.95);
}
const wordLeft=Math.min(...wordClips.map(({b})=>b.x)),wordRight=Math.max(...wordClips.map(({b})=>b.x+b.width)),wordTop=Math.min(...wordClips.map(({b})=>b.y));
const wordAll={x:wordLeft,y:wordTop,width:wordRight-wordLeft};
const revealPathD=`M ${wordLeft-12} ${wordTop+30} C ${wordLeft+(acX-wordLeft)*.30} ${wordTop+6} ${wordLeft+(acX-wordLeft)*.74} ${wordTop+6} ${acX} ${acY-8}`;
const localTrail=make('g',{'pointer-events':'none'},$('main-wordmark-text'));$('main-wordmark-text').insertBefore(localTrail,accentWrap);
const revealTrailGlow=make('path',{d:revealPathD,fill:'none',stroke:'#81c0ff','stroke-width':9,'stroke-linecap':'round',filter:'url(#fx-soft)',opacity:0},localTrail);
const revealTrail=make('path',{d:revealPathD,fill:'none',stroke:'#81c0ff','stroke-width':1.8,'stroke-linecap':'round',opacity:0},localTrail);
const revealGuide=make('path',{d:revealPathD,fill:'none',opacity:0},defs);const revealLen=revealGuide.getTotalLength();
// Shared, full-width curved reveal front: no side clipping of the copper ribbon.
// The y-coordinate moves monotonically down the original ink guide.
function inkMask(v){
 const pt=guide.getPointAtLength(v*L);
 const y=pt.y+4+18*smooth(p(v,.82,1));
 maskPath.setAttribute('d',`M -350 -45 H 900 V ${y-12} H 560 Q 275 ${y+12} -20 ${y-12} H -350 Z`);
}
function render(seconds){let t=Math.max(0,Math.min(4,seconds*4/3));
 arrival.forEach((a,i)=>{
  if(i===0){
   // Accelerating free fall, followed by a tiny elastic settle at the source point.
   const u=p(t,0,.38),v=u*u,pt=a.path.getPointAtLength(v*a.len),settle=p(t,.38,.46);
   const dy=t<.38?pt.y-a.y:4*Math.sin(Math.PI*settle)*Math.exp(-2*settle);
   const sc=t<.38?lerp(.75,1.04,u):lerp(1.04,1,settle);
   opacity(a.e,smooth(p(t,0,.045)));
   trans(a.e,`translate(0 ${dy}) translate(${a.x} ${a.y}) scale(${sc}) translate(${-a.x} ${-a.y}) ${base(a.e)}`);
   fallingHalo.setAttribute('cx',a.x);fallingHalo.setAttribute('cy',a.y+dy);
   opacity(fallingHalo,.65*smooth(p(t,.05,.2))*(1-smooth(p(t,.38,.52))));
   const tail=112;
   for(const [el,k] of [[a.trail,.95],[a.bloom,.40]]){el.setAttribute('stroke-dasharray',`${tail} ${a.len+tail}`);el.setAttribute('stroke-dashoffset',tail-v*a.len);opacity(el,k*smooth(p(t,.04,.18))*(1-smooth(p(t,.38,.49))))}
  }else{
   const u=p(t,begins[i],begins[i]+.54);
   const v=u<.78?.88*Math.pow(u/.78,1.85):.88+.12*ease(p(u,.78,1));
   const pt=a.path.getPointAtLength(v*a.len),tail=Math.min(120,a.len*.26);
   const settle=p(u,.82,1),nudge=(1-settle)*(1-settle);
   opacity(a.e,smooth(p(u,0,.10)));
   const ss=u<.82?lerp(.70,1.08,u/.82):lerp(1.08,1,settle);
   trans(a.e,`translate(${pt.x} ${pt.y + (u>.82?(-3+6*settle)*nudge:0)}) scale(${ss}) translate(${-a.x} ${-a.y}) ${base(a.e)}`);
   for(const [el,k] of [[a.trail,.92],[a.bloom,.30]]){el.setAttribute('stroke-dasharray',`${tail} ${a.len+tail}`);el.setAttribute('stroke-dashoffset',tail-v*a.len);opacity(el,k*Math.sin(Math.PI*Math.min(1,u/.92))*(1-.18*settle))}
  }
 });
 opacity(glowStar,.78*Math.sin(Math.PI*p(t,.36,.83)));let ip=smooth(p(t,.49,1.66));opacity(original.swoosh,p(t,.49,.55));inkMask(Math.max(.001,ip));opacity(maskFull,0);const pos=guide.getPointAtLength(ip*L),next=guide.getPointAtLength(Math.min(L,ip*L+2));const angle=Math.atan2(next.y-pos.y,next.x-pos.x)*180/Math.PI;trans(liquidTip,`translate(${pos.x} ${pos.y}) rotate(${angle-90})`);liquidGlow.setAttribute('cx',pos.x);liquidGlow.setAttribute('cy',pos.y);copperTip.setAttribute('cx',pos.x+7);copperTip.setAttribute('cy',pos.y-3);const tipO=Math.sin(Math.PI*p(t,.49,1.66));opacity(liquidGlow,.9*tipO);opacity(liquidTip,.72*tipO);opacity(copperTip,.9*tipO);opacity(bridge,Math.sin(Math.PI*p(t,.46,.70)));opacity(inkSheen,.43*Math.sin(Math.PI*p(t,.97,1.96)));trans(inkBand,`translate(${lerp(-100,390,p(t,.97,1.96))} 0) rotate(14 275 286)`);
 bookParts.forEach((e,i)=>{let a=[1.31,1.42,1.52,1.57][i],b=[1.91,1.97,2.03,2.09][i],u=smooth(p(t,a,b));opacity(e,p(t,a,a+.13));trans(e,`translate(275 582) scale(${lerp(.045,1,u)} ${lerp(.10,1,u)}) translate(-275 -582) ${base(e)}`)});opacity(impact,.60*Math.sin(Math.PI*p(t,1.42,1.98)));
 // Main compass star: sweeping rotation and a restrained, precision settle.
 let st=p(t,1.78,2.43), grow=ease(st), spin=ease(p(st,0,.84));
 let rotation=st<.84?lerp(-150,5,spin):lerp(5,0,smooth(p(st,.84,1)));
 let starScale=lerp(.035,1,grow)+.035*Math.sin(Math.PI*p(st,.5,.94));
 opacity(original.star,smooth(p(t,1.78,2.00)));
 trans(original.star,`translate(275 286) rotate(${rotation}) scale(${starScale}) translate(-275 -286)`);
 opacity(starBloom,.55*Math.sin(Math.PI*p(t,1.78,2.46)));
 opacity(starSweep,.52*Math.sin(Math.PI*p(t,2.43,2.94)));
 trans(starBand,`translate(${lerp(35,435,p(t,2.43,2.94))} 0) rotate(-13 275 286)`);
 // Sparkle-led wordmark reveal: the blue sparkle sweeps across the letters and then establishes itself above the “i”.
 let sparklePhase=p(t,2.24,3.55);
 if(sparklePhase<=0){
   wordClips.forEach(({rect})=>rect.setAttribute('width',0));
   wordParts.forEach(e=>opacity(e,0));
   opacity(original.accent,0); opacity(accentGlow,0); opacity(revealTrail,0); opacity(revealTrailGlow,0);
   trans(accentWrap,`translate(${wordLeft-12} ${wordTop+30}) scale(.42) translate(${-acX} ${-acY})`);
 }else{
   let sx=acX, sy=acY, sc=1, rot=0;
   if(sparklePhase<.70){
     const q=smooth(sparklePhase/.70), pt=revealGuide.getPointAtLength(q*revealLen), revealX=pt.x+23*q;
     sx=pt.x; sy=pt.y; sc=lerp(.42,1.08,q); rot=lerp(-18,8,q);
     wordClips.forEach(({rect,b},i)=>{const w=Math.max(0,Math.min(b.width+4,revealX-(b.x-2))); rect.setAttribute('width',w); opacity(wordParts[i],w>1?1:0)});
     const tail=Math.min(78,revealLen*.23); revealTrail.setAttribute('stroke-dasharray',`${tail} ${revealLen+tail}`); revealTrailGlow.setAttribute('stroke-dasharray',`${tail} ${revealLen+tail}`);
     revealTrail.setAttribute('stroke-dashoffset',tail-q*revealLen); revealTrailGlow.setAttribute('stroke-dashoffset',tail-q*revealLen);
     opacity(revealTrail,.95*Math.sin(Math.PI*sparklePhase)); opacity(revealTrailGlow,.42*Math.sin(Math.PI*sparklePhase));
   }else{
     const q=p(sparklePhase,.70,1), v=smooth(p(q,0,.40)), bounce=p(q,.40,1);
     sx=acX; sy=lerp(acY-8,acY,v)+4*Math.sin(2*Math.PI*bounce)*(1-bounce);
     sc=lerp(1.08,1,v)+.10*Math.sin(Math.PI*bounce)*(1-bounce); rot=lerp(8,0,v);
     // The sparkle stops at i; n and k emerge through a continuous secondary mask.
     const revealX=lerp(acX+23,wordRight+2,smooth(p(q,0,.82)));
     wordClips.forEach(({rect,b},i)=>{const w=Math.max(0,Math.min(b.width+4,revealX-(b.x-2)));rect.setAttribute('width',w);opacity(wordParts[i],w>1?1:0)});
     opacity(revealTrail,.65*(1-q)); opacity(revealTrailGlow,.28*(1-q));
   }
   let blink=1; // final coordinated twinkle is applied below
   opacity(original.accent,blink*smooth(p(t,2.24,2.34)));
   trans(accentWrap,`translate(${sx} ${sy}) rotate(${rot}) scale(${sc}) translate(${-acX} ${-acY})`);
   opacity(accentGlow,.48*Math.sin(Math.PI*p(t,2.30,3.55))+.24*Math.sin(Math.PI*p(t,3.60,3.82)));
 }
 letters.forEach((e,i)=>{let v=smooth(p(t,2.86+i*.019,3.20+i*.019));opacity(e,v);trans(e,`translate(${(i-4.5)*2.1*(1-v)} ${6*(1-v)}) ${base(e)}`)});
 rules.forEach((e,i)=>{let v=smooth(p(t,3.00,3.34)),{rect,b}=ruleClips[i];rect.setAttribute('x',i===0?b.x+b.width*(1-v):b.x);rect.setAttribute('width',b.width*v);opacity(e,v)});
 // Explicitly restore original geometry and all colors at the final hold.
 if(t>=3.90){opacity(effects,0);opacity(localTrail,0);opacity(accentGlow,0);opacity(maskFull,1);for(const e of [...stars,...bookParts,original.star,...letters])trans(e,base(e));trans(accentWrap,'');opacity(original.accent,1);wordClips.forEach(({rect,b},i)=>{rect.setAttribute('width',b.width+4); opacity(wordParts[i],1)})}else{opacity(effects,1);opacity(localTrail,1);}
 // Final constellation twinkle: only narrow travelling highlights on the outer edges.
 // All eight original star bodies remain fully opaque; no whole-star flashing.
 smallEdges.forEach((e,i)=>edgeFlash(e,3.55+i*.010,3.82+i*.010,t,i*11));
 edgeFlash(mainEdge,3.56,3.88,t,7);
 edgeFlash(dotEdge,3.59,3.89,t,0);
 if(t>=3.55){stars.forEach(e=>opacity(e,1));opacity(original.star,1);opacity(original.accent,1);opacity(accentGlow,0)}
 if(t>=4) svg.setAttribute('data-animation-complete','true');
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
// Never expose the uninitialised SVG: apply the first frame before revealing it.
if(reduced.matches){
  render(3);
  svg.setAttribute('data-animation-ready','true');
}else if(new URLSearchParams(window.location.search).get('loop')==='1'){
  // Loader mode: replay the exact sign-in timeline in the same SVG, without
  // reloading the iframe or changing the original one-shot sign-in experience.
  const initialOffset=0.036, duration=3, hold=0.35;
  let start=performance.now();
  render(initialOffset);
  svg.setAttribute('data-animation-ready','true');
  function replay(now){
    if(reduced.matches){render(duration);return;}
    const elapsed=Math.max(0,(now-start)/1000);
    const cycle=elapsed%(duration+hold);
    if(cycle<duration)svg.removeAttribute('data-animation-complete');
    render(Math.min(duration,initialOffset+cycle*(duration-initialOffset)/duration));
    requestAnimationFrame(replay);
  }
  requestAnimationFrame(replay);
}else{
  // Begin with the entering source star already visible; no static logo or idle first frame.
  const initialOffset = 0.036;
  render(initialOffset);
  svg.setAttribute('data-animation-ready','true');
  const start = performance.now();
  function tick(now){
    const elapsed=Math.min(3,initialOffset+(Math.max(0,now-start)/1000)*(3-initialOffset)/3);
    render(elapsed);
    if(elapsed<3&&!reduced.matches)requestAnimationFrame(tick);else render(3);
  }
  requestAnimationFrame(tick);
}
