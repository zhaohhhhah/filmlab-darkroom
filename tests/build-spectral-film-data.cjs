/* SPDX-License-Identifier: GPL-3.0-or-later
 * Build compact CC BY-SA 4.0 response tables from the pinned public upstream
 * irradiance spectral LUT. No upstream executable code is run.
 */
const fs=require('fs'),crypto=require('crypto'),path=require('path'),assert=require('assert');
const root=path.resolve(__dirname,'..'),upstream=process.argv[2]||path.join(root,'../Spectral-Data/upstream'),manifest=JSON.parse(fs.readFileSync(path.join(upstream,'manifest.json')));
const pack=manifest.packs.find(p=>p.spektrafilm_version==='0.3.3');assert(pack&&pack.lut_hash==='565f4ec4');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const hashes={};function verified(rel){const expected=pack.files.find(f=>f.path===rel);assert(expected,'Manifest entry: '+rel);const b=fs.readFileSync(path.join(upstream,pack.base,rel));assert.equal(b.length,expected.size);assert.equal(hash(b),expected.sha256);hashes[rel]=expected.sha256;return b;}
const metadata=JSON.parse(verified('pack.json')),b=verified('spectra_lut.f32'),dv=new DataView(b.buffer,b.byteOffset,b.byteLength);
assert.equal(b.subarray(0,4).toString(),'SFS2');const nx=dv.getUint32(8,true),ny=dv.getUint32(12,true),W=dv.getUint32(16,true),format=dv.getUint32(20,true),idLength=dv.getUint32(28,true),offset=32+idLength;
assert.equal(nx,192);assert.equal(ny,192);assert.equal(W,81);assert.equal(format,1);assert.equal(b.length,offset+nx*ny*W*2);assert.equal(b.subarray(32,offset).toString(),pack.lut_id);
const D=JSON.parse(fs.readFileSync(path.join(root,'data/spectral-data.json'))),keys=Object.keys(D.filmMap),F=keys.length,CMF=metadata.cmfs;
const s=keys.map(key=>{const rel='profiles/'+D.filmMap[key]+'.json',p=JSON.parse(verified(rel));assert.deepEqual(p.data.log_sensitivity,D.profiles[D.filmMap[key]].data.log_sensitivity);return [0,1,2].map(k=>p.data.log_sensitivity.map(r=>Number.isFinite(r[k])?10**r[k]:0))});
function half(n){const sign=(n&0x8000)?-1:1,e=(n>>10)&31,f=n&1023;return e===0?sign*f*2**(-24):e===31?(f?NaN:sign*Infinity):sign*(1+f/1024)*2**(e-15);}
const samples=[],spectrum=new Float32Array(W);
for(let i=0;i<nx*ny;i++){let X=0,Y=0,Z=0;for(let w=0;w<W;w++){const q=half(dv.getUint16(offset+2*(i*W+w),true));assert(Number.isFinite(q)&&q>=0,'Invalid LUT spectrum');spectrum[w]=q;X+=q*CMF[w][0];Y+=q*CMF[w][1];Z+=q*CMF[w][2];}
  if(!(Y>1e-8&&X+Y+Z>1e-8))continue;const a=new Float32Array(F*3),sum=X+Y+Z;for(let f=0;f<F;f++)for(let k=0;k<3;k++){let e=0;for(let w=0;w<W;w++)e+=spectrum[w]*s[f][k][w];a[f*3+k]=e/Y;}samples.push({x:X/sum,y:Y/sum,a});}
assert(samples.length>1000);
const n=41,scale=10000,tables=Object.fromEntries(keys.map(k=>[k,[]]));let maxNearest=0;
// The source LUT indexes a nonrectangular colour map. Compute the actual
// chromaticity of each sampled spectrum and fit a uniform xy grid, avoiding
// undocumented assumptions about index order and triangular remapping.
for(let y=0;y<n;y++)for(let x=0;x<n;x++){
 const xx=x/(n-1),yy=y/(n-1),best=[1e9,1e9,1e9,1e9],idx=[0,0,0,0];
 for(let i=0;i<samples.length;i++){const t=samples[i],dx=t.x-xx,dy=t.y-yy,d=dx*dx+dy*dy;if(d<best[3]){let j=3;while(j>0&&d<best[j-1]){best[j]=best[j-1];idx[j]=idx[j-1];j--;}best[j]=d;idx[j]=i;}}
 maxNearest=Math.max(maxNearest,Math.sqrt(best[0]));const weight=best.map(d=>1/Math.max(1e-9,d)),ws=weight.reduce((a,b)=>a+b,0);
 for(let f=0;f<F;f++)for(let k=0;k<3;k++){let e=0;for(let i=0;i<4;i++)e+=weight[i]*samples[idx[i]].a[f*3+k]/ws;tables[keys[f]].push(Math.round(Math.min(10000,e)*scale));}
}
const output={attribution:'Derived from Spektrafilm spectra/profiles by Andrea Volpato and contributors (CC BY-SA 4.0); spectral upsampling data credited to Johannes Hanika. Original sources and attribution retained in data/LICENSE and data/spectral-data.json.',license:'https://creativecommons.org/licenses/by-sa/4.0/',upstream:'https://github.com/darktable-org/darktable-spektrafilm/tree/b15cfe18fb35ec15084f78c986b0ebc730338e6e',source:'https://github.com/andreavolpato/spektrafilm',packId:pack.lut_id,packHash:pack.lut_hash,sourceHashes:hashes,changes:'2026-12-27: derived per-stock three-layer excitation per unit CIE Y by integrating the pinned irradiance LUT with profile spectral sensitivities. CIE xy measured numerically, 4 nearest weighted spectra projected to a uniform xy grid including nearest-locus approximation outside gamut. Quantized to 1e-4; runtime D65-neutral channel normalization. This is a compact FilmLab approximation, not the upstream algorithm.',n,scale,tables};
fs.writeFileSync(path.join(root,'data/spectral-film-data.json'),JSON.stringify(output));console.log('Verified',samples.length,'spectra,',keys.length,'films, wrote',fs.statSync(path.join(root,'data/spectral-film-data.json')).size,'bytes; max nearest xy over entire unit square',maxNearest.toFixed(4));
