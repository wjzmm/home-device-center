// SPDX-License-Identifier: Apache-2.0
import { containsPoint } from "./geometry.js?rev=030";
import { measurePatch,predictPatch } from "./vision-model.js?rev=060";

const round=n=>Math.round(n*1000)/1000;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));

// A closing pass links highlights separated by a narrow contour (a pillow,
// cushion or fold). Never join large gaps between adjacent objects.
function proposals(image,trace){
  const {width:w,height:h,data}=image, {origin,ratio,scene}=trace;
  const n=w*h,mask=new Uint8Array(n),lum=new Uint8Array(n);
  for(let i=0;i<n;i++){
    const r=data[i*4],g=data[i*4+1],b=data[i*4+2];
    lum[i]=(r+2*g+b)>>2;
    mask[i]=+(data[i*4+3]>175&&Math.min(r,g,b)>229);
  }
  const gap=clamp(Math.round(.09/ratio),1,5);
  for(const vertical of [false,true]){
    const length=vertical?h:w,step=vertical?w:1;
    for(let l=0;l<(vertical?w:h);l++){
      let last=-gap-2;
      for(let j=0,i=vertical?l:l*w;j<length;j++,i+=step)if(mask[i]){
        if(j-last<=gap+1)for(let d=1;d<j-last;d++)mask[i-step*d]=1;
        last=j;
      }
    }
  }
  const found=[];
  for(const [room,r] of scene.rooms.entries()){
    const inside=(x,y)=>containsPoint(r,[(x-origin[0])*ratio-r.origin[0],(y-origin[1])*ratio-r.origin[1]]);
    const [l,t]=r.origin.map((a,i)=>Math.max(0,Math.floor(origin[i]+a/ratio)+1));
    const [u,v]=r.extent.map((a,i)=>Math.min(i?h:w,Math.ceil(origin[i]+a/ratio)-1));
    const hist=new Uint16Array(w),stack=new Int32Array(w+1);
    let pool=[];
    for(let y=t;y<v;y++){
      let top=-1;
      for(let x=l;x<=u;x++){
        const height=x===u?0:mask[y*w+x]?hist[x]+1:0;
        while(top>=0&&hist[stack[top]]>=height){
          const prev=stack[top--],high=hist[prev],left=top<0?l:stack[top]+1;
          if(!high||hist[prev]===height||x-left<4||high<4)continue;
          const width=x-left,area=width*high;
          if(Math.min(width,high)*ratio<.46||Math.max(width,high)*ratio>2.85||area*ratio*ratio<.62)continue;
          const y0=y-high+1;
          if(r.poly.length!==4&&(!inside(left,y0)||!inside(x-1,y0)||!inside(left,y)||!inside(x-1,y)))continue;
          pool.push({room,left,top:y0,width,height:high,area});
        }
        if(x<u){hist[x]=height;stack[++top]=x}
      }
      if(pool.length>400)pool=pool.sort((a,b)=>b.area-a.area).slice(0,100);
    }
    const selected=[];
    for(const p of pool.sort((a,b)=>b.area-a.area)){
      if(selected.some(q=>Math.min(q.left+q.width,p.left+p.width)>Math.max(q.left,p.left)&&
        Math.min(q.top+q.height,p.top+p.height)>Math.max(q.top,p.top)))continue;
      selected.push(p);
      if(selected.length>=6)break;
    }
    // Paired linen blocks separated by a dark seam often form a single bed.
    if(r.surface==="wood")for(const a of selected)for(const b of selected){
      if(a===b||!a.area||!b.area)continue;
      const left=Math.min(a.left,b.left),top=Math.min(a.top,b.top);
      const width=Math.max(a.left+a.width,b.left+b.width)-left,height=Math.max(a.top+a.height,b.top+b.height)-top;
      if(Math.min(width,height)*ratio<1.1||Math.max(width,height)*ratio>2.55||
        (a.area+b.area)/(width*height)<.82)continue;
      if(!inside(left,top)||!inside(left+width-1,top+height-1)||!inside(left+width-1,top)||!inside(left,top+height-1))continue;
      Object.assign(a,{left,top,width,height,area:width*height});
      b.area=0;
    }
    found.push(...selected.filter(p=>p.area>0));
  }
  return {found,lum};
}
function describe(image,trace,p,lum){
  const r=trace.scene.rooms[p.room],m=trace.ratio;
  const size=[p.width*m,p.height*m],flipped=p.height>p.width;
  const center=[p.left+p.width/2,p.top+p.height/2].map((n,i)=>round((n-trace.origin[i])*m-r.origin[i]));
  const gap=Math.min(...center.flatMap((x,i)=>[x-size[i]/2,r.extent[i]-r.origin[i]-x-size[i]/2]));
  const features=measurePatch(Math.max(...size),Math.min(...size),Math.max(gap,0),r.surface==="wood",(a,b)=>{
    const x=clamp(Math.floor(p.left+(flipped?b:a)*p.width),0,image.width-1);
    const y=clamp(Math.floor(p.top+(flipped?a:b)*p.height),0,image.height-1);
    const i=y*image.width+x;
    return [lum[i],image.data[4*i]-image.data[4*i+2]];
  });
  return {features,center,flipped};
}

// Use no reference geometry here. A classifier may abstain on any room.
// Furniture and labels are independent of names imported from other plans.
export function inspectDrawing(image,trace){
  const {scene,ratio,origin}=trace;
  const {found,lum}=proposals(image,trace);
  const candidates=[];
  for(const p of found){
    const r=scene.rooms[p.room],dims=r.extent.map((v,k)=>v-r.origin[k]);
    if(Math.min(...dims)<1.85||dims[0]*dims[1]<5.2)continue;
    const {features,center,flipped}=describe(image,trace,p,lum);
    const match=predictPatch(features);
    if(!match||!containsPoint(r,center))continue;
    const {type,distance}=match,[length,depth]=features;
    const bed=type==="bed";
    // A pale strip flush against an exterior edge may be the window sill.
    if(type==="sofa"&&features[2]<.07&&length/depth>2.55&&features[4]<.55)continue;
    if(bed&&depth<.94||!bed&&depth>1.38||length<1.1)continue;
    const nearStart=center[flipped?1:0]<dims[flipped?1:0]/2;
    const nearFront=center[flipped?0:1]<dims[flipped?0:1]/2;
    const rotation=bed?(flipped?nearStart?0:180:nearStart?-90:90):
      type==="table"?flipped?90:0:flipped?nearFront?-90:90:nearFront?0:180;
    const item={type,at:center,w:round(bed?depth:length),h:round(bed?length:depth),rotation};
    candidates.push({room:p.room,item,distance});
  }
  const byRoom=new Map();
  const names={bed:"卧室",sofa:"客厅",table:"餐厅"};
  for(const c of candidates.sort((a,b)=>a.distance-b.distance)){
    if(byRoom.has(c.room))continue;
    byRoom.set(c.room,{room:c.room,label:names[c.item.type],item:c.item});
  }
  // Exterior greenery and elongated circulation areas need different cues.
  for(const [room,r] of scene.rooms.entries()){
    if(byRoom.has(room)||r.poly.length!==4)continue;
    const size=r.extent.map((v,i)=>v-r.origin[i]),short=Math.min(...size);
    const [x,y]=r.origin.map((v,k)=>Math.round(origin[k]+v/ratio));
    const [u,v]=r.extent.map((a,k)=>Math.round(origin[k]+a/ratio));
    let green=0,all=0;
    for(let j=y;j<v;j+=2)for(let i=x;i<u;i+=2){
      const pos=(j*image.width+i)*4;
      const red=image.data[pos],g=image.data[pos+1],b=image.data[pos+2];
      if(g-b>35&&g>red+6&&g>72)green++;
      all++;
    }
    const walls=new Set();
    for(const q of scene.rooms){
      if(q===r)continue;
      for(const k of [0,1]){
        const other=1-k;
        if(Math.min(r.extent[other],q.extent[other])-Math.max(r.origin[other],q.origin[other])<.32)continue;
        for(const front of [true,false]){
          if(Math.abs((front?r.origin:r.extent)[k]-(front?q.extent:q.origin)[k])<.05)walls.add(k*2+Number(front));
        }
      }
    }
    let label="";
    if(walls.size<3&&short<=2.35&&green>4&&green>all*.023)label="阳台";
    if(short<1.84&&walls.size>=3&&Math.max(...size)>2.2*short)label="过道";
    if(label)byRoom.set(room,{room,label,item:null});
  }
  const rows=[...byRoom.values()].sort((a,b)=>a.room-b.room);
  const counts=new Map(),seen=new Map();
  for(const p of rows)counts.set(p.label,(counts.get(p.label)||0)+1);
  for(const p of rows){
    const n=(seen.get(p.label)||0)+1;seen.set(p.label,n);
    p.name=p.label+(counts.get(p.label)>1?" "+n:"");
  }
  return rows;
}

export function decorateTrace(scene,rows,accepted,reference,pairs=[]){
  const copy=structuredClone(scene);
  for(const row of rows)if(accepted.has(row.room)){
    const r=copy.rooms[row.room];r.name=row.name;
    if(row.item)r.furniture.push(structuredClone(row.item));
  }
  // Reference is the result of borrowLabels, never the original user model.
  if(reference)for(const {room:i} of pairs){
    const r=copy.rooms[i],s=reference.rooms[i];
    if(s.name!==scene.rooms[i].name)r.name=s.name;
    r.surface=s.surface;
  }
  return copy;
}
