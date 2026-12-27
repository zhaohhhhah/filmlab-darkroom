(function(root){
"use strict";
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const srgbToLinear=x=> x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
const linearToSrgb=x=>x<=.0031308?12.92*x:1.055*Math.max(0,x)**(1/2.4)-.055;
const SCANNERS={
 ideal:{name:'参考 · 理想 Status M',note:'独立密度通道的理想参考，不冒充实际扫描机。',dmax:null,bits:null,dpi:null},
 x5:{name:'Hasselblad Flextight X5',note:'官方：3×8000 CCD，16 bit，Dmax 4.9；35mm 8000 dpi / 120 3200 dpi / 4×5 2040 dpi。色谱未公开，使用独立密度参考。',dmax:4.9,bits:16,dpi:[8000,3200]},
 x1:{name:'Hasselblad Flextight X1',note:'官方：3×8000 CCD，16 bit，Dmax 4.6；35mm 6300 dpi / 120 3200 dpi / 4×5 2040 dpi。色谱未公开，使用独立密度参考。',dmax:4.6,bits:16,dpi:[6300,3200]},
 nikon9000:{name:'Nikon SUPER COOLSCAN 9000 ED',note:'官方 4000 dpi、每色 16 bit；LED/CCD 通道以独立密度模拟，未测光谱/MTF。',dmax:null,bits:16,dpi:[4000,4000]},
 epson850:{name:'Epson Perfection V850 Pro',note:'标称 6400 dpi（片夹）、4.0 Dmax、48-bit RGB、LED/CCD。只模拟标称采样和密度下限，未测实机锐度/色彩。',dmax:4,bits:16,dpi:[6400,6400]},
 epson600:{name:'Epson Perfection V600',note:'标称 6400 dpi、3.4 Dmax、48-bit RGB，非实测解析力；独立密度模型。',dmax:3.4,bits:16,dpi:[6400,6400]},
 noritsu:{name:'Noritsu HS-1800',note:'135 高分辨率输出 4492×6774；其它格式采样上限未建模。未公开实测光谱与颜色映射。',dmax:null,bits:null,dpi:null,cap35:6774},
 plustek120:{name:'Plustek OpticFilm 120',note:'厂家 5300 dpi、动态范围 4.01 D 标称值。独立密度近似。',dmax:4.01,bits:16,dpi:[5300,5300]},
 frontier:{name:'Fujifilm Frontier SP-3000 · 光谱实验',note:'官方：LED、面阵 CCD 加像素移动。光谱来自未验证公开图表；假设平坦传感器、代理染料与简化白平衡。没有公开 Dmax、实际色彩矩阵或 Hyper-Tone 参数。',dmax:null,bits:null,dpi:null,experimental:true}
};
function interp(x,y,q){if(q<=x[0])return y[0];if(q>=x[x.length-1])return y[y.length-1];let l=0,r=x.length-1;while(r-l>1){let m=(l+r)>>1;if(x[m]>q)r=m;else l=m;}return y[l]+(y[r]-y[l])*(q-x[l])/(x[r]-x[l]);}
function densities(film,linear,ev=0){return linear.map((v,k)=>interp(film.x,film.curves[k],film.ref+Math.log10(Math.max(1e-8,v)/.18)+ev*Math.log10(2)))}
function inverse3(A){const [a,b,c]=A[0],[d,e,f]=A[1],[g,h,i]=A[2];const det=a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g);if(Math.abs(det)<1e-8)throw Error('Singular dye basis');return [[e*i-f*h,c*h-b*i,b*f-c*e],[f*g-d*i,a*i-c*g,c*d-a*f],[d*h-e*g,b*g-a*h,a*e-b*d]].map(r=>r.map(v=>v/det));}
function quantizedDensity(d, scanner){let t=10**(-Math.max(0,d));if(scanner.dmax!==null)t=Math.max(t,10**(-scanner.dmax));if(scanner.bits!==null){const max=2**scanner.bits-1;t=Math.max(1,Math.round(t*max))/max;}return -Math.log10(Math.max(1e-12,t));}
function scanModel(film,key,weights){
 const scanner=SCANNERS[key];if(!scanner)throw Error('Unknown scanner');if(key!=='frontier'||film.mono||film.direct)return d=>d.map(v=>quantizedDensity(v,scanner));
 const n=film.wavelengths.length,min=film.curves.map(c=>c[0]);
 // Approximate Status M using three anchor bands, not the ISO filter definitions.
 const A=[640,545,450].map(w=>film.dyes.map(d=>interp(film.wavelengths,d,w))),inv=inverse3(A);
 const size=17,ranges=film.curves.map(c=>[c[0],c[c.length-1]]),lut=new Float32Array(size**3*3);
 function exact(d){const delta=d.map((v,k)=>Math.max(0,v-min[k]));const a=inv.map(r=>Math.max(0,r[0]*delta[0]+r[1]*delta[1]+r[2]*delta[2]));let sums=[0,0,0];for(let i=0;i<n;i++){let den=film.base[i]+a[0]*film.dyes[0][i]+a[1]*film.dyes[1][i]+a[2]*film.dyes[2][i];let t=10**(-den);for(let k=0;k<3;k++)sums[k]+=weights[k][i]*t;}return sums.map(t=>-Math.log10(Math.max(t,1e-12)));}
 const idx=(r,g,b)=>((r*size+g)*size+b)*3;
 for(let r=0;r<size;r++)for(let g=0;g<size;g++)for(let b=0;b<size;b++){const d=[r,g,b].map((v,k)=>ranges[k][0]+v/(size-1)*(ranges[k][1]-ranges[k][0]));lut.set(exact(d),idx(r,g,b));}
 return d=>{let ij=d.map((v,k)=>clamp((v-ranges[k][0])/(ranges[k][1]-ranges[k][0]))*(size-1));let lo=ij.map(Math.floor),hi=lo.map(v=>Math.min(v+1,size-1)),f=ij.map((v,k)=>v-lo[k]);let out=[0,0,0];for(let r=0;r<2;r++)for(let g=0;g<2;g++)for(let b=0;b<2;b++){let wt=(r?f[0]:1-f[0])*(g?f[1]:1-f[1])*(b?f[2]:1-f[2]);let p=idx(r?hi[0]:lo[0],g?hi[1]:lo[1],b?hi[2]:lo[2]);for(let k=0;k<3;k++)out[k]+=wt*lut[p+k];}return out;};
}
function positive(d,ref,contrast=1,scanEV=0){return d.map((v,k)=>{let lin=.18*10**((v-ref[k])/.65*contrast)*2**scanEV;return clamp(linearToSrgb(-Math.expm1(Math.log(.82)*lin/.18)));});}
// Scanner output calibration, after the chosen scanner's density/optical response.
// Reference targets are density from unexposed film base, 18% neutral and 90% diffuse white.
// No image histogram forcing: exposure, film spectral response, and film H-D nonlinearity remain.
const SCAN_WHITE=.9,SCAN_SHOULDER=.70;
function makeScanTone(film,scan){
 const black=scan(densities(film,[0,0,0])),mid=scan(densities(film,[.18,.18,.18])),white=scan(densities(film,[SCAN_WHITE,SCAN_WHITE,SCAN_WHITE]));
 const target=SCAN_SHOULDER-(1-SCAN_SHOULDER)*Math.log((1-SCAN_WHITE)/(1-SCAN_SHOULDER));
 return mid.map((m,k)=>{
  const e0=10**((black[k]-m)/.65),ew=10**((white[k]-m)/.65),denom=1-e0,xw=(ew-e0)/denom;
  const valid=Number.isFinite(xw)&&denom>1e-6&&xw>1.0001;
  const exponent=valid?Math.log(target/.18)/Math.log(xw):1;
  return {black:black[k],mid:m,white:white[k],e0,denom,exponent,valid:valid&&Number.isFinite(exponent)&&exponent>0};
 });
}
function positiveCalibrated(d,cal,contrast=1,scanEV=0){
 const gain=2**scanEV;
 return d.map((v,k)=>{
  const t=cal[k];if(!t.valid)return positive([v],[t.mid],contrast,scanEV)[0];
  const x=Math.max(0,(10**((v-t.mid)/.65)-t.e0)/t.denom);
  const linear=.18*(x<=1?x:x**t.exponent)**contrast*gain;
  const out=linear<=SCAN_SHOULDER?linear:SCAN_SHOULDER+(1-SCAN_SHOULDER)*(-Math.expm1(-(linear-SCAN_SHOULDER)/(1-SCAN_SHOULDER)));
  return clamp(linearToSrgb(out));
 });
}

function renderPixel(film,scan,levels,settings,ref){let d=densities(film,levels.map(srgbToLinear),settings.ev||0);const grain=settings.grain||0,noise=settings.noise||0;d=d.map((v,k)=>v+grain*noise*(k===1?1:.85));let scanned=scan(d);if(settings.negative)return scanned.map(v=>clamp(linearToSrgb(10**(-v))));return positive(scanned,ref,settings.contrast??1,settings.scanEV||0);}
// Scanner sampling bounds follow the gate dimensions and supported film classes.
function scannerSupportsFormat(key,format){
 if(!SCANNERS[key])return false;
 if(key==='ideal')return true;
 if(format==='45')return ['x1','x5','epson850'].includes(key);
 if(format==='810')return key==='epson850';
 return !!FILM_FORMATS[format];
}
function nativeCap(key,format){
 const s=SCANNERS[key];if(!s||!scannerSupportsFormat(key,String(format)))return Infinity;
 const mm=FILM_FORMATS[format].width,small=['35','half'].includes(String(format));
 if(small&&s.cap35)return Math.floor(s.cap35*mm/36);
 if(!s.dpi||format==='810')return Infinity;
 const dpi=format==='45'&&['x1','x5'].includes(key)?2040:s.dpi[small?0:1];
 return Math.floor(mm/25.4*dpi);
}
function grainNoise(x,y){let t=(Math.imul(x+1,374761393)+Math.imul(y+1,668265263))|0;t=Math.imul(t^(t>>>13),1274126177);return ((t^(t>>>16))>>>0)/4294967296*2-1;}
// Emulsion texture approximations, not measured batch-specific RMS/MTF. Pitch
// is effective dye-cloud/silver-grain correlation in mm (not crystal diameter).
// Two bands reproduce fine texture and modest clumping; the slower/finer stocks
// have less variance and smaller pitch. No scanner-specific color presets.
const EMULSION_STOCKS={
 Portra160:[.76,.011,.029,.055,.060],Portra400:[1,.014,.036,.080,.070],Portra800:[1.42,.018,.047,.105,.085],
 Ektar100:[.64,.009,.025,.055,.055],Gold200:[1.12,.014,.039,.100,.077],Ultramax400:[1.45,.018,.048,.110,.080],
 ProImage100:[.9,.012,.032,.075,.065],Pro400H:[.97,.013,.035,.070,.070],
 Fujicolor100:[.84,.011,.030,.070,.065],Fujifilm200:[1.13,.014,.039,.090,.075],Fujifilm400:[1.32,.016,.043,.095,.080],
 SuperiaPremium400:[1.18,.015,.040,.080,.075],AcrosII:[.7,.010,.027,.040,.050],TriX400:[1.60,.018,.049,.065,.075],
 Provia100F:[.65,.010,.028,.045,.055],Velvia50:[.60,.009,.024,.040,.053],Velvia100:[.66,.010,.027,.045,.056],
 EktachromeE100:[.72,.011,.029,.045,.056],FP100C:[.8,.012,.035,.055,.070],InstaxMini:[1.3,.016,.041,.055,.070],
};
function emulsionProfile(key,film){const p=EMULSION_STOCKS[key]||[1,.014,.036,.07,.07];return {amplitude:p[0],finePitch:p[1],coarsePitch:p[2],halation:p[3],halationSigma:p[4],mono:!!film.mono};}
// A summed-area grain tile permits exact averaging of its continuous piecewise
// constant field over a physical pixel footprint, including fractional cells.
// Two different coprime dimensions avoid coincident fine/coarse repetition.
const grainTiles=[];
function grainTile(band){
 if(grainTiles[band])return grainTiles[band];
 const W=band?1033:1021,H=band?1039:1031,stride=W+1,a=new Float64Array(stride*(H+1));
 const noise=(x,y)=>grainNoise((x+W)%W+band*1493,(y+H)%H+band*2459);
 for(let y=0;y<H;y++){let row=0;for(let x=0;x<W;x++){
  // Correlated neighboring subcells, unit RMS before footprint averaging.
  row+=(noise(x,y)+noise(x+1,y)+noise(x,y+1)+noise(x+1,y+1))*.8660254;
  a[(y+1)*stride+x+1]=a[y*stride+x+1]+row;
 }}
 const mean=a[H*stride+W]/(W*H);
 function prefix(x,y){const ix=Math.floor(x),iy=Math.floor(y),j=iy*stride+ix,fx=x-ix,fy=y-iy;
  const x1=Math.min(ix+1,W),y1=Math.min(iy+1,H);
  return (a[j]*(1-fx)+a[iy*stride+x1]*fx)*(1-fy)+(a[y1*stride+ix]*(1-fx)+a[y1*stride+x1]*fx)*fy;
 }
 function rect(x0,y0,x1,y1){return prefix(x1,y1)-prefix(x1,y0)-prefix(x0,y1)+prefix(x0,y0);}
 function average(x,y,dx,dy){
  // Rendered film dimensions remain well below the tile's physical extent per pixel.
  // Extremely coarse pixels average practically to zero.
  if(dx>=W||dy>=H)return 0;
  const x0=((x-dx/2)%W+W)%W,y0=((y-dy/2)%H+H)%H,x1=x0+dx,y1=y0+dy;
  const xx=Math.min(x1,W),yy=Math.min(y1,H);
  let n=rect(x0,y0,xx,yy);
  if(x1>W)n+=rect(0,y0,x1-W,yy);if(y1>H)n+=rect(x0,0,xx,y1-H);if(x1>W&&y1>H)n+=rect(0,0,x1-W,y1-H);
  return n/(dx*dy)-mean;
 }
 return grainTiles[band]={average};
}
function createEmulsionGrain(key,film,amount,dxMM,dyMM){
 if(!(amount>0))return d=>d;
 const p=emulsionProfile(key,film),fine=grainTile(0),coarse=grainTile(1);
 const fineCell=p.finePitch/2,coarseCell=p.coarsePitch/2,fx=Math.max(.12,dxMM/fineCell),fy=Math.max(.12,dyMM/fineCell),cx=Math.max(.12,dxMM/coarseCell),cy=Math.max(.12,dyMM/coarseCell),ranges=film.curves.map(c=>[Math.min(c[0],c.at(-1)),Math.max(c[0],c.at(-1))]);
 const amp=amount*p.amplitude;
 return (d,x,y)=>{
  const xx=x/fineCell,yy=y/fineCell,xc=x/coarseCell,yc=y/coarseCell;
  const f=fine.average(xx,yy,fx,fy),c=coarse.average(xc,yc,cx,cy);
  const common=.82*f+.50*c;
  // Density variance rises as development builds, and reduces toward saturation.
  function vary(v,k,n){const [lo,hi]=ranges[k],q=clamp((v-lo)/Math.max(.001,hi-lo)),response=.30+.95*2*Math.sqrt(q*(1-q));return Math.max(0,v+amp*response*n);}
  if(film.mono){const v=vary(d[0],0,common);return [v,v,v];}
  // Common grain dominates; small independent dye-cloud texture avoids RGB speckle.
  return [vary(d[0],0,common+.27*fine.average(xx+179,yy+251,fx,fy)),vary(d[1],1,common),vary(d[2],2,common+.27*fine.average(xx+331,yy+127,fx,fy))];
 };
}
// Physically local back-reflection approximation: bright scene exposure creates
// a spatially blurred latent-exposure spill before H-D conversion. Uniform
// fields are unchanged, hue follows red-layer dominance; no global color cast.
// Signal is in exposure-after-EV units, so it responds to exposure settings.
function halationSignal(e,gain){return Math.max(0,(.46*e[0]+.44*e[1]+.10*e[2])*gain-.65);}
function halationField(signal,w,h,sigmaPx){
 if(signal.length!==w*h)throw Error('Invalid emulsion exposure field');
 const a=new Float32Array(w*h*3);
 for(let i=0;i<signal.length;i++)a[i*3]=a[i*3+1]=a[i*3+2]=signal[i];
 blurTransmittance(a,w,h,sigmaPx);
 const out=new Float32Array(signal.length);for(let i=0;i<out.length;i++)out[i]=Math.max(0,a[i*3]-signal[i]);
 return out;
}
function sampleHalation(field,w,h,u,v){const x=clamp(u*w-.5,0,w-1),y=clamp(v*h-.5,0,h-1),i=Math.floor(x),j=Math.floor(y),ii=Math.min(i+1,w-1),jj=Math.min(j+1,h-1),fx=x-i,fy=y-j;return (field[j*w+i]*(1-fx)+field[j*w+ii]*fx)*(1-fy)+(field[jj*w+i]*(1-fx)+field[jj*w+ii]*fx)*fy;}
function applyHalation(e,spill,profile,gain){const h=spill*profile.halation/gain;if(!(h>0))return e;return profile.mono?e.map(v=>v+h*.5):[e[0]+h,e[1]+h*.24,e[2]+h*.06];}
function filmMTF50(film){if(!film.mtfG)return null;const {f,pct}=film.mtfG;for(let i=1;i<f.length;i++)if(pct[i]<=50&&pct[i-1]>50){const q=(50-pct[i-1])/(pct[i]-pct[i-1]);return Math.exp(Math.log(f[i-1])+q*(Math.log(f[i])-Math.log(f[i-1])));}return null;}
// Photographic negative gates and precut paper dimensions. mm; long side first.
// Medium/large-format gate sizes are representative camera apertures, not nominal sheet dimensions.
function physical(name,w,h){return {name,width:w,height:h,w,h};}
const FILM_FORMATS={
 half:physical('半幅 · 24 × 18 mm',24,18),
 35:physical('135 · 36 × 24 mm',36,24),
 645:physical('120 · 6 × 4.5',56,41.5),
 66:physical('120 · 6 × 6',56,56),
 67:physical('120 · 6 × 7',69,56),
 69:physical('120 · 6 × 9',84,56),
 45:physical('4 × 5 大画幅（约）',120,96),
 810:physical('8 × 10 大画幅（约）',240,192),
};
const PAPER_SIZES={
 '4x6':physical('4 × 6 in',152.4,101.6),
 '5x7':physical('5 × 7 in',177.8,127),
 '6x8':physical('6 × 8 in',203.2,152.4),
 '8x10':physical('8 × 10 in',254,203.2),
 '8x12':physical('8 × 12 in',304.8,203.2),
 '10x12':physical('10 × 12 in',304.8,254),
 '11x14':physical('11 × 14 in',355.6,279.4),
 '12x16':physical('12 × 16 in',406.4,304.8),
 '16x20':physical('16 × 20 in',508,406.4),
 '20x24':physical('20 × 24 in',609.6,508),
 A4:physical('A4 · 297 × 210 mm',297,210),
 A3:physical('A3 · 420 × 297 mm',420,297),
};
// Representative enlarging lens focal lengths and nominal coverage classes.
const ENLARGER_LENSES={
 '50':{name:'50 mm · 135',focalLength:50,coverage:['half','35']},
 '80':{name:'80 mm · 6×6',focalLength:80,coverage:['half','35','645','66']},
 '105':{name:'105 mm · 6×9',focalLength:105,coverage:['half','35','645','66','67','69']},
 '150':{name:'150 mm · 4×5',focalLength:150,coverage:['half','35','645','66','67','69','45']},
 '210':{name:'210 mm · 4×5',focalLength:210,coverage:['half','35','645','66','67','69','45']},
 '300':{name:'300 mm · 8×10',focalLength:300,coverage:['half','35','645','66','67','69','45','810']}
};
function lensSupportsFormat(key,format){return ENLARGER_LENSES[key]?.coverage.includes(String(format))||false;}
function defaultLens(format='35'){return Object.keys(ENLARGER_LENSES).find(k=>lensSupportsFormat(k,format))||'50';}
function lensConjugates(key,magnification){const lens=ENLARGER_LENSES[key]||ENLARGER_LENSES['50'],m=clamp(Number(magnification)||8,.25,32),f=lens.focalLength,u=f*(1+1/m),v=f*(1+m);return {focalLength:f,negativeToLens:u,lensToPaper:v,negativeToPaper:u+v};}
function dimOf(entry,fallback){if(!entry)return fallback;const w=Number(entry.width??entry.w??entry[0]),h=Number(entry.height??entry.h??entry[1]);return Number.isFinite(w)&&w>0&&Number.isFinite(h)&&h>0?physical(entry.name||'自定尺寸',Math.max(w,h),Math.min(w,h)):fallback;}
function orientationPair(d,portrait){return portrait?[d.height,d.width]:[d.width,d.height];}
function projectionGeometry(o={}){
 const sw=Math.max(1,Number(o.sourceWidth??o.sourceW)||36),sh=Math.max(1,Number(o.sourceHeight??o.sourceH)||24),sourceAspect=sw/sh;
 const film=dimOf(typeof o.format==='object'?o.format:FILM_FORMATS[o.format??o.filmFormat],FILM_FORMATS[35]);
 const paper=dimOf(typeof o.paperSize==='object'?o.paperSize:PAPER_SIZES[o.paperSize],PAPER_SIZES['8x10']);
 const filmPortrait=o.filmOrientation==='portrait'||(o.filmOrientation!=='landscape'&&sourceAspect<1);
 const paperOrientation=o.orientation??o.paperOrientation??'auto',paperPortrait=paperOrientation==='portrait'||(paperOrientation!=='landscape'&&filmPortrait);
 const [filmWidth,filmHeight]=orientationPair(film,filmPortrait),[paperWidth,paperHeight]=orientationPair(paper,paperPortrait);
 const filmAspect=filmWidth/filmHeight,paperAspect=paperWidth/paperHeight;
 // The incoming digital photograph is centered and cropped to fill the physical gate.
 const cropW=Math.min(1,filmAspect/sourceAspect),cropH=Math.min(1,sourceAspect/filmAspect),sourceCrop={x:(1-cropW)/2,y:(1-cropH)/2,w:cropW,h:cropH};
 const fitMagnification=Math.min(paperWidth/filmWidth,paperHeight/filmHeight),fillMagnification=Math.max(paperWidth/filmWidth,paperHeight/filmHeight);
 const requested=Number(o.magnification),magnification=clamp(Number.isFinite(requested)&&requested>0?requested:fitMagnification,.25,32);
 const imageWidth=filmWidth*magnification,imageHeight=filmHeight*magnification,w=imageWidth/paperWidth,h=imageHeight/paperHeight;
 const offsetX=clamp(Number(o.offsetX??o.centerOffsetX)||0,-1,1),offsetY=clamp(Number(o.offsetY??o.centerOffsetY)||0,-1,1);
 const projectedRect={x:(1-w)/2+offsetX,y:(1-h)/2+offsetY,w,h};
 const visibleRect={x:clamp(projectedRect.x),y:clamp(projectedRect.y),w:Math.max(0,Math.min(1,projectedRect.x+w)-Math.max(0,projectedRect.x)),h:Math.max(0,Math.min(1,projectedRect.y+h)-Math.max(0,projectedRect.y))};
 const lensKey=lensSupportsFormat(o.lens,o.format??o.filmFormat)?String(o.lens):defaultLens(o.format??o.filmFormat);
 return {lensKey,...lensConjugates(lensKey,magnification),filmWidth,filmHeight,paperWidth,paperHeight,filmAspect,paperAspect,imageWidth,imageHeight,sourceWidth:sw,sourceHeight:sh,magnification,fitMagnification,fillMagnification,offsetX,offsetY,sourceCrop,projectedRect,visibleRect};
}
function mapPaperUV(g,u,v){const r=g.projectedRect,c=g.sourceCrop,tx=(u-r.x)/r.w,ty=(v-r.y)/r.h,inside=u>=0&&u<=1&&v>=0&&v<=1&&tx>=0&&tx<=1&&ty>=0&&ty<=1;return {u:c.x+clamp(tx)*c.w,v:c.y+clamp(ty)*c.h,inside};}
function outputSize(g,longEdge){const n=Math.max(1,Math.round(Number(longEdge)||1100)),m=Math.max(g.paperWidth,g.paperHeight);return {width:Math.max(1,Math.round(n*g.paperWidth/m)),height:Math.max(1,Math.round(n*g.paperHeight/m))};}
function proofRegion(r={}){
 const x=Number(r.x??r.x0??0),y=Number(r.y??r.y0??0),w=Number(r.w??r.width??(r.x1!==undefined?Number(r.x1)-x:1)),h=Number(r.h??r.height??(r.y1!==undefined?Number(r.y1)-y:1));
 if(![x,y,w,h].every(Number.isFinite))return {x:0,y:0,w:1,h:1};
 const x0=clamp(Math.min(x,x+w)),x1=clamp(Math.max(x,x+w)),y0=clamp(Math.min(y,y+h)),y1=clamp(Math.max(y,y+h));
 // Empty pointer gesture is a full sheet selection, rather than a zero-area sample.
 if(x1-x0<1e-4||y1-y0<1e-4)return {x:0,y:0,w:1,h:1};return {x:x0,y:y0,w:x1-x0,h:y1-y0};
}
function regionUV(r,u,v){return {u:r.x+clamp(u)*r.w,v:r.y+clamp(v)*r.h};}
// Fixed-aperture thin-lens approximation. -1..1 is a relative focal error of ±2 mm
// between the negative plane and the in-focus conjugate. Image plane displacement ≈ m²δ,
// circle of confusion diameter ≈ |m²δ|/[N(1+m)]; approximate its disc by Gaussian σ=d/4.
// The neutral setting is exactly zero (no simulated aberration or diffraction).
function focusSigmaMM(o,g){const error=Number(o.focusOffsetMM),delta=Number.isFinite(error)?error:2*clamp(Number(o.focus)||0,-1,1),m=g.magnification??(Number(o.magnification)||8),N=Math.max(1,Number(o.aperture)||8);return Math.abs(delta)*m*m/(4*N*(1+m));}
function focusSigmaFraction(o,g){return focusSigmaMM(o,g)/Math.max(g.paperWidth,g.paperHeight);}
function focusSigmaPx(o,g,w,h){return focusSigmaMM(o,g)*(.5*(w/g.paperWidth+h/g.paperHeight));}
function blurTransmittance(data,w,h,sigma){
 if(!(sigma>.05)||!Number.isFinite(sigma))return data;
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||data.length!==w*h*3)throw Error('Invalid optical transmission buffer');
 // In-place RGB transmission buffer, one equally sized scratch array. For small
 // σ, directly convolve the sampled Gaussian. For larger σ, convolve three
 // odd-width box kernels whose combined variance approximates σ². Sliding
 // windows make runtime linear in image pixels, independent of large radius.
 // The finite rendered sheet repeats its edge samples, no wraparound.
 const tmp=new Float32Array(w*h*3),N=w*3;
 if(sigma<=1.2){
  const r=Math.max(1,Math.ceil(3*sigma)),k=Float64Array.from({length:2*r+1},(_,i)=>Math.exp(-.5*((i-r)/sigma)**2)),sum=k.reduce((a,b)=>a+b,0);for(let i=0;i<k.length;i++)k[i]/=sum;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){let r0=0,g0=0,b0=0;for(let t=-r;t<=r;t++){const j=(y*w+clamp(x+t,0,w-1))*3,weight=k[t+r];r0+=weight*data[j];g0+=weight*data[j+1];b0+=weight*data[j+2];}const i=(y*w+x)*3;tmp[i]=r0;tmp[i+1]=g0;tmp[i+2]=b0;}
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){let r0=0,g0=0,b0=0;for(let t=-r;t<=r;t++){const j=(clamp(y+t,0,h-1)*w+x)*3,weight=k[t+r];r0+=weight*tmp[j];g0+=weight*tmp[j+1];b0+=weight*tmp[j+2];}const i=(y*w+x)*3;data[i]=r0;data[i+1]=g0;data[i+2]=b0;}
  return data;
 }
 const passes=3,ideal=Math.sqrt(12*sigma*sigma/passes+1);let wl=Math.floor(ideal);if(!(wl&1))wl--;wl=Math.max(1,wl);
 const wu=wl+2,m=Math.round((12*sigma*sigma-passes*wl*wl-4*passes*wl-3*passes)/(-4*wl-4)),radii=Array.from({length:passes},(_,i)=>((i<clamp(m,0,passes)?wl:wu)-1)/2);
 // A line's initial sum includes any replicated sample counts algebraically, so
 // even a window wider than the image costs at most one line to initialize.
 function boxPass(src,dst,lines,len,lineStep,pixelStep,r){
  const factor=1/(2*r+1),n=Math.min(r,len-1),tail=Math.max(0,r-len+1);
  for(let l=0;l<lines;l++){
   const start=l*lineStep,last=start+(len-1)*pixelStep;
   let sr=src[start]*(r+1)+src[last]*tail,sg=src[start+1]*(r+1)+src[last+1]*tail,sb=src[start+2]*(r+1)+src[last+2]*tail;
   for(let j=1;j<=n;j++){const i=start+j*pixelStep;sr+=src[i];sg+=src[i+1];sb+=src[i+2];}
   for(let q=0;q<len;q++){
    const i=start+q*pixelStep;dst[i]=sr*factor;dst[i+1]=sg*factor;dst[i+2]=sb*factor;
    if(q+1<len){const add=start+Math.min(q+r+1,len-1)*pixelStep,sub=start+Math.max(q-r,0)*pixelStep;sr+=src[add]-src[sub];sg+=src[add+1]-src[sub+1];sb+=src[add+2]-src[sub+2];}
   }
  }
 }
 for(const r of radii){if(!r)continue;boxPass(data,tmp,h,w,N,3,r);boxPass(tmp,data,w,h,3,N,r);}
 return data;
}
// Color paper H-D response: original Kodak E-4070 path, plus hand-read monotonic
// curve points from Kodak E-4021 p7 and the AF3-212E laser/CP-48S chart p4.
// Data are approximate readings, not claims of batch calibration, absolute lux,
// spectral matrix, or equivalence of laser and bulb illumination.
const PAPER={x:[-3,-2.2,-2,-1.8,-1.65,-1.5,-1.4,-1.3,-1.2,-1.1,-1,-.9,-.8,-.7,-.5,-.25,0],
 curves:[[.11,.11,.13,.21,.39,.70,1.02,1.42,1.85,2.20,2.45,2.61,2.70,2.73,2.76,2.76,2.76],[.08,.08,.09,.16,.34,.66,.98,1.38,1.81,2.15,2.34,2.44,2.49,2.51,2.53,2.53,2.53],[.07,.07,.08,.14,.31,.63,.95,1.35,1.78,2.12,2.30,2.39,2.42,2.44,2.45,2.45,2.45]]};
const PORTRA_PAPER={x:[-3,-2.5,-2.25,-2,-1.75,-1.5,-1.25,-1,-.75,-.5,-.25,-.14,0],
 curves:[[.09,.09,.12,.19,.43,.96,1.70,2.35,2.52,2.59,2.64,2.66,2.66],[.09,.09,.12,.19,.41,.93,1.67,2.30,2.43,2.47,2.49,2.49,2.49],[.09,.09,.12,.19,.40,.91,1.64,2.26,2.38,2.42,2.43,2.43,2.43]]};
const SUPRA_PAPER={x:[-3,-2.5,-2.25,-2,-1.75,-1.5,-1.35,-1.25,-1.15,-1,-.75,-.5,-.25,-.14,0],
 curves:[[.09,.09,.09,.10,.23,.52,.91,1.28,1.70,2.11,2.48,2.60,2.65,2.64,2.64],[.09,.09,.09,.10,.22,.50,.88,1.23,1.62,2.01,2.42,2.55,2.57,2.57,2.57],[.09,.09,.09,.10,.21,.48,.84,1.19,1.55,1.94,2.37,2.49,2.50,2.50,2.50]]};
// Slight negative trace ripple at plateau is clamped monotonically at extraction.
SUPRA_PAPER.curves[0][12]=2.64;

const CRYSTAL_PAPER={x:[-1.05,-1,-.75,-.5,-.25,0,.25,.5,.75,1,1.05],
 curves:[[.09,.09,.11,.17,.45,1.05,1.77,2.22,2.48,2.64,2.68],[.08,.08,.10,.15,.44,1.09,1.82,2.26,2.45,2.51,2.51],[.05,.05,.06,.12,.39,1.02,1.75,2.20,2.43,2.47,2.47]]};
// Silver paper chart data: hand-read representative curves of Ilford RC Deluxe
// (Oct 2020, p3 bottom pair) and FB Classic (Oct 2013, p2). Different relative
// log origins and ISO P speeds are explicitly calibrated per grade, not absolute light.
const rcX=[0,1.5,1.75,2,2.15,2.25,2.4,2.5,2.65,2.8,3,3.25,3.5,4,4.1];
const RC_GRADES={
 '00':[.055,.055,.15,.45,.62,.75,.86,.98,1.18,1.38,1.65,1.91,2.04,2.08,2.10],
 '0':[.055,.055,.13,.44,.61,.75,.90,1.03,1.27,1.49,1.82,2.00,2.07,2.10,2.11],
 '1':[.055,.055,.12,.43,.63,.78,.98,1.18,1.49,1.77,2.00,2.07,2.09,2.11,2.12],
 '2':[.055,.055,.11,.42,.64,.82,1.10,1.36,1.74,1.98,2.04,2.08,2.11,2.12,2.12],
 '3':[.055,.055,.10,.40,.66,.86,1.29,1.63,1.98,2.04,2.08,2.10,2.12,2.12,2.12],
 '4':[.055,.055,.057,.08,.20,.39,.81,1.17,1.65,1.96,2.06,2.10,2.12,2.13,2.13],
 '5':[.055,.055,.055,.06,.11,.23,.65,1.12,1.71,2.01,2.07,2.11,2.13,2.13,2.13],
};
const fbX=[0,.25,.5,.625,.75,.875,1,1.125,1.25,1.375,1.5,1.625,1.75,2,2.25,2.5];
const FB_GRADES={
 '00':[.02,.08,.31,.45,.62,.80,.99,1.14,1.25,1.36,1.48,1.59,1.69,1.95,2.06,2.07],
 '0':[.02,.06,.29,.44,.62,.81,1.00,1.15,1.34,1.48,1.66,1.80,1.92,2.06,2.08,2.08],
 '1':[.02,.055,.28,.43,.63,.82,1.05,1.30,1.56,1.84,1.99,2.05,2.08,2.09,2.10,2.10],
 '2':[.02,.045,.26,.42,.65,.89,1.21,1.58,1.88,2.00,2.04,2.06,2.08,2.10,2.10,2.10],
 '3':[.02,.035,.24,.40,.66,1.11,1.68,1.98,2.04,2.06,2.08,2.08,2.09,2.10,2.10,2.10],
 '4':[.02,.02,.03,.09,.30,.64,1.02,1.56,1.91,2.04,2.07,2.08,2.08,2.09,2.09,2.09],
 '5':[.02,.02,.02,.04,.19,.52,.97,1.53,1.92,2.05,2.08,2.09,2.09,2.10,2.10,2.10],
};
const PAPER_PROFILES={
 endura:{name:'Kodak PROFESSIONAL ENDURA Premier',mono:false,process:'RA-4',source:'Kodak E-4070 p.4',url:'https://business.kodakmoments.com/sites/default/files/files/products/paper-endura-techpub-e4070.pdf',notes:'Status A，0.5 s / RA-4 35°C 45 s；手读近似。',...PAPER},
 portraEndura:{name:'Kodak PORTRA ENDURA',mono:false,process:'RA-4',source:'Kodak E-4021 (2008) p.7 上图 F002_1274AC',url:'https://125px.com/docs/paper/kodak/e4021.pdf',notes:'低反差，光学曝光 0.5 s / RA-4 35°C 45 s Status A；手读近似。',...PORTRA_PAPER},
 supraEndura:{name:'Kodak SUPRA ENDURA',mono:false,process:'RA-4',source:'Kodak E-4021 (2008) p.7 下图 F002_1275AC',url:'https://125px.com/docs/paper/kodak/e4021.pdf',notes:'较高反差，光学曝光 0.5 s / RA-4 35°C 45 s Status A；手读近似。',...SUPRA_PAPER},
 crystal:{name:'Fujicolor Crystal Archive DP II · 实验',mono:false,process:'CP-48S / RA-4',experimental:true,source:'Fujifilm AF3-212E (2005) p.4 曲线 15',url:'https://www.allprints.it/files_download/Crystal_Archive_Paper_DP_II.pdf',notes:'原图为激光曝光、CP-48S、Status A；数字专用相纸，光学放大机仅使用该相对曲线作实验代理，非光学实测。',...CRYSTAL_PAPER},
 ilfordRC:{name:'ILFORD MULTIGRADE RC DELUXE (Gen 5)',mono:true,process:'黑白相纸显影',source:'ILFORD MULTIGRADE RC PAPERS (Oct 2020) p.2、p.3',url:'https://www.ilfordphoto.com/wp/wp-content/uploads/2021/01/MULTIGRADE-RC-Papers-J20.pdf',notes:'按厂商新 RC DELUXE 图手读各反差等级；ISO P240/220 相对速度；非精确曲线校准。',gradeX:rcX,grades:RC_GRADES,ranges:{'00':160,'0':130,'1':110,'2':90,'3':70,'4':60,'5':50},speeds:{'00':240,'0':240,'1':240,'2':240,'3':240,'4':220,'5':220}},
 ilfordFB:{name:'ILFORD MULTIGRADE FB CLASSIC',mono:true,process:'黑白相纸显影',source:'ILFORD MULTIGRADE FB CLASSIC (Oct 2013) p.1、p.2',url:'https://www.ilfordphoto.com/amfile/file/download/file/1748/product/732/',notes:'光面纤维纸，MULTIGRADE 1+9 20°C 2 min；按厂商图手读各等级，ISO P230/210 作为相对速度。',gradeX:fbX,grades:FB_GRADES,ranges:{'00':170,'0':140,'1':110,'2':95,'3':80,'4':60,'5':50},speeds:{'00':230,'0':230,'1':230,'2':230,'3':230,'4':210,'5':210}},
};
const PAPER_MID=-Math.log10(.18);
function paperProfile(o={}){if(typeof o==='string')return PAPER_PROFILES[o]||PAPER_PROFILES.endura;return PAPER_PROFILES[o.paperKey]||PAPER_PROFILES[o.mono?'ilfordRC':'endura'];}
function gradeKey(p,o){const key=String(o?.grade??'2');return p.grades?.[key]?key:'2';}
const paperCalibration=new Map();
function paperCalibrationFor(p,o){
 const grade=p.mono?gradeKey(p,o):'',cacheKey=p.name+' '+grade;
 if(!paperCalibration.has(cacheKey)){
  const x=p.mono?p.gradeX:p.x,curves=p.mono?[p.grades[grade]]:p.curves;
  paperCalibration.set(cacheKey,{x,curves,refs:curves.map(c=>interp(c,x,PAPER_MID)),speed:p.mono?(p.speeds[grade]||240)/240:1});
 }
 return paperCalibration.get(cacheKey);
}
function paperCurveDensity(p,o,channel,logRelative){const k=paperCalibrationFor(p,o),i=p.mono?0:channel;return interp(k.x,k.curves[i],k.refs[i]+logRelative);}
function paperCurves(o={}){if(typeof o==='string')o={paperKey:o};const p=paperProfile(o),k=paperCalibrationFor(p,o),x=Array.from({length:81},(_,i)=>(i-40)/20);return {name:p.name,mono:p.mono,source:p.source,url:p.url,notes:p.notes,labels:p.mono?['Density']:['R','G','B'],x,curves:k.curves.map((_,i)=>x.map(v=>paperCurveDensity(p,o,i,v))),dmin:k.curves.map(c=>c[0]),dmax:k.curves.map(c=>c.at(-1)),speed:k.speed,isoRange:p.mono?p.ranges[gradeKey(p,o)]:null};}
function paperUnexposed(o={}){const p=paperProfile(o),k=paperCalibrationFor(p,o),result=k.curves.map(c=>clamp(linearToSrgb(10**(-c[0]))));return p.mono?[result[0],result[0],result[0]]:result;}
// Relative optical exposure at fixed lens f-number, normalized at 8× enlargement.
function enlargerFactor(o){const m=clamp(Number(o.magnification)||8,.25,32);return (9/(1+m))**2;}
const HEAD_REFERENCES={legacy:[0,40,50],portraPaper:[0,60,45],kodakFilm:[0,70,75],studio:[0,80,80]};
const ENLARGER_HEADS={
 beseler45s:{name:'Beseler Dichro 45S',short:'DICHRO 45S',max:[200,200,200],scale:1,unit:'CC',coverage:['half','35','645','66','67','69','45']},
 durst605:{name:'Durst CLS 605',short:'CLS 605',max:[130,130,130],scale:5/3,unit:'刻度',coverage:['half','35','645','66']},
 jobo7700:{name:'JOBO C 7700',short:'C 7700',max:[200,170,200],scale:1,unit:'CC',coverage:['half','35','645','66','67']},
 generic:{name:'通用二向色灯头',short:'COLOR HEAD',max:[200,200,200],scale:1,unit:'CC',coverage:Object.keys(FILM_FORMATS)}
};
function headProfile(o){return ENLARGER_HEADS[typeof o==='string'?o:o?.headRef]||{name:'通用二向色灯头',short:'COLOR HEAD',max:[120,120,120],scale:1,unit:'CC',coverage:Object.keys(FILM_FORMATS)};}
function headReference(o){const h=ENLARGER_HEADS[o?.headRef];return h?[0,80/h.scale,80/h.scale]:HEAD_REFERENCES[o?.headRef]||HEAD_REFERENCES.legacy;}
function headSupportsFormat(key,format){return headProfile(key).coverage.includes(String(format));}
function paperFactors(o){const aperture=(8/Math.max(1,Number(o.aperture)||8))**2*enlargerFactor(o);return o.method==='rgb'?[o.r??2.4,o.g??3.3,o.b??4.9].map((v,k)=>Math.max(0,v/[2.4,3.3,4.9][k])*aperture):[o.c??0,o.m??headReference(o)[1],o.y??headReference(o)[2]].map((v,k)=>Math.max(0,(o.time??10)/10)*aperture*10**(-(v-headReference(o)[k])*headProfile(o).scale/100));}
function paperPixel(d,ref,o={},localSeconds=0){
 const p=paperProfile(o),k=paperCalibrationFor(p,o),flash=Math.max(0,Number(o.preflash)||0)/10*(8/Math.max(1,Number(o.aperture)||8))**2*enlargerFactor(o);
 if(p.mono){
  const tr=.5*10**(-d[1])+.5*10**(-d[2]),trref=.5*10**(-ref[1])+.5*10**(-ref[2]);
  const h=Math.max(1e-12,((o.time??10)+localSeconds)/10*(8/Math.max(1,Number(o.aperture)||8))**2*enlargerFactor(o)*k.speed*tr/Math.max(1e-12,trref)+flash*k.speed);
  const v=clamp(linearToSrgb(10**(-interp(k.x,k.curves[0],k.refs[0]+Math.log10(h)))));return [v,v,v];
 }
 const factors=paperFactors(o),local=Math.max(0,1+localSeconds/Math.max(.1,o.method==='rgb'?(o.r??2.4)+(o.g??3.3)+(o.b??4.9):(o.time??10)));
 return d.map((v,i)=>{let h=factors[i]*local*10**(ref[i]-v)+flash,logh=k.refs[i]+Math.log10(Math.max(1e-12,h));return clamp(linearToSrgb(10**(-interp(k.x,k.curves[i],logh))));});
}
const rgbToXYZ=([r,g,b])=>[.4124564*r+.3575761*g+.1804375*b,.2126729*r+.7151522*g+.0721750*b,.0193339*r+.1191920*g+.9503041*b];
const xyzToRGB=([x,y,z])=>[3.2404542*x-1.5371385*y-.4985314*z,-.969266*x+1.8760108*y+.041556*z,.0556434*x-.2040259*y+1.0572252*z];
function filmExposure(fkey,xyz,spectral){const entry=spectral?.films[fkey];return (entry?entry.matrix.map(row=>row[0]*xyz[0]+row[1]*xyz[1]+row[2]*xyz[2]):xyzToRGB(xyz)).map(v=>Math.max(0,v));}
function maskSeconds(masks,x,y,aspect){let sum=0;for(const m of masks){let q=Infinity;for(const pt of m.points)q=Math.min(q,Math.hypot((x-pt[0])*aspect,y-pt[1])/m.radius);let v=clamp((1-q)/m.feather);sum+=m.seconds*v*v*(3-2*v)}return sum;}
const api={PAPER,PAPER_PROFILES,FILM_FORMATS,PAPER_SIZES,ENLARGER_LENSES,lensSupportsFormat,defaultLens,lensConjugates,projectionGeometry,mapPaperUV,outputSize,proofRegion,regionUV,focusSigmaMM,focusSigmaFraction,focusSigmaPx,blurTransmittance,paperProfile,paperCurves,paperUnexposed,enlargerFactor,paperFactors,headReference,headProfile,headSupportsFormat,ENLARGER_HEADS,paperPixel,rgbToXYZ,xyzToRGB,filmExposure,maskSeconds,SCANNERS,clamp,srgbToLinear,linearToSrgb,interp,densities,scanModel,positive,makeScanTone,positiveCalibrated,renderPixel,quantizedDensity,scannerSupportsFormat,nativeCap,grainNoise,emulsionProfile,createEmulsionGrain,halationSignal,halationField,sampleHalation,applyHalation,filmMTF50};
root.FilmLab=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
