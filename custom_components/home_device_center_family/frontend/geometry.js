// SPDX-License-Identifier: Apache-2.0
// World geometry uses metres. Items, markers and effects use room-local XY.
const decorTypes = new Set(("bed rug sofa chair armchair table coffee_table side_table nightstand shelf "+
  "wardrobe kitchen sink washer fridge shower toilet plant bench tv").split(" "));
const sides = new Set(["north","south","east","west"]);
const invalid = () => { throw new TypeError("户型数据格式错误或超出预览范围。"); };
const record = obj => obj && typeof obj==="object" && !Array.isArray(obj) ? obj : invalid();
function list(value,max){
  if(value==null)return [];
  if(!Array.isArray(value)||value.length>max)invalid();
  return Array.from(value);
}
function id(value){
  if(Number.isSafeInteger(value))value=String(value);
  if(typeof value!=="string" || !value.trim() || value.length>128 ||
    /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value) ||
    Object.hasOwn(Object.prototype,value) || value==="prototype")invalid();
  return value;
}
const nameOf = (text,fallback) => typeof text==="string" ?
  text.slice(0,80).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g," ").trim()||fallback : fallback;
const entityId = v => typeof v==="string" && v.length<=255 && /^[a-z][a-z0-9_]*\.[a-z0-9_]+$/.test(v) ? v : null;
const round = v => Math.round(v*10000)/10000;
const number = n => Number.isFinite(n)&&Math.abs(n)<=1000 ? round(n) : invalid();
const coords = xy => Array.isArray(xy)&&xy.length===2 ? [number(xy[0]),number(xy[1])] : invalid();
const same = (a,b) => a[0]===b[0]&&a[1]===b[1];
const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const bounded = (v,a,b) => v>=Math.min(a,b)-1e-9&&v<=Math.max(a,b)+1e-9;
function onEdge(a,b,p){
  return Math.abs(cross(a,b,p))<1e-10 && bounded(p[0],a[0],b[0]) && bounded(p[1],a[1],b[1]);
}
function polygon(r){
  if(r.rect!=null){
    const [x,y,w,h]=list(r.rect,4).map(number);
    if(!(w>0&&h>0))invalid();
    return [[x,y],[round(x+w),y],[round(x+w),round(y+h)],[x,round(y+h)]];
  }
  const poly=list(r.polygon,121).map(coords);
  if(poly.length&&same(poly.at(-1),poly[0]))poly.pop();
  const n=poly.length;
  if(n<3||n>120)invalid();
  let area=0;
  for(let i=0;i<n;i++){
    const a=poly[i],b=poly[(i+1)%n],c=poly[(i+2)%n];
    if(same(a,b)||onEdge(a,b,c)||onEdge(b,c,a))invalid();
    area+=cross(poly[0],a,b);
    for(let j=i+2;j<n;j++){
      if(i===0&&j===n-1)continue;
      const start=poly[j],end=poly[(j+1)%n];
      if(onEdge(a,b,start)||onEdge(a,b,end)||onEdge(start,end,a)||onEdge(start,end,b)||
        (cross(a,b,start)*cross(a,b,end)<0 && cross(start,end,a)*cross(start,end,b)<0))invalid();
    }
  }
  if(Math.abs(area)<1e-10)invalid();
  // Canonical winding for interpreting wall sides with positive Y downwards.
  return area>0?poly:poly.reverse();
}

function inside(room,p,boundary){
  if(!room?.poly?.length||!Array.isArray(p)||p.length!==2||!Number.isFinite(p[0])||!Number.isFinite(p[1]))return false;
  const xy=[p[0]+room.origin[0],p[1]+room.origin[1]], [x,y]=xy;
  let hit=false;
  for(let i=0,j=room.poly.length-1;i<room.poly.length;j=i++){
    const a=room.poly[i],b=room.poly[j];
    if(onEdge(a,b,xy))return boundary;
    if((a[1]>y)!==(b[1]>y) && x<a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]))hit=!hit;
  }
  return hit;
}

// A wall-mounted marker may sit exactly on an edge.
export function containsPoint(room,localXY){
  return inside(room,localXY,true);
}

export function centerPoint(room){
  const middle=room.origin.map((v,k)=>(room.extent[k]-v)/2);
  if(inside(room,middle,false))return middle;
  // For a concave room the centre of its bounding box can be outside. Each
  // horizontal band between successive vertex heights has stable edge order.
  const heights=[...new Set(room.poly.map(p=>p[1]))].sort((a,b)=>a-b);
  let best=null,score=0;
  for(let i=1;i<heights.length;i++){
    const y=(heights[i-1]+heights[i])/2;
    const xs=[];
    for(let j=0,k=room.poly.length-1;j<room.poly.length;k=j++){
      const [ax,ay]=room.poly[j],[bx,by]=room.poly[k];
      if((ay>y)!==(by>y))xs.push(ax+(y-ay)*(bx-ax)/(by-ay));
    }
    xs.sort((a,b)=>a-b);
    for(let j=1;j<xs.length;j+=2){
      const width=xs[j]-xs[j-1], height=heights[i]-heights[i-1];
      const quality=Math.min(width,height);
      if(quality<=score)continue;
      const local=[(xs[j-1]+xs[j])/2-room.origin[0],y-room.origin[1]];
      if(inside(room,local,false)){score=quality;best=local}
    }
  }
  return best||invalid();
}

function effect(raw){
  const a=record(raw),line=list(a.line,80).map(coords),spots=list(a.spots,80).map(coords);
  if(line.length+spots.length>80)invalid();
  const type=a.type==="strip"||a.type==="spot"?a.type:a.type==="lamp"?"lamp":line.length?"strip":spots.length?"spot":"lamp";
  return {type,at:coords(a.at??line[0]??spots[0]),line,spots,entity:entityId(a.entity)};
}
function pointKind(piece,entity){
  const domain=entity.split(".")[0];
  if(domain==="climate")return "air";
  if(domain==="cover")return "curtain";
  if(domain==="fan")return "fan";
  if(domain!=="light" && domain!=="switch")return "device";
  const model=typeof piece.model==="string"?piece.model.slice(-100):"";
  if(piece.type==="floor_lamp")return "floor";
  if(piece.type==="spot"||model.endsWith("_rail"))return "spot";
  if(piece.type==="strip"||model.endsWith("_line"))return "strip";
  return "lamp";
}

function pairLights(points,lights,seen){
  // Reserve every exact ID before considering display-only proxies. A light
  // footprint never replaces the actual entity attached to the fixture.
  const used=new Set();
  for(const point of points){
    if(!["lamp","spot","floor","strip"].includes(point.type))continue;
    const index=lights.findIndex(l=>l.entity===point.entity);
    if(index<0)continue;
    point.lightIndex=index;
    if(point.type==="lamp")point.type=lights[index].type;
    used.add(index);
  }
  // Unmatched footprints of one kind may describe different lamps. Prefer
  // neighbouring fixtures, and never reuse an index or steal a floor lamp.
  const pairs=[];
  lights.forEach((l,index)=>{
    if(used.has(index)||(l.entity&&seen.has(l.entity)))return;
    for(const p of points){
      if(p.lightIndex<0 && p.type===l.type)
        pairs.push({p,index,distance:Math.hypot(p.at[0]-l.at[0],p.at[1]-l.at[1])});
    }
  });
  pairs.sort((a,b)=>a.distance-b.distance);
  for(const {p,index} of pairs){
    const key=lights[index].entity;
    if(p.lightIndex>=0||used.has(index)||(key&&seen.has(key)))continue;
    p.lightIndex=index;
    used.add(index);
    if(key)seen.add(key);
  }
  lights.forEach((l,index)=>{
    if(used.has(index)||!l.entity||seen.has(l.entity))return;
    points.push({type:l.type,at:[...l.at],entity:l.entity,lightIndex:index});
    seen.add(l.entity);
  });
}

function normalizeRoom(raw,budget){
  const r=record(raw),key=id(r.id),poly=polygon(r);
  const origin=[0,1].map(k=>Math.min(...poly.map(p=>p[k])));
  const extent=[0,1].map(k=>Math.max(...poly.map(p=>p[k])));
  const pieces=list(r.furniture,200),effects=list(r.lights,80);
  budget.items-=pieces.length+effects.length;
  budget.edges-=poly.length;
  if(budget.items<0||budget.edges<0)invalid();
  const lights=effects.map(effect);
  budget.coordinates-=lights.reduce((sum,l)=>sum+l.line.length+l.spots.length,0);
  if(budget.coordinates<0)invalid();
  const furniture=[],points=[],seen=new Set();
  const heat=entityId(r.underfloor);
  for(const piece of pieces){
    record(piece);
    if(piece.at==null)continue;
    const at=coords(piece.at);
    if(decorTypes.has(piece.type)){
      const [w,h]=coords(piece.size??[.45,.45]);
      if(w<=0||h<=0)invalid();
      furniture.push({type:piece.type,at:[...at],w,h,rotation:number(piece.rotation??0)});
    }
    const entity=entityId(piece.entity);
    if(!entity||entity===heat||seen.has(entity))continue;
    seen.add(entity);
    points.push({type:pointKind(piece,entity),at,entity,lightIndex:-1});
  }
  if(heat){
    seen.add(heat);
    points.push({type:"heat",at:null,entity:heat,lightIndex:-1});
  }
  pairLights(points,lights,seen);
  const floor=typeof r.floor==="string"?r.floor.slice(0,120):"";
  return {id:key,name:nameOf(r.name,key),origin,extent,poly,
    surface:floor.includes("wood")?"wood":floor.includes("tile")?"tile":"stone",
    outdoor:r.kind==="outdoor",furniture,lights,points};
}

export function normalizeHouse(doc){
  const level=record(list(record(doc).levels,64)[0]);
  const budget={edges:1024,items:2500,coordinates:6000};
  const rooms=list(level.rooms,90).map(r=>normalizeRoom(r,budget));
  const ids=new Map(rooms.map((r,i)=>[r.id,i]));
  if(!rooms.length||ids.size!==rooms.length)invalid();
  const roomIndex=key=>typeof key==="string"||Number.isSafeInteger(key)?ids.get(String(key)):undefined;
  const openings=[],joins=[];
  for(const op of list(level.openings,500)){
    const room=roomIndex(record(op).room);
    if(room===undefined||!sides.has(op.side))continue;
    const offset=number(op.at),width=number(op.width);
    if(width<=0)invalid();
    openings.push({room,side:op.side,offset,width,window:op.type==="window"});
  }
  for(const wall of list(level.walls,300)){
    const pair=record(wall).between;
    if(!Array.isArray(pair)||pair.length!==2)continue;
    const indexes=pair.map(roomIndex);
    if(indexes[0]!==undefined&&indexes[1]!==undefined&&indexes[0]!==indexes[1])joins.push(indexes);
  }
  return {id:id(doc.id??level.id??"house"),name:nameOf(doc.name,nameOf(level.name,"空间")),rooms,openings,joins};
}
