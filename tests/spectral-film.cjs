/* SPDX-License-Identifier: GPL-3.0-or-later */
const fs=require('fs'),path=require('path'),assert=require('assert');
const root=path.resolve(__dirname,'..'),read=n=>fs.readFileSync(path.join(root,n),'utf8');
for(const f of ['film-data','core','camera-mapping'])new Function(read('src/'+f+'.js'))();
globalThis.FILMLAB_SPECTRAL_OPEN=JSON.parse(read('data/spectral-data.json'));
globalThis.FILMLAB_SPECTRAL_FILM_DATA=JSON.parse(read('data/spectral-film-data.json'));
for(const f of ['spectral-engine','spectral-film'])new Function(read('src/'+f+'.js'))();
const M=FilmLab,F=FilmLabSpectralFilm,D=FILMLAB_SPECTRAL_FILM_DATA,keys=Object.keys(FILMLAB_SPECTRAL_OPEN.filmMap);
assert(D.packHash==='565f4ec4'&&Object.keys(D.sourceHashes).length===9);
assert.equal(keys.length,7);assert(!F.supportsFilm('InstaxMini'));assert.equal(F.prepare('InstaxMini'),null);
let maxNegative=0,maxDensity=0,maxRoundtrip=0,count=0;
const white=FILM_SPECTRAL.white;
for(const key of keys){
 const f=F.prepare(key,{couplers:true}),n=F.prepare(key,{couplers:false});
 assert.equal(D.tables[key].length,D.n*D.n*3);
 for(const e of [.001,.018,.18,1,3]){const E=f.exposeXYZ(white.map(v=>v*e));assert(E.every(v=>Math.abs(v-e)<1e-6),'D65 neutral scaling '+key);}
 const red=f.exposeXYZ(M.rgbToXYZ([1,0,0])),blue=f.exposeXYZ(M.rgbToXYZ([0,0,1]));assert(red[0]>red[2]&&blue[2]>blue[0]);assert.deepEqual(f.exposeXYZ([1,0,2]),[0,0,0]);
 const base=f.negativeRGB(f.develop([0,0,0])),mid=f.negativeRGB(f.develop([.18,.18,.18])),bright=f.negativeRGB(f.develop([1.8,1.8,1.8]));
 assert(base[0]>base[1]&&base[1]>base[2],'orange film base');assert(base[0]>mid[0]&&mid[0]>bright[0],'negative exposure monotonic');
 const center=f.develop([.18,.18,.18]);assert.deepEqual(center,n.develop([.18,.18,.18]));assert.notDeepEqual(f.develop([.7,.12,.03]),n.develop([.7,.12,.03]));
 for(const e of [.018,.06,.18,.5,1,1.8]){const d=f.develop([e,e,e]),proxy=f.toLegacy(d),back=f.fromLegacy(proxy),app=FilmLabSpectral.filmConcentrations(key,proxy);assert.deepEqual(back,app);for(let k=0;k<3;k++)if(d[k]>=f.legacyRange[k][0]&&d[k]<=f.legacyRange[k][1])maxRoundtrip=Math.max(maxRoundtrip,Math.abs(back[k]-d[k]));}
 for(const r of [.01,.03,.1,.18,.5,1,3])for(const g of [.02,.18,1.8])for(const b of [.02,.18,1.8]){const d=f.develop([r,g,b]),a=f.negativeRGB(d),exact=f.negativeRGBDirect(d),s=f.sensorDensity(d),sense=f.sensorDensityDirect(d);for(let k=0;k<3;k++){assert(Number.isFinite(a[k])&&a[k]>=0&&a[k]<=1&&Number.isFinite(s[k])&&s[k]>=0);maxNegative=Math.max(maxNegative,Math.abs(a[k]-exact[k])*255);maxDensity=Math.max(maxDensity,Math.abs(s[k]-sense[k]));count++;}}
 const hdr=f.develop([100,100,100]);assert(hdr.some((v,k)=>v>f.legacyRange[k][1]),'full spectral density exceeds proxy range');
 const normal=F.prepare(key,{couplers:false,pushPull:0,developerTime:1}),push=F.prepare(key,{couplers:false,pushPull:1,developerTime:1}),pull=F.prepare(key,{couplers:false,pushPull:-1,developerTime:1}),long=F.prepare(key,{couplers:false,developerTime:1.7});
 for(let k=0;k<3;k++){const q=[.18,.18,.18];assert(push.develop(q)[k]>normal.develop(q)[k]&&normal.develop(q)[k]>pull.develop(q)[k]);assert(long.develop(q)[k]>normal.develop(q)[k]);}
}
assert(maxNegative<1&&maxDensity<.01&&maxRoundtrip<.006);
const W=35,H=35,len=W*H*3,uniform=new Float32Array(len).fill(.18),center=(17*W+17)*3,next=(17*W+18)*3,g={filmWidthMM:.35,filmHeightMM:.35},recipe={couplers:true,pushPull:0,developerTime:1},point=F.prepare('Portra400',recipe),sp=F.prepare('Portra400',{...recipe,dirDiffusion:true});
const a=sp.developField(uniform,W,H,g),u=point.develop([.18,.18,.18]);assert(a instanceof Float32Array);assert(Math.abs(a[10]-u[1])<1e-6,'spatial uniform field remains neutral');
uniform[center]=2;const on=sp.developField(uniform,W,H,g),off=point.developField(uniform,W,H,g);assert(on[next+1]<off[next+1]-1e-4,'DIR inhibition spreads to adjacent green-sensitive layer');assert(on[next+2]<off[next+2]-1e-4);
const mask=new Uint8Array(W*H).fill(1);mask[0]=0;const masked=sp.developField(uniform,W,H,{...g,validMask:mask});assert(masked[0]===0&&masked[3]>0);
const z=sp.develop([.18,.18,.18]),weights=[650,540,450].map(center=>FILMLAB_SPECTRAL_OPEN.pack.wavelengths.map(w=>Math.exp(-.5*((w-center)/24)**2)));
assert(sp.sensorDensity(z,weights).every((v,i)=>Math.abs(v-sp.sensorDensityDirect(z,weights)[i])<.006));
console.log('Spectral negative: '+keys.length+' stocks, '+count+' channel samples; LUT vs exact max negative RGB '+maxNegative.toFixed(3)+'/255; scanner density '+maxDensity.toFixed(5)+'D; representable legacy concentration roundtrip '+maxRoundtrip.toFixed(6)+'D. D65 scaling, HDR, push/pull, developer time, custom scanner weights and spatial DIR PASS.');
