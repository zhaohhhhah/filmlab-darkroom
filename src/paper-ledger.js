(function(root){
"use strict";
const EPS=1e-6,area=r=>r.w*r.h,copy=x=>JSON.parse(JSON.stringify(x));
function empty(){return {sheets:[],entries:[],nextId:1};}
// Simulated guillotine cutter: each cut produces up to two reusable rectangular offcuts.
// Rotating paper 90 degrees is allowed. No physical kerf or inter-sheet stitching.
function plan(ledger,{stock,size,width,height,cutWidth,cutHeight,count=1,price,kind}){
 for(const x of [width,height,cutWidth,cutHeight])if(!Number.isFinite(x)||x<=0)throw Error('无效相纸尺寸');
 if(!Number.isFinite(price)||price<0||!Number.isInteger(count)||count<1||count>25)throw Error('无效耗材参数');
 const fits=(w,h,r)=>w<=r.w+EPS&&h<=r.h+EPS;
 if(!fits(cutWidth,cutHeight,{w:width,h:height})&&!fits(cutHeight,cutWidth,{w:width,h:height}))throw Error('试样超出相纸');
 const next=copy(ledger),allocated=[],fresh=[];
 for(let i=0;i<count;i++){
  let chosen=null;
  for(const sheet of next.sheets){
   if(sheet.stock!==stock||sheet.size!==size)continue;
   for(let j=0;j<sheet.free.length;j++){
    const r=sheet.free[j];
    for(const [w,h] of [[cutWidth,cutHeight],[cutHeight,cutWidth]]){
     if(!fits(w,h,r))continue;
     const score=area(r)-w*h;
     if(!chosen||score<chosen.score-EPS)chosen={sheet,j,w,h,score};
    }
   }
  }
  if(!chosen){
   const sheet={id:next.nextId++,stock,size,width,height,price,free:[{x:0,y:0,w:width,h:height}],cuts:[]};
   next.sheets.push(sheet);fresh.push(sheet.id);const r=sheet.free[0],rotate=!fits(cutWidth,cutHeight,r);
   chosen={sheet,j:0,w:rotate?cutHeight:cutWidth,h:rotate?cutWidth:cutHeight};
  }
  const {sheet,j,w,h}=chosen,r=sheet.free.splice(j,1)[0],cut={x:r.x,y:r.y,w:Math.min(w,r.w),h:Math.min(h,r.h),kind,entry:next.entries.length+1};
  sheet.cuts.push(cut);allocated.push({...cut,sheetId:sheet.id});
  const dw=r.w-cut.w,dh=r.h-cut.h;
  // Preserve the longest useful remainder; both choices are exact nonoverlapping partitions.
  const rest=dw*r.h>=dh*r.w
   ?[{x:r.x+cut.w,y:r.y,w:dw,h:r.h},{x:r.x,y:r.y+cut.h,w:cut.w,h:dh}]
   :[{x:r.x,y:r.y+cut.h,w:r.w,h:dh},{x:r.x+cut.w,y:r.y,w:dw,h:cut.h}];
  sheet.free.push(...rest.filter(q=>q.w>EPS&&q.h>EPS));
 }
 const added=fresh.length*price,cutArea=allocated.reduce((a,c)=>a+area(c),0);
 next.entries.push({kind,stock,size,count,cutArea,added,newSheets:fresh.length});
 return {next,allocated,fresh,added,cutArea,count};
}
function totals(ledger){
 const sum=(rs)=>rs.reduce((n,r)=>n+area(r),0);
 return {spent:ledger.sheets.reduce((n,s)=>n+s.price,0),sheetCount:ledger.sheets.length,area:ledger.sheets.reduce((n,s)=>n+sum(s.cuts),0),left:ledger.sheets.reduce((n,s)=>n+sum(s.free),0),pieces:ledger.sheets.reduce((n,s)=>n+s.cuts.length,0)};
}
const api={empty,plan,totals};
if(typeof module!=='undefined'&&module.exports) module.exports=api;else root.PaperLedger=api;
})(typeof globalThis==='object'?globalThis:this);
