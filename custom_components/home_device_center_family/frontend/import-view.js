// SPDX-License-Identifier: Apache-2.0
import { referenceRooms } from "./auto-place.js?rev=061";
import { inspectDrawing,decorateTrace } from "./vision.js?rev=060";
import { centerPoint } from "./geometry.js?rev=030";
import { escapeText as esc } from "./inventory.js?rev=020";
import { traceWalls } from "./trace-walls.js?rev=060";
import { makeTrace,findDrawing,photoRegion } from "./trace-rooms.js?rev=060";
import { compareTrace,borrowLabels } from "./trace-match.js?rev=050";
import { validateBlueprint } from "./blueprint.js?rev=040";

const frame=()=>`
<div class="imHead"><button data-im="exit">取消</button><h2>导入户型图</h2><button data-im="use" disabled>进入编辑</button></div>
<div class="imBody">
 <div class="imWork">
  <div class="imStage">
    <canvas aria-label="识别预览，框选模式下拖动取景"></canvas>
    <div class="imDrop">
      <svg width="76" height="76" viewBox="0 0 76 76" aria-hidden="true"><path fill="#e1edff" d="M10 6h56v64H10z"/><path fill="none" stroke="#2869c5" stroke-width="3" d="M18 46V15H56V58H24M35 15V33H18M35 46V58M45 33H56"/><path d="M48 55h22m-11-11v22" stroke-width="4" stroke="#2869c5"/></svg>
      <h2>选择正视户型图</h2>
      <p>可拖入图片，尽量保留完整外墙</p>
      <button data-im="file">选择图片</button>
      <small>JPEG、PNG 或 WebP，最大 12 MiB</small>
    </div>
  </div>
  <div class="imToolbar" hidden>
    <button data-im="file">换图</button>
    <button data-im="crop" aria-pressed="false">框选范围</button>
    <button data-im="auto">自动取景</button>
    <label><input type="checkbox" id="imOverlay" checked> 叠加标注</label>
  </div>
 </div>
 <div class="imSettings" hidden>
   <div class="imStats"></div>
   <label class="imRow">实际总宽度（米）<input type="number" min="1" max="120" step="0.01" inputmode="decimal" placeholder="估算 10" aria-describedby="imScale" id="imWidth"></label>
   <small id="imScale">填写左右外墙的跨度。留空按 10 米估算。</small>
   <button data-im="scale" hidden></button>
   <div class="imMatch"></div>
   <div class="imVision"></div>
   <details class="imMore">
     <summary>调整分区与门窗</summary>
     <label class="imRow">分区细度<select id="imDetail"><option value="0.29">较少</option><option value="0.5" selected>标准</option><option value="0.76">较多</option></select></label>
     <small>蓝线是门，橙线是窗。可改类型或忽略误判。</small>
     <div class="imOpenings"></div>
   </details>
 </div>
</div>
<input id="imFile" type="file" accept="image/png,image/jpeg,image/webp" hidden>
<div class="imNav">
 <div class="imFoot" id="imStatus" role="status">图片仅在本机处理，草稿需手动保存。</div>
 <button data-im="quick" aria-describedby="imStatus" hidden disabled>预览自动布置</button>
</div>`;

// A reference width is a shortcut, never an inferred measurement. Offer it
// only if two independent layouts agree across most of both buildings.
function referenceWidth(scene,ref,match){
  if(!ref||!match||match.score<.7||match.pairs.length<Math.max(2,.9*Math.max(scene.rooms.length,ref.rooms.length)))return null;
  const span=Math.max(...ref.rooms.map(r=>r.extent[0]))-Math.min(...ref.rooms.map(r=>r.origin[0]));
  return span>=1&&span<=120?Math.round(span*100)/100:null;
}

async function readFile(file){
  if(!file?.size||file.size>12*1024*1024)throw new Error("请选择小于 12 MiB 的图片。");
  const raw=new Uint8Array(await file.slice(0,16).arrayBuffer());
  const head=String.fromCharCode(...raw);
  if(!(raw[0]===255&&raw[1]===216&&raw[2]===255||head.startsWith("\x89PNG\r\n\x1a\n")||
    head.startsWith("RIFF")&&head.slice(8,12)==="WEBP"))throw new Error("目前支持 JPEG、PNG 和 WebP 位图。");
  let decoded;
  try{decoded=await createImageBitmap(file)}catch{throw new Error("无法解码图片，请检查文件是否完整。")}
  try{
    const w=decoded.width,h=decoded.height;
    if(w*h>36e6||Math.min(w,h)<80||Math.max(w,h)/Math.min(w,h)>12)throw new Error("请使用清晰、比例适中的户型图，像素不超过 3600 万。");
    const ratio=Math.min(1,1100/Math.max(w,h)),canvas=document.createElement("canvas");
    canvas.width=Math.round(ratio*w);canvas.height=Math.round(ratio*h);
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.imageSmoothingQuality="high";ctx.drawImage(decoded,0,0,canvas.width,canvas.height);
    return {canvas,image:ctx.getImageData(0,0,canvas.width,canvas.height)};
  }finally{decoded.close()}
}

export class ImportView{
  constructor(view){
    this.view=view;this.turn=0;
    const el=this.el=document.createElement("dialog");
    el.className="imDialog";el.setAttribute("aria-label","导入户型图");
    view.host.shadowRoot.append(el);
    this.q=s=>el.querySelector(s);
    this.tool=k=>this.q('[data-im="'+k+'"]');
    el.addEventListener("cancel",e=>{e.preventDefault();this.close()});
    el.addEventListener("click",e=>{e.stopPropagation();this.action(e.target.closest("button")?.dataset.im)});
    el.addEventListener("keydown",e=>e.stopPropagation());
    el.addEventListener("input",e=>{if(e.target.id==="imWidth")this.refresh()});
    el.addEventListener("change",e=>{
      const t=e.target;
      if(t.id==="imFile"){this.pick(t.files[0]);t.value="";return}
      if(t.id==="imWidth"&&!this.scaleValid())this.refresh();
      else if(t.id==="imWidth"||t.id==="imDetail")this.recognize(t.id==="imWidth");
      if(t.id==="imLabels"||t.id==="imSmart"||t.dataset.guess!=null)this.legend();
      if(t.id==="imOverlay")this.paint();
      if(t.dataset.hole!=null){
        this.choices[Number(t.dataset.hole)]=t.value;
        this.paint();this.counts();
      }
    });
    el.addEventListener("dragover",e=>e.preventDefault());
    el.addEventListener("drop",e=>{e.stopPropagation();e.preventDefault();this.pick(e.dataTransfer?.files[0])});
    this.resize=new ResizeObserver(()=>this.paint());
  }
  start(){
    this.el.innerHTML=frame();
    this.ref=this.view.scene;
    this.crop=false;this.point=null;this.roi=null;this.hintWidth=null;
    this.canvas=this.q("canvas");
    this.canvas.addEventListener("pointerdown",e=>{
      if(!this.crop||e.button!==0||this.point)return;
      this.point={id:e.pointerId,start:this.xy(e)};
      if(e.isTrusted)this.canvas.setPointerCapture?.(e.pointerId);
    });
    this.canvas.addEventListener("pointermove",e=>{
      if(this.point?.id===e.pointerId){this.point.end=this.xy(e);this.paint()}
    });
    this.canvas.addEventListener("pointerup",e=>{
      if(this.point?.id!==e.pointerId)return;
      const [x,y]=this.point.start,[r,b]=this.xy(e);
      this.point=null;
      if(Math.abs(r-x)<42||Math.abs(y-b)<42){this.message("拖动框选建筑主体，避免选择过小。",true);this.paint();return}
      this.reframe([Math.min(x,r),Math.min(y,b),Math.max(x,r),Math.max(y,b)]);
    });
    this.canvas.addEventListener("pointercancel",()=>{this.point=null;this.paint()});
    this.resize.observe(this.q(".imStage"));this.el.showModal();
  }
  close(){
    this.turn++;this.resize.disconnect();
    if(this.el.open)this.el.close();
    this.el.replaceChildren();
    this.smart=this.composite=this.file=this.canvas=this.roi=this.result=this.walls=this.ref=this.point=this.match=this.labeled=null;
  }
  message(text,warn=false){
    const n=this.q(".imFoot");
    if(n.textContent!==text)n.textContent=text;
    n.classList.toggle("imBad",warn);
  }
  scaleValid(){
    const input=this.q("#imWidth");
    return input.validity.valid && (input.value===""||Number.isFinite(input.valueAsNumber));
  }
  refresh(){
    if(!this.el.open||!this.result)return;
    const h=this.view.host,valid=this.scaleValid(),estimated=this.q("#imWidth").value==="";
    const ready=h.model?.complete&&h.data?.connected!==false&&h.data?.entities&&h._hass?.states;
    this.tool("use").disabled=this.crop||!valid;
    const quick=this.tool("quick");
    quick.hidden=false;
    quick.disabled=this.crop||!valid||estimated||!ready;
    this.tool("scale").disabled=this.crop;
    if(this.crop)return;
    this.q("#imWidth").setAttribute("aria-invalid",String(!valid));
    this.message(!valid?"请输入 1 到 120 米，最多两位小数。":
      !ready?"设备清单未就绪，可先进入编辑。":
      estimated?"确认总宽度后可预览设备位置。":"请核对门窗与房间。预览不会保存或控制设备。",!valid);
  }
  async pick(file){
    if(!file||!this.el.open)return;
    const t=++this.turn;
    this.message("正在本机读取图片…");this.tool("use").disabled=true;this.canvas.width=1;
    this.tool("quick").hidden=true;
    this.file=this.result=this.point=null;this.hintWidth=null;
    this.q(".imSettings").scrollTop=0;
    this.q(".imSettings").hidden=true;
    this.q(".imToolbar").hidden=true;
    this.q(".imStats").replaceChildren();
    this.q(".imMore").open=false;
    try{
      const decoded=await readFile(file);
      if(!this.el.open||this.turn!==t)return;
      this.file=decoded;this.box=findDrawing(decoded.image);
      this.q(".imDrop").hidden=true;this.q(".imToolbar").hidden=false;
      this.q("#imOverlay").checked=true;
      this.q("#imWidth").value="";this.q("#imDetail").value="0.5";
      this.setCrop(false);this.recognize();
    }catch(e){
      if(this.turn!==t)return;
      this.file=null;this.q(".imSettings").hidden=true;this.q(".imDrop").hidden=false;
      this.q(".imToolbar").hidden=true;this.canvas.width=1;this.message(e.message,true);
    }
  }
  recognize(preserve=false){
    const key=g=>[g.room,g.side,g.k,g.l,g.u,g.v].join("/");
    const previous=new Map();
    if(preserve&&this.result)this.result.accepted.forEach((g,i)=>{
      if(this.choices[i]!== (g.window?"window":"door"))previous.set(key(g),this.choices[i]);
    });
    const smartOn=!preserve||this.q("#imSmart")?.checked!==false;
    const excluded=new Set(preserve?[...this.el.querySelectorAll("[data-guess]:not(:checked)")].map(b=>b.dataset.key):[]);
    const useLabels=preserve&&this.q("#imLabels")?.checked;
    if(!this.file)return;
    this.tool("use").disabled=true;this.result=null;
    this.tool("quick").disabled=true;
    this.q(".imSettings").hidden=false;
    const input=this.q("#imWidth");
    const width=input.value===""?10:input.valueAsNumber,detail=Number(this.q("#imDetail").value);
    try{
      if(!this.scaleValid())throw new Error("请输入 1 到 120 米，最多两位小数。");
      this.tracedWidth=width;
      const roi=this.roi=photoRegion(this.file.image,this.box);
      const walls=this.walls=traceWalls(roi);
      this.result=makeTrace(roi,walls,{width,detail});
      validateBlueprint(this.result.scene);
      this.match=this.ref?compareTrace(this.result.scene,this.ref):null;
      const matches=this.match?.pairs.length||0;
      this.hintWidth=referenceWidth(this.result.scene,this.ref,this.match);
      const scale=this.tool("scale");
      scale.hidden=!this.hintWidth||input.valueAsNumber===this.hintWidth;
      if(!scale.hidden)scale.textContent="使用「"+this.ref.name+"」的宽度 "+this.hintWidth+" 米";
      this.labeled=matches?borrowLabels(this.result.scene,this.ref):null;
      this.smart=inspectDrawing(roi,this.result);
      const types={bed:"床",sofa:"沙发",table:"餐桌"};
      this.q(".imVision").innerHTML=this.smart.length?
        '<label><input type="checkbox" id="imSmart"'+(smartOn?' checked':'')+'> 智能识别</label><small id="imVisionCount"></small>'+
        '<details><summary>核对用途与家具</summary>'+this.smart.map(({room,name,item})=>{
          const key=room+"-"+(item?.type||name);
          return '<label><input type="checkbox" data-guess="'+room+'" data-key="'+esc(key)+'"'+(excluded.has(key)?'':' checked')+'>'+
            '<span> '+(room+1)+' · '+esc(name)+'</span><small>'+(item?types[item.type]:"用途")+'</small></label>';
        }).join("")+'</details>':'<small>暂无可靠的家具或用途建议，可在编辑器中手动添加。</small>';
      this.choices=this.result.accepted.map(o=>previous.get(key(o))??(o.window?"window":"door"));
      this.q(".imMatch").innerHTML=matches?'<label><input type="checkbox" id="imLabels"> 沿用匹配房间名称</label><small>匹配「'+esc(this.ref.name)+'」'+matches+' 个区。沿用材质，参考设备所在房间，不复制点位。</small>':"";
      if(useLabels&&this.q("#imLabels"))this.q("#imLabels").checked=true;
      this.q(".imOpenings").innerHTML=this.choices.map((v,i)=>'<label><b>'+(i+1)+'</b><small>'+(this.result.accepted[i].confidence<.65?"建议复核":"候选开口")+'</small><select aria-label="开口 '+(i+1)+'" data-hole="'+i+'">'+
        ["door","window","ignore"].map((k,t)=>'<option value="'+k+'"'+(k===v?" selected":"")+'>'+["门","窗","忽略"][t]+'</option>').join("")+'</select></label>').join("")||"<small>没有找到可靠开口，可在编辑器中手动添加。</small>";
      this.counts();this.legend();
      this.refresh();
    }catch(e){
      this.result=null;this.hintWidth=null;this.tool("scale").hidden=true;
      this.q(".imMore").open=true;
      this.message(e.message,true);
      this.q(".imStats").textContent="请调整范围或参数";
      this.q(".imVision").replaceChildren();this.q(".imMatch").replaceChildren();this.q(".imOpenings").replaceChildren();
      this.paint();
    }
  }
  counts(){
    this.q(".imStats").innerHTML=[[this.result.scene.rooms.length,"分区"],[this.walls.walls.length,"墙段"],[this.choices.filter(v=>v==="door").length,"门"],[this.choices.filter(v=>v==="window").length,"窗"]]
      .map(([n,label])=>'<span><b>'+n+'</b><small>'+label+'</small></span>').join("");
  }
  get scene(){return this.composite}
  legend(){
    if(!this.result)return;
    const enabled=this.q("#imSmart")?.checked;
    const selected=new Set();
    for(const b of this.el.querySelectorAll("[data-guess]")){
      b.disabled=!enabled;
      if(enabled&&b.checked)selected.add(Number(b.dataset.guess));
    }
    const furniture=this.smart.filter(g=>selected.has(g.room)&&g.item);
    const label=this.q("#imVisionCount");
    if(label)label.textContent=enabled?"建议 "+selected.size+" 个用途、"+furniture.length+" 件家具（虚线）。":"只保留基础分区与门窗。";
    const reference=this.q("#imLabels")?.checked?this.labeled:null;
    this.composite=decorateTrace(this.result.scene,this.smart,selected,reference,this.match?.pairs);
    this.paint();
  }
  setCrop(on){
    this.crop=on;this.point=null;this.tool("crop").setAttribute("aria-pressed",String(on));
    this.canvas.style.cursor=on?"crosshair":"default";
    this.tool("use").disabled=on||!this.result;
    if(on)this.message("按住并拖出包含所有外墙的矩形。重新取景会重置门窗选择。");
    this.refresh();
    this.paint();
  }
  reframe(box){
    if(box.some((n,i)=>n!==this.box[i]))this.q("#imWidth").value="";
    this.box=box;this.setCrop(false);this.recognize();
  }
  action(k){
    if(k==="exit"){this.close();return}
    if(k==="file"){this.q("#imFile").click();return}
    if(!this.file)return;
    if(k==="crop")this.setCrop(!this.crop);
    if(k==="auto")this.reframe(findDrawing(this.file.image));
    if(k==="scale"&&this.hintWidth&&!this.crop){
      this.q("#imWidth").value=String(this.hintWidth);
      this.recognize(true);
      const next=this.q("#imLabels")||this.tool("quick");
      (next.disabled?this.tool("use"):next).focus({preventScroll:true});
    }
    if((k==="use"||k==="quick")&&this.result&&!this.crop){
      // Numeric inputs may still be focused when mobile Safari dispatches
      // a button event. Never build a draft using the last traced scale.
      this.refresh();
      if(this.tool(k).disabled)return;
      if(this.tracedWidth!==(this.q("#imWidth").valueAsNumber||10))this.recognize(true);
      if(!this.result||this.tool(k).disabled)return;
      const scene=structuredClone(this.scene);
      scene.openings=scene.openings.flatMap((o,i)=>this.choices[i]==="ignore"?[]:[{...o,window:this.choices[i]==="window"}]);
      try{validateBlueprint(scene)}catch(e){this.message(e.message,true);return}
      const reference=this.q("#imLabels")?.checked && this.match && this.ref ?
        referenceRooms(scene,this.ref,this.match.pairs,this.view.host.data?.entities||[]) : null;
      this.close();
      this.view.studio.start(false,scene,reference);
      if(k==="quick")this.view.studio.autoPreview();
    }
  }
  xy(e){
    const b=this.canvas.getBoundingClientRect();
    return [e.clientX-b.left-this.x,e.clientY-b.top-this.y].map((v,i)=>Math.round(Math.max(0,Math.min(v/this.scale,i?this.file.image.height:this.file.image.width))));
  }
  paint(){
    if(!this.file||!this.canvas||!this.el.open)return;
    const can=this.canvas,w=can.clientWidth,h=can.clientHeight;
    if(w<32||h<32)return;
    const ratio=Math.min(2,window.devicePixelRatio||1);
    can.width=Math.round(w*ratio);can.height=Math.round(h*ratio);
    const c=can.getContext("2d");c.scale(ratio,ratio);
    const pic=this.file.canvas,full=this.crop||!this.result;
    const [l,t,r,b]=full?[0,0,pic.width,pic.height]:this.box;
    const scale=this.scale=Math.min((w-26)/(r-l),(h-26)/(b-t));
    const x=this.x=(w-(l+r)*scale)/2,y=this.y=(h-(t+b)*scale)/2;
    c.drawImage(pic,l,t,r-l,b-t,x+l*scale,y+t*scale,(r-l)*scale,(b-t)*scale);
    if(full){
      const [a,z]=this.point?.start||this.box,[u,v]=this.point?.end||this.box.slice(2);
      c.beginPath();c.rect(0,0,w,h);c.rect(x+a*scale,y+z*scale,(u-a)*scale,(v-z)*scale);
      c.fillStyle="rgba(14,29,50,.30)";c.fill("evenodd");
      c.strokeStyle="#1467de";c.lineWidth=2;c.strokeRect(x+a*scale,y+z*scale,(u-a)*scale,(v-z)*scale);return;
    }
    if(!this.q("#imOverlay").checked)return;
    c.translate(x+l*scale,y+t*scale);
    const {origin,ratio:m,accepted}=this.result;
    c.textAlign="center";c.textBaseline="middle";
    const labels=[];
    const tag=(x,y,str,color,bg,room=false)=>{
      c.font="550 12px -apple-system,system-ui,sans-serif";
      const width=Math.ceil(c.measureText(str).width)+9;
      if(room){
        const fits=cy=>labels.every(a=>Math.abs(a.y-cy)>=20||Math.abs(a.x-x)>(a.width+width)/2+1);
        const adjusted=[y,y+21,y-21].find(cy=>fits(cy)&&cy>=8&&cy<=(b-t)*scale-8);
        y=adjusted??y;
        labels.push({x,y,width});
      }
      c.fillStyle=bg;c.beginPath();c.roundRect(x-width/2,y-9,width,18,6);c.fill();
      c.fillStyle=color;c.fillText(str,x,y+.5);
    };
    for(const room of this.scene.rooms){
      c.beginPath();room.poly.forEach(([u,v])=>c.lineTo((origin[0]+u/m)*scale,(origin[1]+v/m)*scale));
      c.closePath();c.fillStyle="#328ddc17";c.fill();
      c.strokeStyle="#135fc7";c.lineWidth=1.5;c.stroke();
      for(const f of room.furniture){
        c.save();
        c.translate(...f.at.map((a,i)=>(origin[i]+(a+room.origin[i])/m)*scale));
        c.rotate(f.rotation*Math.PI/180);
        c.setLineDash([4,3]);c.strokeStyle="#087561";c.fillStyle="#0a99731c";
        const w=f.w*scale/m,h=f.h*scale/m;
        c.fillRect(-w/2,-h/2,w,h);c.strokeRect(-w/2,-h/2,w,h);c.restore();
      }
    }
    for(const {x1,x2,y1,y2} of this.walls.walls){
      c.beginPath();c.moveTo(x1*scale,y1*scale);c.lineTo(x2*scale,y2*scale);
      c.strokeStyle="#143762ba";c.lineWidth=2.7;c.stroke();
    }
    this.scene.rooms.forEach((room,i)=>{
      const xy=centerPoint(room).map((v,k)=>(origin[k]+(v+room.origin[k])/m)*scale);
      const label=room.name.startsWith("房间 ")?String(i+1):room.name;
      tag(...xy,label.length>7?label.slice(0,6)+"…":label,"#123551","#fffffff5",true);
    });
    accepted.forEach(({k,l,u,v},i)=>{
      if(this.choices[i]==="ignore")return;
      const color=this.choices[i]==="window"?"#ad4f05":"#105ac7";
      const at=p=>k?[v*scale,p*scale]:[p*scale,v*scale];
      c.beginPath();c.moveTo(...at(l));c.lineTo(...at(u));c.strokeStyle=color;c.lineWidth=4;c.stroke();
      tag(...at((l+u)/2),String(i+1),"#fff",color);
    });
  }
}
