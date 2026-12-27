/* SPDX-License-Identifier: GPL-3.0-or-later
 * FilmLab WebGPU spectral printing accelerator.
 * All pixels stay on the local device. The shader evaluates the same
 * dose/reflectance LUTs, paper density curves and gamut mapping as the CPU.
 * If compute is unavailable, invalid, or lost, return null for CPU fallback.
 */
(function(root){
"use strict";
const WORKGROUP_SIZE=128,MAX_CHUNK_PIXELS=524288,MAX_PIXELS=4096*4096;
const shader=`
@group(0) @binding(0) var<storage,read> pixels: array<f32>;
@group(0) @binding(1) var<storage,read> dose: array<f32>;
@group(0) @binding(2) var<storage,read> reflectance: array<f32>;
@group(0) @binding(3) var<storage,read> curves: array<f32>;
@group(0) @binding(4) var<storage,read> params: array<f32>;
@group(0) @binding(5) var<storage,read_write> result: array<f32>;

fn from_grid(which:u32,idx:u32)->vec3<f32>{
  if(which==0u){return vec3<f32>(dose[idx],dose[idx+1u],dose[idx+2u]);}
  return vec3<f32>(reflectance[idx],reflectance[idx+1u],reflectance[idx+2u]);
}

fn sample_grid(which:u32,x:vec3<f32>,n:u32,lo:vec3<f32>,hi:vec3<f32>)->vec3<f32>{
  let t=clamp((x-lo)/max(vec3<f32>(1e-9),hi-lo),vec3<f32>(0),vec3<f32>(1))*f32(n-1u);
  let base=min(vec3<u32>(n-2u),vec3<u32>(floor(t)));
  let p=t-vec3<f32>(base);
  var out=vec3<f32>(0);
  for(var r=0u;r<2u;r++){for(var g=0u;g<2u;g++){for(var b=0u;b<2u;b++){
    let w=select(1.0-p.x,p.x,r==1u)*select(1.0-p.y,p.y,g==1u)*select(1.0-p.z,p.z,b==1u);
    let idx=(((base.x+r)*n+base.y+g)*n+base.z+b)*3u;
    out+=w*from_grid(which,idx);
  }}}
  return out;
}

fn curve_density(k:u32,log_e:f32,n:u32)->f32{
  let start=n*(k+1u);
  if(log_e<=curves[0]){return curves[start];}
  if(log_e>=curves[n-1u]){return curves[start+n-1u];}
  var l=0u;
  var r=n-1u;
  loop{
    if(r-l<=1u){break;}
    let m=(r+l)/2u;
    if(curves[m]>log_e){r=m;}else{l=m;}
  }
  let a=curves[start+l];
  return a+(curves[start+r]-a)*(log_e-curves[l])/(curves[r]-curves[l]);
}

fn encode(lin:vec3<f32>)->vec3<f32>{
  let y=clamp(dot(lin,vec3<f32>(.2126,.7152,.0722)),0.0,1.0);
  let d=lin-vec3<f32>(y);
  var a=1.0;
  for(var k=0u;k<3u;k++){
    if(d[k]>0){a=min(a,(1-y)/d[k]);}
    else if(d[k]<0){a=min(a,-y/d[k]);}
  }
  let v=clamp(vec3<f32>(y)+a*d,vec3<f32>(0),vec3<f32>(1));
  return clamp(select(1.055*pow(v,vec3<f32>(1.0/2.4))-vec3<f32>(.055),12.92*v,v<=vec3<f32>(.0031308)),vec3<f32>(0),vec3<f32>(1));
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid:vec3<u32>){
  let i=gid.x;
  if(i>=u32(params[0])){return;}
  let j=i*5u;
  let o=i*3u;
  var color=vec3<f32>(params[18],params[19],params[20]);
  if(pixels[j+4u]<.5){
    let density=vec3<f32>(pixels[j],pixels[j+1u],pixels[j+2u]);
    let photons=sample_grid(0u,density,u32(params[1]),vec3<f32>(params[4],params[5],params[6]),vec3<f32>(params[7],params[8],params[9]));
    let gain=max(0.0,(params[16]+pixels[j+3u])/10.0)*params[17];
    let log_e=log2(max(vec3<f32>(1e-12),photons*gain+vec3<f32>(params[21],params[22],params[23])))/3.321928094887362;
    let cn=u32(params[3]);
    let layers=vec3<f32>(curve_density(0u,log_e.x,cn),curve_density(1u,log_e.y,cn),curve_density(2u,log_e.z,cn));
    let lin=sample_grid(1u,layers,u32(params[2]),vec3<f32>(params[10],params[11],params[12]),vec3<f32>(params[13],params[14],params[15]));
    color=encode(lin);
  }
  result[o]=color.x;
  result[o+1u]=color.y;
  result[o+2u]=color.z;
}
`;
let pending=null;
const asFloat32=v=>v instanceof Float32Array?v:Float32Array.from(v);
const vec3=v=>Array.isArray(v)||ArrayBuffer.isView(v);
function gridSize(g){
  if(!g||!(g.a instanceof Float32Array)||!vec3(g.min)||!vec3(g.max)||g.min.length!==3||g.max.length!==3)return 0;
  const n=Math.round(Math.cbrt(g.a.length/3));
  return n>=2&&n**3*3===g.a.length&&[...g.min,...g.max].every(Number.isFinite)&&[0,1,2].every(k=>g.max[k]>=g.min[k])?n:0;
}
function numericOr(v,otherwise){const n=Number(v);return Number.isFinite(n)?n:otherwise;}
function validated(job){
  if(!job||!(job.densities instanceof Float32Array)||job.densities.length%3!==0)return null;
  const n=job.densities.length/3,nd=gridSize(job.doseGrid),nr=gridSize(job.reflectGrid),cx=job.paperX,cy=job.paperCurves;
  if(n>MAX_PIXELS||!nd||!nr||!cx||cx.length<2||!cy||cy.length!==3||cy.some(c=>!c||c.length!==cx.length))return null;
  if(job.localSeconds&&(!(job.localSeconds instanceof Float32Array)||job.localSeconds.length!==n))return null;
  if(job.whiteMask&&(!(job.whiteMask instanceof Uint8Array)||job.whiteMask.length!==n))return null;
  if(!job.white||job.white.length!==3||![...job.white].every(Number.isFinite))return null;
  if(job.preflashDose&&(job.preflashDose.length!==3||![...job.preflashDose].every(v=>Number.isFinite(v)&&v>=0)))return null;
  for(let i=0;i<cx.length;i++){
    if(!Number.isFinite(cx[i])||(i>0&&!(cx[i]>cx[i-1]))||cy.some(c=>!Number.isFinite(c[i])))return null;
  }
  const x=asFloat32(cx);
  // Converting a hostile/degenerate curve to f32 can collapse adjacent knots.
  for(let i=1;i<x.length;i++)if(!(x[i]>x[i-1]))return null;
  const r=job.recipe||{},aperture=Math.max(1,numericOr(r.aperture,8)||8);
  const m=Math.min(32,Math.max(.25,numericOr(r.magnification,8)||8));
  const optics=(8/aperture)**2*(9/(1+m))**2;
  if(!Number.isFinite(optics))return null;
  const p=new Float32Array(24);
  p[1]=nd;p[2]=nr;p[3]=cx.length;
  p.set(job.doseGrid.min,4);p.set(job.doseGrid.max,7);
  p.set(job.reflectGrid.min,10);p.set(job.reflectGrid.max,13);
  p[16]=r.time==null?10:numericOr(r.time,10);p[17]=optics;p.set(job.white,18);if(job.preflashDose)p.set(job.preflashDose,21);
  const curves=new Float32Array(cx.length*4);curves.set(x);for(let k=0;k<3;k++)curves.set(cy[k],cx.length*(k+1));
  return {n,p,curves};
}
async function initialize(){
  if(!root.navigator?.gpu||!root.GPUBufferUsage||!root.GPUMapMode)return null;
  try{
    const adapter=await root.navigator.gpu.requestAdapter();
    if(!adapter)return null;
    const device=await adapter.requestDevice();
    const limits=device.limits;
    if(limits.maxStorageBuffersPerShaderStage<6||limits.maxComputeInvocationsPerWorkgroup<WORKGROUP_SIZE||limits.maxComputeWorkgroupSizeX<WORKGROUP_SIZE){device.destroy();return null;}
    const module=device.createShaderModule({label:"FilmLab spectral print",code:shader});
    if(module.getCompilationInfo){
      const info=await module.getCompilationInfo();
      if(info.messages.some(m=>m.type==="error")){device.destroy();return null;}
    }
    const pipeline=await device.createComputePipelineAsync({label:"FilmLab spectral print",layout:"auto",compute:{module,entryPoint:"main"}});
    const ready={device,pipeline,lost:false};
    device.lost.then(()=>{ready.lost=true;if(pending===promise)pending=null;});
    const promise=pending;
    return ready;
  }catch{return null;}
}
async function getGPU(){
  if(!pending){
    const task=initialize();
    pending=task; // Failed adapter discovery is cached until page reload; device loss resets it.
  }
  return pending;
}
async function isAvailable(){const ctx=await getGPU();return !!ctx&&!ctx.lost;}
function upload(device,array,label,extra=0){
  const buffer=device.createBuffer({label,size:Math.max(4,array.byteLength),usage:root.GPUBufferUsage.STORAGE|root.GPUBufferUsage.COPY_DST|extra,mappedAtCreation:true});
  if(array.byteLength)new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(array.buffer,array.byteOffset,array.byteLength));
  buffer.unmap();return buffer;
}
async function print(job){
  let state;
  try{state=validated(job);}catch{return null;}
  if(!state)return null;if(!state.n)return new Float32Array(0);
  const ctx=await getGPU();if(!ctx||ctx.lost)return null;
  const {device,pipeline}=ctx,usage=root.GPUBufferUsage,limits=device.limits;
  const maxBuffer=Math.min(limits.maxStorageBufferBindingSize,limits.maxBufferSize);
  const {n,p,curves}=state,bytes=[job.doseGrid.a.byteLength,job.reflectGrid.a.byteLength,curves.byteLength,p.byteLength];
  if(bytes.some(v=>v>maxBuffer))return null;
  const cap=Math.min(MAX_CHUNK_PIXELS,Math.floor(maxBuffer/20),Math.floor(maxBuffer/12),limits.maxComputeWorkgroupsPerDimension*WORKGROUP_SIZE);
  if(cap<1)return null;
  const permanent=[];
  try{
    const dose=upload(device,job.doseGrid.a,"dose LUT");permanent.push(dose);
    const reflect=upload(device,job.reflectGrid.a,"reflectance LUT");permanent.push(reflect);
    const paper=upload(device,curves,"paper curves");permanent.push(paper);
    // Keep one output for the caller; process bounded chunks to avoid huge GPU allocations.
    const out=new Float32Array(n*3);
    for(let from=0;from<n;from+=cap){
      if(ctx.lost)return null;
      const count=Math.min(cap,n-from),input=new Float32Array(count*5),temporary=[];
      for(let i=0;i<count;i++){
        const k=from+i,j=3*k,t=5*i;
        for(let c=0;c<3;c++){
          const v=job.densities[j+c];if(!Number.isFinite(v)&&!job.whiteMask?.[k])return null;
          input[t+c]=Number.isFinite(v)?v:0;
        }
        const s=job.localSeconds?.[k]??0;if(!Number.isFinite(s)&&!job.whiteMask?.[k])return null;
        input[t+3]=Number.isFinite(s)?s:0;input[t+4]=job.whiteMask?.[k]?1:0;
      }
      p[0]=count;
      try{
        const pixels=upload(device,input,"film densities");temporary.push(pixels);
        const params=upload(device,p,"print parameters");temporary.push(params);
        const rendered=device.createBuffer({label:"spectral RGB",size:count*12,usage:usage.STORAGE|usage.COPY_SRC});temporary.push(rendered);
        const readback=device.createBuffer({label:"spectral readback",size:count*12,usage:usage.COPY_DST|usage.MAP_READ});temporary.push(readback);
        const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[pixels,dose,reflect,paper,params,rendered].map((buffer,binding)=>({binding,resource:{buffer}}))});
        const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();
        pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(Math.ceil(count/WORKGROUP_SIZE));pass.end();
        encoder.copyBufferToBuffer(rendered,0,readback,0,count*12);device.queue.submit([encoder.finish()]);
        await readback.mapAsync(root.GPUMapMode.READ);
        const data=new Float32Array(readback.getMappedRange());
        // A failed shader or unsupported input must not silently create a corrupt print.
        for(let i=0;i<data.length;i++)if(!Number.isFinite(data[i])||data[i]<-1e-5||data[i]>1.00001){readback.unmap();return null;}
        out.set(data,from*3);readback.unmap();
      }finally{for(const buffer of temporary)buffer.destroy();}
    }
    return out;
  }catch{return null;}finally{for(const buffer of permanent)buffer.destroy();}
}
const api={isAvailable,print};
root.FilmLabWebGPU=Object.freeze(api);
if(typeof module!=="undefined")module.exports=api;
})(globalThis);
