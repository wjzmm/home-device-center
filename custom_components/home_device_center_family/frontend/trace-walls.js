// SPDX-License-Identifier: Apache-2.0
// Input and output use pixel centres in the already cropped drawing. A line is
// represented internally by its axis (v), cross-coordinate (c) and interval a..b.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const length=s=>s.b-s.a+1;
const overlap=(p,q)=>Math.min(p.b,q.b)-Math.max(p.a,q.a)+1;
const xy=(v,c,a,b)=>v?{x1:c,y1:a,x2:c,y2:b}:{x1:a,y1:c,x2:b,y2:c};
const distance=(x,s)=>Math.max(0,s.a-x,x-s.b);

function pixels({width:w,height:h,data}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>1100||h>1100||
    !(data instanceof Uint8ClampedArray)||data.length!==4*w*h)throw new Error("请提供不超过 1100 像素的 RGBA 户型图。");
  const g=new Uint8Array(w*h),color=new Uint8Array(w*h);
  for(let j=0;j<g.length;j++){
    const i=j*4,r=data[i],b=data[i+2],m=data[i+1],a=data[i+3]/255;
    g[j]=Math.round(255-(255-(r+2*m+b)/4)*a);
    color[j]=Math.round((Math.max(r,m,b)-Math.min(r,m,b))*a);
  }
  return {w,h,g,color,size:Math.min(w,h)};
}

// Use the first substantial dark mode among locally flat neutral strokes.
// This keeps a pale floor or a white margin from setting the wall threshold.
function ink({w,h,g,color,size}){
  const hist=new Float64Array(256);
  for(let y=1;y<h-1;y++)for(let x=1,i=y*w+1;x<w-1;x++,i++){
    const v=g[i];
    if(v>200||color[i]>16)continue;
    const dx=Math.abs(v-g[i-1])+Math.abs(v-g[i+1]);
    const dy=Math.abs(v-g[i-w])+Math.abs(v-g[i+w]);
    if(Math.min(dx,dy)<21)hist[v]+=Math.max(dx,dy)<24?1:2;
  }
  const peaks=[];
  for(let i=0;i<=197;i++){
    let weight=0;
    for(let j=Math.max(0,i-9);j<=i+9;j++)weight+=hist[j]*(10-Math.abs(i-j));
    peaks.push(weight*(255-i));
  }
  const floor=Math.max(size*24,Math.max(...peaks)*.15);
  const k=peaks.findIndex((x,i)=>x>=floor&&x>=(peaks[i-1]||0)&&x>=(peaks[i+1]||0));
  return k<0?145:Math.min(204,k+27);
}

function candidates(im,v,cut,light,thinOnly=false){
  const {g,color,w,h,size}=im,rows=v?w:h,n=v?h:w,step=v?w:1,stride=v?1:w;
  const low=light?cut-36:0;
  const min=Math.max(5,Math.round(size*.032)),hole=size>=120?1:0,match=Math.max(2,Math.round(size*.018));
  // A one-pixel rail can join both jambs in the very same colour. Remove
  // unsupported rail pixels before finding runs, but only on thick drawings.
  const mask=new Uint8Array(w*h);
  let totalInk=0,wide=0;
  for(let i=0;i<mask.length;i++)if(g[i]>=low&&g[i]<=cut&&color[i]<=(light?15:21)){
    mask[i]=1;totalInk++;
    if(i>=w&&i%w&&mask[i-1]&&mask[i-w])wide++;
  }
  if(!thinOnly&&wide>totalInk*.18)for(let i=0;i<mask.length;i++){
    if(!mask[i])continue;
    const k=v?i%w:Math.floor(i/w);
    if(!(k>0&&mask[i-stride])&&!(k+1<rows&&mask[i+stride]))mask[i]=0;
  }
  const lines=[];
  let last=[];
  function finish(t){
    const c=(t.lo+t.hi)/2,a=Math.round(t.sumA/t.count),b=Math.round(t.sumB/t.count);
    const thick=t.count,len=b-a+1;
    if(thick>Math.max(4,size*.05)||len<thick*1.7||thinOnly&&(thick>2||len<size*.09))return;
    const edge=Math.max(1,Math.round(thick*.22));
    let sum=0,sq=0,filled=0,contrast=0,neutral=0;
    for(let j=a;j<=b;j++){
      let inside=0;
      for(let y=t.lo;y<=t.hi;y++){
        const i=j*step+y*stride;
        inside+=g[i];sum+=g[i];sq+=g[i]*g[i];
        if(g[i]>=low&&g[i]<=cut&&color[i]<=20)filled++;
        if(color[i]<10)neutral++;
      }
      inside/=thick;
      for(const y of [t.lo-edge,t.hi+edge]){
        if(y<0||y>=rows){contrast++;continue}
        const i=j*step+y*stride;
        if(g[i]-inside>(light?11:19)||color[i]>20)contrast++;
      }
    }
    const total=len*thick,tone=sum/total,noise=Math.sqrt(Math.max(0,sq/total-tone*tone));
    const edgeScore=contrast/(2*len);
    if(filled<total*.81||neutral<total*.45||edgeScore<.32||noise>(light?17:24))return;
    const score=len*Math.min(thick,6)*(.25+edgeScore)*(.55+neutral/total)/(1+noise/14);
    lines.push({v,a,b,c,thick,tone,noise,edgeScore,score,light});
  }
  for(let row=0;row<rows;row++){
    const next=[];
    let a=-1,b=-1,k=0;
    for(let j=0;j<=n;j++){
      const i=row*stride+j*step;
      if(j<n&&mask[i]){
        if(a<0)a=j;
        b=j;continue;
      }
      if(a<0||j<n&&j-b<=hole)continue;
      if(b-a+1>=min){
        while(k<last.length&&last[k].a<a-match)k++;
        let span=last[k];
        if(span&&Math.abs(a-span.a)<=match&&Math.abs(b-span.b)<=match){
          k++;span.hi=row;span.sumA+=a;span.sumB+=b;span.count++;
        }else span={a,b,lo:row,hi:row,sumA:a,sumB:b,count:1};
        next.push(span);
      }
      a=-1;
    }
    for(const s of last)if(s.hi!==row)finish(s);
    last=next;
  }
  for(const s of last)finish(s);
  return lines;
}
function typical(lines,size){
  let best=0,thick=Math.max(1,Math.round(size*.012));
  for(let t=1;t<=Math.max(4,size*.04);t++){
    const n=lines.reduce((s,l)=>s+l.score/(1+(t-l.thick)**2),0);
    if(n>best){best=n;thick=t}
  }
  return thick;
}
function select(raw,size,t){
  const maxGap=Math.max(size*.26,t*4),snap=Math.max(1,t*.8);
  const lines=[];
  for(const p of raw){
    if(p.thick>t*2.45||p.thick<t*.32||p.thick===1&&t>2||length(p)<t*1.95)continue;
    if(p.light&&(p.noise>11||p.edgeScore<.33||p.thick<t*.36))continue;
    if(!p.light&&p.noise>13&&length(p)<t*5)continue;
    if(!p.light&&(p.noise>15&&(length(p)<t*8||p.edgeScore<.6)||p.thick<t*.55&&length(p)<t*5))continue;
    const same=lines.find(q=>q.v===p.v&&Math.abs(p.c-q.c)<=snap&&overlap(p,q)>.54*Math.min(length(p),length(q)));
    if(!same)lines.push({...p});
    else if(!p.light||p.thick>=same.thick*.62){
      same.a=Math.min(same.a,p.a);same.b=Math.max(same.b,p.b);
      same.light&&=p.light;
    }
  }
  for(const p of lines){
    let ends=0,align=0;
    for(const q of lines){
      if(p===q)continue;
      if(p.v===q.v){
        if(Math.abs(p.c-q.c)<=snap&&overlap(p,q)>-maxGap)align++;
      }else if(distance(p.c,q)<=t*1.7){
        if(Math.abs(q.c-p.a)<=t*1.7)ends|=1;
        if(Math.abs(q.c-p.b)<=t*1.7)ends|=2;
      }
    }
    const link=align||ends;
    p.keep=!!(p.light?link&&length(p)>=t*2.75&&(!align||ends||p.thick>=t*.65||length(p)>t*8):
      length(p)>=size*.15||link&&p.noise<=19||length(p)>=size*.085&&p.edgeScore>.68&&p.noise<13);
  }
  return lines.filter(p=>p.keep);
}

// Recover thin interior partitions only between two perpendicular supports.
// This also keeps long table edges and isolated labels out of a thick plan.
function thinPartitions(im,cut,lines,t){
  if(t<3||lines.length<2)return [];
  const thin=[];
  for(const v of [false,true]){
    const runs=candidates(im,v,cut,false,true).sort((a,b)=>b.score-a.score).slice(0,160);
    for(const p of runs){
      if(p.noise>10||p.edgeScore<.65||p.thick>t*.35)continue;
      if(lines.some(q=>q.v===v&&Math.abs(p.c-q.c)<=t&&overlap(p,q)>-t))continue;
      const supported=x=>lines.some(q=>q.v!==v&&distance(p.c,q)<=t*.5&&Math.abs(x-q.c)<t);
      if(supported(p.a)&&supported(p.b))thin.push(p);
    }
  }
  return thin;
}

function join(lines,t){
  const snap=Math.max(1,t*.8),output=[];
  for(const p of lines){
    const q=output.find(l=>l.v===p.v&&Math.abs(l.c-p.c)<=Math.max(snap,(l.thick+p.thick)*.45));
    if(q)p.c=q.c;
    output.push(p);
  }
  output.sort((p,q)=>p.v-q.v||p.c-q.c||p.a-q.a);
  const merged=[];
  for(const p of output){
    const l=merged.at(-1);
    if(l&&p.v===l.v&&l.c===p.c&&overlap(p,l)>=-Math.max(1,t*.95)){
      l.b=Math.max(l.b,p.b);l.thick=Math.max(l.thick,p.thick);
    }else merged.push(p);
  }
  for(const p of merged)for(const q of merged){
    if(q.v===p.v||distance(p.c,q)>t*.98)continue;
    if(Math.abs(q.c-p.a)<=t*.98)p.a=q.c;
    if(Math.abs(q.c-p.b)<=t*.98)p.b=q.c;
  }
  return merged.filter(p=>p.b>p.a);
}

// Look across the gap for parallel thin strokes. Requiring a ridge on both
// sides rejects most single door leaves and flat, light-grey floor textures.
function rails(im,v,c,a,b,t){
  a=Math.ceil(a);b=Math.floor(b);
  const {w,h,g}=im,rows=v?w:h;
  const span=Math.max(4,Math.round(t*1.3)),mean=[],dark=[],variance=[];
  const offset=Math.min(Math.ceil(t*.95),Math.floor((b-a)*.24));
  for(let k=-span;k<=span;k++){
    const r=Math.round(c)+k;
    let sum=0,count=0,square=0;
    for(let j=a+offset;j<=b-offset;j++){
      const val=r<0||r>=rows?255:g[v?j*w+r:r*w+j];
      sum+=val;square+=val*val;
      if(val<=244)count++;
    }
    const n=b-a-2*offset+1;
    mean.push(sum/n);dark.push(count/n);variance.push(square/n-(sum/n)**2);
  }
  let first=-1;
  for(let k=1;k<mean.length-1;k++){
    if(variance[k]>18**2||dark[k]<.47||mean[k]>243||mean[k]>mean[k-1]||mean[k]>=mean[k+1])continue;
    const radius=Math.max(1,Math.round(t*.43));
    const l=Math.max(...mean.slice(Math.max(k-radius,0),k));
    const r=Math.max(...mean.slice(k+1,k+1+radius));
    if(Math.min(l,r)-mean[k]<7)continue;
    if(first!==-1&&k-first>=2)return true;
    first=k;
  }
  return first!==-1&&b-a>t*7.5;
}

// A door swing can be drawn on either side, hinged at either jamb. Sample
// only the middle of the quadrant so the two wall ends cannot count as an arc.
function swing(im,v,c,a,b,t,exterior=0){
  const {w,h,g}=im,gap=b-a;
  if(gap<Math.max(10,t*1.6)||gap>im.size*.24)return false;
  const count=clamp(Math.round(gap),14,45);
  for(const direction of [-1,1])for(const side of exterior?[exterior]:[-1,1]){
    const start=direction>0?a:b;
    for(const inset of [0,Math.round(t*.45)]){
      const radius=gap-inset;
      let good=0,paper=0;
      for(let i=0;i<count;i++){
        const angle=Math.PI*(.06+.38*i/(count-1));
        const cos=direction*Math.cos(angle),sin=side*Math.sin(angle);
        const sample=r=>{
          const j=Math.round(start+r*cos),k=Math.round(c+r*sin);
          const x=v?k:j,y=v?j:k;
          return x<0||x>=w||y<0||y>=h?0:g[y*w+x];
        };
        const mid=Math.min(sample(radius-1),sample(radius),sample(radius+1));
        const outside=Math.min(sample(radius-3),sample(radius+3));
        if(outside-mid>(exterior?8:16))good++;
        if(outside>241)paper++;
      }
      if(exterior?good>=count*.67&&paper>=count*.78:good>=count*.75)return true;
    }
  }
  return false;
}

// A filled pale band between two darker wall sections can hide the gap.
// Keep that continuous wall for room inference. Only suggest a window when
// a separate outside stroke is visible across a narrow white channel.
function framed(im,cut,t,p,q){
  const {w,h,g,color}=im;
  const from=Math.ceil(p.b+t*.5),to=Math.floor(q.a-t*.5),n=to-from+1;
  const at=(j,k)=>p.v?j*w+k:k*w+j;
  const centre=Math.round(p.c);
  let pale=0;
  for(let j=from;j<=to;j++){
    const i=at(j,centre);
    if(color[i]<=12&&g[i]>cut+5&&g[i]<214)pale++;
  }
  if(pale<n*.88)return false;
  for(const side of [-1,1]){
    let clear=0,stroke=0;
    for(let k=1;k<=Math.ceil(2.8*t);k++){
      const r=centre+side*k;
      if(r<0||r>=(p.v?w:h))break;
      let white=0,line=0;
      for(let j=from;j<=to;j++){
        const i=at(j,r);
        if(g[i]>=245)white++;
        else if(g[i]<232&&color[i]<14)line++;
      }
      if(white>=n*.85){
        if(stroke)return true;
        clear++;
      }else if(clear>=Math.max(1,t*.25)){
        if(line>=n*.8)stroke++;
        if(stroke>t*.75)break;
      }else clear=0;
    }
  }
  return false;
}

// At a recessed entrance two parallel wall ends can face opposite ways.
// Unlike straight wall gaps, require a visible outward swing on blank paper.
function recessedDoors(im,lines,t,openings){
  let budget=300;
  for(const p of lines)for(const q of lines){
    const gap=Math.abs(q.c-p.c);
    if(p.v!==q.v||gap<Math.max(14,t*3)||gap>im.size*.2||Math.min(length(p),length(q))<gap*.7)continue;
    for(const side of [-1,1]){
      const end=side>0?p.b:p.a,start=side>0?q.a:q.b;
      if(Math.abs(end-start)>t*1.6||side*((side>0?q.b:q.a)-end)<gap*.7)continue;
      if(--budget<0)return;
      const lo=Math.min(p.c,q.c),hi=lo+gap,v=!p.v;
      if(lines.some(l=>l.v===v&&Math.abs(l.c-end)<t&&Math.min(hi,l.b)-Math.max(lo,l.a)>gap*.55))continue;
      if(openings.some(o=>(o.x1===o.x2)===v&&Math.abs((v?o.x1:o.y1)-end)<t&&
        Math.min(hi,v?o.y2:o.x2)>Math.max(lo,v?o.y1:o.x1)))continue;
      for(const inset of [.12,.08,.16,.04]){
        const a=Math.round(lo+gap*inset),b=Math.round(hi-gap*inset);
        if(!swing(im,v,end,a,b,t,side))continue;
        openings.push({...xy(v,end,a,b),window:false,confidence:.74});
        break;
      }
    }
  }
}

export function traceWalls(image,config={}){
  const im=pixels(image||{}),manual=config?.threshold!=null;
  if(manual&&(!Number.isFinite(config.threshold)||config.threshold<0||config.threshold>255))throw new Error("识别阈值应在 0 至 255 之间。");
  const threshold=manual?config.threshold:ink(im);
  const primary=[...candidates(im,false,threshold,false),...candidates(im,true,threshold,false)];
  const t=typical(primary,im.size);
  const raw=primary;
  if(!manual&&threshold<186){
    const secondary=Math.min(194,threshold+51);
    for(const v of [false,true])raw.push(...candidates(im,v,secondary,true).filter(p=>p.tone>threshold-6));
  }
  raw.sort((a,b)=>a.light-b.light||b.score-a.score);
  const retained=select(raw.slice(0,850),im.size,t);
  const lines=join(retained.concat(thinPartitions(im,threshold,retained,t)).map(l=>({...l})),t);
  const walls=lines.map(p=>({...xy(p.v,p.c,p.a,p.b),thickness:p.thick}));
  const openings=[];
  for(let i=1;i<lines.length;i++){
    const p=lines[i-1],q=lines[i],gap=q.a-p.b;
    if(p.v!==q.v||p.c!==q.c||gap<Math.max(3,t*1.35)||gap>im.size*.4)continue;
    const arc=swing(im,p.v,p.c,p.b,q.a,t);
    const window=!arc&&rails(im,p.v,p.c,p.b,q.a,t);
    if(!window&&!arc&&gap>Math.max(t*10,im.size*.18))continue;
    const confidence=(arc ? .93 : window ? .89 : .69)-(p.light||q.light ? .08 : 0)-(gap>im.size*.15 ? .1 : 0);
    openings.push({...xy(p.v,p.c,p.b,q.a),window,confidence:Math.round(confidence*100)/100});
  }
  if(!manual&&t>=3)for(const p of retained){
    if(!p.light||length(p)<t*3.5||length(p)>im.size*.32||p.thick<t*.7)continue;
    const jamb=q=>!q.light&&q.v===p.v&&Math.abs(q.c-p.c)<=t*.6;
    const before=retained.find(q=>jamb(q)&&Math.abs(q.b-p.a)<t);
    const after=retained.find(q=>jamb(q)&&Math.abs(q.a-p.b)<t);
    if(!before||!after||after.a-before.b<t*3||!framed(im,threshold,t,before,after))continue;
    const wall=lines.find(q=>q.v===p.v&&Math.abs(q.c-p.c)<=t&&q.a<=p.a&&q.b>=p.b);
    if(wall)openings.push({...xy(p.v,wall.c,before.b,after.a),window:true,confidence:.52});
  }
  recessedDoors(im,lines,t,openings);
  return {walls,openings,threshold};
}
