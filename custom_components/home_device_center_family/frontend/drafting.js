// SPDX-License-Identifier: Apache-2.0
// Plan coordinates are metres, with +Y down. All camera and pointer coordinates
// are CSS pixels. Only the painting pass knows about backing-store resolution.
import { containsPoint, centerPoint } from "./geometry.js?rev=030";
import { drawFurnishing } from "./furnishings.js?rev=070";
import { drawMarker } from "./markers.js?rev=070";

const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const valid=([x,y]=[])=>Number.isFinite(x)&&Number.isFinite(y);
const add=([x,y],[u,v])=>[x+u,y+v];
const sub=([x,y],[u,v])=>[x-u,y-v];
const positive=n=>Number.isFinite(n)&&n>0;
const roomOnly=s=>s?.piece==null&&s?.opening==null;
const tau=2*Math.PI;
const font='-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';

function bounds(rooms){
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const {origin,extent} of rooms){
    left=Math.min(left,origin[0]);top=Math.min(top,origin[1]);
    right=Math.max(right,extent[0]);bottom=Math.max(bottom,extent[1]);
  }
  return [left,top,right,bottom];
}

export function draftCamera(scene,width,height,zoom=1,pan=[0,0]){
  width=positive(width)?width:1;
  height=positive(height)?height:1;
  const short=Math.min(width,height);
  const border=Math.min(short*.19,clamp(short*.093,36,64));
  const w=width-2*border,h=height-2*border;
  const [x,y,u,v]=scene?.rooms?.length?bounds(scene.rooms):[0,0,10,10*h/w];
  const fit=Math.min(w/Math.max(.001,u-x),h/Math.max(.001,v-y));
  const scale=fit*(positive(zoom)?zoom:1);
  const cx=(x+u)/2,cy=(y+v)/2;
  const dx=width/2+(Number.isFinite(pan?.[0])?pan[0]:0);
  const dy=height/2+(Number.isFinite(pan?.[1])?pan[1]:0);
  return {width,height,scale,
    project:([a,b])=>[dx+(a-cx)*scale,dy+(b-cy)*scale],
    unproject:([a,b])=>[cx+(a-dx)/scale,cy+(b-dy)/scale]};
}

// Opening offsets always start at the bounding box's left or top side. Intersect
// with the actual edge so a recessed doorway also works on an L-shaped room.
function openings(scene){
  const result=[];
  for(const [opening,o] of (scene.openings||[]).entries()){
    const r=scene.rooms[o.room];
    if(!r)continue;
    const axis=o.side==="east"||o.side==="west"?1:0;
    const inward=o.side==="north"||o.side==="west"?1:-1;
    const start=r.origin[axis]+o.offset;
    r.poly.forEach((a,i)=>{
      const b=r.poly[(i+1)%r.poly.length];
      if(a[1-axis]!==b[1-axis]||Math.sign(b[axis]-a[axis])!==(axis?-inward:inward))return;
      const lo=Math.max(start,Math.min(a[axis],b[axis]));
      const hi=Math.min(start+o.width,Math.max(a[axis],b[axis]));
      if(hi<=lo)return;
      result.push({room:o.room,opening,glass:o.window,axis,inward,
        from:axis?[a[0],lo]:[lo,a[1]],length:hi-lo});
    });
  }
  return result;
}

function furniture(rooms){
  const items=[];
  rooms.forEach((r,room)=>{
    for(const [piece,f] of (r.furniture||[]).entries()){
      const center=add(r.origin,f.at),angle=(f.rotation||0)*Math.PI/180;
      items.push({room,piece,f,center,angle,order:f.type==="rug"?-Infinity:center[1]});
    }
  });
  return items.sort((a,b)=>a.order-b.order);
}

export function hitDraft(scene,camera,xyCss,selection){
  if(!scene?.rooms?.length||!camera||!Array.isArray(xyCss)||!valid(xyCss))return null;
  const selected=scene.rooms[selection?.room];
  if(selected&&roomOnly(selection)&&Math.hypot(...sub(xyCss,camera.project(selected.extent)))<=12)
    return {room:selection.room,resize:true};

  // Frontmost symbols first, in the opposite order to painting.
  const p=camera.unproject(xyCss),scale=camera.scale;
  for(const {room,opening,axis,from,length} of openings(scene).reverse()){
    const offset=p[axis]-from[axis];
    if(offset>=-2/scale&&offset<=length+2/scale&&
       Math.abs(p[1-axis]-from[1-axis])<=Math.max(7/scale,.075))return {room,opening};
  }
  for(const {room,piece,f,center,angle} of furniture(scene.rooms).reverse()){
    const [x,y]=sub(p,center);
    const c=Math.cos(angle),s=Math.sin(angle);
    if(Math.abs(x*c+y*s)<=f.w/2+1e-8&&Math.abs(y*c-x*s)<=f.h/2+1e-8)return {room,piece};
  }
  for(let i=scene.rooms.length-1;i>=0;i--){
    const r=scene.rooms[i];
    if(containsPoint(r,sub(p,r.origin)))return {room:i};
  }
  return null;
}

function line(ctx,points,color,width=1){
  ctx.beginPath();
  for(const [i,p] of points.entries())i?ctx.lineTo(...p):ctx.moveTo(...p);
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
}
function disc(ctx,[x,y],radius,color){
  ctx.beginPath();ctx.arc(x,y,radius,0,tau);ctx.fillStyle=color;ctx.fill();
}
function polygon(room,cam){
  const path=new Path2D();
  room.poly.forEach((p,i)=>i?path.lineTo(...cam.project(p)):path.moveTo(...cam.project(p)));
  path.closePath();
  return path;
}
function nice(n){
  const factor=10**Math.floor(Math.log10(n));
  return factor*(n/factor>=5?5:n/factor>=2?2:1);
}
function grid(ctx,cam,dark){
  const {width:w,height:h,scale}=cam;
  ctx.fillStyle=dark?"#24292c":"#f7f8f8";ctx.fillRect(0,0,w,h);
  const pitch=nice(18/scale)*scale;
  if(!positive(pitch))return;
  const [x,y]=cam.project([0,0]);
  const ticks=(u,end,gap)=>{
    const out=[];
    for(let i=u%gap;i<=end;i+=gap)if(i>=0)out.push(i);
    return out;
  };
  ctx.strokeStyle=dark?"#ffffff10":"#54687517";ctx.lineWidth=.65;
  ctx.beginPath();
  for(const i of ticks(x,w,pitch)){ctx.moveTo(i,0);ctx.lineTo(i,h)}
  for(const i of ticks(y,h,pitch)){ctx.moveTo(0,i);ctx.lineTo(w,i)}
  ctx.stroke();
  ctx.beginPath();
  for(const i of ticks(x,w,pitch*5))for(const j of ticks(y,h,pitch*5)){
    ctx.moveTo(i-3,j);ctx.lineTo(i+3,j);
    ctx.moveTo(i,j-3);ctx.lineTo(i,j+3);
  }
  ctx.strokeStyle=dark?"#ffffff33":"#54687540";ctx.lineWidth=1;ctx.stroke();
}

function floor(ctx,cam,r,path){
  const [x,y]=cam.project(r.origin),[right,bottom]=cam.project(r.extent);
  const wood=r.surface==="wood",tile=r.surface==="tile";
  const [light,shade]=r.outdoor?["#e6ebdf","#d6dbce"]:wood?["#f4e7d3","#e6cfb2"]:
    tile?["#f1f3ee","#dce3e3"]:["#fffdf6","#f0ece2"];
  const tone=ctx.createLinearGradient(x,y,right,bottom);
  tone.addColorStop(0,light);tone.addColorStop(1,shade);
  ctx.fillStyle=tone;ctx.fill(path);
  ctx.save();ctx.clip(path);
  const pitch=Math.max((wood ? .2 : .64)*cam.scale,6,(bottom-y)/100,(right-x)/100);
  const run=wood?pitch*8:pitch;
  ctx.beginPath();
  for(let j=0;j*pitch<bottom-y;j++){
    const v=y+j*pitch;
    ctx.moveTo(x,v);ctx.lineTo(right,v);
    for(let u=x+run*(j%3)/3*Number(wood);u<right;u+=run){
      ctx.moveTo(u,v);ctx.lineTo(u,v+pitch);
    }
    if(wood){
      ctx.fillStyle=j%3?"#fbf0dd55":"#b6864208";ctx.fillRect(x,v,right-x,pitch);
      ctx.fillStyle="#ffffff42";ctx.fillRect(x,v+1,right-x,.65);
    }
  }
  ctx.strokeStyle=wood?"#916a4433":"#74797926";ctx.lineWidth=.7;ctx.stroke();
  for(const [px,alpha] of [[30,"0a"],[16,"10"],[10,"18"]]){
    ctx.strokeStyle="#4a3b29"+alpha;ctx.lineWidth=px;ctx.stroke(path);
  }
  ctx.restore();
}

// An explicit join removes only the common part of two walls.
function walls(ctx,scene,cam,thickness){
  const links=scene.rooms.map(()=>[]);
  for(const [i,j] of scene.joins||[]){
    links[i].push(scene.rooms[j]);links[j].push(scene.rooms[i]);
  }
  ctx.lineCap="square";
  scene.rooms.forEach((r,i)=>r.poly.forEach((a,k)=>{
    const b=r.poly[(k+1)%r.poly.length];
    const axis=a[0]===b[0]?1:0,fixed=1-axis;
    const ink=r.outdoor?"#89928b":"#495054";
    const width=r.outdoor?thickness*.6:thickness;
    if(!links[i].length||a[fixed]!==b[fixed]){
      line(ctx,[cam.project(a),cam.project(b)],ink,width);return;
    }
    const lo=Math.min(a[axis],b[axis]),hi=Math.max(a[axis],b[axis]);
    const draw=(from,to)=>{
      const at=n=>cam.project(axis?[a[0],n]:[n,a[1]]);
      if(to>from)line(ctx,[at(from),at(to)],ink,width);
    };
    const gaps=[];
    for(const other of links[i])other.poly.forEach((p,n)=>{
      const q=other.poly[(n+1)%other.poly.length];
      if(p[fixed]===a[fixed]&&q[fixed]===a[fixed])
        gaps.push([Math.min(p[axis],q[axis]),Math.max(p[axis],q[axis])]);
    });
    let start=lo;
    for(const [u,v] of gaps.sort((a,b)=>a[0]-b[0])){
      if(v<=start||u>=hi)continue;
      draw(start,u);start=Math.max(start,v);
    }
    draw(start,hi);
  }));
  ctx.lineCap="butt";
}

function aperture(ctx,cam,gap,thickness,selected){
  const {axis,inward,from,length,glass}=gap;
  const [x,y]=cam.project(from),w=length*cam.scale,t=thickness/2;
  ctx.save();
  // Local +X follows the wall, local +Y points into the host room.
  ctx.transform(1-axis,axis,axis*inward,(1-axis)*inward,x,y);
  ctx.fillStyle=glass?"#d6eef3":"#faf7ed";
  ctx.fillRect(0,-t-1,w,thickness+2);
  const frame=selected||"#455960";
  if(glass){
    for(const v of [-t,t])line(ctx,[[0,v],[w,v]],frame,1.15);
    line(ctx,[[0,0],[w,0]],selected||"#88b7c1",1);
    if(w>40)line(ctx,[[w/2,-t],[w/2,t]],frame,1.2);
  }else{
    ctx.beginPath();ctx.arc(0,0,w,0,Math.PI/2);
    ctx.strokeStyle=selected||"#8d918f";ctx.lineWidth=1;ctx.stroke();
    line(ctx,[[0,0],[0,w]],frame,selected?2.5:1.6);
  }
  for(const u of [0,w])line(ctx,[[u,-t-1],[u,t+1]],frame,1.7);
  if(selected){
    ctx.strokeStyle=selected;ctx.lineWidth=2;
    ctx.strokeRect(-2,-t-3,w+4,thickness+6);
  }
  ctx.restore();
}

function area(r){
  const signed=r.poly.reduce((sum,[x,y],i)=>{
    const [u,v]=r.poly[(i+1)%r.poly.length];
    return sum+x*v-y*u;
  },0);
  return (Math.abs(signed)/2).toFixed(1)+" m²";
}

// Prefer an open patch of floor near the centre. Keep text legible when a tiny
// room contains no such patch by using a thin ivory keyline around the letters.
function label(ctx,cam,r,markers,selected){
  const [w,h]=sub(r.extent,r.origin),s=cam.scale;
  if(w*s<30||h*s<19)return;
  const size=clamp(Math.min(w*s,h*s)*.11,10,15);
  const sizeLine=h*s>46&&w*s>51;
  const norm=centerPoint(r),candidates=[norm];
  for(const y of [.5,.32,.68,.18,.82])for(const x of [.5,.32,.68,.18,.82])
    candidates.push([w*x,h*y]);
  const title='600 '+size+'px '+font;
  ctx.font=title;
  const length=Math.min(Math.max(ctx.measureText(r.name).width,42),w*s-9);
  const rx=Math.min(w*.45,(length/2+4)/s),ry=Math.min(h*.45,(sizeLine?size+5:size*.7)/s);
  const furniture=r.furniture.filter(f=>f.type!=="rug").map(f=>{
    const a=f.rotation*Math.PI/180,c=Math.abs(Math.cos(a)),t=Math.abs(Math.sin(a));
    return [f.at[0],f.at[1],(f.w*c+f.h*t)/2,(f.h*c+f.w*t)/2];
  });
  const avoid=[...furniture,...markers.map(([x,y])=>[x,y,7/s,7/s])];
  let best=Infinity,spot=norm;
  for(const [x,y] of candidates){
    if(!containsPoint(r,[x,y]))continue;
    let cost=((x-w/2)/w)**2+((y-h/2)/h)**2;
    for(const [u,v,a,b] of avoid){
      if(Math.abs(u-x)<rx+a&&Math.abs(v-y)<ry+b)cost+=1;
    }
    if(cost>=best)continue;
    if([x-rx,x+rx].some(u=>[y-ry,y+ry].some(v=>!containsPoint(r,[u,v]))))cost+=3;
    if(cost<best){spot=[x,y];best=cost}
    if(!cost)break;
  }
  const [x,y]=cam.project(add(r.origin,spot));
  const text=(content,dy,color)=>{
    ctx.strokeStyle="#fffdf4d6";ctx.lineWidth=3.8;ctx.strokeText(content,x,y+dy,w*s-9);
    ctx.fillStyle=color;ctx.fillText(content,x,y+dy,w*s-9);
  };
  text(r.name,sizeLine?-size*.55:0,selected||"#363b39");
  if(sizeLine){
    ctx.font="500 "+Math.max(10,size-3)+"px "+font;
    text(area(r),size*.68,"#5d6667");
  }
}
function measure(ctx,cam,rect,ink,dark,rooms){
  const [x,y,w,h]=rect;
  const [u,v]=cam.project([x,y]),[right,bottom]=cam.project([x+w,y+h]);
  const dim=(from,to,wall,offset,vertical,metres)=>{
    if(to-from<25||to<0||from>(vertical?cam.height:cam.width))return;
    const sign=offset>wall?1:-1;
    ctx.save();
    if(vertical)ctx.transform(0,-1,1,0,0,to+from);
    ctx.strokeStyle=ink;ctx.lineWidth=.85;ctx.beginPath();
    ctx.moveTo(from,offset);ctx.lineTo(to,offset);
    for(const i of [from,to]){
      ctx.moveTo(i,wall+sign*6);ctx.lineTo(i,offset+sign*6);
      ctx.moveTo(i-3,offset+3);ctx.lineTo(i+3,offset-3);
    }
    ctx.stroke();
    const text=metres.toFixed(2)+" m",cx=(from+to)/2;
    ctx.font="500 11px "+font;
    const len=ctx.measureText(text).width+10;
    const cy=to-from>len+4?offset:offset+sign*11;
    ctx.fillStyle=dark?"#24292c":"#f7f8f8";ctx.fillRect(cx-len/2,cy-7,len,14);
    ctx.fillStyle=ink;ctx.fillText(text,cx,cy);
    ctx.restore();
  };
  const pad=clamp(Math.min(cam.width,cam.height)*.046,19,29);
  // Prefer the dimension line on the free side of a perimeter room.
  const [x0,y0,x1,y1]=rooms.length?bounds(rooms):[x,y,x+w,y+h];
  if(v>pad+10||bottom+pad+10<cam.height){
    const high=v>pad+10&&(bottom+pad+10>=cam.height||y-y0<=y1-y-h+.0001);
    dim(u,right,high?v:bottom,high?v-pad:bottom+pad,false,w);
  }
  if(u>pad+10||right+pad+10<cam.width){
    const left=u>pad+10&&(right+pad+10>=cam.width||x-x0<=x1-x-w+.0001);
    dim(v,bottom,left?u:right,left?u-pad:right+pad,true,h);
  }
}

function ruler(ctx,cam,dark){
  if(cam.width<115||cam.height<120)return;
  const len=nice(Math.min(97,cam.width*.27)/cam.scale);
  const width=cam.scale*len;
  const label=len<1?Number((100*len).toPrecision(3))+" cm":len+" m";
  const x=15,y=cam.height-14,color=dark?"#d5dfdf":"#546165";
  ctx.save();
  ctx.textAlign="left";
  ctx.font="500 11px "+font;
  ctx.fillStyle=dark?"#24292ce6":"#f7f8f8e6";
  ctx.fillRect(x-5,y-14,width+ctx.measureText(label).width+20,21);
  ctx.fillStyle=color;ctx.fillText(label,x+width+9,y-3);
  line(ctx,[[x,y-6],[x,y],[x+width,y],[x+width,y-6]],color,1.4);
  line(ctx,[[x+width/2,y-4],[x+width/2,y]],color);
  ctx.restore();
}

export function drawDraft(canvas,scene,camera,options={}){
  const ctx=canvas.getContext("2d");
  if(!ctx||!camera)return;
  const {width:w,height:h,scale:s}=camera;
  if(!positive(w)||!positive(h)||!positive(s))return;
  const ratio=Math.min(Math.max(1.25,globalThis.devicePixelRatio||1),3,4096/w,4096/h,
    Math.sqrt(4000000/(w*h)));
  const W=Math.round(w*ratio),H=Math.round(h*ratio);
  if(canvas.width!==W)canvas.width=W;
  if(canvas.height!==H)canvas.height=H;
  const {selection:sel,invalid,dark,ghost,markers=[]}=options;
  const active=invalid?"#d2493c":"#176ad9",muted=dark?"#bec9ca":"#586972";
  const rooms=scene?.rooms||[],chosen=rooms[sel?.room];
  const thickness=clamp(.13*s,3,14);
  const paths=rooms.map(r=>polygon(r,camera));
  ctx.save();
  try{
    ctx.setTransform(W/w,0,0,H/h,0,0);
    ctx.lineJoin="round";ctx.setLineDash([]);
    ctx.textAlign="center";ctx.textBaseline="middle";
    grid(ctx,camera,dark);
    rooms.forEach((r,i)=>floor(ctx,camera,r,paths[i]));
    const pieces=furniture(rooms);
    for(const {center,f,angle} of pieces){
      const [x,y]=camera.project(center);
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(s,s);
      drawFurnishing(ctx,f);
      ctx.restore();
    }
    const points=rooms.map(()=>[]);
    if(rooms.length){
      walls(ctx,scene,camera,thickness);
      for(const gap of openings(scene)){
        aperture(ctx,camera,gap,thickness,sel?.opening===gap.opening&&sel.room===gap.room?active:null);
        if(!gap.glass){
          const offset=sub(gap.from,rooms[gap.room].origin);
          offset[gap.axis]+=gap.length*.45;
          offset[1-gap.axis]+=gap.inward*gap.length*.45;
          points[gap.room].push(offset);
        }
      }
    }
    for(const m of markers){
      if(!rooms[m.room]||!Array.isArray(m.at)||!valid(m.at))continue;
      points[m.room].push(m.at);
      const p=camera.project(add(rooms[m.room].origin,m.at));
      drawMarker(ctx,m,...p,clamp(s*.21,7,11));
    }
    rooms.forEach((r,i)=>label(ctx,camera,r,points[i],sel?.room===i&&roomOnly(sel)?active:null));
    let dims=null;
    if(chosen&&roomOnly(sel)){
      const path=paths[sel.room],handle=camera.project(chosen.extent);
      ctx.strokeStyle=active;ctx.lineWidth=2.5;ctx.stroke(path);
      disc(ctx,handle,8,"#ffffff");disc(ctx,handle,6.2,active);
      dims=[...chosen.origin,...sub(chosen.extent,chosen.origin)];
    }else if(chosen&&sel.piece!=null){
      const item=pieces.find(p=>p.room===sel.room&&p.piece===sel.piece);
      if(item){
        const {f,center,angle}=item;
        ctx.save();ctx.translate(...camera.project(center));ctx.rotate(angle);
        ctx.strokeStyle=active;ctx.lineWidth=2;
        ctx.strokeRect(-f.w*s/2-2,-f.h*s/2-2,f.w*s+4,f.h*s+4);
        ctx.restore();
      }
    }else if(rooms.length&&!sel){
      const [x,y,u,v]=bounds(rooms);dims=[x,y,u-x,v-y];
    }
    if(ghost?.length===4&&ghost.every(Number.isFinite)){
      const [x,y,dx,dy]=ghost;
      const [px,py]=camera.project([x,y]);
      ctx.fillStyle=active+"16";ctx.fillRect(px,py,dx*s,dy*s);
      ctx.strokeStyle=active;ctx.lineWidth=2;ctx.setLineDash([6,4]);
      ctx.strokeRect(px,py,dx*s,dy*s);ctx.setLineDash([]);
      dims=[Math.min(x,x+dx),Math.min(y,y+dy),Math.abs(dx),Math.abs(dy)];
    }
    if(dims){
      const highlight=dark?(invalid?"#ff978b":"#84c2ff"):active;
      measure(ctx,camera,dims,sel||ghost?highlight:muted,dark,rooms);
    }
    ruler(ctx,camera,dark);
  }finally{ctx.restore()}
}
