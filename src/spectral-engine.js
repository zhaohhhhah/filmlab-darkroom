/* SPDX-License-Identifier: GPL-3.0-or-later
 * FilmLab spectral printing module. Open spectral measurements: Andrea Volpato,
 * Spektrafilm, CC BY-SA 4.0; see accompanying licence and data changelog.
 * Independent numerical implementation of Beer-Lambert transmission and paper
 * reflectance. Not the upstream full spektrafilm engine or calibrated hardware.
 */
(function(root){
"use strict";
const M=root.FilmLab,S=root.FILMLAB_SPECTRAL_OPEN,pack=S.pack,profiles=S.profiles,N=25,W=pack.wavelengths.length;
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const films=new Map(),papers=new Map(),negativeGrids=new Map(),doseGrids=new Map(),reflectGrids=new Map();
function keep(cache,k,v,limit){cache.set(k,v);while(cache.size>limit)cache.delete(cache.keys().next().value);return v;}
function finiteLine(a,missing=0){const out=a.slice(),known=a.flatMap((v,i)=>Number.isFinite(v)?[i]:[]);if(!known.length)return a.map(()=>missing);for(let i=0;i<a.length;i++)if(!Number.isFinite(a[i])){let j=0;while(j<known.length&&known[j]<i)j++;const hi=known[Math.min(j,known.length-1)],lo=known[Math.max(0,j-1)];out[i]=hi===lo?a[lo]:a[lo]+(a[hi]-a[lo])*(i-lo)/(hi-lo);}return out;}
function material(id,cache){if(cache.has(id))return cache.get(id);const src=profiles[id],p=src.data;
 const dye=[0,1,2].map(k=>finiteLine(p.channel_density.map(r=>r[k]))),base=finiteLine(p.base_density),sens=[0,1,2].map(k=>p.log_sensitivity.map(r=>Number.isFinite(r[k])?10**r[k]:0)),curves=[0,1,2].map(k=>p.density_curves.map(r=>Math.max(0,r[k]))),x=p.log_exposure;
 const q={id,dye,base,sens,curves,x,max:curves.map(c=>Math.max(...c)),info:src.info};cache.set(id,q);return q;
}
function film(fKey){return material(S.filmMap[fKey],films);}
function paper(pKey){return material(S.paperMap[pKey],papers);}
function supportsFilm(key){return !!S.filmMap[key];}
function supportsPrint(key,p){return supportsFilm(key)&&!!S.paperMap[p?.paperKey]&&p.method==='cmy'&&!p.mono;}
function densityAt(p,k,logE){return M.interp(p.x,p.curves[k],logE);}
function inverseDensity(x,y,v){if(v<=y[0])return x[0];if(v>=y.at(-1))return x.at(-1);let l=0,r=y.length-1;while(r-l>1){let m=(l+r)>>1;if(y[m]<=v)l=m;else r=m;}return x[l]+(x[r]-x[l])*(v-y[l])/Math.max(1e-12,y[r]-y[l]);}
// Approximate inter-layer development inhibition relative to a neutral exposure.
// The published curves already include neutral development behaviour. We only
// perturb the *difference* in donor exposure relative to the receiving layer.
// This is not an upstream DIR diffusion model or a measured chemical simulator.
function coupledExposure(key,exposure,ev,amount=1){
 if(!supportsFilm(key)||!amount)return exposure;
 const p=film(key),d=pack.film_render_defaults[p.id].dir_couplers;
 if(!d)return exposure;const x=exposure.map(v=>Math.log10(Math.max(1e-8,v)/.18)+ev*Math.log10(2));
 const beta=[[0,...d.gamma_interlayer_r_to_gb],[d.gamma_interlayer_g_to_rb[0],0,d.gamma_interlayer_g_to_rb[1]],[...d.gamma_interlayer_b_to_rg,0]];
 return exposure.map((v,k)=>{let inhibit=0;for(let i=0;i<3;i++)if(i!==k)inhibit+=beta[i][k]*(densityAt(p,i,x[i])-densityAt(p,i,x[k]));return Math.max(0,v*10**(-clamp(inhibit*amount,-.35,.35)));});
}
function filmConcentrations(fKey,d){const f=root.FILMLAB_DATA.films[fKey],p=film(fKey);return d.map((v,k)=>densityAt(p,k,inverseDensity(f.x,f.curves[k],v)-f.ref));}
function transmission(p,d,w){return 10**(-Math.max(0,p.base[w]+p.dye[0][w]*d[0]+p.dye[1][w]*d[1]+p.dye[2][w]*d[2]));}
const gridIdx=(r,g,b)=>((r*N+g)*N+b)*3;
function newGrid(fn,min,max){
 const a=new Float32Array(N**3*3);
 for(let r=0;r<N;r++)for(let g=0;g<N;g++)for(let b=0;b<N;b++){const x=[r,g,b].map((v,k)=>min[k]+(max[k]-min[k])*v/(N-1));a.set(fn(x),gridIdx(r,g,b));}return {a,min,max};
}
function sample(grid,x){const {min,max,a}=grid,t=x.map((v,k)=>clamp((v-min[k])/Math.max(1e-9,max[k]-min[k]))*(N-1)),i=t.map(v=>Math.min(N-2,Math.floor(v))),p=t.map((v,k)=>v-i[k]),out=[0,0,0];for(let r=0;r<2;r++)for(let g=0;g<2;g++)for(let b=0;b<2;b++){const wt=(r?p[0]:1-p[0])*(g?p[1]:1-p[1])*(b?p[2]:1-p[2]),j=gridIdx(i[0]+r,i[1]+g,i[2]+b);out[0]+=wt*a[j];out[1]+=wt*a[j+1];out[2]+=wt*a[j+2];}return out;}
function negativeGrid(key,concentrations=false){
 const cacheKey=key+(concentrations?":concentration":":legacy");if(negativeGrids.has(cacheKey))return negativeGrids.get(cacheKey);
 const src=root.FILMLAB_DATA.films[key],p=film(key),min=concentrations?[0,0,0]:src.curves.map(c=>c[0]),max=concentrations?p.max:src.curves.map(c=>c.at(-1)),a=new Float32Array(N**3*W);
 const levels=[0,1,2].map(k=>Array.from({length:N},(_,i)=>concentrations?max[k]*i/(N-1):densityAt(p,k,inverseDensity(src.x,src.curves[k],min[k]+(max[k]-min[k])*i/(N-1))-src.ref)));
 for(let r=0;r<N;r++)for(let g=0;g<N;g++)for(let b=0;b<N;b++){const d=[levels[0][r],levels[1][g],levels[2][b]],j=((r*N+g)*N+b)*W;for(let w=0;w<W;w++)a[j+w]=transmission(p,d,w);}
 return keep(negativeGrids,cacheKey,{a,min,max},2);
}
// Generic measured dichroic filter spectral shapes. The moving filter coverage
// is approximated by a Beer-Lambert attenuation calibrated to dial units.
function lampWeights(recipe,p){const cc=[recipe.c,recipe.m,recipe.y].map(v=>Math.max(0,v??0)*M.headProfile(recipe).scale),lamp=pack.illuminants['TH-KG3'],filters=pack.dichroic_filters.thorlabs,cover=cc.map(v=>1-10**(-v/100));return [0,1,2].map(k=>lamp.map((v,w)=>{let t=v;for(let c=0;c<3;c++)t*=1-cover[c]*(1-clamp(filters[w][c]??1));return t*p.sens[k][w];}));}
function doseGrid(key,recipe,concentrations=false){
 const cacheKey=[key,concentrations,recipe.paperKey,recipe.headRef,recipe.c,recipe.m,recipe.y].join('|');if(doseGrids.has(cacheKey))return doseGrids.get(cacheKey);
 const neg=negativeGrid(key,concentrations),p=paper(recipe.paperKey),weight=lampWeights(recipe,p),a=new Float32Array(N**3*3);
 for(let j=0;j<N**3;j++){const b=j*W;let r=0,g=0,z=0;for(let w=0;w<W;w++){const t=neg.a[b+w];r+=t*weight[0][w];g+=t*weight[1][w];z+=t*weight[2][w];}a[j*3]=r;a[j*3+1]=g;a[j*3+2]=z;}
 return keep(doseGrids,cacheKey,{a,min:neg.min,max:neg.max},32);
}
const illuminant=pack.illuminants.D50,cmf=pack.cmfs,yn=illuminant.reduce((s,x,w)=>s+x*cmf[w][1],0);
function reflectedLinear(p,d){
 let x=0,y=0,z=0;for(let w=0;w<W;w++){let t=illuminant[w]*transmission(p,d,w);x+=t*cmf[w][0];y+=t*cmf[w][1];z+=t*cmf[w][2];}x/=yn;y/=yn;z/=yn;
 // Bradford D50 -> D65, then XYZ -> linear sRGB.
 const X=.9555766*x-.0230393*y+.0631636*z,Y=-.0282895*x+1.0099416*y+.0210077*z,Z=.0122982*x-.020483*y+1.3299098*z;
 return [3.2404542*X-1.5371385*Y-.4985314*Z,-.969266*X+1.8760108*Y+.041556*Z,.0556434*X-.2040259*Y+1.0572252*Z];
}
function encode(lin){const Y=clamp(.2126*lin[0]+.7152*lin[1]+.0722*lin[2]),d=lin.map(v=>v-Y);let a=1;for(const v of d){if(v>0)a=Math.min(a,(1-Y)/v);else if(v<0)a=Math.min(a,-Y/v);}return d.map(v=>clamp(M.linearToSrgb(Y+a*v)));}
function reflectGrid(key){if(reflectGrids.has(key))return reflectGrids.get(key);const p=paper(key),g=newGrid(d=>reflectedLinear(p,d),[0,0,0],p.max);return keep(reflectGrids,key,g,4);}
function factor(o,seconds){return Math.max(0,((o.time??10)+seconds)/10)*(8/Math.max(1,Number(o.aperture)||8))**2*M.enlargerFactor(o);}
function preflashDose(recipe,p){const strength=Math.max(0,Number(recipe.preflash)||0);if(!strength)return [0,0,0];const gain=factor({...recipe,time:strength},0);return lampWeights(recipe,p).map(w=>gain*w.reduce((a,b)=>a+b,0));}
function renderPaper(key,recipe,concentrations=false){
 if(!supportsPrint(key,recipe))return null;const p=paper(recipe.paperKey),dose=doseGrid(key,recipe,concentrations),reflect=reflectGrid(recipe.paperKey),white=encode(reflectedLinear(p,[0,0,0])),flash=preflashDose(recipe,p);
 function pixel(d,seconds=0){const gain=factor(recipe,seconds),h=sample(dose,d),layers=h.map((v,k)=>densityAt(p,k,Math.log10(Math.max(1e-12,v*gain+flash[k]))));return encode(sample(reflect,layers));}
 return {pixel,white,gpu:{doseGrid:dose,reflectGrid:reflect,paperX:p.x,paperCurves:p.curves,recipe,white,preflashDose:flash}};
}
function directPaper(key,recipe,d,seconds=0,concentrations=false){const p=paper(recipe.paperKey),f=film(key),layers=concentrations?d:filmConcentrations(key,d),weight=lampWeights(recipe,p),gain=factor(recipe,seconds),flash=preflashDose(recipe,p),h=[0,0,0];for(let w=0;w<W;w++){const t=transmission(f,layers,w);for(let k=0;k<3;k++)h[k]+=t*weight[k][w];}return encode(reflectedLinear(p,h.map((v,k)=>densityAt(p,k,Math.log10(Math.max(1e-12,v*gain+flash[k]))))));}
root.FilmLabSpectral={supportsFilm,supportsPrint,coupledExposure,renderPaper,directPaper,filmConcentrations};
})(globalThis);