/* SPDX-License-Identifier: GPL-3.0-or-later
 * FilmLab physical-negative import. All processing occurs locally.
 * RGB scanner/camera transmission is a proxy for dye density, not a recovered spectrum.
 */
(function (root) {
'use strict';
const clamp = (v,lo=0,hi=1)=>Math.min(hi,Math.max(lo,v));
const linear = v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
const encoded = v=>{v=clamp(v);return v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055;};
function dimensions(w,h,maxPixels=64000000){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<=0||h<=0||w>maxPixels||h>maxPixels||w*h>maxPixels)throw Error('图像尺寸过大或无效');
}
function bytesOf(source){if(source instanceof ArrayBuffer)return new Uint8Array(source);if(ArrayBuffer.isView(source))return new Uint8Array(source.buffer,source.byteOffset,source.byteLength);throw TypeError('TIFF 数据无效');}
function decodeTIFF(source,options={}){
 const bytes=bytesOf(source),v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),n=bytes.byteLength;
 if(n<8)throw Error('TIFF 文件不完整');
 const le=bytes[0]===73&&bytes[1]===73,be=bytes[0]===77&&bytes[1]===77;
 if(!le&&!be)throw Error('TIFF 字节序无效');
 function bounds(o,len){if(!Number.isSafeInteger(o)||!Number.isSafeInteger(len)||o<0||len<0||o+len>n)throw Error('TIFF 数据超出边界');}
 const u16=o=>{bounds(o,2);return v.getUint16(o,le);},u32=o=>{bounds(o,4);return v.getUint32(o,le);};
 if(u16(2)!==42)throw Error('仅支持经典 TIFF；BigTIFF 暂不支持');
 const ifd=u32(4),count=u16(ifd);bounds(ifd+2,count*12+4);
 const tags=new Map(),typeSize={1:1,3:2,4:4},wanted=new Set([256,257,258,259,262,273,274,277,278,279,284,317,339]);
 for(let i=0;i<count;i++){
  const e=ifd+2+12*i,tag=u16(e);if(!wanted.has(tag))continue;
  const typ=u16(e+2),c=u32(e+4),size=typeSize[typ];if(!size||c===0||c>1000000)throw Error('TIFF 标签 '+tag+' 无效');
  const offset=c*size<=4?e+8:u32(e+8);bounds(offset,c*size);
  const arr=Array.from({length:c},(_,j)=>size===1?bytes[offset+j]:size===2?u16(offset+2*j):u32(offset+4*j));tags.set(tag,arr);
 }
 const tag=(id,fallback)=>tags.get(id)||fallback||[],one=(id,fallback)=>tag(id,[fallback])[0];
 const width=one(256,0),height=one(257,0),compression=one(259,1),photo=one(262,2),samples=one(277,photo===2?3:1),bits=tag(258,[1]),planar=one(284,1),orientation=one(274,1),rows=one(278,height);
 dimensions(width,height,options.maxPixels);
 if(compression!==1)throw Error('仅支持无压缩 TIFF；请导出无压缩 16-bit RGB TIFF');
 if(![0,1,2].includes(photo)||photo===2&&samples<3||photo!==2&&samples<1||samples>4)throw Error('仅支持 RGB 或灰度 TIFF');
 if(bits.some(b=>b!==8&&b!==16)||bits.some(b=>b!==bits[0]))throw Error('仅支持同位深 8-bit / 16-bit 整数 TIFF');
 if(tag(339,[1]).some(x=>x!==1))throw Error('TIFF 必须为无符号整数采样');
 if(![1,2].includes(planar)||rows<=0||!Number.isInteger(rows)||orientation<1||orientation>8||one(317,1)!==1)throw Error('TIFF 布局、预测器或方向不受支持');
 const offsets=tag(273),lengths=tag(279);if(!offsets.length||offsets.length!==lengths.length)throw Error('缺少 TIFF strip 数据');
 const strips=Math.ceil(height/rows),stripsTotal=strips*(planar===2?samples:1);
 if(offsets.length<stripsTotal)throw Error('TIFF strip 数量不足');
 const sampleBytes=bits[0]/8,swap=orientation>=5,outW=swap?height:width,outH=swap?width:height;
 const pixels=new Uint16Array(outW*outH*3);
 const isLinear=options.linear!==undefined?!!options.linear:bits[0]===16;
 function srcPos(x,y,k){
  const strip=Math.floor(y/rows)+(planar===2?k*strips:0),inRow=y%rows;
  const local=sampleBytes*(planar===2?inRow*width+x:(inRow*width+x)*samples+k);
  if(local+sampleBytes>lengths[strip])throw Error('TIFF strip 数据不足');
  const offset=offsets[strip]+local;bounds(offset,sampleBytes);return sampleBytes===1?bytes[offset]/255:u16(offset)/65535;
 }
 function position(x,y){
  switch(orientation){case 1:return [x,y];case 2:return [width-1-x,y];case 3:return [width-1-x,height-1-y];case 4:return [x,height-1-y];
  case 5:return [y,x];case 6:return [height-1-y,x];case 7:return [height-1-y,width-1-x];case 8:return [y,width-1-x];}
 }
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const [xx,yy]=position(x,y),i=3*(yy*outW+xx);
  for(let k=0;k<3;k++){
   let t=srcPos(x,y,photo===2?k:0);if(photo===0)t=1-t;
   pixels[i+k]=Math.round(65535*clamp(isLinear?t:linear(t)));
  }
 }
 return {width:outW,height:outH,pixels,negativeRGB:true,encoding:'linear',format:'TIFF',bits:bits[0],inputEncoding:isLinear?'linear':'sRGB',cameraNative:false};
}
function fromImageData(img,options={}){
 if(!img?.data)throw Error('图像数据无效');const {width,height,data}=img;dimensions(width,height);
 if(data.length!==width*height*4)throw Error('需要 RGBA ImageData');
 const pixels=new Uint16Array(width*height*3),den=data instanceof Float32Array||data instanceof Float64Array?1:data instanceof Uint16Array?65535:255;
 for(let n=0;n<width*height;n++)for(let k=0;k<3;k++){const t=clamp(data[4*n+k]/den);pixels[n*3+k]=Math.round(65535*(options.linear?t:linear(t)));}
 return {width,height,pixels,negativeRGB:true,encoding:'linear',format:'browser RGB',inputEncoding:options.linear?'linear':'sRGB',cameraNative:false};
}
function fromRAW(img,M=root.FilmLab){
 if(!img||!img.pixels)throw Error('RAW 没有线性像素');dimensions(img.width,img.height);
 if(img.pixels.length!==img.width*img.height*3)throw Error('RAW 像素通道不一致');
 if(img.negativeRGB)return img;
 const native=!!img.native;
 if(!native&&!M?.xyzToRGB)throw Error('需要 XYZ→RGB 近似转换');
 let pixels=img.pixels;
 if(!native){
  pixels=new Uint16Array(img.pixels.length);
  for(let i=0;i<pixels.length;i+=3){
   const rgb=M.xyzToRGB(Array.from(img.pixels.subarray(i,i+3),x=>x/65535));
   for(let k=0;k<3;k++)pixels[i+k]=Math.round(65535*clamp(rgb[k]));
  }
 }
 return {...img,pixels,native:false,negativeRGB:true,encoding:'linear',format:'RAW',inputEncoding:'linear',cameraNative:native};
}
function sample(img,u,v){
 if(!img?.negativeRGB||!img.pixels||!Number.isFinite(u)||!Number.isFinite(v))throw Error('底片图像无效');
 const x=Math.min(img.width-1,Math.floor(clamp(u)*img.width)),y=Math.min(img.height-1,Math.floor(clamp(v)*img.height)),i=(y*img.width+x)*3;
 return [img.pixels[i]/65535,img.pixels[i+1]/65535,img.pixels[i+2]/65535];
}
function region(rect){
 if(!rect)return {x:0,y:0,w:1,h:1};
 let {x,y,w,h}=rect;if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)throw Error('取样区域无效');
 const x1=clamp(x),y1=clamp(y),x2=clamp(x+w),y2=clamp(y+h);
 if(x2<=x1||y2<=y1)throw Error('取样区域超出底片');return {x:x1,y:y1,w:x2-x1,h:y2-y1};
}
function crop(img,rect){
 if(!img?.negativeRGB||!img.pixels)throw Error('需要线性底片图像');
 const r=region(rect),x0=Math.min(img.width-1,Math.floor(r.x*img.width)),y0=Math.min(img.height-1,Math.floor(r.y*img.height)),x1=Math.min(img.width,Math.ceil((r.x+r.w)*img.width)),y1=Math.min(img.height,Math.ceil((r.y+r.h)*img.height)),width=x1-x0,height=y1-y0;
 dimensions(width,height);if(x0===0&&y0===0&&width===img.width&&height===img.height)return img;
 const pixels=new Uint16Array(width*height*3);
 for(let y=0;y<height;y++){const i=((y+y0)*img.width+x0)*3;pixels.set(img.pixels.subarray(i,i+width*3),y*width*3);}
 return {...img,width,height,pixels};
}

function gather(img,rect,max=12000){
 const r=region(rect),x0=Math.min(img.width-1,Math.floor(r.x*img.width)),y0=Math.min(img.height-1,Math.floor(r.y*img.height)),x1=Math.min(img.width,Math.ceil((r.x+r.w)*img.width)),y1=Math.min(img.height,Math.ceil((r.y+r.h)*img.height)),area=(x1-x0)*(y1-y0),step=Math.max(1,Math.ceil(Math.sqrt(area/max))),points=[];
 for(let y=y0;y<y1;y+=step)for(let x=x0;x<x1;x+=step){const i=(y*img.width+x)*3;points.push([img.pixels[i]/65535,img.pixels[i+1]/65535,img.pixels[i+2]/65535]);}
 if(!points.length)throw Error('找不到取样像素');return points;
}
function percentile(a,q){
 if(!a.length)throw Error('没有数据');const sorted=a.slice().sort((a,b)=>a-b),i=clamp(q)*(sorted.length-1),lo=Math.floor(i),hi=Math.ceil(i);return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);
}
const brightness=rgb=>Math.log(Math.max(1e-8,rgb[0]))+Math.log(Math.max(1e-8,rgb[1]))+Math.log(Math.max(1e-8,rgb[2]));
const coherentMedian=points=>points[0].map((_,k)=>percentile(points.map(v=>v[k]),.5));
function density(rgb,cal){
 return rgb.map((v,k)=>Math.max(0,-Math.log10(clamp(Math.max(1/65535,v)/Math.max(1/65535,cal.base[k]),1/65535,1))));
}
function calibrate(img,options={}){
 if(!img?.negativeRGB||!img.pixels)throw Error('需要线性底片图像');
 dimensions(img.width,img.height);const baseRect=options.baseRect?region(options.baseRect):null,imageRect=region(options.imageRect),all=gather(img,imageRect);
 let basePoints=baseRect?gather(img,baseRect,6000):all.slice().sort((a,b)=>brightness(b)-brightness(a)).slice(0,Math.max(1,Math.ceil(all.length*.015)));
 // Auto sample ranks *whole RGB pixels* by geometric luminance, not independent
 // channel extrema. An explicit clear-leader sample is always preferable.
 let base=coherentMedian(basePoints),distances=basePoints.map(p=>Math.hypot(...p.map((v,k)=>Math.log(Math.max(1/65535,v)/Math.max(1/65535,base[k])))));
 if(basePoints.length>=10){const threshold=percentile(distances,.8);basePoints=basePoints.filter((_,i)=>distances[i]<=threshold);base=coherentMedian(basePoints);}
 if(base.some(v=>v<.001))throw Error('片基取样太暗，需选择未曝光的透明片基');
 const relative=all.map(rgb=>density(rgb,{base})),dmax=[0,1,2].map(k=>percentile(relative.map(d=>d[k]),.99));
 const densityRange=clamp(percentile(dmax,.5),.1,4.5),baseSpread=basePoints.map(p=>Math.max(...p.map((v,k)=>Math.abs(Math.log10(Math.max(1/65535,v)/base[k]))))),warnings=[];
 if(!baseRect)warnings.push('自动片基估计：建议手动选透明片基');
 if(base.some(v=>v>.985))warnings.push('片基存在接近饱和通道，可能丢失橙罩信息');
 if(percentile(baseSpread,.9)>.08)warnings.push('片基取样亮度/颜色不均匀');
 if(Math.max(...dmax)<.15)warnings.push('底片密度范围较小，检查片基位置');
 return Object.freeze({base:Object.freeze(base),dmax:Object.freeze(dmax),densityRange,source:baseRect?'sampled':'estimated',rect:baseRect?Object.freeze(baseRect):null,imageRect:Object.freeze(imageRect),pixelsSampled:all.length,baseSampled:basePoints.length,warnings:Object.freeze(warnings)});
}
function legacyDensity(rgb,cal,film){const rel=density(rgb,cal),base=film?.curves?.map(c=>Number(c[0]))||[0,0,0];return rel.map((d,k)=>Math.max(0,Number.isFinite(base[k])?base[k]:0)+d);}
function positive(rgb,cal,opts={}){
 const dr=clamp(Number(cal.densityRange)||1,.1,4.5),g=clamp(Number(opts.gamma)||1,.1,10),contrast=clamp(Number(opts.contrast)||1,.1,5),e=clamp(Number(opts.exposure)||0,-10,10),white=1-10**(-1);
 return density(rgb,cal).map(d=>{
  // Transmission normalized by sampled film base; film density increases with
  // positive output. Shared roll range preserves relative channel separations.
  const y=clamp((1-10**(-d/dr))/white),p=clamp((y**contrast)*2**e);
  return encoded(p**(1/g));
 });
}
function previewRGB(rgb){return rgb.map(encoded);}
root.FilmLabNegative={decodeTIFF,fromRAW,fromImageData,sample,crop,calibrate,density,legacyDensity,positive,previewRGB};
if(typeof module!=='undefined'&&module.exports)module.exports=root.FilmLabNegative;
})(globalThis);
