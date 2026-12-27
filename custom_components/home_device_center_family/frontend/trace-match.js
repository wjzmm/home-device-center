// SPDX-License-Identifier: Apache-2.0
// Optional, geometry-only comparison after tracing. A match is a suggestion
// against an existing plan, never evidence of blind recognition or device identity.
const EPS=1e-10;
const bounded=n=>Math.max(0,Math.min(1,n));
const near=0.03; // Fraction of the whole plan after normalizing each axis.
const span=(a,b,c,d)=>Math.max(0,Math.min(b,d)-Math.max(a,c));

function shape(room,project){
  const poly=room.poly.map(project);
  const walls=[];
  let area=0,perimeter=0;
  for(const [i,[x,y]] of poly.entries()){
    const [u,v]=poly[(i+1)%poly.length];
    const dx=u-x,dy=v-y,length=Math.hypot(dx,dy);
    if(!length)return null;
    area+=x*v-y*u;
    perimeter+=length;
    walls.push({x,y,u,v,dx:dx/length,dy:dy/length,length,
      bottom:Math.max(y,v),top:Math.min(y,v)});
  }
  if(!(area>EPS))return null; // normalizeHouse emits clockwise screen coordinates.
  return {area:area/2,perimeter,walls,origin:project(room.origin),extent:project(room.extent),
    scans:walls.filter(w=>w.dy!==0),openings:[]};
}

function plan(scene){
  const rows=scene?.rooms;
  if(!Array.isArray(rows)||!rows.length||rows.length>90)return null;
  const nums=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
  let budget=1024,x=Infinity,y=Infinity,u=-Infinity,v=-Infinity;
  for(const r of rows){
    if(!nums(r?.origin)||!nums(r.extent)||!Array.isArray(r.poly)||r.poly.length<3||
       r.poly.length>120||(budget-=r.poly.length)<0||!r.poly.every(nums))return null;
    x=Math.min(x,r.origin[0]);y=Math.min(y,r.origin[1]);
    u=Math.max(u,r.extent[0]);v=Math.max(v,r.extent[1]);
  }
  const width=u-x,height=v-y;
  if(!(width>0&&height>0))return null;
  const rooms=rows.map(r=>shape(r,([a,b])=>[(a-x)/width,(b-y)/height]));
  if(rooms.some(r=>!r))return null;
  const openings=Array.isArray(scene.openings)?scene.openings:[];
  for(const o of openings.slice(0,500)){
    if(!Number.isInteger(o?.room)||!Number.isFinite(o.offset)||!Number.isFinite(o.width)||
       o.width<=0||!["north","south","west","east"].includes(o.side))continue;
    const room=rooms[o.room];
    if(!room)continue;
    const vertical=o.side==="east"||o.side==="west";
    const forward=o.side==="north"||o.side==="east";
    const unit=vertical?height:width;
    const start=room.origin[vertical?1:0]+o.offset/unit,end=start+o.width/unit;
    // The wall can be recessed on a concave room. Use the edge that contains
    // this span, not the room's bounding box, to locate the opening.
    for(const wall of room.walls){
      if(vertical?wall.dx!==0:wall.dy!==0)continue;
      const a=vertical?wall.y:wall.x,b=vertical?wall.v:wall.u;
      if((a<b)!==forward||start<Math.min(a,b)-EPS||end>Math.max(a,b)+EPS)continue;
      room.openings.push({side:o.side,glass:o.window,start,end,line:vertical?wall.x:wall.y});
      break;
    }
  }
  return rooms;
}

// At a vertex or an intersection between boundaries, the order of horizontal
// crossings may change. Between these levels the overlap width is linear, so
// midpoint integration gives polygon area even for slanted and concave rooms.
const xAt=(e,y)=>e.x+(e.u-e.x)*(y-e.y)/(e.v-e.y);
function cuts(room,y){
  return room.scans.filter(e=>e.top<y&&y<e.bottom).map(e=>xAt(e,y)).sort((a,b)=>a-b);
}
function intersection(a,b){
  if(a.origin.some((p,k)=>p>=b.extent[k]||b.origin[k]>=a.extent[k]))return 0;
  const levels=new Set([...a.walls,...b.walls].map(e=>e.y));
  for(const p of a.scans)for(const q of b.scans){
    const top=Math.max(p.top,q.top),bottom=Math.min(p.bottom,q.bottom);
    if(top>=bottom)continue;
    const d=xAt(p,top)-xAt(q,top),f=xAt(p,bottom)-xAt(q,bottom);
    if(d*f<0)levels.add(top+(bottom-top)*d/(d-f));
  }
  const heights=[...levels].sort((a,b)=>a-b);
  let area=0;
  for(let i=1;i<heights.length;i++){
    const h=heights[i]-heights[i-1],mid=heights[i]-h/2;
    const left=cuts(a,mid),right=cuts(b,mid);
    for(let j=0,k=0;j+1<left.length&&k+1<right.length;){
      area+=h*span(left[j],left[j+1],right[k],right[k+1]);
      if(left[j+1]<right[k+1])j+=2;else k+=2;
    }
  }
  return Math.min(a.area,b.area,area);
}

// Count aligned wall length in both directions. Union the intervals so that
// splitting a wall into several segments neither penalizes nor inflates a match.
function aligned(a,b){
  let length=0;
  for(const p of a.walls){
    const spans=[];
    for(const q of b.walls){
      if(p.dx*q.dx+p.dy*q.dy<.99)continue;
      const normal=(x,y)=>Math.abs((x-p.x)*p.dy-(y-p.y)*p.dx);
      if(Math.max(normal(q.x,q.y),normal(q.u,q.v))>near+EPS)continue;
      const start=(q.x-p.x)*p.dx+(q.y-p.y)*p.dy,end=(q.u-p.x)*p.dx+(q.v-p.y)*p.dy;
      if(end>0&&start<p.length)spans.push([start,Math.min(end,p.length)]);
    }
    let seen=0;
    for(const [start,end] of spans.sort((l,r)=>l[0]-r[0])){
      length+=Math.max(0,end-Math.max(start,seen));
      seen=Math.max(seen,end);
    }
  }
  return length;
}

function countOpenings(left,right){
  const choices=left.map(a=>right.flatMap((b,i)=>{
    if(a.side!==b.side||a.glass!==b.glass||Math.abs(a.line-b.line)>near+EPS)return [];
    const overlap=span(a.start,a.end,b.start,b.end);
    return overlap>0&&overlap+EPS>=.5*Math.max(a.end-a.start,b.end-b.start)?[i]:[];
  }));
  // Maximum one-to-one count. A second competing opening may use a different
  // candidate rather than counting the first window twice.
  const owner=new Map();
  function place(k,visited){
    for(const j of choices[k]){
      if(visited.has(j))continue;
      visited.add(j);
      if(!owner.has(j)||place(owner.get(j),visited)){
        owner.set(j,k);return true;
      }
    }
    return false;
  }
  for(let k=0;k<choices.length;k++)place(k,new Set());
  return owner.size;
}

function agrees(best,others,side){
  return others.every(o=>o===best||(
    best.iou-o.iou>=.15-EPS&&
    // Veto a plausible split or merge, even if one fragment is dominant.
    !(o[side]>=.12-EPS&&o[side==="left"?"right":"left"]>=.55-EPS)
  ));
}

export function compareTrace(detected,reference){
  const a=plan(detected),b=plan(reference),pairs=[];
  if(!a||!b)return {score:0,pairs,openings:0};
  const rows=a.map(()=>[]),cols=b.map(()=>[]);
  for(const [i,p] of a.entries())for(const [j,q] of b.entries()){
    const area=intersection(p,q);
    if(area<=EPS)continue;
    const iou=bounded(area/(p.area+q.area-area));
    const candidate={i,j,area,iou,left:area/p.area,right:area/q.area};
    rows[i].push(candidate);cols[j].push(candidate);
  }
  let covered=0,quality=0,openings=0;
  for(const row of rows){
    if(!row.length)continue;
    const best=row.reduce((l,r)=>l.iou>=r.iou?l:r);
    const {i,j,iou,area,left,right}=best;
    if(!agrees(best,row,"left")||!agrees(best,cols[j],"right"))continue;
    const p=a[i],q=b[j];
    const wall=bounded((aligned(p,q)+aligned(q,p))/(p.perimeter+q.perimeter));
    covered+=area;
    quality+=.35*iou+.15*wall;
    if(iou<.62-EPS||Math.min(left,right)<.72-EPS||(wall<.40-EPS&&iou<.80-EPS))continue;
    pairs.push({room:i,reference:j,iou});
    openings+=countOpenings(p.openings,q.openings);
  }
  // Symmetric area coverage (50%), per-room IoU (35%) and wall support (15%).
  // Unpaired rooms contribute zero. This is not an accuracy estimate.
  const total=[...a,...b].reduce((n,r)=>n+r.area,0);
  const score=bounded(covered/total+2*quality/(a.length+b.length));
  return {score,pairs,openings};
}

export function borrowLabels(detected,reference){
  const copy=structuredClone(detected);
  const {pairs}=compareTrace(detected,reference);
  if(!pairs.length)return copy;
  const ids=new Set([reference.id,...reference.rooms.map(r=>r.id)]);
  for(const pair of pairs){
    const source=reference.rooms[pair.reference],target=copy.rooms[pair.room];
    // normalizeHouse falls back to a room ID if the source had no name.
    const name=typeof source.name==="string"?source.name.trim():"";
    if(name&&name.length<=80&&!ids.has(name)&&
      !/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069<>]/u.test(name)&&
      !/^[a-z][a-z0-9_]*\.[a-z0-9_]+$/i.test(name))target.name=name;
    if(["wood","tile","stone"].includes(source.surface))target.surface=source.surface;
  }
  return copy;
}
