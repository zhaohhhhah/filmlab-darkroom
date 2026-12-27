/* SPDX-License-Identifier: GPL-3.0-or-later */
const assert=require('node:assert/strict');
const N=require('../src/negative-import.js');
// Make an uncompressed RGB TIFF from exact integer samples, little/big endian,
// chunky/planar, multiple strips, orientations and optional grayscale.
function tiff({width,height,pixels,le=true,bits=16,photo=2,samples=3,planar=1,orientation=1,rows=2,compression=1}){
 const type={256:4,257:4,258:3,259:3,262:3,273:4,274:3,277:3,278:4,279:4,284:3,339:3};
 const stripsPerPlane=Math.ceil(height/rows),nstrips=stripsPerPlane*(planar===2?samples:1),sb=bits/8;
 const lengths=Array.from({length:nstrips},(_,i)=>Math.min(rows,height-(i%stripsPerPlane)*rows)*width*sb*(planar===2?1:samples));
 const tags={256:[width],257:[height],258:Array(samples).fill(bits),259:[compression],262:[photo],273:Array(nstrips).fill(0),274:[orientation],277:[samples],278:[rows],279:lengths,284:[planar],339:Array(samples).fill(1)};
 const entries=Object.entries(tags),ifd=8,auxStart=ifd+2+entries.length*12+4;
 let next=auxStart;
 for(const [tag,a] of entries){const bytes=type[tag]===3?2:4;if(a.length*bytes>4)next+=a.length*bytes;}
 const offsets=[];for(const length of lengths){offsets.push(next);next+=length;}tags[273]=offsets;
 const buf=new ArrayBuffer(next),view=new DataView(buf);view.setUint8(0,le?73:77);view.setUint8(1,le?73:77);view.setUint16(2,42,le);view.setUint32(4,ifd,le);view.setUint16(ifd,entries.length,le);
 let cursor=auxStart;
 Object.entries(tags).forEach(([id,a],i)=>{const e=ifd+2+12*i,typ=type[id],size=typ===3?2:4;view.setUint16(e,+id,le);view.setUint16(e+2,typ,le);view.setUint32(e+4,a.length,le);let o=e+8;if(size*a.length>4){view.setUint32(e+8,cursor,le);o=cursor;cursor+=size*a.length;}a.forEach((v,j)=>size===2?view.setUint16(o+2*j,v,le):view.setUint32(o+4*j,v,le));});
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)for(let k=0;k<samples;k++){
  const strip=Math.floor(y/rows)+(planar===2?k*stripsPerPlane:0),local=sb*(planar===2?(y%rows)*width+x:((y%rows)*width+x)*samples+k),i=offsets[strip]+local,value=pixels[(y*width+x)*samples+k];
  if(bits===16)view.setUint16(i,value,le);else view.setUint8(i,value);
 }
 return buf;
}
const width=5,height=3,raw=Uint16Array.from({length:width*height*3},(_,i)=>i*1379+100);
for(const le of [true,false])for(const planar of [1,2]){
 const img=N.decodeTIFF(tiff({width,height,pixels:raw,le,planar}));
 assert.equal(img.width,width);assert.equal(img.height,height);assert.deepEqual(img.pixels,raw);
 assert.equal(img.inputEncoding,'linear');assert.equal(img.bits,16);
}
let img=N.decodeTIFF(tiff({width,height,pixels:raw,orientation:6}));
assert.equal(img.width,height);assert.equal(img.height,width);
assert.deepEqual(Array.from(img.pixels.subarray(0,3)),Array.from(raw.subarray((height-1)*width*3,(height-1)*width*3+3)));
img=N.decodeTIFF(tiff({width:3,height:1,pixels:Uint8Array.of(0,128,255),bits:8,photo:1,samples:1}));
assert.equal(img.pixels[0],0);assert(Math.abs(img.pixels[3]-14146)<10);assert.equal(img.pixels[8],65535);
const white0=N.decodeTIFF(tiff({width:2,height:1,pixels:[0,65535],photo:0,samples:1}));
assert.deepEqual(Array.from(white0.pixels),[65535,65535,65535,0,0,0]);
assert.throws(()=>N.decodeTIFF(tiff({width,height,pixels:raw,compression:5})),/无压缩/);
assert.throws(()=>N.decodeTIFF(new Uint8Array(4)),/不完整/);
let broken=tiff({width,height,pixels:raw});assert.throws(()=>N.decodeTIFF(broken.slice(0,-2)),/边界|不足/);
// Photo-negative synthetic strips: a clear orange film base + grayscale
// density steps formed from constant full-spectrum ratio under the modeled sensor.
const w=100,h=80,base=[.88,.55,.22],data=new Uint16Array(w*h*3);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const i=(y*w+x)*3,d=y<8?0:.2+1.8*x/(w-1);
 for(let k=0;k<3;k++)data[i+k]=Math.round(base[k]*10**(-d)*65535);
}
img=N.decodeTIFF(tiff({width:w,height:h,pixels:data,rows:10}));
const c=N.calibrate(img,{baseRect:{x:.1,y:0,w:.8,h:.09},imageRect:{x:0,y:.1,w:1,h:.9}});
assert.equal(c.source,'sampled');assert(Object.isFrozen(c.base));assert(c.densityRange>1.95&&c.densityRange<=2.001);
c.base.forEach((v,k)=>assert(Math.abs(v-base[k])<1/65535));
const probe=N.sample(img,.5,.5),d=N.density(probe,c);assert(d.every(v=>Math.abs(v-1.109)<.002));
const p=N.positive(probe,c);assert(Math.max(...p)-Math.min(...p)<.001);assert(p.every(v=>v>.8&&v<.95));
assert(N.positive(N.sample(img,.9,.5),c)[0]>N.positive(N.sample(img,.1,.5),c)[0]);
const old=N.legacyDensity(probe,c,{curves:[[.1],[.25],[.4]]});assert(Math.abs(old[0]-d[0]-.1)<1e-12);
const estimate=N.calibrate(img);assert.equal(estimate.source,'estimated');estimate.base.forEach((v,k)=>assert(Math.abs(v-base[k])<1/65535));
const cropped=N.crop(img,{x:0,y:.1,w:1,h:.9});assert.equal(cropped.width,w);assert.equal(cropped.height,72);assert.deepEqual(cropped.pixels.subarray(0,3),img.pixels.subarray(8*w*3,8*w*3+3));assert.equal(N.crop(img,{x:0,y:0,w:1,h:1}),img);
const camera={width:1,height:1,pixels:Uint16Array.of(40000,20000,10000),native:true};
const native=N.fromRAW(camera);assert.equal(native.cameraNative,true);assert.equal(native.pixels,camera.pixels);
const xyz=N.fromRAW({...camera,native:false},{xyzToRGB:([a,b,c])=>[a,b,c]});assert.equal(xyz.cameraNative,false);assert.deepEqual(xyz.pixels,camera.pixels);
const ordinary=N.fromImageData({width:1,height:1,data:Uint8ClampedArray.of(255,128,0,255)});assert.equal(ordinary.pixels[0],65535);assert.equal(ordinary.pixels[2],0);assert(Math.abs(ordinary.pixels[1]-14146)<10);
console.log('PASS: baseline TIFF 8/16-bit, both endians, chunky/planar/multi-strip, orientation, local RGB/RAW, robust base sampling, exact density, crop and direct calibrated inversion');
