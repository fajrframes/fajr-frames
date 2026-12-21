/* Render code copied from the Fajr Frames Wallpaper Studio (same look, same Arabic layout). Edit with care: the Studio and this file should stay in step. */
const PAPER = {
 sand:{name:'Sand',bg:'#e6ddcb',ink:'#1f2a30',sub:'#5b5547'},
 bone:{name:'Bone',bg:'#f3efe7',ink:'#22282b',sub:'#62656a'},
 ink:{name:'Ink',bg:'#141b21',ink:'#efe7d6',sub:'#b3a990'},
 olive:{name:'Olive',bg:'#3a4231',ink:'#efe9d8',sub:'#c9c2a8'},
 black:{name:'Black',bg:'#0b0b0b',ink:'#ece6d6',sub:'#9d9787'},
 clay:{name:'Clay',bg:'#9e6b53',ink:'#fbf3e8',sub:'#f1dcc8'}
};
const GRADES = {natural:'Natural',warm:'Warm film',matte:'Faded matte',dusk:'Cool dusk',mono:'Black and white',sepia:'Sepia',duo:'Duotone'};
const TCOL = {cream:'#f6f0e2',white:'#ffffff',ink:'#1b2328',gold:'#cfb173'};
const QURAN_FONTS = ['Amiri Quran','Scheherazade New'];
const BRACKET_FONTS = ['Amiri Quran','Scheherazade New','Amiri','Aref Ruqaa'];
const FB = 'fonts/';
const FONT_FILES = [
 ['Amiri Quran','amiri-quran-arabic-400-normal.woff2',{}],
 ['Scheherazade New','scheherazade-new-arabic-400-normal.woff2',{}],
 ['Amiri','amiri-arabic-400-normal.woff2',{}],
 ['Aref Ruqaa','aref-ruqaa-arabic-700-normal.woff2',{}],
 ['Reem Kufi','reem-kufi-arabic-500-normal.woff2',{}],
 ['Cormorant Garamond','cormorant-garamond-latin-500-normal.woff2',{weight:'500'}],
 ['Cormorant Garamond','cormorant-garamond-latin-500-italic.woff2',{weight:'500',style:'italic'}],
 ['Cormorant Garamond','cormorant-garamond-latin-600-normal.woff2',{weight:'600'}]
];
const SIZES = [{key:'iphone',w:1320,h:2868},{key:'android',w:1440,h:3200},{key:'ipad',w:2064,h:2752},{key:'desktop',w:3840,h:2160}];
const pad = n => String(n).padStart(2,'0');
const now = new Date();
const today = () => `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`;
let BANK = [], byId = {};
const photos = new Map();
let fontsOK = false; const userFont = null;

const DEF = {itemId:'q27',custom:false,cAr:'',cTitle:'',cRef:'',showRef:true,showTr:false,brackets:false,noText:false,photoId:null,pSrc:'',pLic:'',layout:'full',paper:'sand',zoom:1.35,px:0,py:0,mirror:false,grade:'warm',gs:0.7,bright:-0.12,blur:0,grain:0.35,vig:0.35,ways:[],font:'Amiri Quran',tcol:'auto',size:0.9,posY:0.6,shadow:true};
let S = {...DEF};
let cfg = {shopOpen:false,brand:'Fajr Frames',handle:'@fajrframes',lockDate:'Friday 15 January',lockTime:'9:41'};


function rng(seed){ let a=seed>>>0; return ()=>{ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
function slug(s){ return (s||'design').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)||'design'; }
function txt(d){ if(d.custom) return {ar:d.cAr.trim()||'—',title:d.cTitle.trim()||'Custom text',ref:d.cRef.trim(),tr:'',trSrc:'',cat:'Custom',verified:'NOT VERIFIED: custom text',fonts:['Amiri Quran','Scheherazade New','Amiri','Aref Ruqaa','Reem Kufi']}; return byId[d.itemId]||BANK[0]; }
function fontsFor(T){ const f=T.fonts.slice(); if(userFont && T.cat!=='Quran') f.push(userFont); return f; }
function rr(ctx,x,y,w,h,r){ ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); }
function kind(W,H){ const r=W/H; return r<0.6?'phone':r<1?'tablet':'desktop'; }
let grainTile=null;
function grainCanvas(){ if(grainTile) return grainTile; const c=document.createElement('canvas'); c.width=c.height=256; const g=c.getContext('2d'); const im=g.createImageData(256,256); const r=rng(7); for(let i=0;i<im.data.length;i+=4){ const v=Math.max(0,Math.min(255,Math.round(128+(r()+r()+r()-1.5)*120))); im.data[i]=im.data[i+1]=im.data[i+2]=v; im.data[i+3]=255; } g.putImageData(im,0,0); grainTile=c; return c; }

/* transformation check: the photo must be changed enough to count as a new design */
function tcheck(d){
 const crop = d.layout!=='full' || d.zoom>=1.25;
 const grade = d.grade!=='natural' && (d.gs>=0.4 || ['mono','sepia','duo'].includes(d.grade));
 const finish = d.grain>=0.2 || d.blur>=0.15 || d.vig>=0.3;
 const design = !d.noText || d.layout!=='full';
 const miss=[]; if(!crop) miss.push('recompose it (zoom to 1.25 or more, or pick a frame, arch or split layout)'); if(!grade) miss.push('give it your own colour grade (not Natural, strength 0.4 or more)'); if(!finish) miss.push('add a finish (grain, soft focus or vignette)'); if(!design) miss.push('add the text or a frame layout');
 return {crop,grade,finish,design,ok:miss.length===0,miss};
}

/* layout regions */
function regions(W,H,d){
 const k=kind(W,H), m=Math.min(W,H);
 const tb = k==='phone'?0.8*W:k==='tablet'?0.64*W:0.36*W;
 const clampY=(v,a,b)=>Math.max(a,Math.min(b,v));
 if(d.layout==='inset'){ const g=0.055*m; return {photo:{x:g,y:g,w:W-2*g,h:H-2*g,shape:'rect'},text:{cx:W/2,cy:k==='desktop'?0.5*H:d.posY*H,boxW:tb*0.94,avail:k==='desktop'?0.66*H:0.44*H,onPhoto:true}}; }
 if(d.layout==='arch'){
  if(k==='desktop'){ const h=0.78*H, w=Math.min(0.27*W,h*0.62); return {photo:{x:0.3*W-w/2,y:0.11*H,w,h,shape:'arch'},text:{cx:0.67*W,cy:0.5*H,boxW:0.36*W,avail:0.7*H,onPhoto:false}}; }
  const w=k==='phone'?0.76*W:0.56*W, y0=k==='phone'?0.15*H:0.1*H, y1=0.65*H; return {photo:{x:(W-w)/2,y:y0,w,h:y1-y0,shape:'arch'},text:{cx:W/2,cy:clampY(d.posY,0.71,0.92)*H,boxW:tb,avail:0.26*H,onPhoto:false}}; }
 if(d.layout==='split'){
  if(k==='desktop') return {photo:{x:0,y:0,w:0.56*W,h:H,shape:'rect'},text:{cx:0.78*W,cy:0.5*H,boxW:0.34*W,avail:0.72*H,onPhoto:false}};
  return {photo:{x:0,y:0,w:W,h:0.6*H,shape:'rect'},text:{cx:W/2,cy:clampY(d.posY,0.67,0.93)*H,boxW:tb,avail:0.3*H,onPhoto:false}}; }
 return {photo:{x:0,y:0,w:W,h:H,shape:'rect'},text:{cx:W/2,cy:k==='desktop'?0.5*H:d.posY*H,boxW:tb,avail:k==='desktop'?0.7*H:0.46*H,onPhoto:true}};
}
function clipShape(ctx,R){ ctx.beginPath(); if(R.shape==='arch'){ const r=R.w/2; ctx.moveTo(R.x,R.y+R.h); ctx.lineTo(R.x,R.y+r); ctx.arc(R.x+r,R.y+r,r,Math.PI,0); ctx.lineTo(R.x+R.w,R.y+R.h); ctx.closePath(); } else ctx.rect(R.x,R.y,R.w,R.h); }

function drawPhoto(ctx,R,d,mode){
 const img=photos.get(d.photoId);
 ctx.save(); clipShape(ctx,R); ctx.clip();
 if(!img){ ctx.fillStyle='#8b8a85'; ctx.fillRect(R.x,R.y,R.w,R.h); if(mode!=='export'){ ctx.fillStyle='rgba(255,255,255,0.85)'; ctx.font=`600 ${Math.min(R.w,R.h)/14}px "Inter",system-ui,sans-serif`; ctx.textAlign='center'; ctx.direction='ltr'; ctx.fillText('Add a photo',R.x+R.w/2,R.y+R.h*0.3); } ctx.restore(); return; }
 const sc=Math.max(R.w/img.width,R.h/img.height)*d.zoom, iw=img.width*sc, ih=img.height*sc;
 const x=R.x+(R.w-iw)/2+d.px*(iw-R.w)/2, y=R.y+(R.h-ih)/2+d.py*(ih-R.h)/2;
 const put=(src,sx,sy,sw,sh)=>{ ctx.save(); if(d.mirror){ ctx.translate(R.x*2+R.w,0); ctx.scale(-1,1); } ctx.imageSmoothingQuality='high'; ctx.drawImage(src,sx,sy,sw,sh); ctx.restore(); };
 if(d.blur>0.01){ const f=1+d.blur*16, c=document.createElement('canvas'); c.width=Math.max(8,Math.round(R.w/f)); c.height=Math.max(8,Math.round(R.h/f)); const g=c.getContext('2d'); g.imageSmoothingQuality='high'; g.drawImage(img,(x-R.x)/f,(y-R.y)/f,iw/f,ih/f); put(c,R.x,R.y,R.w,R.h); }
 else put(img,x,y,iw,ih);
 const s=d.gs, op=(mode2,col,a)=>{ if(a<=0) return; ctx.save(); ctx.globalCompositeOperation=mode2; ctx.globalAlpha=Math.min(1,a); ctx.fillStyle=col; ctx.fillRect(R.x,R.y,R.w,R.h); ctx.restore(); };
 if(d.grade==='warm'){ op('soft-light','#e3a35c',0.55*s); op('multiply','#fff0d9',0.35*s); }
 if(d.grade==='matte'){ op('lighten','#2e2c2a',0.9*s); op('saturation','#808080',0.3*s); op('soft-light','#dccaa6',0.35*s); }
 if(d.grade==='dusk'){ op('multiply','#a7b4d2',0.55*s); op('soft-light','#25324d',0.4*s); }
 if(d.grade==='mono'){ op('saturation','#808080',1); op('soft-light','#7a7a7a',0.3*s); }
 if(d.grade==='sepia'){ op('saturation','#808080',1); op('color','#9c7a52',0.75*s); }
 if(d.grade==='duo'){ op('saturation','#808080',1); op('color','#27455a',0.85*s); op('screen','#e6c79a',0.18*s); }
 if(d.bright<0) op('source-over','#000000',-d.bright); else op('screen','#ffffff',d.bright*0.6);
 if(d.vig>0){ const cx=R.x+R.w/2, cy=R.y+R.h/2, v=ctx.createRadialGradient(cx,cy,Math.min(R.w,R.h)*0.25,cx,cy,Math.max(R.w,R.h)*0.72); v.addColorStop(0,'rgba(0,0,0,0)'); v.addColorStop(1,`rgba(0,0,0,${0.75*d.vig})`); ctx.fillStyle=v; ctx.fillRect(R.x,R.y,R.w,R.h); }
 ctx.restore();
}

/* text */
function lines(ctx,text,maxW){ const out=[]; for(const para of text.split('\n')){ const words=para.split(/\s+/).filter(Boolean); const greedy=w=>{ const L=[]; let line=''; for(const x of words){ const t=line?line+' '+x:x; if(!line||ctx.measureText(t).width<=w) line=t; else { L.push(line); line=x; } } if(line) L.push(line); return L; }; let best=greedy(maxW); const k=best.length; if(k>1){ let lo=maxW*0.4, hi=maxW; for(let i=0;i<12;i++){ const mid=(lo+hi)/2; if(greedy(mid).length<=k) hi=mid; else lo=mid; } best=greedy(hi); } out.push(...best); } return out; }
const arFont=(px,f)=>`${px}px "${f}"`;
function layoutText(ctx,d,A){
 const T=txt(d), fl=fontsFor(T), font=fl.includes(d.font)?d.font:fl[0], boxW=A.boxW;
 const lhK=QURAN_FONTS.includes(font)?1.85:1.6;
 let text=T.ar; if(T.cat==='Quran' && d.brackets && BRACKET_FONTS.includes(font)) text='\uFD3F'+text+'\uFD3E';
 const paras=text.split('\n'), oneWord=paras.length===1&&!/\s/.test(paras[0].trim());
 const build=sc=>{
  let fs=boxW*0.15*sc; ctx.font=arFont(fs,font);
  const wNo=Math.max(...paras.map(t=>ctx.measureText(t).width)); let L;
  if(Math.min(1,boxW/wNo)>=0.62){ fs*=Math.min(1,boxW/wNo); L=paras.slice(); }
  else { L=lines(ctx,text,boxW); const wide=Math.max(...L.map(l=>ctx.measureText(l).width)); if(wide>boxW) fs*=boxW/wide; }
  ctx.font=arFont(fs,font);
  if(oneWord){ const w=ctx.measureText(paras[0]).width; fs=Math.min(fs*(0.55*boxW/w),boxW*0.3*sc); }
  const lh=fs*lhK, blocks=[{type:'ar',lines:L,fs,lh,font}]; let h=L.length*lh;
  const ex=Math.min(1,0.55+0.45*sc), refFs=Math.max(boxW*0.036*ex,11), trFs=boxW*0.04*ex;
  if(d.showRef && T.ref && T.ref!=='Common phrase'){ blocks.push({type:'div',h:refFs*1.4}); blocks.push({type:'ref',text:T.ref,fs:refFs,h:refFs*1.5}); h+=refFs*2.9; }
  if(d.showTr && T.tr){ const trT=T.tr.replace(/ \/ /g,'\n'); let tf=trFs; ctx.font=`italic 500 ${tf}px "Cormorant Garamond"`; let TL=lines(ctx,trT,boxW*0.92); while(TL.length>5 && tf>trFs*0.6){ tf*=0.9; ctx.font=`italic 500 ${tf}px "Cormorant Garamond"`; TL=lines(ctx,trT,boxW*0.92); } if(TL.length<=7){ const src=T.trSrc.startsWith('Pickthall')?'Pickthall (1930)':''; const b={type:'tr',lines:TL,fs:tf,lh:tf*1.3,src}; b.h=TL.length*b.lh+(src?tf*1.4:0)+tf*0.6; blocks.push(b); h+=b.h; } }
  return {blocks,h};
 };
 let sc=d.size, out=build(sc); for(let i=0;i<40&&out.h>A.avail;i++){ sc*=0.93; out=build(sc); }
 return {...out,top:A.cy-out.h/2};
}
function drawText(ctx,W,H,d,A){
 const P=PAPER[d.paper]||PAPER.sand, Lo=layoutText(ctx,d,A), cx=A.cx; let y=Math.max(H*0.02,Math.min(Lo.top,H*0.98-Lo.h));
 const col = d.tcol==='auto' ? (A.onPhoto?TCOL.cream:P.ink) : TCOL[d.tcol];
 const sub = A.onPhoto ? 'rgba(246,240,226,0.86)' : P.sub;
 ctx.save(); ctx.textAlign='center';
 const shadowOn=()=>{ if(A.onPhoto&&d.shadow){ ctx.shadowColor='rgba(0,0,0,0.38)'; ctx.shadowBlur=Lo.blocks[0].fs*0.18; ctx.shadowOffsetY=Lo.blocks[0].fs*0.03; } }; const shadowOff=()=>{ ctx.shadowColor='transparent'; ctx.shadowBlur=0; ctx.shadowOffsetY=0; };
 for(const b of Lo.blocks){
  if(b.type==='ar'){ shadowOn(); ctx.direction='rtl'; ctx.font=arFont(b.fs,b.font); ctx.fillStyle=col; b.lines.forEach((l,i)=>ctx.fillText(l,cx,y+b.lh*(i+0.66))); y+=b.lines.length*b.lh; shadowOff(); }
  else if(b.type==='div'){ const yy=y+b.h*0.5, w=A.boxW*0.07; ctx.strokeStyle=sub; ctx.globalAlpha=0.7; ctx.lineWidth=Math.max(1,b.h/20); ctx.beginPath(); ctx.moveTo(cx-w,yy); ctx.lineTo(cx+w,yy); ctx.stroke(); ctx.globalAlpha=1; y+=b.h; }
  else if(b.type==='ref'){ shadowOn(); ctx.direction='ltr'; ctx.font=`600 ${b.fs}px "Cormorant Garamond"`; try{ctx.letterSpacing=(b.fs*0.1)+'px';}catch(e){} ctx.fillStyle=sub; ctx.fillText(b.text,cx,y+b.fs*1.05); try{ctx.letterSpacing='0px';}catch(e){} shadowOff(); y+=b.h; }
  else if(b.type==='tr'){ shadowOn(); ctx.direction='ltr'; y+=b.fs*0.6; ctx.font=`italic 500 ${b.fs}px "Cormorant Garamond"`; ctx.fillStyle=sub; b.lines.forEach((l,i)=>ctx.fillText(l,cx,y+b.lh*(i+0.8))); y+=b.lines.length*b.lh; if(b.src){ ctx.font=`500 ${b.fs*0.62}px "Cormorant Garamond"`; ctx.fillText(b.src,cx,y+b.fs*1.1); y+=b.fs*1.4; } shadowOff(); }
 }
 ctx.restore();
}
function render(ctx,W,H,d,mode){
 const P=PAPER[d.paper]||PAPER.sand, G=regions(W,H,d);
 ctx.save(); ctx.clearRect(0,0,W,H); ctx.fillStyle=P.bg; ctx.fillRect(0,0,W,H);
 drawPhoto(ctx,G.photo,d,mode);
 ctx.save(); ctx.globalCompositeOperation='overlay'; ctx.globalAlpha=0.04+d.grain*0.32; const pat=ctx.createPattern(grainCanvas(),'repeat'); const k=Math.max(1,Math.min(W,H)/1100); try{ pat.setTransform(new DOMMatrix().scale(k)); }catch(e){} ctx.fillStyle=pat; ctx.fillRect(0,0,W,H); ctx.restore();
 if(!d.noText) drawText(ctx,W,H,d,G.text);
 ctx.restore();
}

/* mockups */
function lockOverlay(ctx,x,y,w,h){
 ctx.save(); ctx.fillStyle='rgba(255,255,255,0.94)'; ctx.shadowColor='rgba(0,0,0,0.3)'; ctx.shadowBlur=w*0.02; ctx.textAlign='center'; ctx.direction='ltr';
 ctx.font=`600 ${w*0.045}px "Inter","Inter",system-ui,sans-serif`; ctx.fillText(cfg.lockDate,x+w/2,y+h*0.115);
 ctx.font=`600 ${w*0.24}px "Inter","Inter",system-ui,sans-serif`; ctx.fillText(cfg.lockTime,x+w/2,y+h*0.225);
 ctx.shadowBlur=0; ctx.fillStyle='rgba(30,30,30,0.4)'; for(const cx of [x+w*0.17,x+w*0.83]){ ctx.beginPath(); ctx.arc(cx,y+h*0.92,w*0.075,0,Math.PI*2); ctx.fill(); }
 ctx.fillStyle='rgba(255,255,255,0.85)'; rr(ctx,x+w*0.33,y+h*0.975,w*0.34,h*0.006,h*0.003); ctx.fill(); ctx.restore();
}
function slideCanvas(W,H){ const c=document.createElement('canvas'); c.width=W; c.height=H; return c; }
function phoneShot(d){ const c=slideCanvas(660,1434); render(c.getContext('2d'),660,1434,d,'export'); return c; }
function drawPhone(ctx,shot,x,y,w,handle){
 const h=w*1434/660, R=w*0.15, m=w*0.035;
 ctx.save(); ctx.shadowColor='rgba(0,0,0,0.45)'; ctx.shadowBlur=w*0.08; ctx.shadowOffsetY=w*0.03; ctx.fillStyle='#0b0b0c'; rr(ctx,x-m,y-m,w+2*m,h+2*m,R); ctx.fill(); ctx.restore();
 ctx.save(); ctx.strokeStyle='rgba(255,255,255,0.16)'; ctx.lineWidth=Math.max(1,w/260); rr(ctx,x-m,y-m,w+2*m,h+2*m,R); ctx.stroke(); rr(ctx,x,y,w,h,R*0.85); ctx.clip(); ctx.drawImage(shot,x,y,w,h); lockOverlay(ctx,x,y,w,h);
 ctx.fillStyle='#000'; rr(ctx,x+w*0.36,y+h*0.018,w*0.28,h*0.036,h*0.018); ctx.fill();
 ctx.save(); ctx.translate(x+w/2,y+h/2); ctx.rotate(-Math.PI/6); ctx.font=`600 ${w*0.06}px "Inter",system-ui,sans-serif`; ctx.fillStyle='rgba(255,255,255,0.13)'; ctx.textAlign='center'; ctx.direction='ltr'; for(let j=-4;j<=4;j++) for(let i=-2;i<=2;i++) ctx.fillText(handle,i*w*0.7+(j%2)*w*0.35,j*h*0.15); ctx.restore();
 ctx.restore();
}
function backdrop(ctx,W,H,d){ render(ctx,W,H,{...d,noText:true,layout:'full',blur:0.75,vig:0.6,zoom:Math.max(d.zoom,1.3)},'export'); ctx.fillStyle='rgba(10,10,10,0.42)'; ctx.fillRect(0,0,W,H); }
function footer(ctx,W,H){ ctx.save(); ctx.fillStyle='rgba(247,244,238,0.85)'; ctx.font='500 38px "Cormorant Garamond",serif'; ctx.textAlign='center'; ctx.direction='ltr'; ctx.fillText(cfg.handle,W/2,H-70); ctx.restore(); }
function mockSlide(d,num){ const W=1080,H=1920,c=slideCanvas(W,H),ctx=c.getContext('2d'); backdrop(ctx,W,H,d); const w=640,h=w*1434/660; drawPhone(ctx,phoneShot(d),(W-w)/2,(H-h)/2-10,w,cfg.handle);
 if(num){ ctx.save(); ctx.fillStyle='rgba(247,244,238,0.95)'; ctx.beginPath(); ctx.arc(110,140,56,0,Math.PI*2); ctx.fill(); ctx.fillStyle='#14191d'; ctx.font='600 64px "Cormorant Garamond",serif'; ctx.textAlign='center'; ctx.direction='ltr'; ctx.fillText(String(num),110,162); ctx.restore(); }
 footer(ctx,W,H); return c; }
function wrapLatin(ctx,text,maxW){ ctx.direction='ltr'; return lines(ctx,text,maxW); }
function bigText(ctx,W,text,y0,max,maxLines){ ctx.save(); ctx.textAlign='center'; ctx.direction='ltr'; ctx.fillStyle='#f7f4ee'; let fs=max; ctx.font=`600 ${fs}px "Cormorant Garamond",serif`; let L=wrapLatin(ctx,text,880); while(L.length>maxLines&&fs>56){ fs-=6; ctx.font=`600 ${fs}px "Cormorant Garamond",serif`; L=wrapLatin(ctx,text,880); } ctx.shadowColor='rgba(0,0,0,0.45)'; ctx.shadowBlur=20; L.forEach((l,i)=>ctx.fillText(l,W/2,y0+i*fs*1.06)); ctx.restore(); return y0+L.length*fs*1.06; }
function hookSlide(d,hook){ const W=1080,H=1920,c=slideCanvas(W,H),ctx=c.getContext('2d'); backdrop(ctx,W,H,d); const w=560; drawPhone(ctx,phoneShot(d),(W-w)/2,H*0.42,w,cfg.handle); const yb=bigText(ctx,W,hook,250,104,4); ctx.save(); ctx.fillStyle='rgba(247,244,238,0.8)'; ctx.font='500 40px "Cormorant Garamond",serif'; ctx.textAlign='center'; ctx.fillText('swipe →',W/2,yb+30); ctx.restore(); return c; }
function ctaSlide(d,cta){ const W=1080,H=1920,c=slideCanvas(W,H),ctx=c.getContext('2d'); backdrop(ctx,W,H,d); ctx.fillStyle='rgba(10,10,10,0.25)'; ctx.fillRect(0,0,W,H); const yb=bigText(ctx,W,cta,760,92,4); ctx.save(); ctx.textAlign='center'; ctx.direction='ltr'; ctx.fillStyle='#f0e6cf'; ctx.font='600 50px "Cormorant Garamond",serif'; ctx.fillText(cfg.shopOpen?'Full resolution · no watermark · link in bio':'A new one every day · follow so you don’t miss it',W/2,yb+90); ctx.fillStyle='rgba(247,244,238,0.8)'; ctx.font='500 44px "Cormorant Garamond",serif'; ctx.fillText(cfg.brand,W/2,H-150); ctx.fillText(cfg.handle,W/2,H-90); ctx.restore(); return c; }
function coverImg(d){ const W=1600,H=1600,c=slideCanvas(W,H),ctx=c.getContext('2d'); backdrop(ctx,W,H,d); const h=1360,w=h*660/1434; drawPhone(ctx,phoneShot(d),(W-w)/2,(H-h)/2,w,cfg.handle); return c; }