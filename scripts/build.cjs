const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const worker=read('src/raw-worker.bundle.js'),wasm=fs.readFileSync(path.join(root,'node_modules/@colorhythm/libraw-wasm/dist/libraw.wasm'));
assert.equal(crypto.createHash('sha256').update(wasm).digest('hex'),'c4cb97a7e4372da41a1ff6ec6e1146f38deb125b733b8bbb2e9c52727953aba8','RAW binary mismatch');
const data=read('data/spectral-data.json').replaceAll('<','\\u003c');
const raw='const RAW_WORKER='+JSON.stringify(worker)+';const RAW_WASM='+JSON.stringify(wasm.toString('base64'))+';';
const scripts=[read('src/film-data.js'),read('src/core.js'),'globalThis.FILMLAB_SPECTRAL_OPEN='+data+';',read('src/spectral-engine.js'),read('src/camera-mapping.js'),raw,read('src/equipment.js'),read('src/paper-ledger.js'),read('src/app.js')];
let html=read('src/template.html');for(let i=0;i<scripts.length;i++){const marker='/*__SCRIPT_'+i+'__*/';assert(html.includes(marker));const script=scripts[i];new Function(script);html=html.replace(marker,()=>script);}
const extra={
 '/*__SPECTRAL_FILM_DATA__*/':'globalThis.FILMLAB_SPECTRAL_FILM_DATA='+read('data/spectral-film-data.json').replaceAll('<','\\u003c')+';',
 '/*__SPECTRAL_FILM__*/':read('src/spectral-film.js'),'/*__NEGATIVE_IMPORT__*/':read('src/negative-import.js'),
 '/*__TIFF_EXPORT__*/':read('src/tiff-export.js'),'/*__WEBGPU_PRINT__*/':read('src/webgpu-print.js')
};for(const [marker,script] of Object.entries(extra)){assert(html.includes(marker));new Function(script);html=html.replace(marker,()=>script);}
assert(html.includes('/*__DARKROOM_UI__*/'));html=html.replace('/*__DARKROOM_UI__*/',()=>read('src/darkroom-ui.css'));
fs.mkdirSync(path.join(root,'dist'),{recursive:true});fs.writeFileSync(path.join(root,'dist/index.html'),html);console.log('Built dist/index.html: '+Buffer.byteLength(html)+' bytes');