// SPDX-License-Identifier: Apache-2.0
// Cutaway orthographic renderer. World units are metres; public screen coordinates
// are CSS pixels regardless of device pixel ratio. No HA calls or event listeners.
import { drawFurnishing, drawSolidFurniture } from "./furnishings.js?rev=070";
import { drawMarker } from "./markers.js?rev=070";

const cache = new WeakMap();
const rad = Math.PI / 180;
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const xy = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const plus = (a, b) => [a[0] + b[0], a[1] + b[1]];
const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

function bounds(poly) {
  let x0=Infinity, y0=Infinity, x1=-Infinity, y1=-Infinity;
  for (const [x,y] of poly) {
    x0=Math.min(x0,x); x1=Math.max(x1,x);
    y0=Math.min(y0,y); y1=Math.max(y1,y);
  }
  return [x0,y0,x1,y1];
}

// A concave room can have a bounding-box centre outside the room. Use the widest
// interior interval through its midpoint, falling back to adjacent scan lines.
function anchor(room) {
  const [mx,my] = middle(room.origin,room.extent);
  for (const y of [my, ...room.poly.map(p=>(p[1]+my)*.5)]) {
    const crossings=[];
    room.poly.forEach(([x1,y1],i)=>{
      const [x2,y2]=room.poly[(i+1)%room.poly.length];
      if ((y1>y)!==(y2>y)) crossings.push(x1+(x2-x1)*(y-y1)/(y2-y1));
    });
    crossings.sort((a,b)=>a-b);
    let widest=0, centre;
    for(let i=0;i+1<crossings.length;i+=2) {
      const a=crossings[i], b=crossings[i+1];
      if(mx>a && mx<b) return [mx,y];
      if(b-a>widest){widest=b-a;centre=(a+b)/2}
    }
    if(centre!=null)return [centre,y];
  }
  return room.poly[0];
}

// Fit in projected space. The inverse deliberately shares the same scale and
// translation, including room focus, so selecting the floor survives orbiting.
export function projectHouse(rooms,width,height,model,pose={}) {
  const read=(v,def)=>Number.isFinite(v)?v:def;
  const angle=model?(-27+read(pose.turn,0)%360)*rad:0;
  const c=Math.cos(angle),s=Math.sin(angle);
  const pitch=model?clamp(read(pose.pitch,47),29,76)*rad:Math.PI/2;
  const horizontal=Math.sin(pitch),vertical=model?Math.cos(pitch):0;
  const projectPlane=([x,y])=>[x*c-y*s,(x*s+y*c)*horizontal];
  const [x0,y0,x1,y1]=bounds(rooms.flatMap(r=>r.poly.map(projectPlane)));
  const margin=clamp(Math.min(width,height)*.04,12,32);
  const normal=Math.max(.0001,Math.min(
    (width-2*margin)/(x1-x0+.20), (height-2*margin)/(y1-y0+.20+1.15*vertical)
  ));
  let midX=(x0+x1)/2,midY=(y0+y1-.75*vertical)/2,fit=1;
  const focus=rooms[pose.focus];
  if(focus){
    const [l,t,r,b]=bounds(focus.poly.map(projectPlane));
    fit=clamp(Math.min(width/(r-l+1.1),height/(b-t+1.3))*0.86/normal,1,3.6);
    midX=(l+r)/2;midY=(t+b-.6*vertical)/2;
  }
  const scale=normal*clamp(fit*read(pose.zoom,1),.72,5);
  const dx=clamp(width/2-midX*scale+read(pose.x,0),width*.24-x1*scale,width*.76-x0*scale);
  const dy=clamp(height/2-midY*scale+read(pose.y,0),height*.24-y1*scale,height*.76-y0*scale);
  const at=([x,y],z=0)=>[dx+scale*(x*c-y*s),dy+scale*(horizontal*(x*s+y*c)-z*vertical)];
  function plane(ctx,[x,y],z=0) {
    ctx.transform(scale*c,scale*s*horizontal,-scale*s,scale*c*horizontal,...at([x,y],z));
  }
  const anchors=rooms.map(anchor);
  function project(index,local) {
    const r=rooms[index];
    return r?at(xy(local)?plus(r.origin,local):anchors[index]):[NaN,NaN];
  }
  function unproject(u,v){
    const x=(u-dx)/scale, y=(v-dy)/(scale*horizontal);
    return [x*c+y*s,y*c-x*s];
  }
  return {at,plane,scale,model,project,unproject,angle,pitch};
}

function shape(points,closed=true){
  const p=new Path2D();
  points.forEach(([x,y],i)=>i?p.lineTo(x,y):p.moveTo(x,y));
  if(closed)p.closePath();
  return p;
}
function fill(ctx,path,colour){
  ctx.fillStyle=colour; ctx.fill(path);
}
function stroke(ctx,path,colour,w){
  ctx.lineWidth=w; ctx.strokeStyle=colour; ctx.stroke(path);
}
function gradient(ctx,a,b,...colours){
  const g=ctx.createLinearGradient(...a,...b);
  colours.forEach((colour,i)=>g.addColorStop(i/(colours.length-1),colour));
  return g;
}
function rect(center,w,h,angle=0){
  const c=Math.cos(angle),s=Math.sin(angle);
  return [[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]]
    .map(([x,y])=>[center[0]+x*c-y*s,center[1]+x*s+y*c]);
}

// Split coplanar walls at adjacent room corners and opening boundaries. A gap
// declared on either side removes the shared span from both rooms.
function wallSegments(scene) {
  const planes=new Map(), out=[];
  const byRoom=scene.rooms.map(()=>[]);
  for(const o of scene.openings||[])if(byRoom[o.room])byRoom[o.room].push(o);
  scene.rooms.forEach(({poly,origin},id)=>{
    let signedArea=0;
    poly.forEach(([x,y],i)=>{
      const [u,v]=poly[(i+1)%poly.length];
      signedArea+=x*v-y*u;
    });
    poly.forEach((start,i)=>{
      const end=poly[(i+1)%poly.length], v=Math.abs(start[0]-end[0])<1e-5;
      if(!v && Math.abs(start[1]-end[1])>1e-5){
        out.push({start,end,outer:true});return;
      }
      const axis=v?1:0, offset=start[1-axis], forward=(end[axis]>start[axis])===(signedArea>0);
      const side=v?(forward?"east":"west"):(forward?"north":"south");
      const a=Math.min(start[axis],end[axis]),b=Math.max(start[axis],end[axis]);
      const gaps=byRoom[id].filter(o=>o.side===side).map(o=>{
        const from=origin[axis]+o.offset;
        return {a:from,b:from+o.width,glass:o.window};
      }).filter(g=>g.b>a && g.a<b);
      const key=axis+":"+Math.round(offset*1e5);
      if(!planes.has(key))planes.set(key,{axis,offset,edges:[]});
      planes.get(key).edges.push({id,a,b,gaps});
    });
  });
  const joins=(scene.joins||[]).filter(j=>j?.length===2);
  for(const {axis,offset,edges} of planes.values()){
    const coords=[...new Set(edges.flatMap(e=>[e.a,e.b,...e.gaps.flatMap(g=>[g.a,g.b])]))].sort((a,b)=>a-b);
    const pos=v=>axis?[offset,v]:[v,offset];
    for(let i=1;i<coords.length;i++){
      const a=coords[i-1],b=coords[i],m=(a+b)/2;
      if(b-a<.001)continue;
      const current=edges.filter(e=>e.a<m&&m<e.b);
      if(!current.length || joins.some(j=>j.every(k=>current.some(e=>e.id===k))))continue;
      const gap=current.flatMap(e=>e.gaps).find(g=>g.a<m&&m<g.b);
      if(gap&&!gap.glass)continue;
      const outer=current.length===1;
      out.push({start:pos(a),end:pos(b),outer,glass:!!gap,
        rail:outer&&scene.rooms[current[0].id].outdoor});
    }
  }
  return out;
}

// Small repeatable material samples. The grain lives in world space, so it
// does not swim when the camera moves. No external textures or image requests.
const surfaces=new WeakMap();
function sample(ctx,kind) {
  const doc=ctx.canvas?.ownerDocument;
  if(!doc||!ctx.createPattern)return null;
  if(!surfaces.has(doc))surfaces.set(doc,new Map());
  const bank=surfaces.get(doc);
  if(!bank.has(kind)){
    const n=256, tile=doc.createElement("canvas");
    tile.width=tile.height=n;
    const g=tile.getContext("2d"),layer=g.createImageData(n,n);
    let seed=19;
    const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const i=(y*n+x)*4,u=x*Math.PI/128,v=y*Math.PI/128;
      const ripple=Math.sin(2*u+Math.cos(3*v))+.45*Math.sin(7*u+5*v);
      const wood=kind==="oak";
      const vein=wood?Math.sin(v*56+ripple*1.5)+.65*Math.cos(v*29+2*Math.sin(u+3*v)):
        Math.pow(Math.abs(Math.sin(u+v+Math.sin(3*v+2*u)*.51+.25*ripple)),32);
      const value=(rand()-.49)*(wood?1.7:1.35)+vein*(wood?.6:.34)+.21*Math.sin(v*3+u);
      layer.data.set(value>0?[255,248,222,value*24]:[75,52,37,-value*16],i);
    }
    g.putImageData(layer,0,0);bank.set(kind,tile);
  }
  return ctx.createPattern(bank.get(kind),"repeat");
}
function finishFloor(ctx,cam,r) {
  const [x,y]=r.origin, w=r.extent[0]-x,h=r.extent[1]-y;
  if(w<=0||h<=0)return;
  const oak=r.surface==="wood", tile=r.surface==="tile";
  const colours=r.outdoor?["#d2d3c7","#b3bbad"]:oak?["#e6c7a2","#c39770"]:
    tile?["#e9eeea","#c2d0ce"]:["#f4eee3","#dacebd"];
  ctx.save();
  cam.plane(ctx,r.origin);
  ctx.clip(shape(r.poly.map(p=>[p[0]-x,p[1]-y])));
  ctx.fillStyle=gradient(ctx,[0,0],[w*.84,h],...colours);
  ctx.fillRect(0,0,w,h);
  const pitch=Math.max(oak ? .205:r.outdoor?.44:.79,h/65,w/65);
  for(let j=0;j*pitch<h;j++){
    const dy=j*pitch, length=oak?pitch*9:pitch;
    for(let i=oak?-1:0;i*length<w;i++){
      const dx=i*length+(oak?j%3*length/3:0);
      const grain=Math.sin(j*37+i*7);
      ctx.fillStyle=grain>.3?"#fff8ec37":grain<-.4?"#75402013":"#0000";
      ctx.fillRect(dx,dy,length,pitch);
      ctx.strokeStyle=oak?"#88552f27":"#6860511c";
      ctx.lineWidth=clamp(.5/cam.scale,.007,.022);
      ctx.beginPath();ctx.moveTo(dx,dy+pitch);ctx.lineTo(dx,dy);ctx.lineTo(dx+length,dy);ctx.stroke();
      if(oak){
        ctx.strokeStyle="#fffdeb3d";
        ctx.beginPath();ctx.moveTo(dx,dy+pitch*.42);
        ctx.quadraticCurveTo(dx+length*.65,dy+pitch*(.4+.24*grain),dx+length,dy+pitch*.4);ctx.stroke();
      }
    }
  }
  const grain=sample(ctx,oak?"oak":"stone");
  if(grain){
    const detail=oak?98:125;
    ctx.scale(1/detail,1/detail);
    ctx.fillStyle=grain;ctx.fillRect(0,0,w*detail,h*detail);
  }
  ctx.restore();
}
function daylight(ctx,cam,segments,paths){
  ctx.save();
  const home=new Path2D();
  for(const path of paths)home.addPath(path);
  ctx.clip(home);
  cam.plane(ctx,[0,0]);
  for(const {start:a,end:b,glass,outer} of segments){
    if(!outer||!glass)continue;
    for(const direction of [1,-1]){
      const beam=[direction*.9,direction*-1.82];
      const q=plus(a,beam),t=plus(b,beam);
      const pool=gradient(ctx,middle(a,b),middle(q,t),"#fffdea9e","#fff6df52","#fffbef00");
      fill(ctx,shape([a,b,t,q]),pool);
      stroke(ctx,shape([middle(a,b),middle(q,t)],false),gradient(ctx,a,q,"#84694b26","#84694b00"),.05);
    }
  }
  ctx.restore();
}

// Each visible side is an actual projected face. Top materials remain crisp
// at any display scale, with distinct reflection values on the two wall axes.
function sides(ctx,cam,poly,bottom,top,shades) {
  if(!cam.model || bottom===top)return;
  const topPts=poly.map(v=>cam.at(v,top));
  topPts.forEach((a,i)=>{
    const j=(i+1)%poly.length, b=topPts[j];
    if(b[0]>=a[0])return;
    const path=shape([a,b,cam.at(poly[j],bottom),cam.at(poly[i],bottom)]);
    const index=b[1]>a[1]?0:1;
    const colour=gradient(ctx,a,cam.at(poly[i],bottom),shades[index],shades[2]);
    fill(ctx,path,colour);stroke(ctx,path,shades[index],.35);
  });
}
function block(ctx,cam,poly,bottom,top,colours){
  sides(ctx,cam,poly,bottom,top,colours);
  const path=shape(poly.map(v=>cam.at(v,top)));
  fill(ctx,path,colours[3]);
  return path;
}
function walls(ctx,cam,segments) {
  for(const {start,end,outer,glass,rail} of segments){
    const length=Math.hypot(end[0]-start[0],end[1]-start[1]);
    const depth=outer ? .15:.105, high=glass ? .20:rail ? .28:outer ? .75:.58;
    const angle=Math.atan2(end[1]-start[1],end[0]-start[0]);
    const poly=rect(middle(start,end),length+depth*.93,depth,angle);
    const material=glass?["#98aaad","#c4d5d6","#738487","#8d9ca0"]:
      rail?["#a1a799","#b5b7a9","#6d7268","#c1c6bf"]:
      ["#9d9a8f","#d1c9bb","#83796e",cam.model?"#fffcf2":outer?"#495159":"#747875"];
    const p=block(ctx,cam,poly,0,high,material);
    stroke(ctx,p,cam.model?"#35302630":"#232f3630",.5);
    if(glass){
      if(cam.model){
        const panel=shape([cam.at(start,high),cam.at(end,high),cam.at(end,.65),cam.at(start,.65)]);
        fill(ctx,panel,gradient(ctx,cam.at(start,.65),cam.at(start,high),"#dbfbff94","#91bac679"));
        stroke(ctx,panel,"#718a8eaf",.85);
        if(length>1.15){
          const center=middle(start,end);
          stroke(ctx,shape([cam.at(center,high),cam.at(center,.65)],false),"#758989ba",1.5);
        }
      }
      stroke(ctx,shape([cam.at(start,high),cam.at(end,high)],false),"#d4edf1",depth*cam.scale*.62);
      const centre=middle(start,end);
      const a=-Math.sin(angle)*depth/2,b=Math.cos(angle)*depth/2;
      stroke(ctx,shape([cam.at(plus(centre,[a,b]),high),cam.at(plus(centre,[-a,-b]),high)],false),"#68787b",1);
    }
  }
}
const heights={rug:0, bed:.42, sofa:.44, armchair:.42, chair:.32, shelf:.50,
  kitchen:.61, table:.60, coffee_table:.32, nightstand:.34, side_table:.38,
  wardrobe:.77, washer:.58, fridge:.79, tv:.56, plant:.27, shower:.08,
  toilet:.28, sink:.46, bench:.31};

function objects(scene,cam) {
  const results=[];
  for(const room of scene.rooms){
    const pieces=room.furniture||[];
    const counters=pieces.filter(f=>f.type==="kitchen").sort((a,b)=>b.w-a.w);
    const addSink=counters.length>1&&!pieces.some(f=>f.type==="sink");
    for(let f of pieces){
      if(!xy(f.at)||!Object.hasOwn(heights,f.type)||!(f.w>0&&f.h>0&&f.w<100&&f.h<100))continue;
      if(f.type==="kitchen"&&f!==counters[0]){
        f=addSink&&f===counters[1]&&f.w>.85?{...f,type:"sink"}:{...f,counterOnly:true};
      }
      const pos=plus(room.origin,f.at), angle=(Number(f.rotation)||0)*rad;
      const z=heights[f.type];
      const corners=rect(pos,f.w,f.h,angle);
      const order=f.type==="rug"?-Infinity:cam.at(pos)[1];
      results.push({f,pos,angle,z,corners,order});
    }
  }
  return results.sort((a,b)=>a.order-b.order);
}
function furniture(ctx,cam,items) {
  const fabric=["#b2a18e","#cbbca7","#897766"];
  const wood=["#ad885f","#c8a77e","#8a6b4c"];
  const stone=["#9ba09c","#c6cac7","#707771"];
  for(const {f,pos,angle,z,corners} of items){
    if(z){
      const polygon=shape(corners.map(v=>cam.at(v)));
      ctx.save();
      ctx.translate(cam.scale*z*.14,cam.scale*z*.17);
      ctx.shadowBlur=clamp(cam.scale*z*.34,2,16);
      ctx.shadowColor="#44332270";
      fill(ctx,polygon,"#45351e24");
      stroke(ctx,polygon,"#45351e12",cam.scale*.085);
      ctx.restore();
      if(cam.model&&drawSolidFurniture(ctx,cam,f,pos,angle,z))continue;
      if(cam.model&&f.type!=="plant"){
        const seat=["sofa","armchair","bed","bench"].includes(f.type);
        const material=seat?fabric:["kitchen","fridge","washer","toilet","shower","sink"].includes(f.type)?stone:wood;
        if(["table","side_table","coffee_table","chair"].includes(f.type)){
          for(const p of rect(pos,f.w*.7,f.h*.67,angle))block(ctx,cam,rect(p,.055,.055,angle),0,z-.07,[...wood,wood[0]]);
          sides(ctx,cam,rect(pos,f.w*.91,f.h*.89,angle),z-.08,z,wood);
        }else{
          sides(ctx,cam,rect(pos,f.w*.956,f.h*.938,angle),0,z,material);
        }
      }
    }
    ctx.save();
    cam.plane(ctx,pos,z);
    ctx.rotate(angle);
    drawFurnishing(ctx,f);
    ctx.restore();
  }
}

function makeBase(canvas,scene,w,h,dpr,model,pose,key){
  const cam=projectHouse(scene.rooms,w,h,model,pose);
  const surface=canvas.ownerDocument.createElement("canvas");
  surface.width=canvas.width;surface.height=canvas.height;
  const ctx=surface.getContext("2d");
  ctx.scale(dpr,dpr);
  ctx.lineJoin="round";
  const rooms=scene.rooms.map(r=>shape(r.poly.map(v=>cam.at(v))));
  const ordered=scene.rooms.slice().sort((a,b)=>cam.at(anchor(a))[1]-cam.at(anchor(b))[1]);
  ctx.save();
  ctx.shadowColor="#14233145";
  ctx.shadowBlur=dpr*clamp(cam.scale*.28,6,22);
  ctx.shadowOffsetY=dpr*clamp(cam.scale*.18,3,15);
  for(const r of ordered)fill(ctx,shape(r.poly.map(p=>cam.at(p,-.16))),"#6a655e");
  ctx.restore();
  for(const r of ordered) {
    const sum=r.poly.reduce((v,[x,y],i)=>{
      const b=r.poly[(i+1)%r.poly.length];return v+x*b[1]-y*b[0];
    },0);
    const poly=sum>0?r.poly:r.poly.slice().reverse();
    sides(ctx,cam,poly,-.20,0,["#767673","#92918a","#606261"]);
  }
  for(const r of ordered)finishFloor(ctx,cam,r);
  const segments=wallSegments(scene).sort((a,b)=>
    cam.at(middle(a.start,a.end))[1]-cam.at(middle(b.start,b.end))[1]);
  if(model)daylight(ctx,cam,segments,rooms);
  for(const s of segments){
    if(s.glass)continue;
    const edge=shape([cam.at(s.start),cam.at(s.end)],false);
    for(const [width,color] of [[.58,"#493e2b09"],[.4,"#493e2b0e"],[.28,"#493e2b15"],[.18,"#493e2b25"]]){
      stroke(ctx,edge,color,cam.scale*width);
    }
  }
  furniture(ctx,cam,objects(scene,cam));
  walls(ctx,cam,segments);
  return {surface,cam,rooms,w,h,model,dpr,scene,key};
}

// The HA reading sets the light colour. Sources without colour data use
// a warm-white curve. Light pools follow the floor, never screen coordinates.
function palette(point){
  const rgb=point.tint;
  if(Array.isArray(rgb)&&rgb.length===3&&rgb.every(v=>Number.isFinite(v)&&v>=0&&v<=255))
    return rgb.map(v=>Math.round(30+v*.88));
  if(!Number.isFinite(point.kelvin))return [255,191,89];
  const t=clamp((point.kelvin-2100)/4400,0,1);
  return [Math.round(255-50*t),Math.round(155+79*t),Math.round(55+200*t)];
}
const alpha=(rgb,a)=>"rgba("+rgb.join(",")+","+a+")";
function radial(ctx,at,radius,spot,tone){
  const [x,y]=at;
  const glow=ctx.createRadialGradient(x,y,0,x,y,radius);
  glow.addColorStop(0,"#fffdf4ef");
  glow.addColorStop(spot?.15:.08,alpha(tone.map(c=>Math.round(127+c/2)),.87));
  glow.addColorStop(.27,alpha(tone,.54));
  glow.addColorStop(.54,alpha(tone,.29));
  glow.addColorStop(.82,alpha(tone,.09));
  glow.addColorStop(1,alpha(tone,0));
  ctx.fillStyle=glow;
  ctx.fillRect(x-radius,y-radius,radius*2,radius*2);
}
function strip(ctx,coords,tone){
  const run=shape(coords,false);
  ctx.lineJoin="round";ctx.lineCap="round";
  for(const [width,opacity] of [[1.15,.045],[.87,.07],[.62,.12],[.42,.17],[.27,.26],[.16,.56],[.085,.96]])
    stroke(ctx,run,alpha(tone,opacity),width);
  stroke(ctx,run,"#fffde6",.052);
}
// A newly positioned strip has no original polyline. Trace a short section
// parallel to the nearest actual edge, even for a recessed wall.
function stripLine(r,p) {
  const poly=r.poly.map(([x,y])=>[x-r.origin[0],y-r.origin[1]]);
  let best=Infinity,line=null;
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],dx=b[0]-a[0],dy=b[1]-a[1];
    const len=Math.hypot(dx,dy);
    if(len<.18)continue;
    const t=clamp(((p[0]-a[0])*dx+(p[1]-a[1])*dy)/len**2,0,1);
    const distance=Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
    if(distance>=best)continue;
    best=distance;
    line=[-1,1].map(dir=>plus(p,[dir*dx,dir*dy].map(k=>k*Math.min(.42,1.1/len))));
  }
  return line;
}
function illuminate(ctx,scene,base,view) {
  const {rooms,cam,w,h}=base;
  if(view.night){
    ctx.save();
    ctx.globalCompositeOperation="source-atop";
    ctx.fillStyle=gradient(ctx,[0,0],[w*.3,h],"#172941a0","#0a193aca");
    ctx.fillRect(0,0,w,h);
    ctx.restore();
  }
  const ambient=new Set();
  for(const point of view.points||[]){
    if(point.lit!==true||!["lamp","spot","strip","floor"].includes(point.type))continue;
    const room=scene.rooms[point.room], mask=rooms[point.room];
    if(!room||!mask)continue;
    const brightness=Number.isFinite(point.brightness)?clamp(point.brightness,0,1):1;
    if(brightness<=0)continue;
    const index=point.lightIndex;
    const fixture=Number.isInteger(index)&&index>=0?room.lights?.[index]:null;
    const at=xy(fixture?.at)?fixture.at:point.at;
    ctx.save();
    ctx.clip(mask);
    const tone=palette(point);
    const level=Math.pow(brightness,.62);
    if(view.night&&!ambient.has(room)){
      // Reveal the original material in lit rooms, preserving texture.
      ctx.globalAlpha=level*(point.type==="lamp"?.56:.31);
      ctx.drawImage(base.surface,0,0,base.surface.width,base.surface.height,0,0,w,h);
      ambient.add(room);
    }
    cam.plane(ctx,room.origin);
    ctx.globalAlpha=level;
    const line=point.type==="strip"&&(fixture?.line?.length>=2?fixture.line.filter(xy):xy(at)&&stripLine(room,at));
    if(line?.length>=2){
      strip(ctx,line,tone);
    }else if(xy(at)){
      const spot=point.type==="spot", floor=point.type==="floor";
      const dots=spot?[at,...(fixture?.spots||[]).filter(xy)]:[at];
      const radius=spot ? .84:floor?1.36:point.type==="strip"?1.15:2.54;
      for(const pos of dots)radial(ctx,pos,radius,spot,tone);
    }
    ctx.restore();
  }
  if(Number.isInteger(view.room)&&rooms[view.room]){
    const path=rooms[view.room];
    fill(ctx,path,view.night?"#9ff1dc09":"#27746108");
    stroke(ctx,path,view.night?"#9bdfce":"#22826d",2);
  }
}

// The cached backing surface contains only static architecture. States and
// selection are composited on every call; a model edit supplies a new scene.
export function paintSpace(canvas,scene,view={}){
  const w=canvas.clientWidth, h=canvas.clientHeight;
  const model=view.mode==="model";
  const ctx=canvas.getContext("2d");
  if(!ctx||!w||!h||!scene?.rooms?.length){
    cache.delete(canvas);
    if(ctx)ctx.clearRect(0,0,canvas.width,canvas.height);
    return {project:()=>[NaN,NaN],unproject:()=>[NaN,NaN]};
  }
  const dpr=Math.min(Math.max(1.35,globalThis.devicePixelRatio||1),3,Math.sqrt(3600000/(w*h)),4096/w,4096/h);
  const width=Math.round(w*dpr), height=Math.round(h*dpr);
  if(canvas.width!==width)canvas.width=width;
  if(canvas.height!==height)canvas.height=height;
  const key=JSON.stringify(view.pose||{});
  let base=cache.get(canvas);
  if(!base||base.key!==key||base.scene!==scene||base.w!==w||base.h!==h||base.dpr!==dpr||base.model!==model){
    base=makeBase(canvas,scene,w,h,dpr,model,view.pose,key);
    cache.set(canvas,base);
  }
  ctx.save();
  try{
    ctx.resetTransform();
    ctx.clearRect(0,0,width,height);
    ctx.drawImage(base.surface,0,0);
    ctx.scale(dpr,dpr);
    illuminate(ctx,scene,base,view);
  }finally{ctx.restore()}
  return {project:base.cam.project,unproject:base.cam.unproject};
}

// Collision avoidance has a fixed iteration budget. Never reattach a point
// outside the viewport to the screen edge: the list remains the full index.
export function layoutMarkers(camera,points,width,height,gap,limit=96){
  const packed=[],half=gap*.5;
  for(const p of points){
    if(packed.length>=limit)break;
    const [u,v]=camera.project(p.room,p.at);
    if(!Number.isFinite(u)||!Number.isFinite(v)||u<0||u>width||v<0||v>height)continue;
    const sx=clamp(u,half,width-half),sy=clamp(v,half,height-half);
    let best=-1,x=sx,y=sy;
    for(let j=0;j<=60;j++){
      const dist=j===0?0:gap*(1.01+Math.floor((j-1)/10)*.4);
      const a=sx+Math.cos(j*2.4)*dist,b=sy+Math.sin(j*2.4)*dist;
      if(a<half||b<half||a>width-half||b>height-half)continue;
      let score=gap**2;
      for(const prev of packed){
        score=Math.min(score,(prev.x-a)**2+(prev.y-b)**2);
        if(score<=best)break;
      }
      if(score>best){best=score;x=a;y=b}
      if(best>=gap**2)break;
    }
    packed.push({p,u,v,x,y,lead:Math.hypot(x-u,y-v)>4});
  }
  return packed;
}
export function drawSpaceMarkers(ctx,camera,points,width,height){
  const r=clamp(Math.min(width,height)/43,8,12);
  const markers=layoutMarkers(camera,points.filter(p=>p.at),width,height,2*r+2,160);
  ctx.save();
  for(const {lead,u,v,x,y} of markers)if(lead){
    stroke(ctx,shape([[u,v],[x,y]],false),"#34473d99",1.2);
  }
  for(const {p,x,y} of markers)drawMarker(ctx,p,x,y,r);
  ctx.restore();
}
