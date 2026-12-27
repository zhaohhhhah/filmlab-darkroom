/* SPDX-License-Identifier: GPL-3.0-or-later
 * FilmLab spectral negative and bounded chemistry engine. Uses public
 * Spektrafilm CC BY-SA 4.0 materials and a compact projected irradiance LUT
 * (see data/spectral-film-data.json for provenance and generation method).
 * Chemistry is an original, relative approximation, not process-calibrated
 * C-41/E-6 or a complete implementation of Spektrafilm's DIR algorithm.
 */
(function(root){
"use strict";
const M=root.FilmLab,S=root.FILMLAB_SPECTRAL_OPEN,D=root.FILMLAB_SPECTRAL_FILM_DATA,pack=S.pack,W=pack.wavelengths.length,N=25;
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const materialCache=new Map(),negativeCache=new Map(),sensorCache=new Map(),weightCache=new WeakMap();
const log10=Math.log10,EV=Math.log10(2);
const finite=(v,fallback=0)=>Number.isFinite(Number(v))?Number(v):fallback;
function finiteLine(a){const known=a.flatMap((v,i)=>Number.isFinite(v)?[i]:[]);if(!known.length)return a.map(()=>0);return a.map((v,i)=>{if(Number.isFinite(v))return v;let j=0;while(j<known.length&&known[j]<i)j++;const hi=known[Math.min(j,known.length-1)],lo=known[Math.max(0,j-1)];return lo===hi?a[lo]:a[lo]+(a[hi]-a[lo])*(i-lo)/(hi-lo);});}
function mono(a){let v=-Infinity;return a.map(x=>v=Math.max(v,x));}
function inverse(x,y,q){if(q<=y[0])return x[0];if(q>=y.at(-1))return x.at(-1);let lo=0,hi=y.length-1;while(hi-lo>1){const mid=(lo+hi)>>1;if(y[mid]<=q)lo=mid;else hi=mid;}return x[lo]+(x[hi]-x[lo])*(q-y[lo])/Math.max(1e-12,y[hi]-y[lo]);}
function supportsFilm(key){return !!S.filmMap[key]&&!!root.FILMLAB_DATA.films[key];}
function material(key){if(materialCache.has(key))return materialCache.get(key);const id=S.filmMap[key],p=S.profiles[id].data,legacy=root.FILMLAB_DATA.films[key];
const curves=[0,1,2].map(k=>p.density_curves.map(r=>Math.max(0,r[k]))),inverseCurves=curves.map(mono),x=p.log_exposure,dye=[0,1,2].map(k=>finiteLine(p.channel_density.map(r=>r[k]))),base=finiteLine(p.base_density),max=curves.map(c=>Math.max(...c)),minE=legacy.x[0]-legacy.ref,maxE=legacy.x.at(-1)-legacy.ref;
const cfg=pack.film_render_defaults[id]?.dir_couplers||{},beta=[[0,...(cfg.gamma_interlayer_r_to_gb||[0,0])],[cfg.gamma_interlayer_g_to_rb?.[0]||0,0,cfg.gamma_interlayer_g_to_rb?.[1]||0],[...(cfg.gamma_interlayer_b_to_rg||[0,0]),0]];
const q={id,legacy,curves,inverseCurves,x,dye,base,max,minE,maxE,cfg,beta};materialCache.set(key,q);return q;}
const densityAt=(p,k,logE)=>M.interp(p.x,p.curves[k],logE);
function fromLegacy(p,d){return d.map((v,k)=>densityAt(p,k,inverse(p.legacy.x,p.legacy.curves[k],v)-p.legacy.ref));}
function toLegacy(p,d){return d.map((v,k)=>M.interp(p.legacy.x,p.legacy.curves[k],p.legacy.ref+clamp(inverse(p.x,p.inverseCurves[k],v),p.minE,p.maxE)));}
// Full spectral concentration space is larger than the older three-density
// proxy: expose this diagnostic, never pretend that clipping is invertible.
function legacyRange(p){return [0,1,2].map(k=>[densityAt(p,k,p.minE),densityAt(p,k,p.maxE)]);}
const xyD65=[.3127,.3290];
function tableSample(key,x,y){const n=D.n,grid=D.tables[key],i=clamp(x)*(n-1),j=clamp(y)*(n-1),u=Math.min(n-2,Math.floor(i)),v=Math.min(n-2,Math.floor(j)),tx=i-u,ty=j-v,idx=(a,b)=>((b*n+a)*3),a=idx(u,v),b=idx(u+1,v),c=idx(u,v+1),d=idx(u+1,v+1);
 return [0,1,2].map(k=>((1-ty)*((1-tx)*grid[a+k]+tx*grid[b+k])+ty*((1-tx)*grid[c+k]+tx*grid[d+k]))/D.scale);}
function exposureFunction(key){if(!D?.tables?.[key])return xyz=>M.filmExposure(key,xyz,root.FILM_SPECTRAL);const white=root.FILM_SPECTRAL?.white,xy=white&&white.length===3?[white[0]/(white[0]+white[1]+white[2]),white[1]/(white[0]+white[1]+white[2])]:xyD65,normal=tableSample(key,...xy);
 return xyz=>{const X=Math.max(0,finite(xyz[0])),Y=Math.max(0,finite(xyz[1])),Z=Math.max(0,finite(xyz[2])),sum=X+Y+Z;if(Y<1e-12||sum<1e-12)return [0,0,0];const e=tableSample(key,X/sum,Y/sum);return e.map((v,k)=>Y*v/Math.max(1e-12,normal[k]));};}
function transmission(p,d,w){return 10**(-Math.max(0,p.base[w]+p.dye[0][w]*d[0]+p.dye[1][w]*d[1]+p.dye[2][w]*d[2]));}
const lamp=pack.illuminants.D50,cmf=pack.cmfs,yn=lamp.reduce((s,x,w)=>s+x*cmf[w][1],0);
function negativeLinearDirect(p,d){let X=0,Y=0,Z=0;for(let w=0;w<W;w++){const t=lamp[w]*transmission(p,d,w);X+=t*cmf[w][0];Y+=t*cmf[w][1];Z+=t*cmf[w][2];}X/=yn;Y/=yn;Z/=yn;const x=.9555766*X-.0230393*Y+.0631636*Z,y=-.0282895*X+1.0099416*Y+.0210077*Z,z=.0122982*X-.020483*Y+1.3299098*Z;return [3.2404542*x-1.5371385*y-.4985314*z,-.969266*x+1.8760108*y+.041556*z,.0556434*x-.2040259*y+1.0572252*z];}
function encode(lin){const Y=clamp(.2126*lin[0]+.7152*lin[1]+.0722*lin[2]),d=lin.map(v=>v-Y);let a=1;for(const v of d){if(v>0)a=Math.min(a,(1-Y)/v);else if(v<0)a=Math.min(a,-Y/v);}return d.map(v=>clamp(M.linearToSrgb(Y+a*v)));}
const gridIdx=(r,g,b)=>((r*N+g)*N+b)*3;
function makeGrid(p,fn){const a=new Float32Array(N**3*3);for(let r=0;r<N;r++)for(let g=0;g<N;g++)for(let b=0;b<N;b++)a.set(fn([r*p.max[0]/(N-1),g*p.max[1]/(N-1),b*p.max[2]/(N-1)]),gridIdx(r,g,b));return {a,max:p.max};}
function sampleGrid(grid,d){const {a,max}=grid,t=d.map((v,k)=>clamp(v/Math.max(1e-9,max[k]))*(N-1)),i=t.map(v=>Math.min(N-2,Math.floor(v))),p=t.map((v,k)=>v-i[k]),out=[0,0,0];for(let r=0;r<2;r++)for(let g=0;g<2;g++)for(let b=0;b<2;b++){const wt=(r?p[0]:1-p[0])*(g?p[1]:1-p[1])*(b?p[2]:1-p[2]),j=gridIdx(i[0]+r,i[1]+g,i[2]+b);out[0]+=wt*a[j];out[1]+=wt*a[j+1];out[2]+=wt*a[j+2];}return out;}
function negativeGrid(key,p){if(!negativeCache.has(key))negativeCache.set(key,makeGrid(p,d=>negativeLinearDirect(p,d)));return negativeCache.get(key);}
const defaultWeights=[650,545,450].map((center,k)=>pack.wavelengths.map((w,i)=>lamp[i]*Math.exp(-.5*((w-center)/[34,29,26][k])**2)));
function normalizeWeights(weights){if(!Array.isArray(weights)||weights.length!==3||weights.some(a=>a.length!==W))throw Error('Sensor weights must be 3 × '+W+' samples');return weights.map(a=>{const v=Array.from(a,x=>Math.max(0,finite(x))),s=v.reduce((a,b)=>a+b,0);if(!(s>0))throw Error('Empty scanner spectral channel');return v.map(q=>q/s);});}
function directTransmission(p,d,weights){const out=[0,0,0];for(let w=0;w<W;w++){const t=transmission(p,d,w);out[0]+=weights[0][w]*t;out[1]+=weights[1][w]*t;out[2]+=weights[2][w]*t;}return out;}
function sensorGrid(key,p,weights){let cache=sensorCache;if(weights){if(!weightCache.has(weights))weightCache.set(weights,new Map());cache=weightCache.get(weights);}if(!cache.has(key)){const w=normalizeWeights(weights||defaultWeights);cache.set(key,makeGrid(p,d=>directTransmission(p,d,w)));}return cache.get(key);}
function prepare(key,recipe={}){
 if(!supportsFilm(key))return null;
 const p=material(key),exposeXYZ=exposureFunction(key),ev=clamp(finite(recipe.ev),-12,12),push=clamp(finite(recipe.pushPull),-3,3),time=clamp(finite(recipe.developerTime,1),.35,3),logTime=Math.log(time),gamma=clamp(1+.17*push+.30*logTime,.5,1.75),speed=.11*push+.12*logTime,couplers=recipe.couplers!==false,spatial=!!recipe.dirDiffusion,amount=clamp(finite(recipe.dirAmount,1),0,1);
 // Relative development response. Push/pull and time alter characteristic
 // curve contrast and effective speed, not the exposure or camera white point.
 function logs(e){return e.map(v=>(log10(Math.max(1e-8,finite(v))/.18)+ev*EV)*gamma+speed);}
 function developLogs(x,donors=null){return [0,1,2].map(k=>{let inhibit=0;if(couplers&&amount){for(let i=0;i<3;i++)if(i!==k)inhibit+=p.beta[i][k]*((donors?donors[i]:densityAt(p,i,x[i]))-densityAt(p,i,x[k]));if(donors)inhibit+=(p.cfg.gamma_samelayer_rgb?.[k]||0)*(donors[k]-densityAt(p,k,x[k]));}return densityAt(p,k,x[k]-clamp(inhibit*amount,-.35,.35));});}
 const develop=e=>developLogs(logs(e));
 // Physically scaled spatial averaging of inhibitor donor densities. The
 // core/tail lengths are profile parameters, scaled by sqrt(relative time),
 // not calibrated diffusion constants. Reflection-free boundary replication
 // uses the same linear-time blur as the optical workbench.
 function developField(exposures,width,height,geometry={}){
  const n=width*height;if(!(exposures.length===n*3&&width>0&&height>0&&Number.isInteger(width)&&Number.isInteger(height)))throw Error('Invalid spectral exposure field');
  const out=new Float32Array(n*3),mask=geometry.validMask;if(mask&&mask.length!==n)throw Error('Invalid spectral valid mask');
  const px=.5*(width/Math.max(.01,finite(geometry.filmWidthMM,36))+height/Math.max(.01,finite(geometry.filmHeightMM,24)));
  const sigma=Math.max(0,finite(p.cfg.diffusion_size_um))*px/1000*Math.sqrt(time),tailSigma=Math.max(0,finite(p.cfg.diffusion_tail_um))*px/1000*Math.sqrt(time),tailWeight=clamp(finite(p.cfg.diffusion_tail_weight));
  if(!spatial||!couplers||amount===0||Math.max(sigma,tailSigma)<=.05){for(let i=0;i<n;i++)if(!mask||mask[i])out.set(develop([exposures[i*3],exposures[i*3+1],exposures[i*3+2]]),i*3);return out;}
  const donor=new Float32Array(n*3),valid=mask?new Float32Array(n*3):null;
  for(let i=0;i<n;i++)if(!mask||mask[i]){const x=logs([exposures[i*3],exposures[i*3+1],exposures[i*3+2]]);for(let k=0;k<3;k++){donor[i*3+k]=densityAt(p,k,x[k]);if(valid)valid[i*3+k]=1;}}
  let core=M.blurTransmittance(donor.slice(),width,height,sigma),tail=tailWeight?M.blurTransmittance(donor.slice(),width,height,tailSigma):null,cvalid=valid?M.blurTransmittance(valid.slice(),width,height,sigma):null,tvalid=valid&&tail?M.blurTransmittance(valid.slice(),width,height,tailSigma):null;
  for(let i=0;i<n;i++)if(!mask||mask[i]){const j=i*3,x=logs([exposures[j],exposures[j+1],exposures[j+2]]),mix=[0,1,2].map(k=>{const q=j+k,c=core[q]/Math.max(1e-7,cvalid?cvalid[q]:1),t=tail?tail[q]/Math.max(1e-7,tvalid?tvalid[q]:1):c;return c*(1-tailWeight)+t*tailWeight;});out.set(developLogs(x,mix),j);}return out;
 }
 return {key,exposeXYZ,develop,developField,fromLegacy:d=>fromLegacy(p,d),toLegacy:d=>toLegacy(p,d),legacyRange:legacyRange(p),clipConcentrations:d=>d.map((v,k)=>clamp(finite(v),0,p.max[k])),
  negativeRGB:d=>encode(sampleGrid(negativeGrid(key,p),d)),negativeRGBDirect:d=>encode(negativeLinearDirect(p,d)),sensorDensity:(d,w)=>sampleGrid(sensorGrid(key,p,w),d).map(v=>-log10(Math.max(1e-12,v))),sensorDensityDirect:(d,w)=>directTransmission(p,d,normalizeWeights(w||defaultWeights)).map(v=>-log10(Math.max(1e-12,v)))};
}
root.FilmLabSpectralFilm={supportsFilm,prepare}; 
})(globalThis);
