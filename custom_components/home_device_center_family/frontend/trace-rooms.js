// SPDX-License-Identifier: Apache-2.0
// Geometry extraction operates on the local, bounded RGBA buffer only.
import { normalizeHouse } from "./geometry.js?rev=030";
const bound=(v,l,h)=>Math.max(l,Math.min(h,v));
function checkImage(image){
  const {width:w,height:h,data}=image||{};
  if(!Number.isInteger(w)||!Number.isInteger(h)||!data||w<30||h<30||Math.max(w,h)>1100||data.length!==4*w*h)
    throw new Error("图像尺寸不适合识别，请换一张清晰的户型图。");
}
export function photoRegion(image,rect){
  checkImage(image);
  const {width:w,height:h,data}=image;
  if(!Array.isArray(rect)||rect.length!==4||!rect.every(Number.isFinite))throw new Error("取景位置无效，请重新框选。");
  const [left,top,right,bottom]=rect.map(Math.round);
  if(left<0||top<0||right>w||bottom>h||right-left<30||bottom-top<30)throw new Error("取景区域过小，请扩大选框。");
  const width=right-left,height=bottom-top,rgba=new Uint8ClampedArray(width*height*4);
  for(let i=top;i<bottom;i++){
    const offset=4*(i*w+left);
    rgba.set(data.subarray(offset,offset+width*4),(i-top)*width*4);
  }
  return {width,height,data:rgba,left,top};
}

// Isolate the drawing from dimension strings, legends, thumbnails and borders.
// Work on small cells so that a broken wall still belongs to the main component.
export function findDrawing(image){
  checkImage(image);
  const {width:w,height:h,data}=image;
  const step=Math.max(1,Math.ceil(Math.max(w,h)/530));
  const W=Math.ceil(w/step),H=Math.ceil(h/step);
  const ink=new Uint8Array(W*H);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4;
    const low=Math.min(data[i],data[i+1],data[i+2]);
    if(data[i+3]>128&&low<228)ink[Math.floor(y/step)*W+Math.floor(x/step)]++;
  }
  const mark=new Uint8Array(ink.length),queue=new Uint32Array(ink.length);
  const min=Math.max(1,Math.floor(step*step*.28));
  let box=null,best=0;
  for(let i=0;i<mark.length;i++){
    if(mark[i]||ink[i]<min)continue;
    let count=1,idx=0,l=W,t=H,r=0,b=0;
    mark[i]=1;queue[0]=i;
    while(idx<count){
      const k=queue[idx++],x=k%W,y=Math.floor(k/W);
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
      for(let a=Math.max(0,y-2);a<=Math.min(H-1,y+2);a++)
        for(let c=Math.max(0,x-2);c<=Math.min(W-1,x+2);c++){
          const p=a*W+c;
          if(!mark[p]&&ink[p]>=min){queue[count++]=p;mark[p]=1}
        }
    }
    const score=Math.sqrt((r-l)*(b-t))*count;
    if(score>best&&r-l>W*.11&&b-t>H*.11){best=score;box=[l,t,r+1,b+1]}
  }
  if(!box)return [0,0,w,h];
  const [l,t,r,b]=box.map(n=>n*step);
  const pad=step*2;
  return [Math.max(l-pad,0),Math.max(t-pad,0),Math.min(w,r+pad),Math.min(h,b+pad)];
}

// Contrast along long runs, rather than all dark pixels. Neutral structural
// strokes are stronger evidence than brown floorboards and furniture.
function fields(image){
  const {data:d,width:w,height:h}=image;
  const len=w*h,lum=new Uint8Array(len),tone=new Uint8Array(len),ink=new Uint8Array(len);
  const neutral=new Uint8Array(len);
  for(let i=0;i<len;i++){
    const r=d[i*4],g=d[i*4+1],b=d[i*4+2];
    lum[i]=Math.round((r+2*g+b)/4);
    const sat=Math.max(r,g,b)-Math.min(r,g,b);
    tone[i]=r-b>14&&r-g>5?1:g>r+14?2:0;
    ink[i]=lum[i]<230||sat>18?1:0;
    neutral[i]=sat<=12?1:0;
  }
  const range=Math.max(2,Math.round(Math.min(w,h)*.012));
  const lines=[new Float32Array(len),new Float32Array(len)];
  for(const axis of [0,1]){
    const stride=axis?w:1,span=axis?h:w,other=axis?1:w,out=lines[axis];
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const i=y*w+x,j=axis?y:x;
      const v=lum[i];
      if(v>215)continue;
      const a=lum[i-stride*Math.min(range,j)],b=lum[i+stride*Math.min(range,span-1-j)];
      const ridge=Math.max(a-v,b-v)+.45*Math.max(0,Math.min(a,b)-v);
      const repeat=Math.abs(v-lum[i-other])+Math.abs(v-lum[i+other]);
      const strength=bound((228-v)/80,0,1)*(.2+.8*bound(ridge/38,0,1));
      out[i]=strength*(neutral[i]?1:.42)*(.35+.65*bound(1-repeat/57,0,1));
    }
  }
  return {w,h,lum,ink,tone,lines};
}
function seam(ctx,box,axis,z){
  const {w,lines,tone,ink}=ctx;
  const stride=axis?w:1,along=axis?1:w;
  const lo=box[1-axis],hi=box[3-axis],len=hi-lo;
  let run=0,peak=0,total=0,full=0,wood=0,inside=0,edge=0;
  const step=Math.max(2,Math.round(Math.min(ctx.w,ctx.h)*.024))*stride;
  for(let j=lo;j<hi;j++){
    const p=stride*z+along*j;
    const q=lines[axis][p];
    total+=q;
    if(q>.41){run++;peak=Math.max(peak,run);full++}
    else run=0;
    if(ink[p])inside++;
    wood+=Number(tone[p-step]===1)-Number(tone[p+step]===1);
    edge+=Number(ink[p-step]||0)-Number(ink[p+step]||0);
  }
  return {z,peak:peak/len,q:total/len,full:full/len,wood:Math.abs(wood)/len,edge:Math.abs(edge)/len,inside:inside/len};
}
function seamList(ctx,box,axis,gap=5){
  const list=[];
  for(let z=box[axis]+gap;z<=box[axis+2]-gap;z++){
    const a=seam(ctx,box,axis,z);
    a.score=a.q*.58+a.full*.09+a.peak*.44+a.wood*.24+a.edge*.16;
    list.push(a);
  }
  return list.sort((a,b)=>b.score-a.score);
}


// Empty bands of the paper are not rooms. Only trim a branch where the
// cut is backed by a continuous floor or wall, not a stray text baseline.
function tighten(ctx,box){
  const {ink,w}=ctx;
  box=box.slice();
  for(let k of [0,1,0]){
    const off=Math.round(span(box,1-k)*.07),lo=box[1-k]+off,hi=box[3-k]-off,len=hi-lo;
    const any=z=>{
      let n=0;
      for(let i=lo;i<hi;i++)n+=ink[k?z*w+i:i*w+z];
      return n>Math.max(2,len*(ctx.colored?.245:.14));
    };
    let start=box[k],end=box[k+2];
    while(start+2<end&&(!any(start)||ctx.colored&&(!any(start+1)||!any(start+2))))start++;
    while(end>start+2&&(!any(end-1)||ctx.colored&&(!any(end-2)||!any(end-3))))end--;
    if(end-start>Math.min(...[ctx.h,ctx.w])*.035){
      box[k]=start;box[k+2]=end;
    }
  }
  return box;
}
const span=(b,k)=>b[k+2]-b[k];
function partition(ctx,wallData,options){
  ctx.colored=ctx.ink.reduce((a,b)=>a+b,0)>ctx.w*ctx.h*.28;
  const top=tighten(ctx,[0,0,ctx.w,ctx.h]);
  const extent=Math.max(span(top,0),span(top,1));
  const gap=Math.max(9,Math.round(extent*(options.minFraction||.092)));
  const limit=bound(options.detail??.5,0,1);
  const boxes=[],cuts=[];
  const axes=[[],[]];
  for(const a of wallData.walls){
    const k=a.x1===a.x2?0:1;
    const v=k?[a.y1,a.x1,a.x2]:[a.x1,a.y1,a.y2];
    axes[k].push(v);
  }
  function branch(b,depth){
    let chosen=null;
    const minimum=.55-(limit-.5)*.5;
    if(depth<9&&boxes.length<49)for(const axis of [0,1]){
      const length=span(b,axis),side=span(b,1-axis);
      if(length<gap*2||side<gap*.78)continue;
      for(const a of seamList(ctx,b,axis,gap)){
        const d=Math.min(a.z-b[axis],b[axis+2]-a.z);
        const proportion=d/side;
        if(side<gap*1.35&&length<gap*3.5)continue;
        const hit=axes[axis].reduce((n,[z,i,j])=>Math.abs(z-a.z)<=Math.max(2.1,gap*.08)?Math.max(n,(Math.min(j,b[3-axis])-Math.max(i,b[1-axis]))/side):n,0);
        const agree=cuts.some(c=>c.axis===axis&&Math.abs(c.z-a.z)<gap*.2);
        const extension=bound((length/side-1.2)*.12,0,.21);
        const narrow=Math.max(0,.34-proportion)*.29;
        const bonus=(agree?.095:0)+extension+hit*.27+Math.min(.08,(side/extent-.36)*.26);
        const penalty=narrow+(proportion<.27?.105:0)+((d*side<gap*gap*2.3||side<gap*1.5)&&hit<.5?.18:0)+(d<gap*1.2&&hit<.3?.09:0)+(side<gap*1.3?.08:0)+Math.max(0,.20-d/length)*.24;
        const score=a.score+bonus-penalty;
        if(!chosen||score>chosen.score)chosen={axis,z:a.z,score,hit};
      }
    }
    if(!chosen||chosen.score<minimum){boxes.push(b);return}
    const {axis,z}=chosen;
    const first=b.slice(),second=b.slice();
    first[axis+2]=z;second[axis]=z;
    const trimmed=[first,second].map(r=>{
      const v=tighten(ctx,r);
      for(let i=0;i<4;i++)if(Math.abs(v[i]-r[i])<gap*.5||span(v,i%2)<gap*.82)v[i]=r[i];
      return v;
    });
    cuts.push({...chosen,b});
    for(const r of trimmed)branch(r,depth+1);
  }
  branch(top,0);
  refine(ctx,boxes,axes,gap,limit);
  if(ctx.colored){carveCorners(ctx,boxes,gap);annexes(ctx,boxes,axes,gap)}
  return {boxes,cuts,top};
}
export function divideRooms(image,wallData={walls:[]},options={}){
  checkImage(image);
  const ctx=fields(image);
  const out=partition(ctx,wallData,options);
  return out;
}

// Recursive cuts can extend a strong wall into an adjacent open area. Refit
// the shared edges independently before exporting the plan. Merge only where
// there is no convincing ridge or wall segment at the internal partition.
function refine(ctx,boxes,axes,gap,limit){
  const tolerance=Math.max(2,Math.round(gap*.16));
  for(const k of [0,1]){
    const lines=[...new Set(boxes.flatMap(b=>[b[k],b[k+2]]))].sort((a,b)=>a-b);
    for(let i=0;i+1<lines.length;i++){
      if(lines[i+1]-lines[i]>tolerance)continue;
      const mean=Math.round((lines[i]+lines[i+1])/2);
      for(const r of boxes)for(const j of [k,k+2])if([lines[i],lines[i+1]].includes(r[j]))r[j]=mean;
      i++;
    }
  }
  if(!ctx.colored)return;
  for(const k of [0,1]){
    const h=1-k;
    for(const a of boxes)for(const b of boxes){
      if(a.removed||b.removed||a===b||a[k+2]!==b[k]||a[h]!==b[h]||a[h+2]!==b[h+2])continue;
      const p=b[k],pair=a.slice();pair[k+2]=b[k+2];
      const spanA=span(a,k),spanB=span(b,k),length=span(a,h);
      const evidence=seamList(ctx,pair,k,Math.max(5,Math.round(gap*.68)));
      const strongest=evidence.find(e=>Math.abs(e.z-p)<Math.max(gap*.7,Math.min(spanA,spanB)*.48));
      const support=evidence.find(e=>Math.abs(e.z-p)<=tolerance)?.score||0;
      if(support>.37)continue;
      if(strongest&&strongest.score>Math.max(support+.24,.52)){
        a[k+2]=b[k]=strongest.z;
        continue;
      }
      const anchor=axes[k].some(([z,i,j])=>Math.abs(z-p)<=tolerance&&Math.min(j,a[h+2])-Math.max(i,a[h])>length*.22);
      if(anchor)continue;
      if(support<.23&&span(pair,k)/length>1.45){
        const junctions=boxes.filter(o=>o[h+2]===a[h]||o[h]===a[h+2]).flatMap(o=>[o[k],o[k+2]]);
        const next=junctions.filter(z=>Math.abs(z-p)>tolerance&&Math.abs(z-p)<gap*1.3&&
          Math.min(z-pair[k],pair[k+2]-z)>Math.min(gap*1.25,span(pair,k)*.32))
          .sort((x,y)=>Math.abs(x-p)-Math.abs(y-p))[0];
        if(next!=null){a[k+2]=b[k]=next;continue}
      }
      if(support<.37-(limit-.5)*.3&&length<gap*2.1&&span(pair,k)<gap*8){
        a[k+2]=b[k+2];b.removed=true;
      }
    }
  }
  for(let i=boxes.length-1;i>=0;i--)if(boxes[i].removed)boxes.splice(i,1);
}

// A narrow exterior annex can have a light divider that is visible only at
// one end. Require a continuing wall, different floor coverage and a roof or
// sill along the exposed side. No labels or reference floor plan are used.
function annexes(ctx,boxes,axes,gap){
  const n=boxes.length;
  for(let i=0;i<n&&boxes.length<60;i++){
    const b=boxes[i];
    for(const k of [0,1]){
      const h=1-k;
      if(span(b,h)>gap*2.6||span(b,k)<1.65*gap||span(b,k)>3.2*gap)continue;
      const cap=axes[h].find(([z,l,r])=>Math.abs(z-b[h])<.18*gap&&l<=b[k]+4&&r>=b[k+2]-5);
      if(!cap)continue;
      const a=b.slice();
      if(b[k]-cap[1]<.65*gap)a[k]=Math.max(0,Math.round(cap[1]));
      if(cap[2]-b[k+2]<.65*gap)a[k+2]=Math.min(k?ctx.h:ctx.w,Math.round(cap[2]));
      const cross=axes[k].find(([z,l,r])=>z>a[k]+.68*gap&&z<a[k+2]-.68*gap&&l>b[h]+.42*span(b,h)&&l<b[h+2]-.1*gap&&r>b[h+2]+gap);
      if(!cross)continue;
      const lines=seamList(ctx,a,k,Math.ceil(gap*.6));
      if(!lines.some(e=>Math.abs(e.z-cross[0])<.2*gap&&e.edge>.41))continue;
      const first=a.slice();first[k+2]=a[k]=Math.round(cross[0]);
      if([first,a].some(piece=>boxes.some(q=>q!==b&&[0,1].every(j=>q[j]<piece[j+2]&&piece[j]<q[j+2]))))continue;
      boxes[i]=a;boxes.push(first);break;
    }
  }
}

// Merge a timber-floored recess into the adjoining room only across a
// nearly invisible seam. The result is a real concave polygon, not two
// overlapping rectangular rooms.
function joinRecesses(rooms,boxes,img,accepted,openings){
  const ctx=fields(img);
  const used=new Set(), redirect=new Map();
  for(let i=0;i<boxes.length;i++)for(let j=0;j<boxes.length;j++){
    if(i===j||used.has(i)||used.has(j)||!rooms[i].rect||!rooms[j].rect||rooms[i].floor!=="wood"||rooms[j].floor!=="wood")continue;
    const a=boxes[i],b=boxes[j];
    if(a[3]!==b[1]||a[0]<b[0]||a[2]>b[2]||span(a,0)>span(b,0)*.78||span(a,1)>span(b,1))continue;
    const line=seam(ctx,a,1,b[1]);
    if(line.q>.14||line.peak>.12||line.full>.14||line.wood>.24)continue;
    if(accepted.some(g=>g.k===0&&Math.abs(g.v-a[3])<3&&g.l<a[2]&&g.u>a[0]))continue;
    const [l,t,w,ht]=rooms[i].rect,[x,y,u,v]=rooms[j].rect;
    const end=meters(x+u),right=meters(l+w),bottom=meters(y+v);
    const poly=[[l,t],[right,t]];
    if(right!==end)poly.push([right,y],[end,y]);
    poly.push([end,bottom],[x,bottom]);
    if(x!==l)poly.push([x,y],[l,y]);
    rooms[j].polygon=poly;delete rooms[j].rect;
    for(let z=0;z<openings.length;z++){
      const op=openings[z],g=accepted[z];
      if(op.room!==i&&op.room!==j)continue;
      if(g.k===1&&op.room===j)op.offset=meters(op.offset+ht);
      if(g.k===0&&op.room===i)op.offset=meters(op.offset+l-x);
    }
    redirect.set(i,j);used.add(i);used.add(j);
  }
  if(!redirect.size)return rooms;
  const indices=new Map(),out=[];
  rooms.forEach((r,i)=>{if(!redirect.has(i)){indices.set(i,out.length);out.push(r)}});
  for(const op of [...openings,...accepted])op.room=indices.get(redirect.get(op.room)??op.room);
  return out;
}

// A bright exterior notch (e.g. the open side of an entrance) may be
// attached to a larger area by the first pass. Do not split interior voids.
function carveCorners(ctx,boxes,gap){
  const n=boxes.length;
  for(let i=0;i<n&&boxes.length<60;i++){
    const b=boxes[i];
    if(span(b,0)<gap*2.5||span(b,1)<gap*2.5)continue;
    let split=false;
    for(let k=0;k<2&&!split;k++)for(const end of [false,true]){
      if(split)break;
      const h=1-k,side=b[k+(end?2:0)];
      if(boxes.some(q=>q!==b&&q[k+(end?0:2)]===side&&Math.min(q[h+2],b[h+2])>Math.max(q[h],b[h])))continue;
      for(const opp of [false,true]){
        const x=b[h+(opp?2:0)],a=Math.round(.63*gap);
        let white=0;
        for(let j=2;j<a;j++)for(let t=2;t<a;t++){
          const u=x+(opp?-j:j),v=side+(end?-t:t);
          if(ctx.lum[k?v*ctx.w+u:u*ctx.w+v]>246)white++;
        }
        if(white<.86*(a-2)**2)continue;
        const cut=seamList(ctx,b,k,Math.ceil(gap)).find(q=>q.score>.33&&q.edge>.25&&Math.abs(q.z-side)<span(b,k)*.62);
        if(!cut)continue;
        const ext=b.slice();ext[k+(end?0:2)]=cut.z;
        let trim=0;
        for(let j=1;j<span(b,h)*.52;j++){
          let count=0;
          const u=x+(opp?-j:j);
          for(let t=2;t<Math.abs(cut.z-side)-5;t++){
            const v=side+(end?-t:t);
            count+=ctx.lum[k?v*ctx.w+u:u*ctx.w+v]>239;
          }
          if(count<(Math.abs(cut.z-side)-7)*.65)break;
          trim=j;
        }
        if(trim<a)continue;
        ext[h+(opp?2:0)]+=opp?-trim:trim;
        b[k+(end?2:0)]=cut.z;boxes.push(ext);split=true;break;
      }
    }
  }
}

// A sliding glass partition can have window-like rails. Check whether
// another room lies across the opening before classifying it. At a corner
// there may be just one jamb and a perpendicular return instead of two.
function cornerGaps(wallData,boxes,tolerance,ratio){
  const horizontal=p=>p.y1===p.y2;
  const projected=wallData.walls.map(w=>horizontal(w)
    ?{k:0,v:w.y1,a:w.x1,b:w.x2,t:w.thickness}
    :{k:1,v:w.x1,a:w.y1,b:w.y2,t:w.thickness});
  const result=[];
  for(const b of boxes)for(const k of [0,1])for(const side of [0,2]){
    const h=1-k,v=b[h+side],left=b[k],right=b[k+2];
    const margin=Math.min(7,tolerance,.2/ratio);
    const lines=projected.filter(p=>p.k===k&&Math.abs(p.v-v)<=margin&&Math.min(p.b,right)-Math.max(p.a,left)>margin);
    if(!lines.length)continue;
    for(const reverse of [false,true]){
      const end=reverse?left:right;
      const jamb=reverse?Math.min(...lines.map(p=>p.a)):Math.max(...lines.map(p=>p.b));
      const a=reverse?end:jamb,z=reverse?jamb:end;
      if((z-a)*ratio<.62||(z-a)*ratio>1.32||z-a>(right-left)*.47)continue;
      if(!lines.some(p=>p.t>=2&&Math.min(p.b,right)-Math.max(p.a,left)>(z-a)*1.18))continue;
      const shared=boxes.some(q=>q!==b&&Math.abs(q[h+2-side]-v)<=margin&&
        Math.min(q[k+2],z)-Math.max(q[k],a)>.78*(z-a));
      if(!shared)continue;
      const corner=projected.some(p=>p.k!==k&&Math.abs(p.v-end)<=margin&&p.a-margin<=v&&p.b+margin>=v);
      // Doorways between two open spaces can end at a wide break in a
      // partition. Require a substantial return on both sides of the break.
      const broken=!corner&&[-1,1].every(sign=>projected.some(p=>p.k!==k&&Math.abs(p.v-end)<=margin&&
        p.b-p.a>=.48*(z-a)&&(sign>0?p.a-v:v-p.b)>0&&(sign>0?p.a-v:v-p.b)<1.18*(z-a)));
      if(!corner&&!broken)continue;
      result.push({x1:k?v:a,x2:k?v:z,y1:k?a:v,y2:k?z:v,confidence:.48,window:false,corner:true});
    }
  }
  return result;
}

// A long, narrow strip can continue around a corner and take a bite out
// of a neighbouring box. Require a partial wall with a door-sized break,
// an aligned return at the other jamb, and similar visible floor on both
// sides of the artificial seam. Work in either axis and either direction.
function passages(image,boxes,wallData,ratio,tolerance){
  const {width:w,data}=image;
  const surface=b=>{
    let n=0,floor=0,sum=0;
    for(let y=b[1]+2;y<b[3]-2;y+=2)for(let x=b[0]+2;x<b[2]-2;x+=2){
      const i=(y*w+x)*4,lum=(data[i]+2*data[i+1]+data[i+2])/4;
      if(data[i+3]>160&&lum<239&&Math.abs(data[i]-data[i+2])<16){floor++;sum+=lum}
      n++;
    }
    return floor>n*.5?sum/floor:null;
  };
  const results=[],used=new Set(),tones=boxes.map(surface);
  for(const [i,a] of boxes.entries())for(const [j,b] of boxes.entries()){
    if(i===j||used.has(i)||used.has(j)||tones[i]==null||tones[j]==null)continue;
    const k=span(b,0)>span(b,1)?0:1,h=1-k;
    const depth=span(b,h),size=span(a,k);
    if(span(b,k)<1.8*depth||span(a,h)<1.35*size||size<.84*depth||size>2.5*depth)continue;
    const d=a[h+2]===b[h]?1:a[h]===b[h+2]?-1:0;
    if(!d||Math.min(a[k+2],b[k+2])-Math.max(a[k],b[k])<size*.4)continue;
    const side=h+(d>0?2:0),base=a[side],margin=Math.min(tolerance*.72,size*.12);
    for(const line of wallData.walls){
      const along=line.y1===line.y2?0:1;
      if(along!==k||line.thickness<2)continue;
      const cut=Math.round(k?line.x1:line.y1),leg=d*(base-cut);
      if(leg<depth*.62||leg>depth*1.45||leg>span(a,h)*.52)continue;
      const l=k?line.y1:line.x1,u=k?line.y2:line.x2;
      const left=Math.abs(a[k+2]-u)<=margin,right=Math.abs(a[k]-l)<=margin;
      if(left===right)continue;
      const jamb=left?a[k]:a[k+2],edge=left?l:u,gap=Math.abs(edge-jamb);
      if(edge<=a[k]||edge>=a[k+2]||gap*ratio<.58||gap*ratio>1.27||gap>size*.65)continue;
      if(!wallData.walls.some(p=>(p.y1===p.y2)!==(k===0)&&
        Math.abs((k?p.y1:p.x1)-jamb)<=margin&&
        Math.abs((k?(d>0?p.x2:p.x1):(d>0?p.y2:p.y1))-cut)<=margin&&
        Math.hypot(p.x2-p.x1,p.y2-p.y1)>=size*.55))continue;
      const tongue=a.slice();tongue[h+(d>0?0:2)]=cut;
      const tone=surface(tongue);
      if(tone==null||Math.abs(tone-tones[j])>19)continue;
      // If the common edge is itself a substantial wall, the tail is separate.
      const start=Math.max(a[k],b[k]),end=Math.min(a[k+2],b[k+2]);
      if(wallData.walls.some(p=>(p.y1===p.y2)===(k===0)&&Math.abs((k?p.x1:p.y1)-base)<=margin&&
        Math.min(end,k?p.y2:p.x2)-Math.max(start,k?p.y1:p.x1)>(end-start)*.68))continue;
      const poly=[[a[k],cut],[a[k+2],cut]];
      if(a[k+2]!==b[k+2])poly.push([a[k+2],base],[b[k+2],base]);
      const far=b[side];
      poly.push([b[k+2],far],[b[k],far]);
      if(a[k]!==b[k])poly.push([b[k],base],[a[k],base]);
      a[side]=cut;
      const lo=Math.min(edge,jamb),hi=Math.max(edge,jamb);
      results.push({j,poly:poly.map(([x,y])=>k?[y,x]:[x,y]),k,base,start,end,
        door:{x1:k?cut:lo,y1:k?lo:cut,x2:k?cut:hi,y2:k?hi:cut,window:false,confidence:.54}});
      used.add(i);used.add(j);break;
    }
  }
  return results;
}

// Probe across a break. Uniform mid-tone flooring is weak evidence of an
// open passage, whereas repeated shallow ridges can continue a sliding track.
function crossProfile(image,k,v,l,u,tolerance){
  const {width:w,height:h,data}=image;
  const radius=bound(Math.round(tolerance*.46),2,10);
  let count=0,smooth=0,ridges=0;
  for(let j=Math.ceil(l)+1;j<Math.floor(u)-1;j++){
    let lo=255,hi=0;
    for(let z=Math.round(v)-radius;z<=Math.round(v)+radius;z++){
      const x=k?z:j,y=k?j:z;
      if(x<0||y<0||x>=w||y>=h)continue;
      const i=4*(y*w+x),lum=(data[i]+2*data[i+1]+data[i+2])/4;
      lo=Math.min(lo,lum);hi=Math.max(hi,lum);
    }
    if(hi-lo<=18&&lo>142&&hi<235)smooth++;
    if(hi-lo>16&&hi-lo<75&&lo>135)ridges++;
    count++;
  }
  return {smooth:smooth/(count||1),ridges:ridges/(count||1)};
}

// The thicker half of a glass track can be mistaken for a wall. Extend a
// candidate only if its ridge continues over the same exposed narrow room.
function slidingTrack(o,image,boxes,rooms,tolerance,ratio){
  if(!o.window)return o;
  const k=o.y1===o.y2?0:1,h=1-k;
  const l=k?o.y1:o.x1,u=k?o.y2:o.x2,v=k?o.x1:o.y1;
  if((u-l)*ratio<1.35)return o;
  for(const [i,a] of boxes.entries())for(const end of [0,2]){
    if(rooms[i].floor==="wood"||Math.abs(a[h+end]-v)>tolerance||span(a,h)<span(a,k)*.56)continue;
    for(const [j,b] of boxes.entries()){
      if(i===j||Math.abs(b[h+2-end]-a[h+end])>tolerance*.5||rooms[j].floor==="wood"||
         span(b,k)<2.3*span(b,h)||span(b,h)>span(a,h)*.8)continue;
      const low=Math.max(a[k],b[k]),high=Math.min(a[k+2],b[k+2]);
      if(low>l+tolerance||high<u-tolerance||u-l<(high-low)*.29)continue;
      if(boxes.some((c,m)=>m!==j&&Math.abs(c[h+2-end]-b[h+end])<tolerance&&
        Math.min(high,c[k+2])>Math.max(low,c[k])))continue;
      const margin=Math.max(tolerance,Math.min((high-low)*.18,.55/ratio));
      const left=l-low>margin,right=high-u>margin;
      if(left===right)continue;
      const first=left?low:l,last=left?u:high;
      if((last-first)*ratio<2||crossProfile(image,k,v,left?low:u,left?l:high,tolerance).ridges<.61)continue;
      return {x1:k?v:first,x2:k?v:last,y1:k?first:v,y2:k?last:v,window:false,confidence:.59,prefer:i};
    }
  }
  return o;
}

// Pale double lines can fall below the dark-wall threshold. Look along a
// room edge for a sustained bright channel with two darker, parallel rails.
// A projecting frame also needs a light sill between it and the facade.
function glazedEdges(image,boxes,walls,ratio,tolerance){
  const {width:w,height:h,data}=image,result=[];
  for(const [room,b] of boxes.entries())for(const k of [0,1])for(const side of [0,2]){
    const cross=1-k,v=b[cross+side],sign=side===0?-1:1,l=b[k],u=b[k+2];
    if((u-l)*ratio<1.18||u-l<20)continue;
    if(walls.openings.some(o=>(o.y1===o.y2)===(k===0)&&Math.abs((k?o.x1:o.y1)-v)<tolerance&&
      Math.min(u,k?o.y2:o.x2)>Math.max(l,k?o.y1:o.x1)))continue;
    const across=boxes.filter(q=>q!==b&&Math.abs(q[cross+2-side]-v)<tolerance*.65&&
      Math.min(u,q[k+2])-Math.max(l,q[k])>(u-l)*.33);
    if(across.some(q=>span(q,cross)>=span(b,cross)))continue;
    const light=(j,z)=>{
      const x=k?z:j,y=k?j:z;
      if(x<0||y<0||x>=w||y>=h)return 0;
      const i=4*(y*w+x);
      return (data[i]+2*data[i+1]+data[i+2])/4;
    };
    const rim=Math.round(Math.min(tolerance*.47,.2/ratio));
    const reach=across.length?rim:Math.min(52,Math.round(.98/ratio));
    let best=null;
    for(let d=-rim;d<=reach;d++){
      const z=v+sign*d;
      let first=-1,last=-1,hits=0;
      for(let j=l;j<=u;j++){
        const centre=light(j,z);
        if(j<u&&centre>243){
          const a=Math.min(light(j,z-1),light(j,z-2)),e=Math.min(light(j,z+1),light(j,z+2));
          if(Math.min(a,e)>182&&Math.max(a,e)<centre-14&&
            (d<=rim||light(j,Math.round((z+v)/2))>215)){
            if(first<0)first=j;
            last=j;hits++;continue;
          }
        }
        if(first<0||j<u&&j-last<=2)continue;
        const n=last-first+1;
        if(n>(u-l)*.44&&n*ratio>.85&&n*ratio<4.2&&hits>=n*.77&&(!best||hits>best.hits))
          best={first,last,hits,d};
        first=-1;hits=0;
      }
    }
    if(best){
      const {first:a,last:z,d}=best;
      // Only extend the footprint for a clearly projecting, bounded sill.
      const depth=!across.length&&d*ratio>.32&&d<(z-a)*.55?d:0;
      result.push({x1:k?v:a,x2:k?v:z+1,y1:k?a:v,y2:k?z+1:v,window:true,confidence:.57,prefer:room,depth});
    }
  }
  return result;
}

// Add the bay to the correct outward edge after any recess merges. Keep the
// original opening if another room occupies any part of the projected area.
function projectBay(g,depth,boxes,room,openings,ratio,origin){
  const {k,l,u,v,side}=g,h=1-k;
  const sign=side==="north"||side==="west"?-1:1;
  const outer=v+depth*sign;
  if(boxes.some(b=>b[k]<u&&b[k+2]>l&&b[h]<Math.max(v,outer)&&b[h+2]>Math.min(v,outer)))return;
  const coord=(z,axis)=>meters((z-origin[axis])*ratio);
  const lo=coord(l,k),hi=coord(u,k),edge=coord(v,h),far=coord(outer,h);
  let poly=room.polygon;
  if(!poly){
    const [x,y,w,d]=room.rect;
    poly=[[x,y],[meters(x+w),y],[meters(x+w),meters(y+d)],[x,meters(y+d)]];
  }
  const index=poly.findIndex((p,i)=>{
    const q=poly[(i+1)%poly.length];
    return p[h]===edge&&q[h]===edge&&Math.min(p[k],q[k])<=lo&&Math.max(p[k],q[k])>=hi;
  });
  if(index<0)return;
  const a=poly[index],b=poly[(index+1)%poly.length];
  const [start,end]=a[k]<b[k]?[lo,hi]:[hi,lo];
  if(openings.some(o=>o.room===g.room&&o.side===side&&o.window===false))return;
  const next=[];
  if(start!==a[k])next.push([start,edge]);
  next.push([start,far],[end,far]);
  if(end!==b[k])next.push([end,edge]);
  const previous=Math.min(...poly.map(p=>p[h]));
  if(far<previous)for(const op of openings)if(op.room===g.room&&
    (op.side==="west"||op.side==="east")===(h===1))op.offset=meters(op.offset+previous-far);
  poly.splice(index+1,0,...next.map(([x,y])=>k?[y,x]:[x,y]));
  room.polygon=poly;delete room.rect;g.v=outer;
}

const meters=n=>Math.round(n*1000)/1000;
export function makeTrace(image,wallData,options={}){
  const {boxes,top}=divideRooms(image,wallData,options);
  if(!wallData.walls.length||!boxes.length||span(top,0)<18||span(top,1)<18)throw new Error("未找到连续墙线，请框选一张正视户型图。");
  const x0=Math.min(...boxes.map(b=>b[0])),x1=Math.max(...boxes.map(b=>b[2]));
  const y0=Math.min(...boxes.map(b=>b[1]));
  const width=options.width??10;
  if(!Number.isFinite(width)||width<1||width>120)throw new Error("实际宽度应为 1 到 120 米。");
  const ratio=width/(x1-x0);
  if(!Number.isFinite(ratio)||ratio<=0||ratio>10||ratio*Math.max(image.height,image.width)>600)throw new Error("请检查取景范围和实际宽度。");
  const tolerance=Math.max(3.5,Math.min(image.width,image.height)*.028);
  const corners=cornerGaps(wallData,boxes,tolerance,ratio);
  const bends=passages(image,boxes,wallData,ratio,tolerance);
  const rooms=boxes.map(([x,y,u,v],i)=>{
    let warm=0,sample=0;
    for(let row=y;row<v;row+=2)for(let col=x;col<u;col+=2){
      const offset=(row*image.width+col)*4,d=image.data;
      if(d[offset]-d[offset+2]>16&&d[offset]-d[offset+1]>6)warm++;
      sample++;
    }
    const left=meters((x-x0)*ratio),right=meters((u-x0)*ratio);
    const head=meters((y-y0)*ratio),bottom=meters((v-y0)*ratio);
    return {id:"area_"+(i+1),name:"房间 "+(i+1),rect:[left,head,meters(right-left),meters(bottom-head)],floor:warm>sample*.23?"wood":"stone"};
  });
  const scene=normalizeHouse({id:"import",name:"识别方案",levels:[{rooms}]});
  const accepted=[],bays=[];
  const tracks=wallData.openings.map(o=>slidingTrack(o,image,boxes,rooms,tolerance,ratio));
  const ranked=[...tracks,...bends.map(b=>b.door),...corners,...glazedEdges(image,boxes,wallData,ratio,tolerance)].sort((a,b)=>b.confidence-a.confidence);
  for(const o of ranked){
    const k=o.y1===o.y2?0:1,h=1-k;
    const start=k?o.y1:o.x1,end=k?o.y2:o.x2,fixed=k?o.x1:o.y1;
    let best=null;
    for(const [room,b] of boxes.entries())for(const side of [0,2]){
      if(o.prefer!=null&&o.prefer!==room)continue;
      const dist=Math.abs(b[h+side]-fixed);
      const l=Math.max(b[k],start),u=Math.min(b[k+2],end);
      if(dist>tolerance||u-l<(end-start)*.75||(u-l)*ratio<.15)continue;
      const score=dist+(end-start-u+l)*2-(o.corner?Math.min(span(b,h),100):0)*.0001;
      if(!best||score<best.score)best={score,l,u,v:b[h+side],room,side:k?side?"east":"west":side?"south":"north"};
    }
    if(!best)continue;
    const {room,side,v,l,u}=best;
    if(bends.some(b=>room===b.j&&k===b.k&&b.base===v&&u>b.start&&l<b.end))continue;
    if(accepted.some(a=>k===a.k&&Math.abs(v-a.v)<tolerance&&a.u>l&&a.l<u))continue;
    const across=boxes.some((b,i)=>i!==room&&Math.abs(b[h+(side==="north"||side==="west"?2:0)]-v)<tolerance*.6&&
      Math.min(b[k+2],u)-Math.max(b[k],l)>.8*(u-l));
    if(across&&!o.window&&!o.corner&&o.confidence>=.6&&o.confidence<.7&&(u-l)*ratio>.95&&
      crossProfile(image,k,fixed,l,u,tolerance).smooth>.86)continue;
    const likelyDoor=across&&o.window&&(u-l)*ratio>=.55&&(u-l)*ratio<1.45;
    const window=o.window&&!likelyDoor;
    accepted.push({k,v,l,u,room,side,window,confidence:likelyDoor ? .55 : o.confidence});
    if(o.depth&&window)bays.push([accepted.at(-1),o.depth]);
    const r=scene.rooms[room],offset=meters((l-boxes[room][k])*ratio);
    const width=meters(Math.min((u-l)*ratio,r.extent[k]-r.origin[k]-offset));
    scene.openings.push({room,side,offset,width,window});
  }
  for(const {j,poly} of bends){
    const polygon=poly.map(([x,y])=>[meters((x-x0)*ratio),meters((y-y0)*ratio)]);
    const shift=[0,1].map(k=>rooms[j].rect[k]-Math.min(...polygon.map(p=>p[k])));
    for(const [n,op] of scene.openings.entries())if(op.room===j)op.offset=meters(op.offset+shift[accepted[n].k]);
    rooms[j].polygon=polygon;delete rooms[j].rect;
  }
  const merged=joinRecesses(rooms,boxes,image,accepted,scene.openings);
  for(const [g,d] of bays)projectBay(g,d,boxes,merged[g.room],scene.openings,ratio,[x0,y0]);
  // Re-index after folding recesses, keeping preview labels and editor names in sync.
  merged.forEach((room,i)=>{room.name="房间 "+(i+1);room.id="area_"+(i+1)});
  const clean=normalizeHouse({id:"import",name:"识别方案",levels:[{rooms:merged}]});
  clean.openings=scene.openings;
  return {scene:clean,boxes,accepted,ratio,origin:[x0,y0]};
}
