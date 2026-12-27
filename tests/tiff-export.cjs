/* SPDX-License-Identifier: GPL-3.0-or-later */
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process');
const T=require('../src/tiff-export.js');
function decode(bytes){
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const le=dv.getUint16(0,false)===0x4949;
  assert.equal(dv.getUint16(2,le),42);
  const offset=dv.getUint32(4,le),n=dv.getUint16(offset,le),tags=new Map(),types={2:1,3:2,4:4,5:8,7:1};
  for(let i=0;i<n;i++){
    const p=offset+2+i*12,tag=dv.getUint16(p,le),type=dv.getUint16(p+2,le),num=dv.getUint32(p+4,le);
    if(!types[type])continue;
    const len=num*types[type],q=len<=4?p+8:dv.getUint32(p+8,le);
    assert(q+len<=bytes.length);
    const vals=type===3?Array.from({length:num},(_,j)=>dv.getUint16(q+j*2,le)):type===4?Array.from({length:num},(_,j)=>dv.getUint32(q+j*4,le)):type===5?Array.from({length:num},(_,j)=>[dv.getUint32(q+j*8,le),dv.getUint32(q+j*8+4,le)]):bytes.slice(q,q+len);
    tags.set(tag,{type,num,vals});
  }
  const v=id=>tags.get(id).vals;
  assert.equal(v(259)[0],1);assert.deepEqual(v(258),[16,16,16]);assert.equal(v(262)[0],2);assert.equal(v(277)[0],3);
  assert.equal(v(284)[0],1);
  const pixels=new Uint16Array(v(256)[0]*v(257)[0]*3);let i=0;
  v(273).forEach((start,k)=>{for(let p=start;p<start+v(279)[k];p+=2)pixels[i++]=dv.getUint16(p,le)});
  assert.equal(i,pixels.length);
  return {tags,pixels,le};
}
const input=new Uint16Array([0,1,2,3,4,5,255,256,257,258,259,260,65534,65533,65532,65535,4369,4370]);
const bytes=T.encodeRGB16(3,2,input,{dpi:360.125});
const d=decode(bytes);
assert.deepEqual(d.pixels,input);assert.equal(d.le,true);
assert.deepEqual(d.tags.get(282).vals,[[360125,1000]]);
assert.deepEqual(d.tags.get(283).vals,[[360125,1000]]);
assert.deepEqual(d.tags.get(339).vals,[1,1,1]);
assert.equal(d.tags.get(274).vals[0],1);
assert.equal(d.tags.get(296).vals[0],2);
const profile=d.tags.get(34675).vals;
const pdv=new DataView(profile.buffer,profile.byteOffset,profile.byteLength);
assert.equal(pdv.getUint32(0,false),profile.length);
assert.equal(Buffer.from(profile.slice(36,40)).toString('ascii'),'acsp');
assert.equal(Buffer.from(profile.slice(16,20)).toString('ascii'),'RGB ');
assert.equal(Buffer.from(profile.slice(20,24)).toString('ascii'),'XYZ ');
const ptag=name=>{for(let i=0;i<pdv.getUint32(128);i++){const p=132+12*i;if(Buffer.from(profile.slice(p,p+4)).toString('ascii')===name)return [pdv.getUint32(p+4),pdv.getUint32(p+8)]}throw Error('missing ICC tag '+name)};
const [trc]=ptag('rTRC');assert.equal(pdv.getUint32(trc+8),4096);assert.equal(pdv.getUint16(trc+12),0);assert.equal(pdv.getUint16(trc+12+2*4095),65535);
const mid=pdv.getUint16(trc+12+2*2048)/65535;assert(Math.abs(mid-.21416)<.001);
assert.deepEqual(ptag('rTRC'),ptag('gTRC'));assert.deepEqual(ptag('rTRC'),ptag('bTRC'));
const lin=decode(T.encodeRGB16(3,2,input,{colorSpace:'linear-srgb'}));assert.deepEqual(lin.pixels,input);assert.notDeepEqual(lin.tags.get(34675).vals,profile);
const padded=new Uint16Array(input.length+2);padded.set(input,1);
assert.deepEqual(decode(T.encodeRGB16(3,2,padded.subarray(1,-1))).pixels,input);
assert.throws(()=>T.encodeRGB16(0,2,input),RangeError);
assert.throws(()=>T.encodeRGB16(2**30,2**30,input),RangeError);
assert.throws(()=>T.encodeRGB16(3,2,new Uint8Array(18)),TypeError);
assert.throws(()=>T.encodeRGB16(3,2,input,{maxBytes:32}),RangeError);
assert.throws(()=>T.encodeRGB16(3,2,input,{dpi:0}),RangeError);
assert.throws(()=>T.encodeRGB16(3,2,input,{colorSpace:'bad'}),TypeError);
assert.equal(T.blobRGB16(3,2,input).type,'image/tiff');
const big=Uint16Array.from({length:300*700*3},(_,i)=>(i*17+45)%65536);
const large=T.encodeRGB16(300,700,big),ld=decode(large);
assert(ld.tags.get(273).num>1);assert.deepEqual(ld.pixels,big);
// Validate actual independent libtiff decode + re-encode, including endian
// conversion, strip boundaries and all 16-bit values. Optional on other hosts.
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'filmlab-tiff-'));
try {
  const a=path.join(tmp,'export.tif'),b=path.join(tmp,'roundtrip.tif');
  fs.writeFileSync(a,large);
  let r=cp.spawnSync('tiffinfo',['-D',a],{encoding:'utf8'});
  if(!r.error){
    assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/Bits\/Sample: 16/);assert.match(r.stdout,/RGB color/);assert.match(r.stdout,/ICC Profile:/);
    r=cp.spawnSync('tiffcp',['-B','-c','none','-r','17',a,b],{encoding:'utf8'});
    if(!r.error){
      assert.equal(r.status,0,r.stderr);const round=decode(fs.readFileSync(b));assert.equal(round.le,false);assert.deepEqual(round.pixels,big);
      console.log('PASS independent libtiff big-endian decode/repack preserves 630,000 16-bit samples');
    }
  } else console.log('SKIP optional libtiff CLI validation (not installed)');
  // Independent LittleCMS ICC profile validation via embedded-profile conversion.
  const converted=path.join(tmp,'srgb.tif'),convertedRaw=path.join(tmp,'srgb-raw.tif');
  r=cp.spawnSync('tificc',['-w16','-o*sRGB','-t1','-c0',a,converted],{encoding:'utf8'});
  if(!r.error){
    assert.equal(r.status,0,r.stderr);
    const repack=cp.spawnSync('tiffcp',['-c','none','-p','contig',converted,convertedRaw],{encoding:'utf8'});
    if(!repack.error){
      assert.equal(repack.status,0,repack.stderr);const check=decode(fs.readFileSync(convertedRaw)).pixels;let worst=0,sum=0;
      for(let i=0;i<big.length;i++){const delta=Math.abs(big[i]-check[i]);worst=Math.max(worst,delta);sum+=delta;}
      // ICC fixed-point matrix and sampled TRC introduce small quantisation.
      assert(worst<=128);assert(sum/big.length<12);
      console.log('PASS LittleCMS sRGB transform max '+worst+'/65535, mean '+(sum/big.length).toFixed(3)+'/65535');
    }else console.log('PASS LittleCMS accepts generated embedded ICC profile');
  }
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
console.log('PASS 16-bit TIFF exact input samples, ICC color interpretation, DPI, multi-strip, and memory validation');
