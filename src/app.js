'use strict';
const M=FilmLab,P=FILMLAB_DATA,$=id=>document.getElementById(id);
const films=$('film'),scanSel=$('scanner'),scanB=$('scannerB');
for(const [key,f] of Object.entries(P.films))films.add(new Option(f.name,key));
for(const [key,s] of Object.entries(M.SCANNERS)){scanSel.add(new Option(s.name,key));scanB.add(new Option(s.name,key));}
films.value='Portra400';scanSel.value='x5';scanB.value='frontier';
for(const op of $('filmFormat').options)$('format').add(op.cloneNode(true));
for(const [key,v] of Object.entries(M.PAPER_SIZES||{}))$('paperSize').add(new Option(key.replace('x',' × ')+(key.startsWith('A')?'':' ″'),key));
$('paperSize').value='8x10';
for(const [key,v] of Object.entries(M.ENLARGER_LENSES))$('lens').add(new Option(v.name,key));$('lens').value='50';
let projectionOffset={x:0,y:0},stripCenter={x:.5,y:.5},projectionMode='strip',dragProjection=null,loupePoint={x:.5,y:.5},loupePinned=false;
function stockChoices(){
 const list=Object.entries(M.PAPER_PROFILES||{}).filter(([k,p])=>p.mono===monoStock()),old=$('paperStock').value;
 if(list.map(([k])=>k).join('|')!==Array.from($('paperStock').options).map(o=>o.value).join('|')){
 $('paperStock').replaceChildren(...list.map(([k,p])=>new Option(p.name,k)));
 if(list.some(([k])=>k===old))$('paperStock').value=old;
 }
}

let source=null,sourceName='',compareChoice='print',exportPaperSurface=true,revision=0,busy=false,loadId=0;let negativeOriginal=null,negativeCal=null,negativeBaseRect=null,negativeImageRect=null,negativePick='base',negativePointer=null,exportKind='png';
let paperLedger=PaperLedger.empty();const paperPrices=new Map();
const paperMoney=n=>'¥'+n.toFixed(2);
const PAPER_FINISHES={
 gloss:{name:'光面',info:'光滑表面，暗部黑位较深，镜面反光清晰',tooth:.18,fiber:.10,pearl:0,weave:0,spec:.14,width:.060,base:0,veil:.0035,white:.990},
 satin:{name:'半光面',info:'微细纹理，较柔和的反光',tooth:.52,fiber:.33,pearl:0,weave:0,spec:.075,width:.117,base:0,veil:.009,white:.988},
 lustre:{name:'绒面',info:'细小颗粒状表面，柔和反光与暗部散射',tooth:1.03,fiber:.55,pearl:0,weave:0,spec:.035,width:.17,base:0,veil:.014,white:.984},
 pearl:{name:'珍珠面',info:'细密珠光与颗粒状微反射',tooth:.7,fiber:.2,pearl:1,weave:0,spec:.067,width:.15,base:0,veil:.018,white:.989},
 matte:{name:'哑光面',info:'纤维感较明显，漫反射提升暗部黑位，眩光弱',tooth:.85,fiber:1.22,pearl:0,weave:0,spec:.007,width:.24,base:-1,veil:.034,white:.977},
 silk:{name:'丝绸纹',info:'细密交织压纹，低至中等反光',tooth:.50,fiber:.32,pearl:0,weave:1,spec:.045,width:.13,base:0,veil:.022,white:.982}
};
function finishKey(p){return PAPER_FINISHES[p?.finish]?p.finish:'lustre';}
function finishName(p){return PAPER_FINISHES[finishKey(p)].name;}
function paperStockKey(p){return p.paperKey+'|'+finishKey(p);}

function paperPrice(p){const dim=M.PAPER_SIZES[p.paperSize]||M.PAPER_SIZES['8x10'],key=paperStockKey(p)+':'+p.paperSize;return paperPrices.get(key)??Math.round(50*dim.width*dim.height/(254*203.2))/10;}
function cutPlan(kind,p=paperSettings(),g=null,rect=null){
 const dim=M.PAPER_SIZES[p.paperSize]||M.PAPER_SIZES['8x10'];let cutWidth=dim.width,cutHeight=dim.height;
 if(kind!=='print'&&negativeJob){g=g||geomFor(source,negativeJob.opts,p);rect=rect||proofRect(g);cutWidth=rect.w*g.paperWidth;cutHeight=rect.h*g.paperHeight;}
 return PaperLedger.plan(paperLedger,{stock:paperStockKey(p),size:p.paperSize,width:dim.width,height:dim.height,cutWidth,cutHeight,count:kind==='ring'?colorProofEntries(p).length:1,price:paperPrice(p),kind});
}
function renderLedgerMeter(){
 const t=PaperLedger.totals(paperLedger);for(const id of ['paperMeter','paperMeterPrint'])$(id).disabled=busy;
 if(!negativeJob)return;
 const strip=cutPlan('strip'),print=cutPlan('print');$('paperMeter').textContent='裁纸 '+paperMoney(strip.added)+' · 累计 '+paperMoney(t.spent);$('paperMeter').title='试条预计新增 '+strip.fresh.length+' 张整纸；切割 '+(strip.cutArea/100).toFixed(1)+' cm²；查看裁切和色彩试印';$('paperMeterPrint').textContent='整纸 '+paperMoney(print.added)+' · 累计 '+paperMoney(t.spent);
}
const cutNames={strip:'曝光试条',ring:'色彩试印',print:'正式放大'};
function renderLedger(){
 if(!negativeJob)return;
 const p=paperSettings(),dim=M.PAPER_SIZES[p.paperSize],kind=$('paperCutKind').value,plan=cutPlan(kind,p),total=PaperLedger.totals(paperLedger);$('paperLedgerStock').textContent=M.PAPER_PROFILES[p.paperKey].name+' · '+finishName(p)+' · '+dim.name;
 $('paperLedgerPlan').textContent=cutNames[kind]+'：'+plan.count+' 块 · '+(plan.cutArea/100).toFixed(1)+' cm² · 新开 '+plan.fresh.length+' 张 · 新增 '+paperMoney(plan.added)+'（'+(plan.fresh.length?'按整张计价':'使用余料')+'）';
 const ids=[...new Set(plan.allocated.map(c=>c.sheetId))],box=$('paperCutSheets');box.replaceChildren();const ns='http://www.w3.org/2000/svg';
 for(const id of ids.slice(0,6)){
  const sheet=plan.next.sheets.find(t=>t.id===id),card=document.createElement('div');card.className='cut-sheet';const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 '+sheet.width+' '+sheet.height);svg.setAttribute('aria-label','相纸 '+id+' 裁切布局');
  const rect=(r,fill,stroke)=>{const q=document.createElementNS(ns,'rect');for(const [k,v] of Object.entries({x:r.x,y:r.y,width:r.w,height:r.h,fill,stroke,'stroke-width':.8}))q.setAttribute(k,v);svg.append(q);};
  rect({x:0,y:0,w:sheet.width,h:sheet.height},'#26382b','#a1a997');for(const c of sheet.cuts)rect(c,c.entry===plan.next.entries.length?'#c29a55':'#32332c','#d7c398');for(const c of sheet.free)rect(c,'#41674a','#a7c994');card.append(svg);let caption=document.createElement('small');caption.textContent='第 '+sheet.id+' 张 · '+(plan.fresh.includes(id)?'新相纸':'既有余料')+' · '+Number(sheet.width.toFixed(1))+' × '+Number(sheet.height.toFixed(1))+' mm';const label=document.createElement('small');const piece=plan.allocated.find(c=>c.sheetId===id);label.textContent='裁片 '+Number(piece.w.toFixed(1))+' × '+Number(piece.h.toFixed(1))+' mm';card.append(label);card.append(caption);box.append(card);
 }
 if(ids.length>6){const extra=document.createElement('p');extra.textContent='另有 '+(ids.length-6)+' 张相纸';box.append(extra);}
 $('paperLedgerTotal').textContent='本项目：'+total.sheetCount+' 张整纸 · '+total.pieces+' 块裁片 · 已用 '+(total.area/100).toFixed(1)+' cm² · 余料 '+(total.left/100).toFixed(1)+' cm² · 累计 '+paperMoney(total.spent);
 const hist=$('paperLedgerHistory');hist.replaceChildren(...paperLedger.entries.slice(-8).reverse().map(e=>{const d=document.createElement('div'),a=document.createElement('span'),b=document.createElement('b');a.textContent=cutNames[e.kind]+' · '+(PAPER_FINISHES[e.stock.split('|')[1]]?.name||'绒面')+' · '+e.count+' 块 / '+(e.cutArea/100).toFixed(1)+' cm²';b.textContent=paperMoney(e.added);d.append(a,b);return d;}));
}
function openLedger(kind){if(busy||!negativeJob)return;const p=paperSettings();$('paperUnitPrice').value=paperPrice(p);$('paperCutKind').value=kind;$('paperCutKind').querySelector('[value=ring]').disabled=monoStock();renderLedger();$('paperLedgerDialog').showModal();}
$('paperMeter').onclick=()=>openLedger('strip');$('paperMeterPrint').onclick=()=>openLedger('print');$('closePaperLedger').onclick=()=>$('paperLedgerDialog').close();$('paperCutKind').onchange=renderLedger;$('paperUnitPrice').onchange=()=>{const p=paperSettings(),n=Number($('paperUnitPrice').value);if(Number.isFinite(n)&&n>=0&&n<=9999){paperPrices.set(paperStockKey(p)+':'+p.paperSize,n);renderLedger();renderLedgerMeter();}else $('paperUnitPrice').value=paperPrice(p);};

let filmExposed=null,masks=[],stroke=null,latent=null,developed=null,proofId=0,negativeJob=null,scanDone=null; const paperMode=()=>$('stage').value==='paper';const positiveStock=()=>!!P.films[films.value].direct;const slideStock=()=>!!P.films[films.value].slide;const monoStock=()=>!!P.films[films.value].mono;
const scanCache=new Map();

// Calibrate the simulated SP-3000 optical response to the film model's
// Status-M-like channel densities using only synthetic density calibration
// patches. No original scene RGB or manufacturer ICC is used in inversion.
function solveDensityFit(A,b){A=A.map((r,i)=>[...r,b[i]]);for(let c=0;c<A.length;c++){let p=c;for(let k=c+1;k<A.length;k++)if(Math.abs(A[k][c])>Math.abs(A[p][c]))p=k;[A[c],A[p]]=[A[p],A[c]];const d=A[c][c];if(Math.abs(d)<1e-10)throw Error('扫描色彩校正矩阵不稳定');for(let k=c;k<=A.length;k++)A[c][k]/=d;for(let i=0;i<A.length;i++)if(i!==c){const f=A[i][c];for(let k=c;k<=A.length;k++)A[i][k]-=f*A[c][k];}}return A.map(r=>r.at(-1));}
function calibrateFrontier(film,scan){
 const reference=M.densities(film,[.18,.18,.18]),mid=scan(reference),levels=[.002,.012,.04,.1,.18,.35,.65,1.1,2.2,4],lo=film.curves.map(x=>x[0]),hi=film.curves.map(x=>x.at(-1));
 const feat=s=>{const [a,b,c]=s.map((v,k)=>v-mid[k]);return[1,a,b,c,a*a,b*b,c*c,a*b,a*c,b*c];},n=10,A=Array.from({length:n},()=>Array(n).fill(0)),B=Array.from({length:3},()=>Array(n).fill(0));
 for(const r of levels)for(const g of levels)for(const b of levels){const d=M.densities(film,[r,g,b]),f=feat(scan(d));for(let i=0;i<n;i++){for(let j=0;j<n;j++)A[i][j]+=f[i]*f[j];for(let k=0;k<3;k++)B[k][i]+=f[i]*(d[k]-reference[k]);}}
 for(let i=1;i<n;i++)A[i][i]+=.01;const coefficients=B.map(b=>solveDensityFit(A,b));
 const applyRaw=raw=>{const f=feat(raw);return coefficients.map((row,k)=>M.clamp(row.reduce((v,c,i)=>v+c*f[i],reference[k]),lo[k],hi[k]));};const fn=d=>applyRaw(scan(d));fn.applyRaw=applyRaw;return fn;
}
function model(fKey,sKey,mode='corrected'){
 const film=P.films[fKey],rawKey=fKey+':'+sKey;if(!scanCache.has(rawKey))scanCache.set(rawKey,M.scanModel(film,sKey,P.frontierWeights));
 const raw=scanCache.get(rawKey);if(sKey!=='frontier'||film.mono||film.direct||mode==='raw')return raw;
 const key=rawKey+':density-calibration';if(!scanCache.has(key))scanCache.set(key,calibrateFrontier(film,raw));return scanCache.get(key);
}
function scanChroma(rgb,gain=1){if(!Number.isFinite(gain)||gain===1)return rgb;const lin=rgb.map(M.srgbToLinear),Y=.2126*lin[0]+.7152*lin[1]+.0722*lin[2],chroma=lin.map(x=>x-Y);let a=gain;for(const d of chroma){if(d>0)a=Math.min(a,(1-Y)/d);else if(d<0)a=Math.min(a,-Y/d);}return chroma.map(d=>M.clamp(M.linearToSrgb(Y+d*Math.max(0,a))));}

const scannerGammaPrefs=new Map();try{const raw=JSON.parse(localStorage.getItem("FilmLabScanGamma")||"{}");for(const [key,v] of Object.entries(raw))if(M.SCANNERS[key]&&Number.isFinite(v)&&v>=.5&&v<=3)scannerGammaPrefs.set(key,v);}catch{}
function updateScanGamma(){const key=scanSel.value,g=scannerGammaPrefs.get(key)??1;$('scanGamma').value=String(g);$('scanGammaVal').textContent=g===1?"1.00（线性）":g.toFixed(2);}
function saveScanGamma(g){scannerGammaPrefs.set(scanSel.value,g);try{localStorage.setItem("FilmLabScanGamma",JSON.stringify(Object.fromEntries(scannerGammaPrefs)));}catch{}updateScanGamma();}
function settings(){return {filmKey:films.value,ev:+$('ev').value,grain:+$('grain').value,halation:$('halation').checked,couplers:$('couplers').checked&&FilmLabSpectral.supportsFilm(films.value),filmEngine:!source?.negativeRGB&&FilmLabSpectralFilm.supportsFilm(films.value)?$('filmEngine').value:'legacy',pushPull:+$('pushPull').value,developerTime:+$('developerTime').value,dirDiffusion:$('dirDiffusion').checked,scanEV:+$('scanEV').value,contrast:+$('contrast').value,scanTone:$('scanTone').value,scanColor:$('scanColor').value,scanSaturation:+$('scanSaturation').value,negative:$('negative').checked,format:positiveStock()&&!slideStock()?null:$('filmFormat').value}}
function updateHeadControls(reset=false){const h=M.headProfile($('headRef').value);['c','m','y'].forEach((id,i)=>{const el=$(id);el.max=h.max[i];if(reset)el.value=0;});$('ringStepCaption').textContent='色彩步进 ('+h.unit+')';}
function validHeadForFormat(format){const el=$('headRef');for(const o of el.options)o.disabled=!M.headSupportsFormat(o.value,format);if(el.selectedOptions[0]?.disabled){el.value='generic';updateHeadControls(true);}else updateHeadControls();}
function present(){if(M.scannerSupportsFormat){const format=negativeJob?.opts.format||$('filmFormat').value;for(const o of scanSel.options)o.disabled=!M.scannerSupportsFormat(o.value,format);if(scanSel.selectedOptions[0]?.disabled)scanSel.value='x5';}updateScanGamma();const f=P.films[films.value],s=M.SCANNERS[scanSel.value],p=settings();const format=negativeJob?.opts.format||$('filmFormat').value;for(const o of $('lens').options)o.disabled=!M.lensSupportsFormat(o.value,format);if($('lens').selectedOptions[0]?.disabled)$('lens').value=M.defaultLens(format);validHeadForFormat(format);
 $('evval').textContent=p.ev.toFixed(1)+' EV';$('grainval').textContent=p.grain.toFixed(3)+' D';$('scanEVval').textContent=p.scanEV.toFixed(1)+' EV';$('contrastval').textContent=p.contrast.toFixed(2)+'×';$('scanSaturationVal').textContent=p.scanSaturation.toFixed(2)+'×';
 $('datasheet').textContent=f.doc+' · 数据表';$('datasheet').href=f.url;$('refnote').textContent=f.refAssumed?'灰点锚定：G 密度增加 0.65D（自定）':'数据表 Log H Ref '+f.ref.toFixed(2)+'；映射为 18% 灰';
 $('scannote').textContent=s.note;const cap=M.nativeCap(scanSel.value,$('format').value);$('cap').textContent=Number.isFinite(cap)?'理论最长边采样上限约 '+cap.toLocaleString()+' px；非实际解析力。':'没有可证实的扫描采样上限；只使用软件导出限制。';
 $('iso').textContent='ISO '+f.iso;$('range').textContent=((f.x.at(-1)-f.x[0])/Math.log10(2)).toFixed(1)+' EV';
 const mtf=M.filmMTF50(f);$('mtf').textContent=mtf?mtf.toFixed(1)+' lp/mm':'未取样';
 $('filmIso').textContent='ISO '+f.iso+(f.slide?' · E-6 反转片':f.direct?' · 即显正片':f.mono?' · 黑白负片':' · 彩色负片');
 for(const id of ['c','m','y'])$(id+'val').textContent=String($(id).value).padStart(2,'0')+' '+M.headProfile($('headRef').value).unit;
 $('radiusval').textContent=Math.round(100*+$('radius').value)+'%';$('featherVal').textContent=Math.round(100*+$('feather').value)+'%';
 $('magnificationVal').textContent=Number($('enlargerHeight').value).toFixed(1)+'×'; $('focusVal').textContent=Number($('focus').value).toFixed(2);$('format').value=negativeJob?.opts.format||$('filmFormat').value;stockChoices();
 chart(f);
}
function chart(f){const c=$('curve'),ctx=c.getContext('2d'),w=c.width,h=c.height,pad=42,top=15,bot=h-30;ctx.clearRect(0,0,w,h);ctx.font='12px monospace';ctx.lineWidth=1;
 const sx=v=>pad+(v-f.x[0])/(f.x.at(-1)-f.x[0])*(w-pad-15),sy=v=>bot-v/3.3*(bot-top);
 for(let y=0;y<=3;y+=.5){ctx.strokeStyle='#34393a';ctx.beginPath();ctx.moveTo(pad,sy(y));ctx.lineTo(w-16,sy(y));ctx.stroke();ctx.fillStyle='#a1a6a2';ctx.fillText(y.toFixed(1),6,sy(y)+4)}
 for(let v=Math.ceil(f.x[0]);v<=f.x.at(-1);v++){ctx.strokeStyle='#34393a';ctx.beginPath();ctx.moveTo(sx(v),top);ctx.lineTo(sx(v),bot);ctx.stroke();ctx.fillStyle='#a1a6a2';ctx.fillText(v.toFixed(1),sx(v)-10,bot+16)}
 ctx.strokeStyle='#d3ac6d';ctx.setLineDash([5,5]);ctx.beginPath();ctx.moveTo(sx(f.ref),top);ctx.lineTo(sx(f.ref),bot);ctx.stroke();ctx.setLineDash([]);
 ['#f19487','#a2d5a8','#87b7f2'].forEach((color,k)=>{ctx.strokeStyle=color;ctx.lineWidth=2;ctx.beginPath();f.x.forEach((v,i)=>i?ctx.lineTo(sx(v),sy(f.curves[k][i])):ctx.moveTo(sx(v),sy(f.curves[k][i])));ctx.stroke();});
 ctx.fillStyle='#aaa';ctx.fillText('D',9,14);ctx.fillText('log H · lux·s',w-125,h-5);}
function makeDemo(){const c=document.createElement('canvas');c.width=1100;c.height=680;const ctx=c.getContext('2d');
 const sky=ctx.createLinearGradient(0,0,0,430);sky.addColorStop(0,'#28465e');sky.addColorStop(.53,'#9abac0');sky.addColorStop(1,'#f5c38d');ctx.fillStyle=sky;ctx.fillRect(0,0,c.width,420);
 ctx.fillStyle='#f1ca97';ctx.beginPath();ctx.arc(860,142,45,0,Math.PI*2);ctx.fill();const mountains=[['#78918b',[[0,295],[170,192],[300,300],[505,163],[725,265],[902,180],[1100,285]]],['#445b56',[[0,335],[180,276],[355,352],[605,237],[818,320],[1100,255]]],['#263e3c',[[0,382],[270,311],[470,383],[680,306],[920,365],[1100,314]]]];
 for(const [color,pts] of mountains){ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(0,420);for(const p of pts)ctx.lineTo(...p);ctx.lineTo(1100,420);ctx.closePath();ctx.fill();}
 ctx.fillStyle='#141b1b';ctx.fillRect(0,420,1100,260);ctx.fillStyle='#dedbd0';ctx.font='16px sans-serif';ctx.fillText('SYNTHETIC TEST TARGET / 合成测试靶 · 非真实胶片样张',24,450);
 const colors=['#603b31','#b9836c','#d9aa83','#774d74','#465b93','#76945d','#b28628','#b84c48','#44868a','#b6b5ac','#e7e6df','#1b1e22'];
 for(let i=0;i<colors.length;i++){ctx.fillStyle=colors[i];ctx.fillRect(24+i*88,470,79,72);}
 const g=ctx.createLinearGradient(24,0,1079,0);g.addColorStop(0,'#000');g.addColorStop(1,'#fff');ctx.fillStyle=g;ctx.fillRect(24,557,1055,36);
 for(let i=0;i<16;i++){const v=Math.round(255*i/15);ctx.fillStyle='rgb('+v+','+v+','+v+')';ctx.fillRect(24+i*66,610,65,38);}return c;}
function fit(img,limit){const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height,s=Math.min(1,limit/Math.max(w,h));return [Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s))];}
function rawXYZ(img,x,y,w,h){const sx=Math.min(img.width-1,Math.floor((x+.5)*img.width/w)),sy=Math.min(img.height-1,Math.floor((y+.5)*img.height/h)),i=(sy*img.width+sx)*3,p=img.pixels;return [p[i]/65535,p[i+1]/65535,p[i+2]/65535];}
function drawSource(canvas,img,limit,display=true){const [w,h]=fit(img,limit);canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d',{willReadFrequently:true});if(img.pixels){if(display){const im=ctx.createImageData(w,h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const native=rawXYZ(img,x,y,w,h),xyz=img.native?img.previewMatrix.map(row=>row[0]*native[0]+row[1]*native[1]+row[2]*native[2]):native,rgb=img.negativeRGB?native:M.xyzToRGB(xyz),i=(y*w+x)*4;for(let k=0;k<3;k++)im.data[i+k]=255*M.clamp(M.linearToSrgb(rgb[k]));im.data[i+3]=255;}ctx.putImageData(im,0,0);}return ctx;}ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);return ctx;}
function exposureAt(img,a,i,x,y,w,h,fkey,spectral=null){if(img.pixels){let xyz=rawXYZ(img,x,y,w,h);if(img.native && img.cameraFit?.[fkey]){const mat=img.cameraFit[fkey];return mat.map(row=>Math.max(0,row[0]*xyz[0]+row[1]*xyz[1]+row[2]*xyz[2]));}if(img.native)xyz=img.previewMatrix.map(row=>row[0]*xyz[0]+row[1]*xyz[1]+row[2]*xyz[2]);return spectral?spectral.exposeXYZ(xyz):M.filmExposure(fkey,xyz,FILM_SPECTRAL);}const xyz=M.rgbToXYZ([a[i],a[i+1],a[i+2]].map(v=>M.srgbToLinear(v/255)));return spectral?spectral.exposeXYZ(xyz):M.filmExposure(fkey,xyz,FILM_SPECTRAL);}
function pause(){return new Promise(resolve=>setTimeout(resolve,0))}
function sourceDimensions(img){return {sourceWidth:img.naturalWidth||img.width,sourceHeight:img.naturalHeight||img.height};}
function geomFor(img,opts,paper=opts.paper){return M.projectionGeometry({format:opts.format||'35',paperSize:'8x10',...sourceDimensions(img),...paper});}
function filmCrop(img,opts){return opts.format?geomFor(img,opts).sourceCrop:{x:0,y:0,w:1,h:1};}
function filmPhysicalSize(img,opts){
 if(opts.format){const g=geomFor(img,opts);return {width:g.filmWidth,height:g.filmHeight};}
 // Existing instant-film compatibility preserves the source frame, fitting it
 // within representative image dimensions rather than stretching it.
 const {sourceWidth:w,sourceHeight:h}=sourceDimensions(img),dims=opts.filmKey==='InstaxMini'?[62,46]:[95,73];
 if(h>w)dims.reverse();const scale=Math.min(dims[0]/w,dims[1]/h);return {width:w*scale,height:h*scale};
}
const haloCache=new WeakMap();
async function emulsionHalo(img,opts,crop,physical,token,exporting){
 if(!opts.halation)return null;
 const key=JSON.stringify([opts.filmKey,opts.ev,opts.format,crop,physical]),old=haloCache.get(img);if(old?.key===key)return old.halo;
 const {sourceWidth,sourceHeight}=sourceDimensions(img),fKey=opts.filmKey||films.value,profile=M.emulsionProfile(fKey,P.films[fKey]);
 // One canonical exposure plane per frame, independent of requested scanner,
 // preview/export size and paper magnification. Cache only the compact scalar
 // spill field. RAW path stays native until the film exposure matrix.
 const scale=Math.min(1,1600/Math.max(sourceWidth*crop.w,sourceHeight*crop.h)),w=Math.max(1,Math.round(sourceWidth*crop.w*scale)),h=Math.max(1,Math.round(sourceHeight*crop.h*scale));
 let input,sw=sourceWidth,sh=sourceHeight;
 if(!img.pixels){const sample=document.createElement('canvas'),sc=Math.min(1,1800/Math.max(sw,sh));sw=Math.max(1,Math.round(sw*sc));sh=Math.max(1,Math.round(sh*sc));sample.width=sw;sample.height=sh;const c=sample.getContext('2d',{willReadFrequently:true});c.drawImage(img,0,0,sw,sh);input=c.getImageData(0,0,sw,sh).data;}
 const signal=new Float32Array(w*h),gain=2**opts.ev;
 for(let y=0;y<h;y++){
  if(!exporting&&token!==revision)return null;
  const sy=Math.min(sh-1,Math.floor((crop.y+(y+.5)/h*crop.h)*sh));
  for(let x=0;x<w;x++){const sx=Math.min(sw-1,Math.floor((crop.x+(x+.5)/w*crop.w)*sw));signal[y*w+x]=M.halationSignal(exposureAt(img,input,(sy*sw+sx)*4,sx,sy,sw,sh,fKey),gain);}
  if(y%60===0)await pause();
 }
 const sigma=profile.halationSigma*.5*(w/physical.width+h/physical.height),field=M.halationField(signal,w,h,sigma);
 const halo={field,w,h,profile,gain};haloCache.set(img,{key,halo});return halo;
}

// ICC input LUT parser (ICC.1 lut16/lut8, RGB device -> Lab or XYZ PCS).
// Operates on user-supplied binary only. No profiles are embedded.
function readScannerICC(buffer){
 const dv=new DataView(buffer),U16=i=>dv.getUint16(i,false),U32=i=>dv.getUint32(i,false),tag=i=>String.fromCharCode(...new Uint8Array(buffer,i,4)),size=buffer.byteLength;
 if(size<132||size>8*1024*1024||tag(36)!=='acsp'||tag(12)!=='scnr'||tag(16)!=='RGB ')throw Error('仅接受 RGB 扫描仪输入 ICC（scnr），不接受显示器或印刷输出配置');
 const declared=U32(0);if(declared<132||declared>size)throw Error('ICC 文件长度无效');
 const pcs=tag(20),major=dv.getUint8(8);if(!['Lab ','XYZ '].includes(pcs))throw Error('不支持的 ICC PCS');
 const n=U32(128);if(n>256||132+n*12>declared)throw Error('ICC 标签表无效');
 const tags=new Map();for(let i=0;i<n;i++){const x=132+12*i,off=U32(x+4),len=U32(x+8);if(off<132||len<8||off+len>declared)throw Error('ICC 标签越界');tags.set(tag(x),{off,len});}
 function description(t){if(!t)return '';const o=t.off,kind=tag(o);if(kind==='desc'){const k=U32(o+8);if(k>t.len-12)return '';return new TextDecoder('latin1').decode(new Uint8Array(buffer,o+12,k)).split('\0')[0].trim();}if(kind==='mluc'&&t.len>=28){const num=U32(o+8),rs=U32(o+12);if(num&&rs>=12){const len=U32(o+20),off=U32(o+24);if(off+len<=t.len&&len%2===0){return new TextDecoder('utf-16be').decode(new Uint8Array(buffer,o+off,len)).trim();}}}return '';}
 const name=description(tags.get('desc'))||description(tags.get('dmdd'))||'Scanner input ICC',model=description(tags.get('dmdd')),t=tags.get('A2B1')||tags.get('A2B0');
 if(!t)throw Error('没有可用的 A2B 输入转换表');
 const o=t.off,kind=tag(o),mft2=kind==='mft2';if(!mft2&&kind!=='mft1')throw Error('目前支持 ICC LUT16 / LUT8 输入转换表，暂不支持此配置类型');
 const channels=dv.getUint8(o+8),outputs=dv.getUint8(o+9),grid=dv.getUint8(o+10);if(channels!==3||outputs!==3||grid<2||grid>65)throw Error('不支持的三通道查找表');
 const inputN=mft2?U16(o+48):256,outputN=mft2?U16(o+50):256,step=mft2?2:1,start=o+(mft2?52:48),max=mft2?65535:255;
 if(inputN<2||outputN<2||start+(3*inputN+3*grid**3+3*outputN)*step>o+t.len)throw Error('ICC 查找表长度无效');
 const read=i=>(mft2?U16(i):dv.getUint8(i))/max,input=Array.from({length:3},(_,k)=>Float32Array.from({length:inputN},(_,i)=>read(start+(k*inputN+i)*step)));
 const clutStart=start+3*inputN*step,clut=Float32Array.from({length:3*grid**3},(_,i)=>read(clutStart+i*step)),outputStart=clutStart+clut.length*step,output=Array.from({length:3},(_,k)=>Float32Array.from({length:outputN},(_,i)=>read(outputStart+(k*outputN+i)*step)));
 const clamp=x=>Math.max(0,Math.min(1,x)),interp=(a,x)=>{const i=clamp(x)*(a.length-1),j=Math.floor(i),f=i-j;return a[j]*(1-f)+a[Math.min(j+1,a.length-1)]*f;};
 function pcsValues(rgb){const x=rgb.map((v,k)=>interp(input[k],v)*(grid-1)),lo=x.map(v=>Math.min(grid-2,Math.floor(v))),f=x.map((v,k)=>v-lo[k]);const order=[0,1,2].sort((a,b)=>f[b]-f[a]),idx=(a,b,c)=>((a*grid+b)*grid+c)*3,p0=lo.slice(),p1=lo.slice(),p2=lo.slice(),p3=lo.map(v=>v+1);p1[order[0]]++;p2[order[0]]++;p2[order[1]]++;const ix=[idx(...p0),idx(...p1),idx(...p2),idx(...p3)],w=[1-f[order[0]],f[order[0]]-f[order[1]],f[order[1]]-f[order[2]],f[order[2]]];return [0,1,2].map(k=>interp(output[k],ix.reduce((sum,p,i)=>sum+clut[p+k]*w[i],0)));}
 function xyzD50(rgb){const v=pcsValues(rgb);if(pcs==='XYZ '){const f=mft2?65535/32768:255/128;return v.map(x=>x*f);}
 const legacy=major<4&&mft2, L=v[0]*(legacy?65535/65280:1)*100,a=legacy?v[1]*65535/256-128:v[1]*255-128,b=legacy?v[2]*65535/256-128:v[2]*255-128,fy=(L+16)/116,fx=fy+a/500,fz=fy-b/200,inv=x=>x>6/29?x*x*x:3*(6/29)**2*(x-4/29);
 return [0.9642*inv(fx),inv(fy),0.8249*inv(fz)];}
 function xyzD65(rgb){const [x,y,z]=xyzD50(rgb);return [.9555766*x-.0230393*y+.0631636*z,-.0282895*x+1.0099416*y+.0210077*z,.0122982*x-.020483*y+1.3299098*z];}
 function rgbLinear(rgb){const [x,y,z]=xyzD65(rgb);return [3.2404542*x-1.5371385*y-.4985314*z,-.969266*x+1.8760108*y+.041556*z,.0556434*x-.2040259*y+1.0572252*z];}
 function wideLinear(rgb){const [x,y,z]=xyzD50(rgb);return [1.3459433*x-.2556075*y-.0511118*z,-.5445989*x+1.5081673*y+.0205351*z,1.2118128*z];}
 return {name,model,pcs,kind,grid,rgbLinear,wideLinear};
}



const localScannerICC=new Map(),iccEnabled=new Map();let iccLoadToken=0,iccDBPromise=null,iccLibraryReady=false;
function scannerICCMatches(profile,key){const desc=(profile.name+' '+profile.model).toLowerCase();
 if(/reflective|reflectance|printer|monitor/.test(desc))return false;
 const checks={epson850:/epson.*(v800|v850).*film/,epson600:/epson.*v600.*film/,x5:/flextight.*(x5|949)/,x1:/flextight.*x1/,nikon9000:/((nikon|coolscan).*9000)/,noritsu:/noritsu.*hs.?1800/,frontier:/frontier.*sp.?3000/,plustek120:/plustek.*(opticfilm)?.*120/};
 return !!checks[key]?.test(desc);}

function openIccDB(){if(!iccDBPromise)iccDBPromise=new Promise(resolve=>{try{const req=indexedDB.open('FilmLabScannerICC',1);req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains('profiles'))db.createObjectStore('profiles',{keyPath:'key'});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>resolve(null);req.onblocked=()=>resolve(null);}catch{resolve(null);}});return iccDBPromise;}
async function saveIccProfile(key){const profile=localScannerICC.get(key);if(!profile||!profile.bytes)return false;const db=await openIccDB();if(!db){profile.stored=false;return false;}return new Promise(resolve=>{try{const tx=db.transaction('profiles','readwrite'),record={key,bytes:profile.bytes,gamma:profile.gamma,enabled:!!iccEnabled.get(key)};tx.objectStore('profiles').put(record);tx.oncomplete=()=>{profile.stored=true;resolve(true);};tx.onerror=tx.onabort=()=>{profile.stored=false;resolve(false);};}catch{profile.stored=false;resolve(false);}});}
async function deleteIccProfile(key){const db=await openIccDB();if(!db)return false;return new Promise(resolve=>{try{const tx=db.transaction('profiles','readwrite');tx.objectStore('profiles').delete(key);tx.oncomplete=()=>resolve(true);tx.onerror=tx.onabort=()=>resolve(false);}catch{resolve(false);}});}
async function restoreIccLibrary(){const db=await openIccDB();if(db){try{const rows=await new Promise((resolve,reject)=>{const r=db.transaction('profiles','readonly').objectStore('profiles').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});for(const row of rows){try{if(localScannerICC.has(row.key))continue;const profile=readScannerICC(row.bytes);if(!scannerICCMatches(profile,row.key))continue;Object.assign(profile,{bytes:row.bytes,gamma:row.gamma===1?1:2.2,stored:true});localScannerICC.set(row.key,profile);iccEnabled.set(row.key,!!row.enabled);}catch{}}}catch{}}
 iccLibraryReady=true;updateICCUI();}
function updateICCUI(){const key=scanSel.value,profile=localScannerICC.get(key),sel=$('scannerICCMode'),enabled=!!profile&&!!iccEnabled.get(key)&&!monoStock()&&!source?.negativeRGB;
 const optionsKey=key+'|'+(profile?.name||'');if(sel.dataset.key!==optionsKey){sel.replaceChildren(new Option('模拟扫描配置','model'));if(profile)sel.add(new Option(profile.name+' · 实验','icc'));sel.dataset.key=optionsKey;}
 sel.value=enabled?'icc':'model';sel.disabled=busy||!profile||monoStock()||!!source?.negativeRGB;$('importScannerICC').disabled=busy;$('importIccAtIntake').disabled=busy;
 $('removeScannerICC').disabled=busy||!profile;$('removeScannerICC').classList.toggle('hide',!profile);
 $('scannerICCOptions').classList.toggle('hide',!enabled);$('scannerICCGamma').disabled=busy||!enabled;if(profile)$('scannerICCGamma').value=String(profile.gamma);
 const saved=[...localScannerICC.values()].filter(p=>p.stored).length;
 $('iccLibraryCount').textContent='已保存 '+saved+' 份 ICC';$('scannerICCStatus').textContent=profile?(profile.stored?'本机已保存 · ':'仅本次会话 · ')+profile.name+(enabled?' · 已启用':' · 未启用'):'本机配置库 '+saved+' 份 · 添加匹配机型的胶片输入 ICC。';
}
function openIccPicker(){if(!busy)$('scannerICCFile').click();}
$('importScannerICC').onclick=openIccPicker;$('importIccAtIntake').onclick=openIccPicker;
$('scannerICCFile').onchange=async()=>{const files=[...$('scannerICCFile').files],token=++iccLoadToken;if(!files.length||busy)return;const added=[],failed=[],memory=[];try{for(const f of files){try{if(f.size>8*1024*1024)throw Error('文件超过 8 MiB');const bytes=await f.arrayBuffer(),profile=readScannerICC(bytes);if(token!==iccLoadToken||busy)return;const matches=Object.keys(M.SCANNERS).filter(key=>scannerICCMatches(profile,key));if(matches.length!==1)throw Error('无匹配的扫描机型或介质：'+profile.name);const key=matches[0];Object.assign(profile,{bytes,gamma:localScannerICC.get(key)?.gamma||2.2,stored:false});localScannerICC.set(key,profile);iccEnabled.set(key,true);const saved=await saveIccProfile(key);(saved?added:memory).push(M.SCANNERS[key].name);}catch(e){failed.push(f.name+'：'+e.message);}}updateControls();const parts=[];if(added.length)parts.push('本机已保存 '+added.length+' 份 ICC · 切换机型即可选择');if(memory.length)parts.push(memory.length+' 份仅本次会话可用');if(failed.length)parts.push('未载入 '+failed.join('；'));setStatus(parts.join(' · '));}finally{$('scannerICCFile').value='';}};
$('scannerICCMode').onchange=async()=>{const key=scanSel.value;if(!localScannerICC.has(key))return;iccEnabled.set(key,$('scannerICCMode').value==='icc');updateControls();if(!await saveIccProfile(key))setStatus('此选择仅本次会话保存');updateICCUI();};
$('scannerICCGamma').onchange=async()=>{const key=scanSel.value,p=localScannerICC.get(key);if(p){p.gamma=Number($('scannerICCGamma').value);updateControls();if(!await saveIccProfile(key))setStatus('此编码选择仅本次会话保存');updateICCUI();}};
$('removeScannerICC').onclick=async()=>{const key=scanSel.value,p=localScannerICC.get(key);if(busy||!p)return;if(!confirm('从这台浏览器移除 '+p.name+'？不会删除你电脑上的原始 ICC。'))return;const ok=await deleteIccProfile(key);if(!ok&&p.stored){setStatus('本机存储删除失败，请重试');return;}localScannerICC.delete(key);iccEnabled.delete(key);updateControls();setStatus('已移除 ICC · 恢复模拟扫描配置');};
function selectedScannerICC(){const p=localScannerICC.get(scanSel.value);if(!p||!iccEnabled.get(scanSel.value)||monoStock()||source?.negativeRGB)return null;const {bytes,stored,...profile}=p;return {...profile};}
function iccEncoded(d,p){return d.map(v=>M.clamp(10**(-Math.max(0,v)/p.gamma)));}
function iccDensityModel(raw,p){return d=>p.wideLinear(iccEncoded(raw(d),p)).map(v=>-Math.log10(Math.max(1e-6,v)));}
function iccPositive(d,p){const lin=p.rgbLinear(iccEncoded(d,p)),Y=M.clamp(.2126*lin[0]+.7152*lin[1]+.0722*lin[2]),chroma=lin.map(v=>v-Y);let a=1;for(const v of chroma){if(v>0)a=Math.min(a,(1-Y)/v);else if(v<0)a=Math.min(a,-Y/v);}return chroma.map(v=>M.clamp(M.linearToSrgb(Y+Math.max(0,a)*v)));}

const scanLuma=(r,g,b)=>M.linearToSrgb(.2126*M.srgbToLinear(r)+.7152*M.srgbToLinear(g)+.0722*M.srgbToLinear(b));
function scanAutoLevels(canvas){
 const c=canvas.getContext('2d'),a=c.getImageData(0,0,canvas.width,canvas.height).data,hist=new Uint32Array(512),n=a.length/4;
 for(let i=0;i<a.length;i+=4){const v=scanLuma(a[i]/255,a[i+1]/255,a[i+2]/255);hist[Math.max(0,Math.min(511,Math.round(v*511)))]++;}
 const pct=q=>{let sum=0;for(let i=0;i<hist.length;i++){sum+=hist[i];if(sum>=Math.max(1,Math.ceil(n*q)))return i/511;}return 1;};
 const lo=pct(.01),hi=pct(.99),span=hi-lo,mid=(hi+lo)/2;
 // Do not normalize flat or monochrome blocks into fake detail; cap stretch and midpoint shift.
 const gain=span<.075?1:Math.max(1,Math.min(2.4,.91/Math.max(.001,span)));
 const shift=span<.075?0:M.clamp(.495-mid,-.18,.18)*Math.min(1,(gain-1)/.22);
 return {lo,hi,mid,gain,shift};
}
// Creative output tone on linear positive luminance, not the ICC device encoding or film exposure.
function scanOutputGamma(rgb,gamma=1){if(!Number.isFinite(gamma)||gamma===1||gamma<.5||gamma>3)return rgb;const lin=rgb.map(M.srgbToLinear),Y=.2126*lin[0]+.7152*lin[1]+.0722*lin[2];if(Y<=1e-12||Y>=1-1e-12)return rgb;const target=Y**(1/gamma),scaled=lin.map(v=>v*target/Y),max=Math.max(...scaled),a=max>1?(1-target)/(max-target):1;return scaled.map(v=>M.clamp(M.linearToSrgb(target+(v-target)*a)));}
function scanSoft(v){if(v<.025)return .025*Math.exp((v-.025)/.025);if(v>.975)return 1-.025*Math.exp(-(v-.975)/.025);return v;}
function scanAutoColor(rgb,cal,contrast=1,ev=0){
 if((!cal||cal.gain===1&&cal.shift===0)&&contrast===1&&ev===0)return rgb;
 const lin=rgb.map(M.srgbToLinear),Y=.2126*lin[0]+.7152*lin[1]+.0722*lin[2],v=M.linearToSrgb(Y);
 const t=cal?cal.mid+cal.shift+(v-cal.mid)*cal.gain:v;
 let target=scanSoft(.45+(t-.45)*contrast);
 if(ev!==0)target=scanSoft(M.linearToSrgb(M.srgbToLinear(target)*2**ev));
 const targetY=M.srgbToLinear(M.clamp(target));
 if(Y<1e-9)return [target,target,target];
 const scale=targetY/Y, scaled=lin.map(x=>x*scale),max=Math.max(...scaled);
 // Pull only out-of-gamut colors toward the mapped luminance instead of clipping RGB independently.
 const chroma=max>1?Math.max(0,(1-targetY)/(max-targetY)):1;
 return scaled.map(x=>M.clamp(M.linearToSrgb(targetY+(x-targetY)*chroma)));
}

const filmSpatialCache=new WeakMap(),spectralScannerCal=new Map();
let spectralFrontierWeights=null;
function frontierWeights81(f){if(!spectralFrontierWeights)spectralFrontierWeights=P.frontierWeights.map(row=>FILMLAB_SPECTRAL_OPEN.pack.wavelengths.map(w=>w<f.wavelengths[0]||w>f.wavelengths.at(-1)?0:M.interp(f.wavelengths,row,w)));return spectralFrontierWeights;}
async function spatialCorrection(img,dev,opts,crop,physical,exposureAtUV){
 if(!dev||!opts.dirDiffusion||!opts.couplers)return null;
 const sw=sourceDimensions(img).sourceWidth*crop.w,sh=sourceDimensions(img).sourceHeight*crop.h,factor=Math.min(1,1100/Math.max(sw,sh)),w=Math.max(1,Math.round(sw*factor)),h=Math.max(1,Math.round(sh*factor));
 const key=JSON.stringify([opts.filmKey,opts.ev,opts.couplers,opts.pushPull,opts.developerTime,opts.dirDiffusion,opts.halation,opts.format,crop,w,h]);
 const previous=filmSpatialCache.get(img);if(previous?.key===key)return previous;
 const e=new Float32Array(w*h*3);
 for(let y=0;y<h;y++){for(let x=0;x<w;x++)e.set(exposureAtUV((x+.5)/w,(y+.5)/h),(y*w+x)*3);if(y%40===0)await pause();}
 const d=dev.developField(e,w,h,{filmWidthMM:physical.width,filmHeightMM:physical.height});
 for(let i=0;i<w*h;i++){const j=i*3,p=dev.develop([e[j],e[j+1],e[j+2]]);for(let k=0;k<3;k++)d[j+k]-=p[k];}
 const o={key,w,h,d};filmSpatialCache.set(img,o);return o;
}
function sampleSpatial(field,u,v){if(!field)return [0,0,0];const {w,h,d}=field,x=M.clamp(u*w-.5,0,w-1),y=M.clamp(v*h-.5,0,h-1),a=Math.floor(x),b=Math.floor(y),c=Math.min(w-1,a+1),e=Math.min(h-1,b+1),fx=x-a,fy=y-b;return [0,1,2].map(k=>((1-fx)*d[(b*w+a)*3+k]+fx*d[(b*w+c)*3+k])*(1-fy)+((1-fx)*d[(e*w+a)*3+k]+fx*d[(e*w+c)*3+k])*fy);}
async function renderTo(canvas,img,limit,key,opts,token,exporting=false){
 const {sourceWidth,sourceHeight}=sourceDimensions(img),crop=filmCrop(img,opts),paper=opts.paper,g=paper?geomFor(img,opts,paper):null;
 let w,h;
 if(paper){const dim=M.outputSize(g,Math.min(limit,Math.max(sourceWidth,sourceHeight)));w=dim.width;h=dim.height;}
 else{const r=Math.min(1,limit/Math.max(sourceWidth*crop.w,sourceHeight*crop.h));w=Math.max(1,Math.round(sourceWidth*crop.w*r));h=Math.max(1,Math.round(sourceHeight*crop.h*r));}
 canvas.width=w;canvas.height=h;canvas.dataset.compute='CPU';delete canvas.filmRGB16;
 const ctx=canvas.getContext('2d',{willReadFrequently:true}),im=ctx.createImageData(w,h),outBytes=im.data;
 const high=opts.output16?new Uint16Array(w*h*3):null;if(high)canvas.filmRGB16=high;
 let input,sw=sourceWidth,sh=sourceHeight;
 if(!img.pixels){const sample=document.createElement('canvas');const scale=Math.min(1,Math.max(limit,1100)/Math.max(sw,sh));sw=Math.max(1,Math.round(sw*scale));sh=Math.max(1,Math.round(sh*scale));sample.width=sw;sample.height=sh;const c=sample.getContext('2d',{willReadFrequently:true});c.drawImage(img,0,0,sw,sh);input=c.getImageData(0,0,sw,sh).data;}
 const fKey=opts.filmKey||films.value,f=P.films[fKey],real=!!img.negativeRGB&&!!opts.realNegative,dev=!real&&opts.filmEngine==='spectral'?FilmLabSpectralFilm.prepare(fKey,opts):null;
 let scan=null,spectralScan=null,rawRef=M.densities(f,[.18,.18,.18]),ref=rawRef,tone=null;
 if(!paper&&!f.direct&&!real){
   if(dev){const weights=key==='frontier'?frontierWeights81(f):undefined,base=q=>dev.sensorDensity(q,weights).map(v=>M.quantizedDensity(v,M.SCANNERS[key]));
     const legacyRaw=d=>base(dev.fromLegacy(d));let adjust=v=>v;
     if(opts.icc)adjust=iccDensityModel(v=>v,opts.icc);
     else if(key==='frontier'&&opts.scanColor!=='raw'){const ck=fKey+'|spectral|frontier';if(!spectralScannerCal.has(ck))spectralScannerCal.set(ck,calibrateFrontier(f,legacyRaw).applyRaw);adjust=spectralScannerCal.get(ck);}
     spectralScan=q=>adjust(base(q));scan=d=>spectralScan(dev.fromLegacy(d));
   }else{const raw=model(fKey,key,opts.icc?'raw':opts.scanColor);scan=opts.icc&&!opts.negative?iccDensityModel(raw,opts.icc):raw;}
   ref=scan(rawRef);tone=!opts.negative&&opts.scanTone!=='flat'?M.makeScanTone(f,scan):null;
 }
 const physical=filmPhysicalSize(img,opts),dx=paper?g.paperWidth/w/g.magnification:physical.width/w,dy=paper?g.paperHeight/h/g.magnification:physical.height/h;
 const addGrain=M.createEmulsionGrain(fKey,f,opts.grain,dx,dy);
 const halo=real?null:await emulsionHalo(img,opts,crop,physical,token,exporting);if(!exporting&&token!==revision)return false;
 function exposureAtUV(fu,fv){const u=crop.x+fu*crop.w,v=crop.y+fv*crop.h,sx=Math.max(0,Math.min(sw-1,Math.floor(u*sw))),sy=Math.max(0,Math.min(sh-1,Math.floor(v*sh))),i=(sy*sw+sx)*4;
   let e=exposureAt(img,input,i,sx,sy,sw,sh,fKey,dev);
   if(halo)e=M.applyHalation(e,M.sampleHalation(halo.field,halo.w,halo.h,fu,fv),halo.profile,halo.gain);
   return e;
 }
 const field=await spatialCorrection(img,dev,opts,crop,physical,exposureAtUV);if(!exporting&&token!==revision)return false;
 const fields=paper?maskField(opts.masks||[],w,h):null;
 const sigma=paper?M.focusSigmaPx(paper,g,w,h):0,transmissions=sigma>.1?new Float32Array(w*h*3):null;
 const spectrum=paper?.engine==='spectral'?FilmLabSpectral.renderPaper(fKey,paper,!!dev):null;
 const white=paper?(spectrum?.white||M.paperUnexposed(paper)):null;
 const printPixel=(d,seconds)=>spectrum?spectrum.pixel(d,seconds):M.paperPixel(dev?dev.toLegacy(d):d,rawRef,paper,seconds);
 let gpuReady=false;if(spectrum?.gpu&&paper.computeMode!=='cpu'&&w*h<=4194304){try{gpuReady=await FilmLabWebGPU.isAvailable();}catch{}}
 const gpuD=paper&&gpuReady?new Float32Array(w*h*3):null,gpuWhite=gpuD?new Uint8Array(w*h):null;
 const inside=paper?new Uint8Array(w*h):null;
 function pixel(x,y){
  const u=(x+.5)/w,v=(y+.5)/h,loc=paper?M.mapPaperUV(g,u,v):{u:crop.x+u*crop.w,v:crop.y+v*crop.h,inside:true};if(!loc.inside)return null;
  const fu=(loc.u-crop.x)/crop.w,fv=(loc.v-crop.y)/crop.h;
  if(real){const rgb=FilmLabNegative.sample(img,loc.u,loc.v);return paper?FilmLabNegative.legacyDensity(rgb,opts.negativeCal,f):rgb;}
  let exposure=exposureAtUV(fu,fv);
  if(dev){
   let conc=dev.develop(exposure);if(field){const correction=sampleSpatial(field,fu,fv);conc=dev.clipConcentrations(conc.map((v,k)=>v+correction[k]));}
   if(opts.grain>0){const proxy=dev.toLegacy(conc),grain=addGrain(proxy,fu*physical.width,fv*physical.height),a=dev.fromLegacy(proxy),b=dev.fromLegacy(grain);conc=dev.clipConcentrations(conc.map((v,k)=>v+b[k]-a[k]));}return conc;
  }
  if(opts.couplers)exposure=FilmLabSpectral.coupledExposure(fKey,exposure,opts.ev);const d=M.densities(f,exposure,opts.ev);
  return addGrain(d,fu*physical.width,fv*physical.height);
 }
 function write(n,out){const i=n*4;for(let k=0;k<3;k++){const v=M.clamp(out[k]);outBytes[i+k]=255*v;if(high)high[n*3+k]=Math.round(65535*v);}outBytes[i+3]=255;}
 function printSample(n,d){if(gpuD){if(d)gpuD.set(d,n*3);else gpuWhite[n]=1;}else write(n,d?printPixel(d,fields?fields[n]:0):white);}
 for(let y=0;y<h;y++){if(!exporting&&token!==revision)return false;
  for(let x=0;x<w;x++){const n=y*w+x,d=pixel(x,y);if(paper)inside[n]=d?1:0;
   if(transmissions){if(d)for(let k=0;k<3;k++)transmissions[n*3+k]=10**(-d[k]);continue;}
   if(paper){printSample(n,d);continue;}
   if(!d){write(n,[0,0,0]);continue;}
   let out;
   if(real){out=opts.negative?FilmLabNegative.previewRGB(d):FilmLabNegative.positive(d,opts.negativeCal,{gamma:1,contrast:1,exposure:0});if(!opts.negative)out=scanAutoColor(out,opts.scanTone==='auto'?opts.scanAuto:null,opts.contrast,opts.scanEV);}
   else if(f.direct){let ds=d;if(f.slide&&opts.slideScan)ds=d.map(v=>M.quantizedDensity(v,M.SCANNERS[key]));out=f.slide&&opts.slideScan&&opts.icc?iccPositive(ds,opts.icc):ds.map(v=>M.clamp(M.linearToSrgb(10**(-v))));if(f.slide&&opts.slideScan)out=scanAutoColor(out,opts.scanTone==='auto'?opts.scanAuto:null,opts.contrast,opts.scanEV);}
   else if(dev&&opts.negative)out=dev.negativeRGB(d);
   else {const sc=dev?spectralScan(d):scan(d);out=opts.negative?sc.map(v=>M.linearToSrgb(10**(-v))):(tone?(opts.scanTone==='auto'?scanAutoColor(M.positiveCalibrated(sc,tone,1,0),opts.scanAuto,opts.contrast,opts.scanEV):M.positiveCalibrated(sc,tone,opts.contrast,opts.scanEV)):M.positive(sc,ref,opts.contrast,opts.scanEV));}
   if(!opts.negative&&(!f.direct||opts.slideScan)){if(!f.mono)out=scanChroma(out,opts.scanSaturation);out=scanOutputGamma(out,opts.scanGamma);}write(n,out);
  }
  if(y%50===0){if(exporting&&canvas!==$('right')&&w>1100)$('status').textContent='本地计算 '+Math.round(100*y/h)+'%';await pause();}
 }
 if(transmissions){const blurred=M.blurTransmittance(transmissions,w,h,sigma);for(let n=0;n<w*h;n++){const d=[0,1,2].map(k=>-Math.log10(Math.max(1e-12,blurred[n*3+k])));printSample(n,inside[n]||blurred[n*3]+blurred[n*3+1]+blurred[n*3+2]>1e-6?d:null);}}
 if(gpuD){let rgb=null;try{rgb=await FilmLabWebGPU.print({...spectrum.gpu,densities:gpuD,localSeconds:fields,whiteMask:gpuWhite});}catch{}if(rgb){canvas.dataset.compute='WebGPU';for(let n=0;n<w*h;n++)write(n,[rgb[n*3],rgb[n*3+1],rgb[n*3+2]]);}else{for(let n=0;n<w*h;n++){write(n,gpuWhite[n]?white:printPixel([gpuD[n*3],gpuD[n*3+1],gpuD[n*3+2]],fields?fields[n]:0));if(n%200000===0)await pause();}}}
 if(!exporting&&token!==revision)return false;ctx.putImageData(im,0,0);return true;
}
function maskField(list,w,h){if(!list.length)return null;const field=new Float32Array(w*h);
 for(const m of list){let coverage=new Float32Array(w*h),rad=m.radius*h;
 for(const [px,py] of m.points){const cx=px*w,cy=py*h;for(let yy=Math.max(0,Math.floor(cy-rad));yy<Math.min(h,Math.ceil(cy+rad));yy++)for(let xx=Math.max(0,Math.floor(cx-rad));xx<Math.min(w,Math.ceil(cx+rad));xx++){const q=Math.hypot(xx+.5-cx,yy+.5-cy)/rad,v=M.clamp((1-q)/m.feather),i=yy*w+xx;coverage[i]=Math.max(coverage[i],v*v*(3-2*v));}}
 for(let i=0;i<field.length;i++)field[i]+=m.seconds*coverage[i];
 }return field;}

// A single in-memory work session. Each phase has an immutable render/recipe,
// and changing the route only changes which phase is displayed.
let route='import', inputPreview=null,negativePreview=null,scanPreview=null,printPreview=null,instantPreview=null,device=null,deviceKind=null;
let sourceInfo='',proofSelection=null,historyInternal=false;let proofArchive=[],activeProof=null,proofSerial=0,redLamp=true;
const routes={
 import:{n:'01',nav:'选照片',title:'选择照片',label:'INTAKE / 收片台',device:'FILM DESK',desc:'将你的照片带进暗房：导入一张 RAW 或图像，再挑选胶卷。',hint:'点击片盒或导入照片。测试靶只在此处提供。'},
 film:{n:'02',nav:'装卷冲洗',title:'装卷与冲洗',label:'FILM / 显影',device:'FILM & DEVELOPMENT',desc:'装卷，按下快门形成潜影，再入暗罐冲洗。',hint:'选好胶卷和曝光后按快门，已曝光胶片须冲洗才能见到影像。'},
 choice:{n:'03',nav:'选择工序',title:'选择你的暗房',label:'WORKFLOW / 工作方式',device:'TWO WORKSTATIONS',desc:'底片已冲洗。选择数字扫描，或在光学暗房亲手放大与印相。',hint:'点击扫描仪或放大机，也可在下方选择对应工作台。'},
 scanner:{n:'04A',nav:'扫描台',title:'底片扫描台',label:'DIGITAL SCAN / 扫描',device:'FILM SCANNER',desc:'选择扫描机型，调整曝光与反差，再将底片扫描为正片。',hint:'操作扫描托架与旋钮。拖动旋钮修改扫描参数。'},
 enlarger:{n:'04B',nav:'放大与打样',title:'暗房放大与打样',label:'OPTICAL LAB / 放大与试印',device:'ENLARGER',desc:'选择胶片与相纸比例，在底片投影上定位、对焦、放置试条，再调整三色滤光与曝光。',hint:'拖动放大机旋钮、调焦机构与机头，试条和滤光在同一工作台。'},
 proof:{n:'05',nav:'打样',title:'打样与曝光试条',label:'TEST STRIP / 试样',device:'TEST STRIP',desc:'以时间为步进曝光，比较试印，然后选中一张作为正式曝光参数。',hint:'使用器材或右侧精确控制生成试条。点选样张采用参数。'},
 mask:{n:'06',nav:'遮罩',title:'遮挡与加光',label:'DODGE & BURN / 遮罩',device:'MASKING EASEL',desc:'在底片投影上直接画出局部遮挡或加光区域；可跳过。',hint:'选择工具，在底片投影上拖动绘制；可逐道撤销。'},
 print:{n:'07',nav:'相纸显影',title:'曝光相纸与显影',label:'PRINT / 最终印相',device:'DEVELOPING TRAY',desc:'曝光相纸，冻结此刻的滤片、曝光与遮罩，显影后获得成片。',hint:'点击曝光和显影器材，查看显影后的相纸。'},
 finished:{n:'08',nav:'成片',title:'即时成片',label:'POSITIVE / 成片',device:'FINISHED PRINT',desc:'即显胶片已完成显影。你的成片只留在浏览器里。',hint:'点击成片或导出按钮保存图片。'},
 comparison:{n:'09',nav:'成品对照',title:'数码原片与成品',label:'CONTACT GALLERY / 成品对照',device:'GALLERY',desc:'在同一页比较数码原片与真正完成的胶片成品。保留各自原始构图，不拉伸。',hint:''}
};
const routeOrder=['import','film','choice','scanner','enlarger','mask','print','finished','comparison'];
const controls=['film','filmFormat','ev','grain','halation','couplers','filmEngine','pushPull','developerTime','dirDiffusion','scanner','format','scanEV','contrast','scanTone','scanColor','scanSaturation','scanGamma','method','headRef','ringLayout','ringStep','grade','c','m','y','time','r','g','b','aperture','lens','enlargerHeight','preflash','computeMode','paperStock','paperEngine','paperFinish','paperSize','paperOrientation','focus','proofArea','stripWidth','stripHeight','stripMode','stripStart','stripStep','stripCount','maskTool','seconds','radius','feather'];
function filmFramePreview(){if(!source||!inputPreview||!settings().format||source.negativeRGB)return inputPreview;const r=filmCrop(source,settings()),c=document.createElement('canvas');c.width=Math.max(1,Math.round(inputPreview.width*r.w));c.height=Math.max(1,Math.round(inputPreview.height*r.h));c.getContext('2d').drawImage(inputPreview,r.x*inputPreview.width,r.y*inputPreview.height,inputPreview.width*r.w,inputPreview.height*r.h,0,0,c.width,c.height);return c;}
function snapshot(c){const a=document.createElement('canvas');a.width=c.width;a.height=c.height;a.getContext('2d').drawImage(c,0,0);return a;}
function copyPreview(src,dst){if(!src)return;dst.width=src.width;dst.height=src.height;dst.getContext('2d').drawImage(src,0,0);}
function blankRight(color='#272d25'){const c=$('right');if(inputPreview){c.width=inputPreview.width;c.height=inputPreview.height;}const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,c.width,c.height);}

function comparisonItems(){const a=[];if(developed&&printPreview)a.push({kind:'print',name:'光学放大相纸 · '+finishName(developed.opts.paper),preview:printPreview,job:developed});if(scanDone&&scanPreview)a.push({kind:'scanner',name:scanDone.opts.realNegative?'真实负片反相':'底片扫描 · '+M.SCANNERS[scanDone.key].name+(scanDone.opts.icc?' · ICC 实验':''),preview:scanPreview,job:scanDone});if(instantPreview&&negativeJob&&positiveStock()&&!slideStock())a.push({kind:'finished',name:'即时成片',preview:instantPreview,job:negativeJob});return a;}
function comparisonItem(){const a=comparisonItems();return a.find(x=>x.kind===compareChoice)||a[0]||null;}
function updateComparison(){const item=comparisonItem(),sel=$('compareOutput');if(item)compareChoice=item.kind;
 const items=comparisonItems(),ids=items.map(x=>x.kind+'|'+x.name).join(';');
 if(sel.dataset.ids!==ids){sel.replaceChildren(...items.map(x=>new Option(x.name,x.kind)));sel.dataset.ids=ids;}
 sel.value=compareChoice;sel.disabled=busy||items.length<2;$('compareSave').disabled=busy||!item;$('compareTools').classList.toggle('hide',route!=='comparison');$('compareSurfaceRow').classList.toggle('hide',!item||item.kind!=='print');$('printSurfaceRow').classList.toggle('hide',route!=='print');for(const id of ['printSurfaceExport','compareSurfaceExport']){$(id).checked=exportPaperSurface;$(id).disabled=busy;}
}
$('compareOutput').onchange=()=>{if(busy||route!=='comparison')return;compareChoice=$('compareOutput').value;setPreview();updateControls();};
$('compareSave').onclick=()=>{if(route==='comparison'&&!busy)$('export').click();};for(const id of ['exportFormat','compareFormat'])$(id).onchange=()=>{exportKind=$(id).value;for(const k of ['exportFormat','compareFormat'])$(k).value=exportKind;};
for(const id of ['printSurfaceExport','compareSurfaceExport'])$(id).onchange=()=>{exportPaperSurface=$(id).checked;updateComparison();};
// Surface relief is a view-space simulation of the paper coating under light;
// it is independent of emulsion grain, exposure, and exported image density.
function paperSurfaceHash(x,y,seed=0){let h=Math.imul(x|0,374761393)^Math.imul(y|0,668265263)^Math.imul(seed|0,1274126177);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295-.5;}
function paperSurfaceNoise(x,y,seed){const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy,u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy);return (paperSurfaceHash(ix,iy,seed)*(1-u)+paperSurfaceHash(ix+1,iy,seed)*u)*(1-v)+(paperSurfaceHash(ix,iy+1,seed)*(1-u)+paperSurfaceHash(ix+1,iy+1,seed)*u)*v;}
const paperLinearLookup=Float32Array.from({length:256},(_,i)=>M.srgbToLinear((i>224?224+(i-224)*.67:i)/255));
const paperSrgbLookup=Float32Array.from({length:8193},(_,i)=>255*M.linearToSrgb(i/8192));
function paperReflectanceByte(original,finish,relief,specular){
 // A simple neutral reflected-light model: dye/silver diffuse reflectance plus
 // surface scatter and a directional interface reflection. Rough finishes
 // scatter more diffuse viewing light into dark image regions.
 const dye=paperLinearLookup[original],texture=relief/255,white=finish.white;
 const scatter=finish.veil*(1-dye)*(1-dye)*Math.max(.65,1+5.0*texture);
 const diffuse=white*(dye*Math.max(.7,1+2.45*texture)+scatter);
 const reflected=diffuse+(1-diffuse)*specular;
 return paperSrgbLookup[Math.max(0,Math.min(8192,Math.round(reflected*8192)))];
}
function paperSurface(canvas,g,region={x:0,y:0,w:1,h:1},strength=1,key='lustre'){
 const f=PAPER_FINISHES[key]||PAPER_FINISHES.lustre;
 const w=canvas.width,h=canvas.height;if(!w||!h||!g)return;const ctx=canvas.getContext('2d'),im=ctx.getImageData(0,0,w,h),d=im.data,high=canvas.filmRGB16;
 const dx=g.paperWidth*region.w/w,dy=g.paperHeight*region.h/h,ox=g.paperWidth*region.x,oy=g.paperHeight*region.y;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const px=ox+(x+.5)*dx,py=oy+(y+.5)*dy,i=(y*w+x)*4;
  const fiber=paperSurfaceNoise(px/.72,py/.27,11),tooth=paperSurfaceNoise(px/.52,py/.52,23),mottle=paperSurfaceNoise(px/2.2,py/2.2,31),broad=paperSurfaceNoise(px/9,py/9,43);
  const pearl=f.pearl*paperSurfaceNoise(px/.29,py/.29,79)*9, weave=f.weave*(Math.cos(px/.52*2*Math.PI)*Math.cos(py/.52*2*Math.PI))*2.1*Math.min(1,.52/(2*Math.max(dx,dy)));
  // A gentle reflected-light texture; the spectral print model remains unmodified.
  const light=(fiber*9*f.fiber+tooth*7*f.tooth+mottle*5*f.tooth+broad*2*f.fiber+pearl+weave)*strength;
  const u=px/g.paperWidth,v=py/g.paperHeight,diagonal=(u+.60*v-.48)/f.width,reflected=Math.min(.15,f.spec*.25*Math.exp(-.5*diagonal*diagonal)*strength);
  for(let k=0;k<3;k++){if(high){const j=(y*w+x)*3+k,o=high[j]/65535*255,dye=M.srgbToLinear((o>224?224+(o-224)*.67:o)/255),texture=light/255,scatter=f.veil*(1-dye)*(1-dye)*Math.max(.65,1+5*texture),diffuse=f.white*(dye*Math.max(.7,1+2.45*texture)+scatter),val=M.clamp(M.linearToSrgb(diffuse+(1-diffuse)*reflected));high[j]=Math.round(val*65535);d[i+k]=val*255;}else d[i+k]=paperReflectanceByte(d[i+k],f,light,reflected);}}
 ctx.putImageData(im,0,0);
}
function blankPaper(canvas,g,p){const d=M.outputSize(g,720);canvas.width=d.width;canvas.height=d.height;const ctx=canvas.getContext('2d');ctx.fillStyle='#e9e4d9';ctx.fillRect(0,0,d.width,d.height);paperSurface(canvas,g,undefined,1.15,finishKey(p));}

function validRoute(r){
 if(r==='import')return true;
 if(r==='film')return !!source;
 if(r==='comparison')return comparisonItems().length>0;
 if(r==='finished')return !!negativeJob&&positiveStock()&&!slideStock();
 if(!negativeJob)return false;
 if(r==='choice'||r==='scanner')return !positiveStock()||slideStock();
 return ['enlarger','proof','mask','print'].includes(r)&&!positiveStock();
}
function routeList(){return routeOrder.filter(r=>r==='comparison'||r==='import'||r==='film'||(positiveStock()&&!slideStock()?r==='finished':slideStock()?['choice','scanner'].includes(r):r!=='finished'));}
function isPaperRoute(r){return ['enlarger','proof','mask','print'].includes(r);}
function navTarget(direction){
 if(route==='comparison')return direction==='back'?comparisonItem()?.kind||null:null;
 if(direction==='back'){
  return {import:null,film:'import',choice:'film',scanner:'choice',enlarger:'choice',proof:'enlarger',mask:'enlarger',print:'mask',finished:'film'}[route];
 }
 return {import:'film',film:negativeJob?(positiveStock()&&!slideStock()?'finished':'choice'):null,choice:null,scanner:scanDone?'comparison':null,enlarger:'mask',proof:'mask',mask:'print',print:developed?'comparison':null,finished:instantPreview?'comparison':null}[route];
}
function setStatus(message,working=false){$('status').textContent=message;$('statusbar').classList.toggle('running',working||busy);}
function go(r,{history=true,scroll=true}={}){if(r==='proof')r='enlarger';
 if(busy||!validRoute(r))return false;
 if(route==='mask'&&stroke){masks.push(stroke);stroke=null;}
 const changed=route!==r;if(r==='comparison'&&comparisonItems().some(x=>x.kind===route))compareChoice=route;route=r;if(changed)setPanelMode(r==='mask'||r==='comparison'?'image':'split');$('stage').value=isPaperRoute(r)?'paper':'scan';
 if(history&&changed){historyInternal=true;window.history.pushState({filmRoute:r},'', '#'+r);historyInternal=false;}
 renderPage();if(changed)$('controls').scrollTop=0;
 if(scroll&&changed)window.scrollTo({top:0,behavior:'instant'});
 return true;
}
window.addEventListener('popstate',ev=>{if(historyInternal)return;const target=ev.state?.filmRoute||'import';if(!go(target,{history:false})){window.history.replaceState({filmRoute:route},'','#'+route)}});
function routeStatus(){
 if(route==='import')return source?'照片已导入 · 继续装卷与冲洗':'请导入照片或选择内置测试靶';
 if(route==='film'&&source?.negativeRGB)return negativeJob?'已标定真实负片 · 可进入暗房':'实拍底片 · 先标定片基与取景区域';
 if(route==='film')return negativeJob?(slideStock()?'E-6 正片冲洗完成 · 可扫描':positiveStock()?'照片显影完成':'底片已冲洗 · 胶片参数已锁定'):filmExposed?'已拍摄 · 胶片潜影不可见，请冲洗':'装卷待拍 · 设定曝光后按快门';
 if(route==='choice')return slideStock()?'E-6 正片已备好 · 选择扫描':'底片已冲洗 · 选择扫描或光学暗房';
 if(route==='scanner')return scanDone?'扫描完成 · '+M.SCANNERS[scanDone.key].name:'放入已冲洗底片，选择扫描仪';
 if(route==='enlarger')return '放大机 · 构图、对焦和局部打样';
 if(route==='proof')return $('proofs').children.length?'试印完成，点选采用参数':'设置试条参数，开始打样';
 if(route==='mask')return masks.length?masks.length+' 道局部操作已保存 · 继续绘制或进入印相':'投影定位 · 绘制遮挡或加光';
 if(route==='comparison')return '原片和成品 · 可选择已完成的输出并导出 PNG';
 if(route==='print')return developed?'相纸显影完成 · 可导出 PNG':latent?'曝光结束，潜影尚不可见 · 请显影':'设置已就绪 · 曝光相纸';
 return '照片显影完成 · 可导出 PNG';
}
function setPreview(){
 const ready=!!negativeJob, direct=positiveStock(), slide=slideStock();
 $('imagebox').classList.toggle('hide',route==='proof');$('panes').classList.toggle('hide',!source);$('previewEmpty').classList.toggle('hide',!!source);
 const left=route==='import'||route==='film'&&!ready||route==='finished'||route==='comparison'||direct&&!slide;
 const l=left?(route==='film'&&!ready?filmFramePreview():inputPreview):negativePreview;
 let right=null,showLeft=true,showRight=true, rightLabel='待冲洗底片';
 if(route==='import'){showRight=false;showLeft=!!source;}
 else if(route==='film'){if(ready){right=direct&&!slide?instantPreview:negativePreview;rightLabel=slide?'灯箱正片':direct?'即显照片':'已冲洗底片';if(!direct||slide)showLeft=false;}else if(filmExposed){showLeft=false;showRight=true;rightLabel='已曝光胶片 · 潜影不可见';}else showRight=false;}
 else if(route==='choice'||route==='enlarger'){showRight=false;}
 else if(route==='scanner'){right=scanPreview;rightLabel='扫描正片';}
 else if(route==='mask'){showLeft=false;right=paperProjectionPreview();rightLabel='相纸上的底片投影 · 拖动绘制';}
 else if(route==='print'){right=developed?printPreview:null;rightLabel=(developed?'已显影相纸':latent?'曝光后相纸 · 潜影未显现':'未曝光相纸')+' · '+finishName((developed||latent)?.opts.paper||paperSettings());showLeft=false;}
 else if(route==='finished'){right=instantPreview;showLeft=false;rightLabel='即显正片';}
 else if(route==='comparison'){const item=comparisonItem();right=item?.preview||null;rightLabel=item?.name||'成品';showLeft=true;}
 $('leftPane').classList.toggle('hide',!showLeft);$('rightPane').classList.toggle('hide',!showRight);
 $('leftlabel').textContent=route==='comparison'?(source?.negativeRGB?'实际负片原图':'原始数码预览'):left?(source?.negativeRGB?'实际负片原图':'原始光影'):slide?'灯箱正片':'已冲洗底片';$('rightlabel').textContent=rightLabel;
 $('previewTitle').textContent=route==='comparison'?(source?.negativeRGB?'实际负片 / 胶片成品':'数码原片 / 胶片成品'):route==='mask'?'遮罩投影台':route==='print'?'相纸台':route==='scanner'?'底片与扫描正片':route==='finished'?'完成的照片':route==='film'&&filmExposed&&!ready?'暗罐 · 潜影':route==='film'&&ready?'冲洗结果':route==='choice'||route==='enlarger'?'接触底片':'原始光影';
 $('previewHint').textContent=route==='comparison'?'同一原片 · 保留各自构图':route==='mask'?'蓝色遮挡 · 橙色加光':route==='print'&&latent?'已锁定此次曝光参数':'本机预览';
 if(l)copyPreview(l,$('left'));
 
 const surfaceJob=route==='print'?developed:route==='comparison'&&comparisonItem()?.kind==='print'?comparisonItem().job:null;
 $('right').dataset.surface=route==='print'||surfaceJob?'paper':'image';
 if(right){copyPreview(right,$('right'));if(surfaceJob){const g=geomFor(surfaceJob.src,surfaceJob.opts,surfaceJob.opts.paper);paperSurface($('right'),g,undefined,1.15,finishKey(surfaceJob.opts.paper));}}
 else if(showRight){blankRight(route==='print'?'#e8e3d7':'#171c16');if(route==='print'&&negativeJob){const p=latent?.opts.paper||paperSettings(),g=geomFor(source,negativeJob.opts,p);blankPaper($('right'),g,p);}}

 $('leftPane').style.setProperty('--image-ratio', $('left').width/$('left').height);$('rightPane').style.setProperty('--image-ratio', $('right').width/$('right').height);
 drawMask();
}
function renderNav(){
 const rail=$('navrail');rail.replaceChildren();for(const r of routeList()){
  const info=routes[r],btn=document.createElement('button'),num=document.createElement('span');num.textContent=info.n;btn.append(num,document.createTextNode(info.nav));btn.dataset.route=r;btn.disabled=busy||!validRoute(r);if(route===r)btn.setAttribute('aria-current','step');if((r==='import'&&source)||(r==='film'&&negativeJob)||(r==='scanner'&&scanDone)||(r==='enlarger'&&$('proofs').children.length)||(r==='mask'&&masks.length)||(r==='print'&&developed)||(r==='finished'&&instantPreview))btn.classList.add('done');btn.onclick=()=>go(r);rail.append(btn);}
 const back=navTarget('back'),next=navTarget('next');$('navBack').disabled=busy||!back||!validRoute(back);$('navNext').disabled=busy||!next||!validRoute(next);
 $('navBack').querySelector('b').textContent=back?'返回 · '+routes[back].nav:'返回上一步';
 $('navNext').querySelector('b').textContent=next?'继续 · '+routes[next].nav:route==='film'?(filmExposed?'先冲洗底片':'先拍摄胶片'):route==='choice'?'选择工作台':route==='scanner'||route==='print'||route==='finished'?'工作台已就绪':'下一步';
}
let lastFinishSample='';
function renderFinishSample(p){const key=finishKey(p),canvas=$('paperFinishSample');if(lastFinishSample===key)return;lastFinishSample=key;const ctx=canvas.getContext('2d');ctx.fillStyle='#e8e3d7';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#625e5a';ctx.fillRect(canvas.width*.42,0,canvas.width*.58,canvas.height);paperSurface(canvas,{paperWidth:36,paperHeight:12},undefined,1.1,key);canvas.title=PAPER_FINISHES[key].info;canvas.setAttribute('aria-label',PAPER_FINISHES[key].name+' · '+PAPER_FINISHES[key].info);}
function renderSummary(){
 const filmKey=negativeJob?.opts.filmKey||films.value,engineSel=$('paperEngine'),supported=!source?.negativeRGB&&FilmLabSpectral.supportsPrint(filmKey,{paperKey:$('paperStock').value,method:$('method').value,mono:monoStock()});$('paperEngineRow').classList.toggle('hide',!supported);engineSel.disabled=busy||!supported;$('computeMode').disabled=busy||!supported||engineSel.value!=='spectral';const f=P.films[films.value],p=paperSettings();renderFinishSample(p);

 const pp=M.PAPER_PROFILES?.[p.paperKey];$('paperName').textContent=pp?.process||'';$('paperProcess').textContent=monoStock()?'06 · SILVER PRINT':'06 · PROCESS RA-4';
 $('gradeRow').classList.toggle('hide',!monoStock());$('methodRow').classList.toggle('hide',monoStock());$('ring').classList.toggle('hide',monoStock());
 $('headReferenceRow').classList.toggle('hide',monoStock()||p.method!=='cmy');$('colorProofSettings').classList.toggle('hide',monoStock());$('ringLayout').disabled=busy||p.method==='rgb'||monoStock();$('ring').textContent='色彩试印 · '+colorProofEntries(p).length+'格';$('cmy').classList.toggle('hide',!monoStock()&&p.method!=='cmy');$('rgb').classList.toggle('hide',monoStock()||p.method!=='rgb');$('filters').classList.toggle('hide',monoStock());
 if(route==='enlarger')renderGeometry();
 const time=p.method==='rgb'?p.r+p.g+p.b:p.time;$('proofBase').textContent=time.toFixed(1)+' s';
 $('stripStepLabel').textContent=$('stripMode').value==='ev'?'步进 (EV)':'步进 (s)';$('stripCountVal').textContent=$('stripCount').value+' 格';
 const plan=stripTimes();$('stripPlan').textContent=plan.valid?plan.times.map(t=>t.toFixed(1)).join(' · ')+' 秒':plan.error;
 $('strip').disabled=busy||!negativeJob||!plan.valid;
 $('scanStatus').textContent=scanDone?'已扫描：'+M.SCANNERS[scanDone.key].name+' · '+(scanDone.opts.slideScan?'E-6 正片 / '+(scanDone.opts.scanTone==='auto'?'自动黑白场':scanDone.opts.scanTone==='flat'?'平直色阶':'固定色阶'):scanDone.opts.scanTone==='flat'?'平直色阶':scanDone.opts.scanTone==='auto'?'自动黑白场':'固定色阶')+(scanDone.key==='frontier'&&!scanDone.opts.slideScan&&!monoStock()?(scanDone.opts.scanColor==='raw'?' · 原始光谱':' · 串色校正'):'')+(scanDone.opts.icc?' · '+scanDone.opts.icc.name:'')+' · '+(M.FILM_FORMATS?.[scanDone.format]?.name||scanDone.format):slideStock()?'E-6 正片已备好 · 无须负片反转':'底片已备好';
 const showPaper=latent?.opts.paper||developed?.opts.paper||p;
 const total=showPaper.method==='rgb'?showPaper.r+showPaper.g+showPaper.b:showPaper.time;
 const details=[['曝光时长',total.toFixed(2)+' s'],[monoStock()?'反差滤片':showPaper.method==='rgb'?'三次曝光':'C / M / Y',monoStock()?showPaper.grade:showPaper.method==='rgb'?[showPaper.r,showPaper.g,showPaper.b].map(v=>v.toFixed(1)).join(' / ')+' s':[showPaper.c,showPaper.m,showPaper.y].join(' / ')+' '+M.headProfile(showPaper).unit],['灯头',M.headProfile(showPaper).name],['印相模型',showPaper.engine==='spectral'?'光谱印相':'三通道印相'],['预闪光',(showPaper.preflash||0).toFixed(1)+' s'],['光圈','f/'+showPaper.aperture],['相纸',M.PAPER_PROFILES?.[showPaper.paperKey]?.name||''],['纸面',finishName(showPaper)],['相纸规格',showPaper.paperSize||'8x10'],['放大倍率',(showPaper.magnification||8).toFixed(1)+'×'],['镜头',String(showPaper.lens||M.defaultLens(negativeJob?.opts.format||'35'))+' mm'],['对焦',Number(showPaper.focus||0).toFixed(2)],['遮罩',((latent||developed)?.opts.masks||masks).length+' 道局部操作']];
 $('printSummary').replaceChildren(...details.map(([a,b])=>{const e=document.createElement('div'),l=document.createElement('span'),v=document.createElement('b');e.className='control-kv';l.textContent=a;v.textContent=b;e.append(l,v);return e;}));
 $('latent').textContent=developed?'已显影 · 可导出或再曝光':latent?'曝光结束，潜影尚不可见。此次曝光参数已锁定。':'相纸尚未曝光 · 请曝光相纸';
 if((latent||developed)&&route==='print')$('latent').textContent+=' 返回前序调整不改变此次曝光。';
}
// A deliberately time-compressed bench timer. The recipe, not elapsed UI time,
// determines the resulting image; cancellation rolls back this operation only.
function lampPhases(p){const pre=p.preflash>0?[{label:'相纸预闪光',seconds:p.preflash,tone:'lamp'}]:[];return pre.concat(p.method==='rgb'&&!p.mono?[{label:'红光 · R',seconds:p.r,tone:'red'},{label:'绿光 · G',seconds:p.g,tone:'green'},{label:'蓝光 · B',seconds:p.b,tone:'blue'}]:[{label:p.mono?'反差滤片 '+p.grade:'C/M/Y '+p.c+' / '+p.m+' / '+p.y+' '+M.headProfile(p).unit,seconds:p.time,tone:'lamp'}]);}
function filmBaths(f){return (f.direct?['相纸显影']:f.slide?['第一显影','反转 / 彩色显影','漂白 / 定影','水洗 / 晾干']:f.mono?['显影','停显','定影','水洗 / 晾干']:['彩色显影','漂白 / 定影','水洗 / 晾干']).map(label=>({label,tone:'bath'}));}
function paperBaths(p){return (p.mono?['显影','停显','定影','水洗']:['RA-4 彩色显影','漂定','水洗']).map(label=>({label,tone:'bath'}));}
function operationTimer(title,steps){
 const dlg=$('benchTimer'),progress=$('timerProgress'),label=$('timerLabel'),clock=$('timerClock'),light=$('timerLight');
 const measured=steps.every(s=>Number.isFinite(s.seconds)),total=measured?steps.reduce((sum,s)=>sum+s.seconds,0):steps.length;
 // Full process normally takes <= 2 seconds, independent of real lab exposure/bath duration.
 const duration=measured?Math.min(2000,Math.max(650,total*90)):900;
 $('timerTitle').textContent=title;$('timerNote').textContent=measured?'计时已加速，按设定秒数曝光。':'工序示意 · 时间已压缩';
 const weights=steps.map(s=>measured?Math.max(.001,s.seconds):1),weightSum=weights.reduce((a,b)=>a+b,0),durations=weights.map(w=>Math.max(140,duration*w/weightSum));
 let raf,done=false,i=0,completed=0,start=performance.now();dlg.showModal();
 return new Promise(resolve=>{
  function finish(ok){if(done)return;done=true;cancelAnimationFrame(raf);dlg.oncancel=null;$('timerSkip').onclick=null;$('timerCancel').onclick=null;dlg.close();resolve(ok);}
  $('timerSkip').onclick=()=>finish(true);$('timerCancel').onclick=()=>finish(false);dlg.oncancel=e=>{e.preventDefault();finish(false);};
  function tick(now){
   const local=Math.max(0,Math.min(1,(now-start)/durations[i])),fraction=(completed+weights[i]*local)/weightSum;
   label.textContent=steps[i].label;clock.textContent=measured?(total*(1-fraction)).toFixed(1)+' s':(i+1)+' / '+steps.length;light.dataset.tone=steps[i].tone||'lamp';progress.value=fraction;dlg.dataset.phase=i;
   // Show each ordered phase even if rendering schedules a late frame.
   if(local>=1){if(i===steps.length-1){finish(true);return;}completed+=weights[i++];start=now;}
   raf=requestAnimationFrame(tick);
  }tick(start);
 });
}
function stripTimes(){
 const start=Number($('stripStart').value),step=Number($('stripStep').value),n=Number($('stripCount').value),ev=$('stripMode').value==='ev';
 if(!Number.isFinite(start)||!Number.isFinite(step)||start<.1||start>180||step<=0||!Number.isInteger(n)||n<3||n>9)return {valid:false,error:'请设置有效的起始时长、正步进和样张数。'};
 const times=Array.from({length:n},(_,i)=>ev?start*2**(step*i):start+step*i);
 if(times.at(-1)>180||times.some(t=>!Number.isFinite(t)))return {valid:false,error:'试条总曝光范围请保持在 0.1–180 秒。'};
 return {valid:true,times,ev};
}
function updateControls(){
 const ready=!!negativeJob, direct=positiveStock(), mono=monoStock(),real=!!source?.negativeRGB,science=!real&&FilmLabSpectralFilm.supportsFilm(films.value);
 for(const id of controls)$(id).disabled=busy;$('scanGammaReset').disabled=busy;
 $('filmScienceControls').classList.toggle('hide',!science);$('couplersRow').classList.toggle('hide',!science);for(const id of ['sceneExposureRow','sceneGrainRow','sceneHalationRow'])$(id).classList.toggle('hide',real);$('negativeCalPanel').classList.toggle('hide',!real||ready);$('negativeExportFormat').classList.toggle('hide',!ready||direct);$('negativeExportFormat').disabled=busy;for(const id of ['negativeBasePick','negativeImagePick','negativeAuto'])$(id).disabled=busy||ready;for(const opt of films.options)opt.disabled=real&&!!P.films[opt.value].direct; $('scanner').disabled=busy||real;$('negativeEncodingRow').classList.toggle('hide',$('sourceKind').value!=='negative');$('sourceKind').disabled=busy;$('negativeEncoding').disabled=busy;$('developerTimeVal').textContent=Number($('developerTime').value).toFixed(2)+'×';$('filmFormatRow').classList.toggle('hide',direct&&!slideStock());$('format').disabled=true;['film','filmFormat','ev','grain','halation','couplers','filmEngine','pushPull','developerTime','dirDiffusion'].forEach(id=>$(id).disabled=ready||!!filmExposed||busy);['scanEV','contrast','scanTone'].forEach(id=>$(id).disabled=busy);const separate=scanSel.value==='frontier'&&!mono&&!direct;$('frontierColorRow').classList.toggle('hide',!separate);$('scanColor').disabled=busy||!separate;$('scanSaturation').disabled=busy||mono;$('scanSaturationRow').classList.toggle('hide',mono);
 $('stage').disabled=!ready||direct;$('developFilm').disabled=!source||ready||busy;$('developFilm').textContent=real?(ready?'已标定底片':'确认片基 · 进入暗房'):ready?'冲洗完成':!filmExposed?'按下快门 · 曝光胶片':slideStock()?'E-6 冲洗':direct?'取出相纸 · 显影':mono?'入罐 · 黑白冲洗':'入罐 · C-41 冲洗';
 $('filmPhase').textContent=real?(ready?'已标定 · 实体负片':'实体已冲洗底片 · 标定'):ready?'③ 已冲洗':filmExposed?'② 已曝光 · 潜影锁定':'① 装卷 · 待曝光';
 $('newProject').disabled=busy||!source;$('newFilm').classList.toggle('hide',!ready&&!filmExposed);$('newFilm').disabled=(!ready&&!filmExposed)||busy;$('negativeSave').classList.toggle('hide',!ready||direct);$('negativeSave').disabled=busy;
 $('demo').disabled=busy;$('load').disabled=busy;
 $('scanNow').disabled=!ready||busy;$('scanNow').textContent=real?(scanDone?'重新反相':'反相真实底片'):scanDone?'重新扫描':'扫描底片';$('chooseScan').disabled=!ready||busy;$('choosePaper').disabled=!ready||busy||direct;$('choosePaper').classList.toggle('hide',direct);$('chooseScan').classList.toggle('done',!!scanDone);$('choosePaper').classList.toggle('done',!!developed);
 $('undoMask').disabled=busy||!masks.length;$('clearMasks').disabled=busy||!masks.length;$('ring').disabled=busy||!ready||mono;$('expose').disabled=busy||!ready;$('develop').disabled=busy||!latent;$('expose').textContent=latent||developed?'重新曝光相纸':'曝光相纸';
 const exporting=route==='scanner'&&scanDone||route==='print'&&developed||route==='finished'&&instantPreview||route==='comparison'&&comparisonItem();$('exportArea').classList.toggle('hide',!['scanner','print','finished'].includes(route));$('export').disabled=busy||!exporting;
 $('fileinfo').textContent=sourceInfo||'尚未导入照片';$('sourceSummary').classList.toggle('hide',!source);$('sourceDetails').textContent=sourceInfo;
 $('sessionChip').textContent=ready?P.films[films.value].name+' · 已冲洗':filmExposed?P.films[films.value].name+' · 已曝光':source?'待装卷':'未装卷';
 $('statusMeta').textContent=busy?'正在本机计算…':'无需上传 · 本地处理';
 $('statusbar').classList.toggle('running',busy);
 renderSummary();renderLedgerMeter();renderNav();syncDevice();updateProofArchive();updateDarkroomLamp();updateComparison();updateICCUI();
}
function renderPage(){
 document.body.dataset.route=route;document.body.className=route+'-route';
 const info=routes[route];$('pageTitle').textContent=route==='choice'&&slideStock()?'选择正片去向':info.title;$('pageEyebrow').textContent=info.n+' / '+info.label;$('pageDescription').textContent=route==='choice'&&slideStock()?'E-6 反转片已经冲洗，可直接扫描正片。':info.desc;
 $('workviewSwitch').classList.toggle('hide',route!=='enlarger');$('deviceTitle').textContent=info.device;$('deviceCaption').textContent=info.hint;
 document.querySelectorAll('[data-control-page]').forEach(el=>el.classList.toggle('hide',el.dataset.controlPage!==route));$('proofbox').classList.toggle('hide',route!=='enlarger');$('projectionBox').classList.toggle('hide',route!=='enlarger');$('choiceGrid').classList.toggle('hide',route!=='choice');
 present();setPreview();setStatus(routeStatus());updateControls();
}
function requestRender(){present();updateControls();if(route==='mask')drawMask();}
function syncDevice(){
 if(route==='comparison'){device?.dispose?.();device=null;deviceKind=null;return;}const D=globalThis.FilmDevices;if(!D?.mount)return;
 const values={route,busy,formatLocked:!!negativeJob||!!filmExposed,filmExposed:!!filmExposed,ready:!!negativeJob,latent:route==='print'&&!!latent,developed:route==='print'&&!!developed||route==='finished'&&!!instantPreview,scanDone:route==='scanner'&&!!scanDone,mono:monoStock(),slide:slideStock(),direct:positiveStock(),source:!!source,canNext:!$('navNext').disabled,canBack:!$('navBack').disabled,canExport:!$('export').disabled,masks:masks.length};
 for(const id of controls){const el=$(id);values[id]=el.type==='range'||el.type==='number'?+el.value:el.value;}if(route==='print')values.paperFinish=finishKey((latent||developed)?.opts.paper||paperSettings());if(negativeJob){const g=geomFor(source,negativeJob.opts,paperSettings());Object.assign(values,{lensToPaper:g.lensToPaper,negativeToLens:g.negativeToLens,lens:g.lensKey,paperWidth:g.paperWidth,paperHeight:g.paperHeight,filmWidth:g.filmWidth,filmHeight:g.filmHeight,projectedWidth:g.imageWidth,projectedHeight:g.imageHeight});}
 const options={kind:route,scanner:scanSel.value,film:films.value,values,onAction:deviceAction,onAdjust:deviceAdjust,onAdjustEnd:id=>{if(id==='focus'&&route==='enlarger')showFocusView();}};
 try{if(device&&deviceKind===route&&device.update){device.update(options);}else{device?.dispose?.();device=D.mount($('deviceHost'),options);deviceKind=route;}}catch(e){console.error('器材交互初始化失败',e);}
}
function deviceAction(id){
 if(busy)return;
 if(id==='next')id='navNext';if(id==='back')id='navBack';
 const byRoute={import:['load','demo','navNext'],film:['developFilm','newFilm','negativeSave','navBack','navNext'],choice:['chooseScan','choosePaper','navBack'],scanner:['scanNow','export','navBack'],enlarger:['strip','ring','navBack','navNext'],proof:['strip','ring','navBack','navNext'],mask:['undoMask','clearMasks','navBack','navNext'],print:['expose','develop','export','navBack'],finished:['export','navBack']};
 if(!(byRoute[route]||[]).includes(id))return;
 const el=$(id);if(el&&!el.disabled)el.click();
}
let deviceAdjustment=false;
function deviceAdjust(id,value){
 const byRoute={film:['film','ev','grain'],scanner:['scanner','format','scanEV','contrast'],enlarger:['method','grade','c','m','y','time','r','g','b','aperture','lens','enlargerHeight','focus','paperSize','paperStock','paperOrientation','stripMode','stripStart','stripStep','stripCount'],proof:['stripMode','stripStart','stripStep','stripCount'],mask:['maskTool','seconds','radius','feather']};
 if(busy||!(byRoute[route]||[]).includes(id))return;const el=$(id);if(!el||el.disabled)return;
 if(value&&typeof value==='object'&&'delta' in value){if(el.tagName==='SELECT'){const available=Array.from(el.options).filter(o=>!o.disabled);let i=Math.max(0,Math.min(available.length-1,available.findIndex(o=>o.value===el.value)+Math.round(value.delta)));value=available[i]?.value??el.value;}else value=+el.value+(+el.step||1)*value.delta;}
 if(el.type==='range'||el.type==='number'){const num=Number(value);if(!Number.isFinite(num))return;value=Math.max(Number(el.min)||0,Math.min(Number(el.max)||1e6,num));if(el.type==='range'){const step=+el.step||1;value=Math.round(value/step)*step;}value=Number(Number(value).toFixed(5));}
 if(el.tagName==='SELECT'&&Array.from(el.options).find(o=>o.value===String(value))?.disabled)return;el.value=value;deviceAdjustment=true;try{el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}finally{deviceAdjustment=false;}if(route==='mask'&&id==='maskTool'&&value!=='none')$('maskCanvas').scrollIntoView({block:'center',behavior:'smooth'});
}
$('navBack').onclick=()=>{const r=navTarget('back');if(r)go(r);};$('navNext').onclick=()=>{const r=navTarget('next');if(r)go(r);};
$('chooseScan').onclick=()=>go('scanner');$('choosePaper').onclick=()=>go('enlarger');
function clearRoll(){
 updateHeadControls(true);projectionOffset={x:0,y:0};stripCenter={x:.5,y:.5};projectionCache=null;focusPatch=null;projectionMode='strip';loupePoint={x:.5,y:.5};loupePinned=false;filmExposed=null;negativeJob=null;negativePreview=null;scanDone=null;scanPreview=null;printPreview=null;instantPreview=null;masks=[];stroke=null;latent=null;developed=null;proofId++;proofSelection=null;proofArchive=[];activeProof=null;proofSerial=0;updateProofArchive();$('proofs').replaceChildren();$('stepped').classList.add('hide');$('proofnote').textContent='设置起始秒数、步进和样张数，再生成试条或色环。';$('maskTool').value='none';$('stage').value='scan';
}
function newProject(){
 if(busy)return;if(source&&!confirm('开始新项目？当前底片、扫描、打样及遮罩将被清除。'))return;
 ++loadId;clearRoll();negativeOriginal=null;negativeCal=null;negativeBaseRect=null;negativeImageRect=null;paperLedger=PaperLedger.empty();compareChoice='print';source=null;sourceName='';sourceInfo='';inputPreview=null;$('file').value='';films.value='Portra400';$('filmFormat').value='35';$('ev').value=0;$('grain').value=.008;$('halation').checked=true;$('filmEngine').value='spectral';$('pushPull').value=0;$('developerTime').value=1;$('dirDiffusion').checked=true;$('couplers').checked=true;$('preflash').value=0;go('import');
}
$('newProject').onclick=newProject;
$('newFilm').onclick=()=>{if(busy||!source||!confirm('重新装卷将清除当前底片、扫描、打样和遮罩，但保留原照片。继续吗？'))return;clearRoll();if(negativeOriginal){source=negativeOriginal;negativeCal=null;negativeBaseRect=null;negativeImageRect=null;drawSource(inputPreview,source,1100);recalibrateNegative();}go('film');};
$('reset').onclick=newProject;
function selectSource(img,name,info){
 clearRoll();source=img;negativeOriginal=img.negativeRGB?img:null;negativeCal=null;negativeBaseRect=null;negativeImageRect=null;if(img.negativeRGB&&P.films[films.value].direct)films.value='Portra400';sourceName=name;sourceInfo=info;const c=document.createElement('canvas');drawSource(c,img,1100);inputPreview=c;busy=false;go('film');if(img.negativeRGB)recalibrateNegative();setStatus(routeStatus());
}
function canReplace(){
 if(route!=='import'||busy)return false;
 if((negativeJob||filmExposed)&&!confirm('替换照片会清除当前底片和后续处理。确认更换？'))return false;
 return true;
}
function demo(){if(!canReplace())return;$('sourceKind').value='scene';++loadId;selectSource(makeDemo(),'test-chart','内置测试靶 · 1100 × 680');}
$('demo').onclick=demo;$('load').onclick=()=>{if(route==='import'&&!busy){$('file').value='';$('file').click();}};
async function decodeRaw(file){const blob=new Blob([RAW_WORKER],{type:'text/javascript'}),url=URL.createObjectURL(blob),worker=new Worker(url,{type:'module'});return new Promise(async(resolve,reject)=>{try{const buf=await file.arrayBuffer(),bytes=Uint8Array.from(atob(RAW_WASM),c=>c.charCodeAt(0));worker.onmessage=({data})=>{worker.terminate();URL.revokeObjectURL(url);data.error?reject(Error(data.error)):resolve(data)};worker.onerror=e=>{worker.terminate();URL.revokeObjectURL(url);reject(Error(e.message||'RAW worker failed'))};worker.postMessage({buffer:buf,wasm:bytes.buffer,half:false,cameras:Object.fromEntries(Object.entries(FILM_SPECTRAL.cameras).map(([k,v])=>[k,{gains:v.gains}]))},[buf,bytes.buffer]);}catch(e){worker.terminate();URL.revokeObjectURL(url);reject(e)}});}
function recalcView(){const c=$('negativeCalCanvas'),img=negativeOriginal;if(!img||!inputPreview)return;const w=400,h=Math.max(1,Math.round(w*img.height/img.width));c.width=w;c.height=h;const ctx=c.getContext('2d');ctx.drawImage(inputPreview,0,0,w,h);for(const [r,color] of [[negativeImageRect,'#b1e0aa'],[negativeBaseRect,'#f5c17e'],[negativePointer?.rect,'#e7e6dc']])if(r){ctx.strokeStyle=color;ctx.lineWidth=2;ctx.strokeRect(r.x*w,r.y*h,r.w*w,r.h*h);}for(const [id,k] of [['negativeBasePick','base'],['negativeImagePick','image']])$(id).setAttribute('aria-pressed',String(negativePick===k));}
function recalibrateNegative(){if(!negativeOriginal)return;try{negativeCal=FilmLabNegative.calibrate(negativeOriginal,{baseRect:negativeBaseRect||undefined,imageRect:negativeImageRect||undefined});$('negativeCalNote').textContent=(negativeBaseRect?'手动片基':'自动片基 · 建议手动取样')+' · '+negativeCal.base.map(v=>v.toFixed(3)).join(' / ');recalcView();}catch(e){negativeCal=null;$('negativeCalNote').textContent=e.message;}}
$('negativeBasePick').onclick=()=>{negativePick='base';recalcView();};$('negativeImagePick').onclick=()=>{negativePick='image';recalcView();};$('negativeAuto').onclick=()=>{negativeBaseRect=null;recalibrateNegative();};
const negativeCanvas=$('negativeCalCanvas');function negPoint(e){const b=negativeCanvas.getBoundingClientRect();return {x:M.clamp((e.clientX-b.left)/b.width),y:M.clamp((e.clientY-b.top)/b.height)};}
negativeCanvas.addEventListener('pointerdown',e=>{if(busy||negativeJob||!negativeOriginal)return;e.preventDefault();const p=negPoint(e);negativePointer={start:p,rect:null};negativeCanvas.setPointerCapture(e.pointerId);});negativeCanvas.addEventListener('pointermove',e=>{if(!negativePointer)return;const p=negPoint(e),q=negativePointer.start;negativePointer.rect={x:Math.min(p.x,q.x),y:Math.min(p.y,q.y),w:Math.abs(p.x-q.x),h:Math.abs(p.y-q.y)};recalcView();});negativeCanvas.addEventListener('pointerup',()=>{const r=negativePointer?.rect;negativePointer=null;if(!r||r.w<.005||r.h<.005){recalcView();return;}if(negativePick==='base')negativeBaseRect=r;else negativeImageRect=r;recalibrateNegative();});negativeCanvas.addEventListener('pointercancel',()=>{negativePointer=null;recalcView();});$('sourceKind').onchange=()=>updateControls();
async function importFile(f){
 if(!f||!canReplace())return;const id=++loadId,name=f.name.replace(/\.[^.]+$/,'');busy=true;setStatus('正在本机读取照片…',true);updateControls();const real=$('sourceKind').value==='negative';
 try{
  if(real&&/\.tiff?$/i.test(f.name)){const img=FilmLabNegative.decodeTIFF(await f.arrayBuffer(),{linear:$('negativeEncoding').value==='linear'});if(id!==loadId)return;selectSource(img,name,'实体负片 · TIFF '+img.width+' × '+img.height);return;}
  if(/\.(raw|dng|cr2|cr3|nef|nrw|arw|sr2|raf|rw2|orf|pef|3fr|fff|iiq|rwl|srw|x3f|erf)$/i.test(f.name)){
   setStatus('RAW 正在本机解码，等待去马赛克与线性信号…',true);
   const img=await decodeRaw(f);if(id!==loadId)return;
   if(img.native){const cp=FILM_SPECTRAL.cameras[img.cameraKey];img.cameraFit=cp.films;img.previewMatrix=cp.preview;}
   const m=img.meta;selectSource(real?FilmLabNegative.fromRAW(img,M):img,name,(real?'实体负片 · ':'')+m.camera+' · RAW '+img.width+' × '+img.height+' · '+(img.native?'相机原生光谱映射':'16-bit XYZ'));$('refnote').title=JSON.stringify(m);
  }else{
   const url=URL.createObjectURL(f);let img;try{img=await new Promise((resolve,reject)=>{const x=new Image();x.onload=()=>resolve(x);x.onerror=()=>reject(Error('无法解码该格式'));x.src=url});}finally{URL.revokeObjectURL(url);}
   if(id!==loadId)return;if(real){const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);selectSource(FilmLabNegative.fromImageData(ctx.getImageData(0,0,c.width,c.height),{linear:$('negativeEncoding').value==='linear'}),name,'实体负片 · '+c.width+' × '+c.height+' · 图像兼容');}else selectSource(img,name,f.name+' · '+img.naturalWidth+' × '+img.naturalHeight+' · RGB 兼容');
  }
 }catch(e){if(id===loadId)setStatus('照片解码失败（未使用 JPEG 缩略图）：'+e.message);}
 finally{if(id===loadId){busy=false;updateControls();}}
}
$('file').onchange=()=>importFile($('file').files[0]);
$('load').ondragover=e=>{if(route==='import'&&!busy){e.preventDefault();$('load').classList.add('dragging');}};$('load').ondragleave=()=>{$('load').classList.remove('dragging')};$('load').ondrop=e=>{e.preventDefault();$('load').classList.remove('dragging');if(e.dataTransfer.files.length)importFile(e.dataTransfer.files[0]);};
$('developFilm').onclick=async()=>{
 if(route!=='film'||!source||busy||negativeJob)return;
 if(source.negativeRGB){if(!negativeCal){setStatus('请先选择有效片基');return;}busy=true;updateControls();try{const original=negativeOriginal||source,src=negativeImageRect?FilmLabNegative.crop(original,negativeImageRect):original;source=src;const opts={...settings(),couplers:false,filmEngine:'legacy',ev:0,grain:0,halation:false,realNegative:true,negativeCal};const c=document.createElement('canvas');await renderTo(c,src,1100,'ideal',{...opts,negative:true},++revision,true);negativeJob={src,opts};negativePreview=c;$('format').value=opts.format;$('lens').value=M.defaultLens(opts.format);$('enlargerHeight').value=Math.max(.5,Math.min(30,Math.floor(geomFor(src,opts,paperSettings()).fitMagnification*10)/10));busy=false;go('choice');}catch(e){setStatus('负片标定失败：'+e.message);}finally{busy=false;updateControls();}return;}
 if(!filmExposed){filmExposed={src:source,opts:settings()};setPreview();setStatus(routeStatus());updateControls();return;}
 busy=true;const {src,opts}=filmExposed,f=P.films[opts.filmKey],c=document.createElement('canvas');setStatus(f.slide?'E-6 正片冲洗中…':f.direct?'即显相纸显影中…':'底片冲洗中…',true);updateControls();++revision;
 try{if(!await operationTimer(f.direct?'即显相纸':f.slide?'E-6 反转冲洗':f.mono?'黑白负片冲洗':'C-41 彩色负片冲洗',filmBaths(f))){setStatus('已停下模拟冲洗 · 胶片仍保持潜影');return;}await renderTo(c,src,1100,'ideal',f.direct?opts:{...opts,negative:true},revision,true);negativeJob={src,opts};filmExposed=null;if(opts.format){$('format').value=opts.format;$('lens').value=M.defaultLens(opts.format);const geom=geomFor(src,opts,paperSettings());$('enlargerHeight').value=Math.max(.5,Math.min(30,Math.floor(geom.fitMagnification*10)/10));}negativePreview=f.direct&&!f.slide?null:c;instantPreview=f.direct&&!f.slide?c:null;busy=false;go(f.direct&&!f.slide?'finished':'choice');}
 catch(e){setStatus('冲洗失败：'+e.message);}finally{busy=false;updateControls();}
};
async function saveCanvas(c,filename){
 if(/\.tiff?$/i.test(filename)){if(!c.filmRGB16)throw Error('缺少真实 16 位数据');const blob=FilmLabTIFF.blobRGB16(c.width,c.height,c.filmRGB16,{dpi:c.filmDPI||300,colorSpace:'srgb'}),u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(u),2000);return;}
 await new Promise((resolve,reject)=>c.toBlob(blob=>{if(!blob)return reject(Error('PNG 编码失败'));const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(u),2000);resolve()},'image/png'));
}
$('negativeSave').onclick=async()=>{
 if(route!=='film'||!negativeJob||busy||positiveStock())return;busy=true;setStatus('底片正在本机导出…',true);updateControls();try{const c=document.createElement('canvas');const tiff=$('negativeExportFormat').value==='tiff';await renderTo(c,negativeJob.src,4096,'ideal',{...negativeJob.opts,negative:true,output16:tiff},revision,true);await saveCanvas(c,sourceName+'-negative.'+(tiff?'tiff':'png'));setStatus('底片已导出');}catch(e){setStatus(e.message);}finally{busy=false;updateControls();}
};
$('scanNow').onclick=async()=>{
 if(route!=='scanner'||!negativeJob||busy)return;busy=true;setStatus('正在本机扫描底片…',true);updateControls();const opts={...negativeJob.opts,scanEV:+$('scanEV').value,contrast:+$('contrast').value,scanTone:$('scanTone').value,scanColor:$('scanColor').value,scanSaturation:+$('scanSaturation').value,icc:selectedScannerICC(),scanGamma:+$('scanGamma').value,negative:false,slideScan:slideStock()},key=source?.negativeRGB?'ideal':scanSel.value,format=negativeJob.opts.format||$('format').value,c=document.createElement('canvas');
 try{const token=++revision;if(opts.scanTone==='auto'){const calibration=document.createElement('canvas');await renderTo(calibration,negativeJob.src,600,key,{...opts,scanTone:'standard',scanEV:0,contrast:1,scanSaturation:1,scanGamma:1},token,true);opts.scanAuto=scanAutoLevels(calibration);}await renderTo(c,negativeJob.src,1100,key,opts,token,true);scanDone={opts,key,format};scanPreview=c;setPreview();setStatus(source?.negativeRGB?'实际负片反相完成':'扫描完成 · '+M.SCANNERS[key].name);}
 catch(e){setStatus('扫描失败：'+e.message);}finally{busy=false;updateControls();}
};
$('export').onclick=async()=>{
 if(busy||!source)return;const job=route==='scanner'?scanDone:route==='print'?developed:route==='finished'?negativeJob:route==='comparison'?comparisonItem()?.job:null;if(!job)return;busy=true;++revision;setStatus('本机导出 '+(exportKind==='tiff'?'16-bit TIFF':'PNG')+'…',true);updateControls();const opts=job.opts,key=job.key||'ideal',format=job.format||$('format').value,filmKey=opts.filmKey,name=sourceName,c=document.createElement('canvas'),limit=Math.min(4096,opts.paper||(positiveStock()&&!opts.slideScan)?Infinity:M.nativeCap(key,format));
 try{await renderTo(c,job.src||negativeJob.src,limit,key,{...opts,output16:exportKind==='tiff'},revision,true);if(opts.paper){const g=geomFor(job.src||negativeJob.src,opts,opts.paper);c.filmDPI=c.width/(g.paperWidth/25.4);if(exportPaperSurface)paperSurface(c,g,undefined,1.15,finishKey(opts.paper));}await saveCanvas(c,name+'-FilmLab-'+filmKey+'-'+(opts.paper?(opts.paper.mono?'SilverPrint':'RA4')+(exportPaperSurface?'-'+finishKey(opts.paper):''):key)+'.'+(exportKind==='tiff'?'tiff':'png'));setStatus((exportKind==='tiff'?'16-bit TIFF':'PNG')+' 已导出 · '+c.width+' × '+c.height+' · 原始文件未修改');}catch(e){setStatus('导出失败：'+e.message);}finally{busy=false;updateControls();}
};
function paperSettings(){const n=id=>Math.max(.1,Math.min(180,Number($(id).value)||.1));return {mono:monoStock(),grade:$('grade').value,method:monoStock()?'cmy':$('method').value,headRef:$('headRef').value,c:+$('c').value,m:+$('m').value,y:+$('y').value,time:n('time'),preflash:Math.max(0,Math.min(30,+$('preflash').value||0)),computeMode:$('computeMode').value,r:n('r'),g:n('g'),b:n('b'),aperture:+$('aperture').value,lens:$('lens').value,magnification:+$('enlargerHeight').value,paperKey:$('paperStock').value,engine:!source?.negativeRGB&&FilmLabSpectral.supportsPrint(negativeJob?.opts.filmKey||films.value,{paperKey:$('paperStock').value,method:$('method').value,mono:monoStock()})?$('paperEngine').value:'legacy',finish:$('paperFinish').value,paperSize:$('paperSize').value,orientation:$('paperOrientation').value,focus:+$('focus').value,offsetX:projectionOffset.x,offsetY:projectionOffset.y};}
function printOpts(){return {...negativeJob.opts,paper:paperSettings(),negative:false,masks:JSON.parse(JSON.stringify(masks))};}
function drawMask(){
 const c=$('maskCanvas');$('masknote').textContent=masks.length+' 道局部操作 · 蓝色遮挡，橙色加光（叠加提示）';const shown=route==='mask'&&!!negativeJob&&(masks.length||stroke||$('maskTool').value!=='none');c.classList.toggle('hide',!shown);if(!shown)return;
 c.width=$('right').width;c.height=$('right').height;const ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);
 for(const m of [...masks,...(stroke?[stroke]:[])]){ctx.strokeStyle=m.seconds<0?'rgba(120,210,255,.53)':'rgba(255,170,70,.53)';ctx.lineWidth=m.radius*c.height*2;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();const pts=m.points;ctx.moveTo(pts[0][0]*c.width,pts[0][1]*c.height);for(const p of pts)ctx.lineTo(p[0]*c.width,p[1]*c.height);if(pts.length===1)ctx.lineTo(pts[0][0]*c.width+.01,pts[0][1]*c.height);ctx.stroke();}
 $('masknote').textContent=masks.length+' 道局部操作 · 蓝色遮挡，橙色加光（叠加提示）';
}
function pointer(e){const b=$('maskCanvas').getBoundingClientRect();return [M.clamp((e.clientX-b.left)/b.width),M.clamp((e.clientY-b.top)/b.height)];}
$('maskCanvas').onpointerdown=e=>{if(route!=='mask'||$('maskTool').value==='none'||busy)return;$('maskCanvas').setPointerCapture(e.pointerId);stroke={seconds:($('maskTool').value==='dodge'?-1:1)*Math.max(.1,Math.min(120,+$('seconds').value||2)),radius:+$('radius').value,feather:+$('feather').value,points:[pointer(e)]};drawMask();};
$('maskCanvas').onpointermove=e=>{if(!stroke)return;let p=pointer(e),last=stroke.points.at(-1);if(Math.hypot(p[0]-last[0],p[1]-last[1])>.004&&stroke.points.length<300){stroke.points.push(p);drawMask();}};
$('maskCanvas').onpointerup=()=>{if(stroke){masks.push(stroke);stroke=null;drawMask();setStatus(masks.length+' 道局部操作已保存 · 继续绘制或进入印相');updateControls();}};$('maskCanvas').onpointercancel=()=>{stroke=null;drawMask();};
$('undoMask').onclick=()=>{if(route!=='mask'||busy)return;masks.pop();drawMask();updateControls();setStatus(routeStatus());};$('clearMasks').onclick=()=>{if(route!=='mask'||busy)return;masks=[];drawMask();updateControls();setStatus(routeStatus());};
$('maskTool').onchange=()=>{if(route==='mask'&&$('maskTool').value!=='none')setPanelMode('image');drawMask();setStatus(routeStatus());updateControls();};
$('expose').onclick=async()=>{if(route!=='print'||!negativeJob||busy)return;const job={src:negativeJob.src,opts:printOpts()},cut=cutPlan('print',job.opts.paper);busy=true;setStatus('放大机曝光中…',true);updateControls();try{
 if(!await operationTimer('放大机 · 曝光相纸',lampPhases(job.opts.paper))){setStatus('此次曝光已撤回 · 原有相纸不变');return;}
 paperLedger=cut.next;latent=job;developed=null;printPreview=null;setPreview();setStatus('曝光结束，潜影尚不可见 · 请显影');
 }finally{busy=false;updateControls();}};
$('develop').onclick=async()=>{
 if(route!=='print'||!latent||busy)return;const job=latent,c=document.createElement('canvas');busy=true;setStatus('相纸显影处理中…',true);updateControls();++revision;
 try{if(!await operationTimer('相纸冲洗',paperBaths(job.opts.paper))){setStatus('已停下模拟冲洗 · 保留此次潜影');return;}await renderTo(c,job.src,1100,'ideal',job.opts,revision,true);developed=job;latent=null;printPreview=c;setPreview();setStatus('相纸显影完成 · '+c.width+' × '+c.height);}
 catch(e){setStatus('显影失败：'+e.message);}finally{busy=false;updateControls();}
};
function applyRecipe(p){
 $('headRef').value=M.ENLARGER_HEADS[p.headRef]?p.headRef:'generic';updateHeadControls();for(const n of ['c','m','y','time','r','g','b','aperture'])$(n).value=Number(p[n].toFixed(3));$('preflash').value=p.preflash||0;$('computeMode').value=p.computeMode||'auto';$('enlargerHeight').value=p.magnification||8;$('method').value=p.method;$('grade').value=p.grade;if(p.paperKey)$('paperStock').value=p.paperKey;$('paperEngine').value=p.engine||'legacy';$('paperFinish').value=finishKey(p);if(p.paperSize)$('paperSize').value=p.paperSize;if(p.orientation)$('paperOrientation').value=p.orientation;$('focus').value=p.focus||0;if(p.lens)$('lens').value=p.lens;projectionOffset={x:p.offsetX||0,y:p.offsetY||0};present();updateControls();setStatus('已采用试印参数 · 可继续绘制遮罩');
}

function proofTotal(p){return p.method==='rgb'?p.r+p.g+p.b:p.time;}
function proofRecipeText(p){return (monoStock()?'反差 '+p.grade:p.method==='rgb'?'RGB '+[p.r,p.g,p.b].map(n=>n.toFixed(2)).join(' / '):'C/M/Y '+[p.c,p.m,p.y].map(n=>Math.round(n)).join(' / '))+' · '+(p.method==='cmy'&&!p.mono?M.headProfile(p).name+' · '+(p.engine==='spectral'?'光谱 · ':''):'')+finishName(p)+' · f/'+p.aperture+' · '+proofTotal(p).toFixed(2)+'s';}
function updateProofArchive(){
 const select=$('proofHistory'),bar=$('proofHistoryBar'),refine=$('refineProof');
 if(!select)return;
 bar.classList.toggle('hide',!activeProof);
 const ids=proofArchive.map(b=>b.serial).join(',');
 if(select.dataset.ids!==ids){select.replaceChildren(...proofArchive.slice().reverse().map(b=>new Option('第 '+b.serial+' 组 · '+(b.type==='strip'?'曝光试条':'色彩试印')+' · '+b.entries.length+' 格',String(b.serial))));select.dataset.ids=ids;}
 select.value=activeProof?String(activeProof.serial):'';select.disabled=busy||proofArchive.length<2;
 refine.disabled=busy||!activeProof||activeProof.type!=='strip'||activeProof.selected===null;
 if(activeProof){let info='最近 '+proofArchive.length+' 组 · 已冲洗，不重复计费';
 if(activeProof.selected!==null)info+=' · 已选 '+activeProof.entries[activeProof.selected].label+' · '+proofRecipeText(activeProof.entries[activeProof.selected].p);
 $('proofHistoryInfo').textContent=info;}
}
function showArchivedProof(batch,{status=true}={}){
 if(!batch)return;
 activeProof=batch;const container=$('proofs'),stepped=$('stepped');
 container.replaceChildren(...batch.buttons);container.dataset.kind=batch.type;container.dataset.axis=batch.axis||'';container.dataset.colorGrid=batch.colorGrid||'';container.style.setProperty('--color-cols',batch.colorGrid||2);container.style.setProperty('--strip-columns',batch.columns||'');container.style.setProperty('--strip-width',batch.axis==='y'?'min(100%, 510px)':'100%');container.style.setProperty('--compact-width',batch.compactWidth||'440px');
 batch.buttons.forEach((btn,i)=>{btn.classList.toggle('picked',i===batch.selected);btn.setAttribute('aria-pressed',String(i===batch.selected));});
 proofSelection=batch.selected===null?null:{type:batch.type,index:batch.selected,paper:{...batch.entries[batch.selected].p}};
 $('proofnote').textContent=batch.note;stepped.classList.toggle('hide',!batch.composite);
 if(batch.composite){stepped.width=batch.composite.width;stepped.height=batch.composite.height;stepped.getContext('2d').drawImage(batch.composite,0,0);}
 updateProofArchive();if(status)setStatus('查看第 '+batch.serial+' 组已冲洗试样 · 点选才采用参数');
}
$('proofHistory').onchange=()=>{if(!busy)showArchivedProof(proofArchive.find(b=>b.serial===Number($('proofHistory').value)));};
$('refineProof').onclick=()=>{
 const batch=activeProof;if(busy||!batch||batch.type!=='strip'||batch.selected===null)return;
 const p=batch.entries[batch.selected].p, center=proofTotal(p), ev=batch.plan.ev;
 const n=5,oldStep=ev?Math.log2(batch.plan.times[1]/batch.plan.times[0]):batch.plan.times[1]-batch.plan.times[0];
 const step=Math.max(.1,Math.round(oldStep*5)/10);
 const round=n=>Math.round(n*10)/10;
 let start=ev?center/2**(step*2):center-step*2;
 const upper=ev?180/2**(step*(n-1)):180-step*(n-1);
 if(upper<.1){setStatus('当前曝光范围过大，请手动调整步长。');return;}
 start=Math.max(.1,Math.min(Math.floor(upper*10)/10,round(start)));
 applyRecipe(p);$('proofArea').value=batch.area;$('stripWidth').value=batch.width;$('stripHeight').value=batch.height;stripCenter={...batch.center};
 $('stripMode').value=ev?'ev':'seconds';$('stripStart').value=start;$('stripStep').value=step;$('stripStep').max=ev?4:180;$('stripCount').value=n;
 requestRender();setWorkview('projection');setStatus('已恢复第 '+batch.serial+' 组所选试样，准备更细的五格试条 · 尚未曝光');
};

function colorProofEntries(p){
 const step=Number($('ringStep').value)||10,n=Number($('ringLayout').value)||3;
 if(p.method==='cmy'&&(n===3||n===5)){
  const limits=M.headProfile(p).max,axis=(v,max)=>{const start=M.clamp(v-step*(n-1)/2,0,max-step*(n-1));return Array.from({length:n},(_,i)=>start+i*step);};
  return axis(p.m,limits[1]).flatMap(m=>axis(p.y,limits[2]).map(y=>({p:{...p,m,y},label:'M '+m+' · Y '+y})));
 }
 const deltas=[[0,0,0],[-step,0,0],[step,0,0],[0,-step,0],[0,step,0],[0,0,-step],[0,0,step]];
 return deltas.map(([c,m,y],i)=>{const q={...p};if(q.method==='rgb'){q.r=M.clamp(q.r*10**(-c/100),.1,180);q.g=M.clamp(q.g*10**(-m/100),.1,180);q.b=M.clamp(q.b*10**(-y/100),.1,180);}else{const limits=M.headProfile(p).max;q.c=M.clamp(q.c+c,0,limits[0]);q.m=M.clamp(q.m+m,0,limits[1]);q.y=M.clamp(q.y+y,0,limits[2]);}return {p:q,label:i===0?'基准':(q.method==='rgb'?'RGB ':'C/M/Y ')+(q.method==='rgb'?[q.r,q.g,q.b].map(v=>v.toFixed(2)).join('/'): [q.c,q.m,q.y].join('/'))};});
}
async function proofs(type){
 if(route!=='enlarger'||!negativeJob||busy||type==='ring'&&monoStock())return;
 const src=negativeJob.src,base=printOpts(),plan=stripTimes(),g=geomFor(src,base,base.paper),rect=proofRect(g),fullSheet=$('proofArea').value==='full',sampleRect=fullSheet&&type==='ring'?proofRect(g,true):rect;if(type==='strip'&&!plan.valid){setStatus(plan.error);return;}
 const entries=type==='strip'?plan.times.map(t=>{const p={...base.paper},total=p.method==='rgb'?p.r+p.g+p.b:p.time,mult=t/total;if(p.method==='rgb'){p.r*=mult;p.g*=mult;p.b*=mult}else p.time=t;return {p,label:t.toFixed(2)+' 秒',stripLabel:t.toFixed(1)+'s'};}):colorProofEntries(base.paper);
 const cut=cutPlan(type,base.paper,g,rect),id=++proofId,container=$('proofs');busy=true;setStatus('试样正在本机显影…',true);updateControls();try{
  const phases=type==='strip'?entries.map(({p},i)=>({label:'试条 '+(i+1)+' / '+entries.length+' · '+entries[i].stripLabel,seconds:plan.times[i]-(i?plan.times[i-1]:0)+(i===0?(base.paper.preflash||0):0),tone:'lamp'})):entries.map(({p,label},i)=>({label:'色彩试印 '+(i+1)+' / '+entries.length+' · '+label,seconds:(p.method==='rgb'?p.r+p.g+p.b:p.time)+(p.preflash||0),tone:'lamp'}));
  if(!await operationTimer(type==='strip'?'阶梯曝光 · 试条遮板':'色彩试印',phases)){setStatus('此次试印已撤回 · 保留上一份试样');return;}
  paperLedger=cut.next;if(!await operationTimer('试印冲洗',paperBaths(base.paper))){setStatus('此次试印已撤回 · 保留上一份试样');return;}
  const fragment=document.createDocumentFragment(),tiles=[],buttons=[];const batch={serial:++proofSerial,type,entries,buttons,selected:null,plan,area:$('proofArea').value,width:$('stripWidth').value,height:$('stripHeight').value,center:{...stripCenter},composite:null,note:'',axis:type==='strip'?(sampleRect.w*g.paperWidth>=sampleRect.h*g.paperHeight?'x':'y'):'',columns:'',colorGrid:type==='ring'&&base.paper.method==='cmy'&&[3,5].includes(Number($('ringLayout').value))?Number($('ringLayout').value):0};for(const [i,{p,label}] of entries.entries()){
   if(id!==proofId||src!==source)return;
   const btn=document.createElement('button'),canvas=document.createElement('canvas'),span=document.createElement('span');btn.dataset.proofIndex=i;btn.setAttribute('aria-pressed','false');btn.title='采用 '+proofRecipeText(p);btn.setAttribute('aria-label','第 '+(i+1)+' 格 · '+proofRecipeText(p));span.textContent=type==='strip'?entries[i].stripLabel:label;const recipe=document.createElement('span');recipe.className='proof-recipe';recipe.textContent=proofRecipeText(p);btn.append(canvas,span,recipe);tiles.push(canvas);buttons.push(btn);fragment.append(btn);
   const full=document.createElement('canvas');await renderTo(full,src,720,'ideal',{...base,paper:p},revision,true);const sw=Math.max(1,Math.round(sampleRect.w*full.width)),sh=Math.max(1,Math.round(sampleRect.h*full.height));
   const horizontal=batch.axis==='x',extent=horizontal?sw:sh,a=type==='strip'?Math.floor(i*extent/entries.length):0,b=type==='strip'?Math.floor((i+1)*extent/entries.length):extent;
   const sx=sampleRect.x*full.width+(type==='strip'&&horizontal?a*sampleRect.w*full.width/sw:0);
   const sy=sampleRect.y*full.height+(type==='strip'&&!horizontal?a*sampleRect.h*full.height/sh:0);
   const cw=type==='strip'&&horizontal?b-a:sw,ch=type==='strip'&&!horizontal?b-a:sh;
   canvas.width=Math.max(1,cw);canvas.height=Math.max(1,ch);canvas.getContext('2d').drawImage(full,sx,sy,cw*sampleRect.w*full.width/sw,ch*sampleRect.h*full.height/sh,0,0,canvas.width,canvas.height);
   canvas.dataset.srcX=sx;canvas.dataset.srcY=sy;canvas.dataset.srcW=cw*sampleRect.w*full.width/sw;canvas.dataset.srcH=ch*sampleRect.h*full.height/sh;
   paperSurface(canvas,g,{x:sx/full.width,y:sy/full.height,w:+canvas.dataset.srcW/full.width,h:+canvas.dataset.srcH/full.height},.85,finishKey(p));

   btn.onclick=()=>{if(busy)return;container.querySelectorAll('button').forEach(x=>{x.classList.toggle('picked',x===btn);x.setAttribute('aria-pressed',String(x===btn));});batch.selected=i;proofSelection={type,index:i,paper:{...p}};applyRecipe(p);};
  }
  container.replaceChildren(fragment);proofSelection=null;
  $('stepped').classList.add('hide');const sampleLabel=(type==='strip'?(fullSheet?'整张相纸阶梯试印 ':'同一张实体试条 '):(fullSheet?'整张相纸曝光，仅检查同一局部 ':'同一局部色彩试印 '))+Math.round(sampleRect.w*g.paperWidth)+' × '+Math.round(sampleRect.h*g.paperHeight)+' mm';
  $('proofnote').textContent=sampleLabel+' · '+entries.length+' 格 · '+(type==='strip'?'各区段按实际位置曝光；点击区段采用曝光参数。':(batch.colorGrid?'横向 Y 增加 · 纵向 M 增加 · 点击选择。':'点击试样采用滤光参数。'));
  if(type==='strip'){if(batch.axis==='x'){batch.columns=tiles.map(c=>c.width+'fr').join(' ');batch.compactWidth=Math.round(Math.min(440,78*tiles.reduce((n,c)=>n+c.width,0)/tiles[0].height))+'px';}else batch.compactWidth=Math.round(55+78*tiles[0].width/tiles.reduce((n,c)=>n+c.height,0))+'px';}
  batch.note=$('proofnote').textContent+' · '+finishName(base.paper);proofArchive.push(batch);if(proofArchive.length>8)proofArchive.shift();showArchivedProof(batch,{status:false});setWorkview('proof');setStatus('试印完成，点选采用参数');
 }catch(e){setStatus('试样显影失败：'+e.message);}finally{busy=false;updateControls();}
}
$('strip').onclick=()=>proofs('strip');$('ring').onclick=()=>proofs('ring');
for(const id of controls){
 const el=$(id);el.addEventListener('input',()=>{if(id==='headRef')updateHeadControls(true);if(id==='scanGamma')saveScanGamma(+el.value);if(id==='stripMode'){$('stripStep').value=el.value==='ev'?.5:2.5;$('stripStep').max=el.value==='ev'?4:180;}if(id==='focus'&&route==='enlarger'&&!deviceAdjustment){projectionMode='loupe';setWorkview('projection',false);}requestRender();if(route==='film'&&['film','filmFormat'].includes(id)&&!negativeJob)setPreview();});
}
$('scanGammaReset').onclick=()=>{if(!busy){saveScanGamma(1);requestRender();}};
// The easel is a physical sheet in mm. The negative is projected with one scale,
// so film and paper cannot stretch independently. All coordinates are sheet-normalized.
let projectionView=null,projectionCache=null;
function proofRect(g,inspectionPatch=false){
 if($('proofArea').value==='full'&&!inspectionPatch)return {x:0,y:0,w:1,h:1};
 const w=M.clamp((+($('stripWidth').value)||150)/g.paperWidth,Math.min(1,10/g.paperWidth),inspectionPatch ? .75 : 1),h=M.clamp((+($('stripHeight').value)||45)/g.paperHeight,Math.min(1,10/g.paperHeight),inspectionPatch ? .75 : 1);
 const x=M.clamp(stripCenter.x-w/2,0,1-w),y=M.clamp(stripCenter.y-h/2,0,1-h);
 return {x,y,w,h};
}
// Canvas filter is not portable (e.g. older Safari). Blur transmitted light,
// not display-gamma RGB, using the same optical kernel as the actual print.
const inputLinear=Float32Array.from({length:256},(_,v)=>M.srgbToLinear(v/255));
const displayLUT=Uint8Array.from({length:65536},(_,v)=>Math.round(255*M.clamp(M.linearToSrgb(v/65535))));
function transmissionCanvas(data,w,h){const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d'),im=ctx.createImageData(w,h),a=im.data;
 for(let i=0,n=0;i<a.length;i+=4,n+=3){for(let k=0;k<3;k++)a[i+k]=displayLUT[Math.round(65535*M.clamp(data[n+k]))];a[i+3]=255;}ctx.putImageData(im,0,0);return c;}
function paperProjectionPreview(){
 if(!negativePreview||!negativeJob)return negativePreview;
 const p=paperSettings(),g=geomFor(source,negativeJob.opts,p),dim=M.outputSize(g,850),w=dim.width,h=dim.height;
 const key=JSON.stringify([p.paperSize,p.orientation,p.magnification,p.offsetX,p.offsetY,negativePreview.width,negativePreview.height,negativeJob.opts.format]);
 if(!projectionCache||projectionCache.key!==key||projectionCache.negative!==negativePreview){
  const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d',{willReadFrequently:true});
  const r=g.projectedRect;ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);ctx.drawImage(negativePreview,r.x*w,r.y*h,r.w*w,r.h*h);
  const a=ctx.getImageData(0,0,w,h).data,t=new Float32Array(w*h*3);
  for(let i=0,n=0;i<a.length;i+=4,n+=3)for(let k=0;k<3;k++)t[n+k]=inputLinear[a[i+k]];
  projectionCache={key,negative:negativePreview,sharp:t,focus:null,canvas:null};
 }
 const sigma=M.focusSigmaPx(p,g,w,h);
 if(projectionCache.focus!==sigma||!projectionCache.canvas){
  const t=sigma>.05?M.blurTransmittance(projectionCache.sharp.slice(),w,h,sigma):projectionCache.sharp;
  projectionCache.canvas=transmissionCanvas(t,w,h);projectionCache.focus=sigma;
 }
 return projectionCache.canvas;
}
// A true close-up samples the frozen negative's original RAW/RGB and density
// field at a physical patch, including local grain and halation. No enlarged
// thumbnail or post-gamma filter. A padded region keeps blur edge support.
let focusPatch=null;
function focusLoupe(p,g){
 const img=negativeJob.src,opts=negativeJob.opts,crop=g.sourceCrop,patchMM=12,side=216,ppm=side/patchMM;
 // Padding is fixed across the focus slider, avoiding resampling on adjustments.
 const padding=Math.ceil(3*M.focusSigmaMM({...p,focus:1},g)*ppm)+3,n=side+2*padding,span=n/ppm;
 const center={x:M.clamp(loupePoint.x),y:M.clamp(loupePoint.y)},left=center.x-span/2/g.paperWidth,top=center.y-span/2/g.paperHeight,right=left+span/g.paperWidth,bottom=top+span/g.paperHeight;
 const key=JSON.stringify([g.paperWidth,g.paperHeight,g.magnification,g.offsetX,g.offsetY,center,p.aperture,opts.format]);
 if(!focusPatch||focusPatch.key!==key||focusPatch.job!==negativeJob){
  const {sourceWidth:sw,sourceHeight:sh}=sourceDimensions(img),a=M.mapPaperUV(g,left,top),b=M.mapPaperUV(g,right,bottom);
  // Crop native RGB only around the requested close-up; RAW stays in its original array.
  let bytes=null,sx0=0,sy0=0,sww=sw,shh=sh,rw=sw,rh=sh;
  if(!img.pixels){
   sx0=Math.min(sw-1,Math.max(0,Math.floor(a.u*sw)));sy0=Math.min(sh-1,Math.max(0,Math.floor(a.v*sh)));
   sww=Math.max(1,Math.min(sw-sx0,Math.ceil(b.u*sw)-sx0+1));shh=Math.max(1,Math.min(sh-sy0,Math.ceil(b.v*sh)-sy0+1));
   const scale=Math.min(1,n/Math.max(sww,shh));rw=Math.max(1,Math.round(sww*scale));rh=Math.max(1,Math.round(shh*scale));
   const c=document.createElement('canvas');c.width=rw;c.height=rh;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,sx0,sy0,sww,shh,0,0,rw,rh);bytes=ctx.getImageData(0,0,rw,rh).data;
  }
  const fKey=opts.filmKey,f=P.films[fKey],physical={width:g.filmWidth,height:g.filmHeight},grain=M.createEmulsionGrain(fKey,f,opts.grain,1/(ppm*g.magnification),1/(ppm*g.magnification)),halo=opts.halation?haloCache.get(img)?.halo:null;
  const sharp=new Float32Array(n*n*3);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const loc=M.mapPaperUV(g,left+(x+.5)/ppm/g.paperWidth,top+(y+.5)/ppm/g.paperHeight);if(!loc.inside)continue;
   const ix=img.pixels?Math.min(sw-1,Math.floor(loc.u*sw)):M.clamp(Math.floor((loc.u*sw-sx0)/sww*rw),0,rw-1),iy=img.pixels?Math.min(sh-1,Math.floor(loc.v*sh)):M.clamp(Math.floor((loc.v*sh-sy0)/shh*rh),0,rh-1);
   const fu=(loc.u-crop.x)/crop.w,fv=(loc.v-crop.y)/crop.h;
   let exposure=exposureAt(img,bytes,(iy*rw+ix)*4,ix,iy,rw,rh,fKey);
   if(halo)exposure=M.applyHalation(exposure,M.sampleHalation(halo.field,halo.w,halo.h,fu,fv),halo.profile,halo.gain);
   const d=grain(M.densities(f,exposure,opts.ev),fu*physical.width,fv*physical.height),i=(y*n+x)*3;
   for(let k=0;k<3;k++)sharp[i+k]=10**(-d[k]);
  }
  focusPatch={key,job:negativeJob,sharp,focus:null,canvas:null};
 }
 const sigma=M.focusSigmaMM(p,g)*ppm;
 if(focusPatch.focus!==sigma||!focusPatch.canvas){
  const t=sigma>.05?M.blurTransmittance(focusPatch.sharp.slice(),n,n,sigma):focusPatch.sharp,centerPixels=new Float32Array(side*side*3);
  for(let y=0;y<side;y++)centerPixels.set(t.subarray(((y+padding)*n+padding)*3,((y+padding)*n+padding+side)*3),y*side*3);
  focusPatch.canvas=transmissionCanvas(centerPixels,side,side);focusPatch.focus=sigma;
 }
 return focusPatch.canvas;
}
function paperCurve(){
 if(!M.paperCurves||!$('paperStock').value)return;
 const p=paperSettings(),profile=M.paperCurves(p),c=$('paperCurve'),ctx=c.getContext('2d');
 const w=c.width,h=c.height,pad=30,bot=h-24,top=12,maxD=Math.max(2.8,...profile.curves.flat()),min=profile.x[0],max=profile.x.at(-1);
 ctx.clearRect(0,0,w,h);ctx.font='10px monospace';
 const sx=x=>pad+(x-min)/(max-min)*(w-pad-12),sy=y=>bot-y/maxD*(bot-top);
 for(let y=0;y<=maxD;y+=.5){ctx.strokeStyle='#3c4239';ctx.beginPath();ctx.moveTo(pad,sy(y));ctx.lineTo(w-12,sy(y));ctx.stroke();ctx.fillStyle='#a1aa9f';ctx.fillText(y.toFixed(1),3,sy(y)+3)}
 for(let z=Math.ceil(min);z<=max;z++){ctx.strokeStyle='#3c4239';ctx.beginPath();ctx.moveTo(sx(z),top);ctx.lineTo(sx(z),bot);ctx.stroke();ctx.fillStyle='#a1aa9f';ctx.fillText(z,sx(z)-3,bot+12);}
 const colors=profile.mono?['#e7e2d4']:['#e98d7b','#a7cba3','#80a9e8'];profile.curves.forEach((ys,k)=>{ctx.strokeStyle=colors[k%colors.length];ctx.lineWidth=1.8;ctx.beginPath();ys.forEach((y,i)=>i?ctx.lineTo(sx(profile.x[i]),sy(y)):ctx.moveTo(sx(profile.x[i]),sy(y)));ctx.stroke();});
 ctx.fillStyle='#a1aa9f';ctx.fillText('D',5,10);ctx.fillText('相对 log H',w-79,h-3);
 $('paperCurveNote').textContent=profile.mono?'当前反差级别 '+p.grade:'三色相纸响应（R / G / B）';
}
function renderGeometry(){
 if(!negativeJob||!negativePreview)return;
 const p=paperSettings(),g=geomFor(source,negativeJob.opts,p),rect=proofRect(g);
 $('geometryNote').textContent='底片 '+g.filmWidth.toFixed(1)+' × '+g.filmHeight.toFixed(1)+' mm · 相纸 '+g.paperWidth.toFixed(0)+' × '+g.paperHeight.toFixed(0)+' mm · 投影 '+g.imageWidth.toFixed(1)+' × '+g.imageHeight.toFixed(1)+' mm';
 $('projectionInfo').textContent=g.imageWidth.toFixed(0)+' × '+g.imageHeight.toFixed(0)+' mm 投影 · '+p.magnification.toFixed(1)+'× · '+g.focalLength+'mm 镜头';
 $('proofDimensions').classList.toggle('hide',$('proofArea').value==='full');
 $('stripWidth').max=Math.floor(g.paperWidth);$('stripHeight').max=Math.floor(g.paperHeight);
 $('stripPosition').textContent='试条 '+Math.round(rect.w*g.paperWidth)+' × '+Math.round(rect.h*g.paperHeight)+' mm · 左上距纸边 '+Math.round(rect.x*g.paperWidth)+' / '+Math.round(rect.y*g.paperHeight)+' mm';
 $('lens').title='底片—镜头 '+g.negativeToLens.toFixed(1)+' mm · 镜头—相纸 '+g.lensToPaper.toFixed(1)+' mm';$('lensDistance').textContent='镜头至相纸 '+g.lensToPaper.toFixed(0)+' mm · 底片至镜头 '+g.negativeToLens.toFixed(0)+' mm';
 $('projectionHelp').textContent=projectionMode==='image'?'拖动负片以移动投影，相纸不动。':projectionMode==='loupe'?(loupePinned?'已固定 · 点击纸面或解除固定按钮可移动':'移动放大镜；点击纸面固定当前位置')+' · 12 mm 局部 · 弥散圈 '+(4*M.focusSigmaMM(p,g)).toFixed(2)+' mm':'在纸面点击或拖动黄色试条来选择局部打样范围。';
 paperCurve();
 const pin=$('loupePin'),pc=$('projection');
 pin.hidden=projectionMode!=='loupe';pin.setAttribute('aria-pressed',String(loupePinned));pin.textContent=loupePinned?'解除固定':'固定位置';pin.disabled=busy;pc.dataset.loupe=projectionMode==='loupe'?(loupePinned?'pinned':'tracking'):'off';
 pc.setAttribute('aria-label',projectionMode==='loupe'?(loupePinned?'对焦放大镜已固定；点击解除固定':'对焦放大镜跟随指针；点击固定当前位置'):'放大机负片投影和试条；拖动以摆放');
 ['dragImage','dragStrip','loupe'].forEach((id,i)=>$(id).setAttribute('aria-pressed',String(projectionMode===['image','strip','loupe'][i])));
 if($('proofArea').value==='full'&&projectionMode==='strip')$('projectionHelp').textContent='当前为整张相纸打样；选择“局部试条”可移动范围。';
 const c=$('projection'),ctx=c.getContext('2d'),CW=c.width,CH=c.height,scale=Math.min((CW-110)/g.paperWidth,(CH-100)/g.paperHeight);
 const w=g.paperWidth*scale,h=g.paperHeight*scale,x=(CW-w)/2,y=(CH-h)/2;
 projectionView={x,y,w,h,g};
 ctx.clearRect(0,0,CW,CH);if(redLamp){const light=ctx.createRadialGradient(CW*.22,CH*.10,10,CW*.30,CH*.18,CW*.86);light.addColorStop(0,'#5e211e');light.addColorStop(.5,'#301313');light.addColorStop(1,'#140e0e');ctx.fillStyle=light;}else ctx.fillStyle='#141914';ctx.fillRect(0,0,CW,CH);
 // Dark projection beyond the easel gives a direct cue for cropping.
 const r=g.projectedRect,img=negativePreview;
 ctx.save();ctx.globalAlpha=.28;ctx.drawImage(img,x+r.x*w,y+r.y*h,r.w*w,r.h*h);ctx.restore();
 ctx.fillStyle=redLamp?'#976256':'#b9b2a2';ctx.fillRect(x-7,y-7,w+14,h+14);
 ctx.drawImage(paperProjectionPreview(),x,y,w,h);
 ctx.strokeStyle='#c9c0ae';ctx.lineWidth=2;ctx.strokeRect(x,y,w,h);
 ctx.strokeStyle='#c5b38e66';ctx.lineWidth=1;ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(x+w/2,y);ctx.lineTo(x+w/2,y+h);ctx.moveTo(x,y+h/2);ctx.lineTo(x+w,y+h/2);ctx.stroke();ctx.setLineDash([]);
 // Rectangular placed paper strip with the actual step divisions.
 if(projectionMode!=='loupe'){const ax=x+rect.x*w,ay=y+rect.y*h,aw=rect.w*w,ah=rect.h*h;ctx.fillStyle='#eec16a2c';ctx.fillRect(ax,ay,aw,ah);ctx.strokeStyle='#ffcd78';ctx.lineWidth=2;ctx.strokeRect(ax,ay,aw,ah);const n=Number($('stripCount').value)||5;ctx.setLineDash([4,3]);for(let i=1;i<n;i++){ctx.beginPath();if(aw>=ah){ctx.moveTo(ax+aw*i/n,ay);ctx.lineTo(ax+aw*i/n,ay+ah);}else{ctx.moveTo(ax,ay+ah*i/n);ctx.lineTo(ax+aw,ay+ah*i/n);}ctx.stroke();}ctx.setLineDash([]);}
 ctx.font='14px sans-serif';ctx.textAlign='center';ctx.fillStyle='#d8cbb8';ctx.fillText(g.paperWidth.toFixed(0)+' mm',CW/2,y-17);ctx.save();ctx.translate(x-20,CH/2);ctx.rotate(-Math.PI/2);ctx.fillText(g.paperHeight.toFixed(0)+' mm',0,0);ctx.restore();ctx.fillStyle=redLamp?'#f2b2a0':'#b5c4af';ctx.fillText(redLamp?'暗房红光 · 负片投影':'负片投影 / EASEL',CW/2,CH-14);
 if(projectionMode==='loupe'){
  const radial=108,px=x+loupePoint.x*w,py=y+loupePoint.y*h,cached=focusLoupe(p,g);
  let lx=M.clamp(px,radial+5,CW-radial-5),ly=M.clamp(py,radial+5,CH-radial-5);
  
  ctx.save();ctx.beginPath();ctx.arc(lx,ly,radial,0,Math.PI*2);ctx.clip();ctx.drawImage(cached,lx-radial,ly-radial,2*radial,2*radial);ctx.restore();ctx.beginPath();ctx.arc(lx,ly,radial,0,Math.PI*2);ctx.strokeStyle=loupePinned?'#b6d7ad':'#e7c58e';ctx.lineWidth=4;ctx.stroke();
  // Connect edge-clamped magnifier to its true stationary paper location.
  if(Math.hypot(px-lx,py-ly)>4){ctx.beginPath();ctx.moveTo(lx,ly);ctx.lineTo(px,py);ctx.lineWidth=1.5;ctx.stroke();ctx.beginPath();ctx.arc(px,py,4,0,Math.PI*2);ctx.stroke();}
  const label=loupePinned?'已固定 · 点击解除':'跟随 · 点击固定';ctx.font='13px sans-serif';const tw=ctx.measureText(label).width+16,by=Math.min(CH-22,ly+radial+7);
  ctx.fillStyle='#121612e8';ctx.fillRect(lx-tw/2,by,tw,18);ctx.fillStyle=loupePinned?'#b6d7ad':'#e7c58e';ctx.fillText(label,lx,by+13);
 }
 ctx.textAlign='start';
}
function setProjectionMode(m){projectionMode=m;if(m==='strip'&&$('proofArea').value==='full')$('proofArea').value='local';renderGeometry();}
$('dragImage').onclick=()=>setProjectionMode('image');$('dragStrip').onclick=()=>setProjectionMode('strip');$('loupe').onclick=()=>setProjectionMode('loupe');$('loupePin').onclick=()=>{if(route!=='enlarger'||busy)return;projectionMode='loupe';loupePinned=!loupePinned;renderGeometry();};
function projPoint(e){const c=$('projection'),b=c.getBoundingClientRect(),v=projectionView;return {x:((e.clientX-b.left)*c.width/b.width-v.x)/v.w,y:((e.clientY-b.top)*c.height/b.height-v.y)/v.h};}
let loupeFrame=0;
function onProjection(e,down){
 if(route!=='enlarger'||busy||!projectionView)return;
 const p=projPoint(e);if(projectionMode==='loupe'){
  if(down){if(e.button!==undefined&&e.button!==0)return;if(loupePinned){loupePinned=false;}else{loupePoint={x:M.clamp(p.x),y:M.clamp(p.y)};loupePinned=true;}renderGeometry();return;}
  if(loupePinned)return;loupePoint={x:M.clamp(p.x),y:M.clamp(p.y)};if(!loupeFrame)loupeFrame=requestAnimationFrame(()=>{loupeFrame=0;if(route==='enlarger'&&projectionMode==='loupe')renderGeometry();});return;}
 if(down){dragProjection={p,offset:{...projectionOffset}};e.currentTarget.setPointerCapture(e.pointerId);}
 if(!dragProjection)return;
 if(projectionMode==='strip'){stripCenter={x:M.clamp(p.x),y:M.clamp(p.y)};}
 else{projectionOffset={x:M.clamp(dragProjection.offset.x+p.x-dragProjection.p.x,-1,1),y:M.clamp(dragProjection.offset.y+p.y-dragProjection.p.y,-1,1)};}
 renderGeometry();
}
$('projection').onpointerdown=e=>onProjection(e,true);$('projection').onpointermove=e=>onProjection(e,false);$('projection').onpointerup=e=>{dragProjection=null;syncDevice();};$('projection').onpointercancel=()=>dragProjection=null;
function matchProjection(type){if(!negativeJob||busy)return;const g=geomFor(source,negativeJob.opts,paperSettings());if(type!=='center')$('enlargerHeight').value=M.clamp((type==='fit'?Math.floor(g.fitMagnification*10):Math.ceil(g.fillMagnification*10))/10,.5,30);projectionOffset={x:0,y:0};requestRender();}
$('fitPaper').onclick=()=>matchProjection('fit');$('fillPaper').onclick=()=>matchProjection('fill');$('centerPaper').onclick=()=>matchProjection('center');$('focusZero').onclick=()=>{$('focus').value=0;showFocusView();requestRender();};
function showFocusView(){projectionMode='loupe';setWorkview('projection');}
function setPanelMode(mode){
 const body=$('workbody');body.dataset.panelmode=mode;
 for(const [id,key,label] of [['expandDevice','device','放大器材'],['expandImage','image','放大画面']]){$(id).setAttribute('aria-pressed',String(mode===key));$(id).textContent=route==='mask'?(key==='device'?'返回遮罩画面':'三维器材'):(mode===key?'恢复双视图':label);}
 if(mode!=='image')requestAnimationFrame(()=>syncDevice());
}
function togglePanel(which){
 if(route==='enlarger'||route==='comparison')return;
 if(route==='mask'){setPanelMode(which==='image'?'device':'image');return;}
 const mode=$('workbody').dataset.panelmode===which?'split':which;setPanelMode(mode);
}
$('expandDevice').onclick=()=>togglePanel('device');$('expandImage').onclick=()=>togglePanel('image');
function updateDarkroomLamp(){const btn=$('darkroomLamp');$('workbody').dataset.lamp=redLamp?'red':'off';btn.hidden=route!=='enlarger'||$('workbody').dataset.workview==='proof';btn.disabled=busy;btn.setAttribute('aria-pressed',String(redLamp));btn.textContent=redLamp?'红光 · 开':'红光 · 关';}
$('darkroomLamp').onclick=()=>{if(busy)return;redLamp=!redLamp;updateDarkroomLamp();if($('workbody').dataset.workview==='projection')renderGeometry();};
function setWorkview(view,redraw=true){
 if(route!=='enlarger')return;
 $('workbody').dataset.workview=view;updateDarkroomLamp();
 for(const [id,key] of [['viewProjection','projection'],['viewDevice','device'],['viewProof','proof']])$(id).setAttribute('aria-pressed',String(view===key));
 if(view==='projection'&&redraw)renderGeometry();
 if(view==='device')requestAnimationFrame(()=>syncDevice());
}
$('viewProjection').onclick=()=>setWorkview('projection');$('viewDevice').onclick=()=>setWorkview('device');$('viewProof').onclick=()=>setWorkview('proof');
$('techlink').onclick=e=>{e.preventDefault();$('technical').showModal();};$('closeTech').onclick=()=>$('technical').close();
window.addEventListener('beforeunload',e=>{if(source){e.preventDefault();e.returnValue='';}});
window.history.replaceState({filmRoute:'import'},'','#import');renderPage();restoreIccLibrary();
