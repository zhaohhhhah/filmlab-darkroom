/* SPDX-License-Identifier: GPL-3.0-or-later
 * Node fallback checks; optional isolated Chromium WebGPU parity test.
 * Usage: node tests/webgpu-print.cjs [--gpu] [--require-gpu]
 */
const fs=require("fs"),path=require("path"),os=require("os"),assert=require("assert"),http=require("http"),cp=require("child_process");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8");
const api=require(path.join(root,"src/webgpu-print.js"));
const curveX=new Float32Array([-3,0,1]),paperCurves=[[.2,1.1,2],[.1,1,2.3],[.3,1.1,1.9]];
const simpleGrid={a:new Float32Array(24).fill(.7),min:[0,0,0],max:[3,3,3]};
(async()=>{
 const job={densities:new Float32Array([.1,.2,.3]),doseGrid:simpleGrid,reflectGrid:simpleGrid,paperX:curveX,paperCurves,white:[.9,.91,.92],recipe:{time:10,aperture:8,magnification:8}};
 assert.equal(await api.print(null),null);
 assert.equal(await api.print({...job,densities:new Float32Array(2)}),null);
 assert.equal(await api.print({...job,preflashDose:[1,-1,0]}),null);
 assert.equal(await api.print({...job,paperX:[1,0,2]}),null);
 assert.deepEqual(await api.print({...job,densities:new Float32Array(0)}),new Float32Array(0));
 if(!globalThis.navigator?.gpu){assert.equal(await api.isAvailable(),false);assert.equal(await api.print(job),null);}
 console.log("Node input-validation and CPU-fallback checks PASS");
 if(!process.argv.includes("--gpu")&&!process.argv.includes("--require-gpu"))return;
 const info=await browserTest();
 if(!info.available){console.log("WebGPU unavailable in isolated Chromium:",info.reason);assert(!process.argv.includes("--require-gpu"),"GPU was explicitly required");return;}
 console.log(JSON.stringify(info,null,2));
 assert(info.maxError<.0015,"GPU / CPU RGB mismatch");
 assert(info.maxChunkError<.0015,"chunk-boundary mismatch");
 assert(info.non8Bit,"float output unexpectedly restricted to 8-bit");
 assert(info.whiteError<2e-7,"protected paper white mask mismatch");
 assert(info.preflashError<.0015,"preflash parity mismatch");
 console.log("Actual WebGPU print, preflash, masking, >8-bit precision and chunking PASS");
})().catch(e=>{console.error(e);process.exitCode=1;});

async function runGPUChecks(){
 const gpu=globalThis.FilmLabWebGPU,M=globalThis.FilmLab,S=globalThis.FilmLabSpectral,D=globalThis.FILMLAB_SPECTRAL_OPEN;
 if(!(await gpu.isAvailable()))return {available:false,reason:"requestAdapter, compute pipeline, or shader compilation unavailable"};
 let adapterInfo={};
 try{const a=await navigator.gpu.requestAdapter();adapterInfo={vendor:a.info?.vendor||"",device:a.info?.device||"",architecture:a.info?.architecture||"",description:a.info?.description||"",isFallbackAdapter:a.info?.isFallbackAdapter??a.isFallbackAdapter??null};}catch{}
 const fKey=Object.keys(D.filmMap)[0],paperKey=Object.keys(D.paperMap)[0],film=globalThis.FILMLAB_DATA.films[fKey];
 const recipe={paperKey,c:0,m:65,y:65,headRef:"beseler45s",method:"cmy",time:10,aperture:8,magnification:8};
 const model=S.renderPaper(fKey,recipe),data=model.gpu||model.gpuData;
 if(!data)throw Error("CPU model did not expose a spectral LUT test fixture");
 const fixture={...data,recipe,white:model.white,preflashDose:[0,0,0]};
 const {doseGrid,reflectGrid,paperX,paperCurves}=fixture;
 function sample(grid,x){
  const n=Math.round(Math.cbrt(grid.a.length/3)),t=x.map((v,k)=>M.clamp((v-grid.min[k])/Math.max(1e-9,grid.max[k]-grid.min[k]))*(n-1)),i=t.map(v=>Math.min(n-2,Math.floor(v))),p=t.map((v,k)=>v-i[k]),out=[0,0,0];
  for(let r=0;r<2;r++)for(let g=0;g<2;g++)for(let b=0;b<2;b++){const wt=(r?p[0]:1-p[0])*(g?p[1]:1-p[1])*(b?p[2]:1-p[2]),j=(((i[0]+r)*n+i[1]+g)*n+i[2]+b)*3;for(let k=0;k<3;k++)out[k]+=wt*grid.a[j+k];}return out;
 }
 function ref(d,time,preflash){
  const gain=Math.max(0,(recipe.time+time)/10)*(8/recipe.aperture)**2*M.enlargerFactor(recipe),h=sample(doseGrid,d),layers=h.map((v,k)=>M.interp(paperX,paperCurves[k],Math.log10(Math.max(1e-12,v*gain+preflash[k])))),lin=sample(reflectGrid,layers),Y=M.clamp(.2126*lin[0]+.7152*lin[1]+.0722*lin[2]),diff=lin.map(v=>v-Y);let a=1;for(const v of diff){if(v>0)a=Math.min(a,(1-Y)/v);else if(v<0)a=Math.min(a,-Y/v);}return diff.map(v=>M.clamp(M.linearToSrgb(Y+a*v)));
 }
 const samples=[];
 for(const R of [.002,.015,.05,.12,.18,.4,.9])for(const G of [.01,.045,.18,.45,.9])for(const B of [.007,.03,.14,.36,.75])samples.push(M.densities(film,[R,G,B]));
 const n=517,densities=new Float32Array(n*3),localSeconds=new Float32Array(n),whiteMask=new Uint8Array(n);
 for(let i=0;i<n;i++){densities.set(samples[i%samples.length],i*3);localSeconds[i]=(i%13-5)*.72;whiteMask[i]=i%17===0?1:0;}
 let runTime=performance.now();
 const actual=await gpu.print({...fixture,densities,localSeconds,whiteMask});
 const smallMs=performance.now()-runTime;
 if(!actual)throw Error("WebGPU advertised availability but spectral print returned null");
 let maxError=0,whiteError=0,non8Bit=false;
 for(let i=0;i<n;i++){
  const d=Array.from(densities.subarray(i*3,i*3+3)),expected=whiteMask[i]?model.white:model.pixel(d,localSeconds[i]);
  for(let k=0;k<3;k++){const e=Math.abs(actual[i*3+k]-expected[k]);maxError=Math.max(maxError,e);if(whiteMask[i])whiteError=Math.max(whiteError,e);if(Math.abs(actual[i*3+k]*255-Math.round(actual[i*3+k]*255))>.02)non8Bit=true;}
 }
 const preflashDose=[.02,.035,.012],flashed=await gpu.print({...fixture,densities,localSeconds,whiteMask,preflashDose});
 if(!flashed)throw Error("preflash GPU print failed");
 let preflashError=0;
 for(let i=0;i<n;i++){const exp=whiteMask[i]?model.white:ref(Array.from(densities.subarray(i*3,i*3+3)),localSeconds[i],preflashDose);for(let k=0;k<3;k++)preflashError=Math.max(preflashError,Math.abs(exp[k]-flashed[i*3+k]));}
 // Force two chunks (implementation cap is 524288) and verify both
 // sides of the seam, plus a non-divisible final workgroup.
 const largeN=524288+29,largeD=new Float32Array(largeN*3),largeT=new Float32Array(largeN),largeMask=new Uint8Array(largeN);
 for(let i=0;i<largeN;i++){largeD.set(samples[i%samples.length],i*3);largeT[i]=(i%13-5)*.72;largeMask[i]=i%17===0?1:0;}
 runTime=performance.now();
 const large=await gpu.print({...fixture,densities:largeD,localSeconds:largeT,whiteMask:largeMask});
 const largeGpuMs=performance.now()-runTime;
 if(!large||large.length!==largeN*3)throw Error("chunked print output missing");
 runTime=performance.now();let maxChunkError=0;
 for(let i=0;i<largeN;i++){
  const expected=largeMask[i]?model.white:model.pixel(Array.from(largeD.subarray(i*3,i*3+3)),largeT[i]);
  for(let k=0;k<3;k++)maxChunkError=Math.max(maxChunkError,Math.abs(large[i*3+k]-expected[k]));
 }
 const largeCpuMs=performance.now()-runTime;
 return {available:true,adapter:adapterInfo,profile:fKey+"/"+paperKey,maxError,preflashError,maxChunkError,whiteError,non8Bit,smallMs,largePixels:largeN,largeGpuMs,largeCpuMs};
}
async function browserTest(){
 const chrome=process.env.FILMLAB_TEST_CHROME||["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome","/usr/bin/google-chrome","/usr/bin/chromium","/usr/bin/chromium-browser"].find(p=>fs.existsSync(p))||"";
 if(!fs.existsSync(chrome))return {available:false,reason:"Chromium executable not found; set FILMLAB_TEST_CHROME"};
 let spectral=read("src/spectral-engine.js");
 // The app now exposes the CUDA-independent GPU fixture. For v0.22
 // compatibility the same internal data can be exposed within this test only.
 spectral=spectral.replace("return {pixel,white};","return {pixel,white,gpu:{doseGrid:dose,reflectGrid:reflect,paperX:p.x,paperCurves:p.curves,recipe,white}};");
 const pieces=[read("src/film-data.js"),read("src/core.js"),"globalThis.FILMLAB_SPECTRAL_OPEN="+read("data/spectral-data.json")+";",spectral,read("src/webgpu-print.js"),"globalThis.runGPUChecks="+runGPUChecks.toString()+";"];
 const html="<!doctype html><title>FilmLab GPU test</title>"+pieces.map(s=>"<script>"+s.replace(/<\/script>/gi,"<\\/script>")+"</script>").join("");
 const server=http.createServer((req,res)=>{res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});res.end(html);});
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),"filmlab-webgpu-"));
 let browser,ws;
 try{
  browser=cp.spawn(chrome,["--headless=new","--enable-unsafe-webgpu",...(process.platform==="darwin"?["--use-angle=metal"]:[]),"--no-first-run","--no-default-browser-check","--disable-background-networking","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],{stdio:"ignore"});
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));let port;
  for(let i=0;i<160;i++){try{port=+fs.readFileSync(path.join(profile,"DevToolsActivePort"),"utf8").split("\n")[0];if(port)break;}catch{}if(browser.exitCode!==null)break;await sleep(125);}
  if(!port)return {available:false,reason:"isolated Chromium did not start"};
  const tabs=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json(),tab=tabs.find(x=>x.type==="page");
  if(!tab)return {available:false,reason:"Chromium page unavailable"};
  ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
  let id=0;const requests=new Map();ws.addEventListener("message",e=>{const v=JSON.parse(e.data);if(v.id&&requests.has(v.id)){const cb=requests.get(v.id);requests.delete(v.id);cb(v);}});
  function call(method,params={}){
   return new Promise((resolve,reject)=>{const num=++id,t=setTimeout(()=>{requests.delete(num);reject(Error("CDP timeout "+method));},180000);requests.set(num,v=>{clearTimeout(t);v.error?reject(Error(JSON.stringify(v.error))):resolve(v.result);});ws.send(JSON.stringify({id:num,method,params}));});
  }
  await call("Page.enable");await call("Runtime.enable");
  await call("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/"});
  for(let i=0;i<120;i++){const r=await call("Runtime.evaluate",{expression:"typeof runGPUChecks",returnByValue:true});if(r.result.value==="function")break;await sleep(125);}
  const result=await call("Runtime.evaluate",{expression:"runGPUChecks()",awaitPromise:true,returnByValue:true});
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
  return result.result.value;
 }finally{
  if(ws)ws.close();if(browser){browser.kill();await new Promise(r=>setTimeout(r,600));}
  server.close();fs.rmSync(profile,{recursive:true,force:true});
 }
}
