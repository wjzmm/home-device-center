// SPDX-License-Identifier: Apache-2.0
// Only the supplied visible points participate in labels, illumination and events.
// Selecting a room or device delegates to the host. This view has no HA connection.
import { containsPoint } from "./geometry.js?rev=030";
import { markerIcon } from "./markers.js?rev=070";
import { Navigation } from "./navigation.js?rev=070";
import { paintSpace, layoutMarkers } from "./renderer.js?rev=070";

const tool=(id,name,path)=>'<button type="button" data-act="'+id+'" title="'+name+'" aria-label="'+name+'">'+
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg></button>';
const template=`
<style>
:host{display:grid;grid-template-rows:minmax(0,1fr) auto;width:100%;height:100%;min-width:0;min-height:0;
  --ink:#252931;--base:#efede7;--paper:#fff;color:var(--ink);background:radial-gradient(ellipse at 49% 38%,#fdfbf8,var(--base));
  container:resmap / inline-size;isolation:isolate;overflow:hidden}
:host([hidden]){display:none}
:host([night]){--ink:#edf3fc;--base:#182434;--paper:#39485b;background:radial-gradient(ellipse at 49% 42%,#334153,var(--base))}
*{box-sizing:border-box}
.stage{position:relative;min-height:0;overflow:hidden}
canvas,.leads,.markers{position:absolute;inset:0;width:100%;height:100%}
canvas{touch-action:none;cursor:grab}
canvas.orbiting{cursor:grabbing}
.leads,.markers{pointer-events:none}
.leads{stroke:var(--ink);stroke-opacity:.65;stroke-width:1.2}
button{min-height:44px;min-width:44px;padding:0;color:inherit;background:none;border:0;font:inherit;
  display:inline-flex;align-items:center;justify-content:center;touch-action:manipulation;cursor:pointer}
button:disabled{opacity:.35;cursor:default}
:focus-visible{outline:3px solid #2777ea;outline-offset:-3px}
button svg{width:19px;height:19px;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;fill:none}
.toolbar,.modes{display:flex;align-items:center}
.toolbar{justify-content:space-between;padding:0 12px 6px;gap:4px}
.modes{position:relative;border-radius:10px;background:#75829922;align-self:center}
.modes button{position:relative;padding:0 14px;font-size:.875rem;border-radius:10px;isolation:isolate}
.modes [aria-pressed=true]::before{content:"";position:absolute;inset:3px;z-index:-1;background:var(--paper);box-shadow:0 1px 3px #0d15221f;border-radius:8px}
.nav{display:flex}
.nav button{border-radius:12px}
@media(hover:hover){.nav button:enabled:hover{background:#818b9922}.markers button:hover>span{box-shadow:0 0 0 2px #287ce2}}
@container resmap (max-width:330px){.modes button{padding:0 7px}.nav [data-act=turn]{display:none}.toolbar{padding-inline:3px}}
@container resmap (max-width:235px){.nav [data-act=less],.nav [data-act=more]{display:none}}
.markers button{position:absolute;pointer-events:auto;transform:translate(-50%,-50%);border-radius:20px;max-width:var(--gap);font-size:.8125rem;font-weight:550}
.markers button>span{display:flex;align-items:center;justify-content:center;color:var(--ink);background:var(--paper);
  border-radius:20px;box-shadow:0 1px 5px #16233b30,0 0 0 1px #16233b0a}
.markers button:focus-visible{outline:none;z-index:2}
.markers button:focus-visible>span,.markers button[aria-pressed=true]>span{box-shadow:0 0 0 2px var(--paper),0 0 0 4px #287ce2}
.room>span{max-width:100%;min-height:30px;padding:4px 7px;gap:4px}
.room .label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.room.on>span::before{content:"";width:6px;height:6px;flex:none;background:#ffb336;border-radius:50%;box-shadow:0 0 0 1px #a45d103b}
.pin>span{width:34px;height:34px}
.pin.on>span{background:#ffe1a0;color:#7d4300}
.pin.down>span{background:#dadde1;color:#515d69}
.pin.down>span::after{content:"!";position:absolute;right:2px;top:0;font-size:11px;line-height:16px;min-width:16px;border-radius:9px;background:#a14915;color:white}
</style>
<div class="stage">
  <canvas tabindex="0" aria-label="家庭户型图" aria-description="拖动旋转，双指缩放。方向键调整视角，按 0 返回全屋。"></canvas>
  <svg class="leads" aria-hidden="true"></svg>
  <div class="markers"></div>
</div>
<div class="toolbar">
  <div class="nav">
    ${tool("allRooms","返回全屋","M3 11l9-8 9 8M5 9v11h5v-6h4v6h5V9")}
    ${tool("turn","旋转 45°","M3 11a9 7 0 1 1 3 6M3 6v5h5")}
    ${tool("less","缩小","M5 12h14")}
    ${tool("more","放大","M5 12h14M12 5v14")}
  </div>
  <div class="modes" role="group" aria-label="视图">
    <button type="button" data-act="model" aria-pressed="true">立体</button>
    <button type="button" data-act="plan" aria-pressed="false">平面</button>
  </div>
</div>`;

function visiblePoints(rooms,points){
  const seen=new Set();
  return points.filter(p=>{
    if(!p||!Number.isInteger(p.room)||!rooms[p.room]||typeof p.id!=="string"||!p.id||seen.has(p.id))return false;
    if(p.at!=null&&(!Array.isArray(p.at)||p.at.length!==2||!p.at.every(Number.isFinite)))return false;
    seen.add(p.id);
    return true;
  });
}

export class ResidentMap{
  constructor(container,onRoom,onDevice){
    this.onRoom=onRoom;this.onDevice=onDevice;
    this.el=document.createElement("div");
    this.el.className="resident-map";
    this.el.hidden=true;
    this.root=this.el.attachShadow({mode:"open"});
    this.root.innerHTML=template;
    this.canvas=this.q("canvas");
    this.markers=this.q(".markers");
    this.leads=this.q(".leads");
    this.pins=new Map();
    this.mode="model";
    this.room=-1;
    // Navigation's shared camera contract. Resident maps never enter editing mode.
    this.host={compact:true};this.studio={open:false};
    this.navigation=new Navigation(this);
    this.root.addEventListener("click",e=>{
      const button=e.target.closest("button");
      if(button)this.click(button);
    });
    this.root.addEventListener("keydown",e=>{
      if(e.key==="Escape"&&this.visible&&this.room>=0){
        e.preventDefault();this.reset();
      }
    });
    container.append(this.el);
    this.resizer=new ResizeObserver(()=>this.paint());
    this.resizer.observe(this.canvas);
  }
  q(selector){return this.root.querySelector(selector)}
  update(scene,points,roomId,night){
    if(this.destroyed)return;
    if(!scene?.rooms?.length){
      this.clear();return;
    }
    const room=scene.rooms.findIndex(r=>r.id===roomId);
    const changed=this.scene?.id!==scene.id;
    if(changed||this.room!==room||(room>=0&&this.scene.rooms[this.room].id!==roomId)){
      this.navigation.reset(room,!changed);
      this.selected=null;
    }
    this.scene=scene;
    this.points=visiblePoints(scene.rooms,Array.isArray(points)?points:[]);
    this.room=room;
    if(!this.points.some(p=>p.id===this.selected&&p.room===room))this.selected=null;
    this.night=!!night;
    this.el.toggleAttribute("night",this.night);
    this.visible=true;
    this.el.hidden=false;
    this.paint();
  }
  reset(){
    this.navigation.reset();
    this.selected=null;
    if(this.room>=0)this.onRoom(null);
    else this.paint();
  }
  click(button){
    if(!this.visible||button.disabled)return;
    switch(button.dataset.act){
      case "allRooms":this.reset();break;
      case "turn":this.navigation.turn(45);break;
      case "more":this.navigation.zoom(1.25);break;
      case "less":this.navigation.zoom(.8);break;
      case "plan":case "model":
        if(this.mode===button.dataset.act)return;
        this.mode=button.dataset.act;
        this.navigation.reset(this.room);
        this.paint();
        break;
      default:{
        const marker=this.pins.get(button);
        if(!marker)return;
        if(this.room<0){this.onRoom(marker.id);return}
        this.selected=marker.id;
        for(const [node,item] of this.pins)node.setAttribute("aria-pressed",String(item.id===this.selected));
        this.onDevice(marker.id);
      }
    }
  }
  pointAt(event){
    if(!this.visible||!this.camera)return;
    const box=this.canvas.getBoundingClientRect();
    const [x,y]=this.camera.unproject(event.clientX-box.left,event.clientY-box.top);
    const index=this.scene.rooms.findIndex(r=>containsPoint(r,[x-r.origin[0],y-r.origin[1]]));
    if(index===this.room||index<0){
      if(this.room>=0)this.reset();
    }else if(this.points.some(p=>p.room===index))this.onRoom(this.scene.rooms[index].id);
  }
  items(){
    if(this.room>=0)return this.points.filter(p=>p.room===this.room);
    const lights=new Map();
    for(const p of this.points)lights.set(p.room,(lights.get(p.room)||0)+(p.lit===true?1:0));
    return this.scene.rooms.flatMap((r,room)=>lights.has(room)?
      [{room,id:r.id,name:r.name,lit:lights.get(room)>0,count:lights.get(room)}]:[]);
  }
  paint(){
    if(!this.visible)return;
    const {clientWidth:w,clientHeight:h}=this.canvas;
    if(!w||!h){
      this.markers.replaceChildren();this.leads.replaceChildren();this.pins.clear();
      this.camera=null;return;
    }
    this.host.compact=w<600;
    const {mode,room,points,night}=this;
    const pose=this.navigation.pose;
    const key=JSON.stringify([w,h,mode,room,night,pose,globalThis.devicePixelRatio,
      points.filter(p=>p.lit).map(p=>[p.id,p.room,p.at,p.type,p.lightIndex,p.brightness,p.tint,p.kelvin])]);
    if(!this.camera||this.paintScene!==this.scene||this.key!==key){
      this.camera=paintSpace(this.canvas,this.scene,{points,room,mode,night,pose});
      this.key=key;this.paintScene=this.scene;
    }
    for(const el of this.root.querySelectorAll(".modes button"))el.setAttribute("aria-pressed",String(el.dataset.act===mode));
    this.q('[data-act="turn"]').disabled=mode==="plan";
    this.q('[data-act="more"]').disabled=pose.zoom>=(room<0?3.8:1.5);
    this.q('[data-act="less"]').disabled=pose.zoom<=.75;
    this.renderMarkers(w,h);
  }
  renderMarkers(w,h){
    const overview=this.room<0;
    const gap=overview?(w<480?66:80):46;
    this.markers.style.setProperty("--gap",gap+"px");
    const items=layoutMarkers(this.camera,this.items(),w,h,gap);
    // Reuse nodes across refreshes, so a state change cannot drop keyboard focus.
    const byId=new Map();
    if(overview===this.overview)for(const [button,item] of this.pins)byId.set(item.id,button);
    this.overview=overview;
    const next=new Map(),lines=[];
    for(const {p,x,y,u,v,lead} of items){
      let node=byId.get(p.id);
      if(!node){
        node=document.createElement("button");
        node.type="button";
        node.append(document.createElement("span"));
        this.markers.append(node);
      }
      next.set(node,p);
      node.style.left=x+"px";node.style.top=y+"px";
      const label=p.name||"设备";
      if(overview){
        node.className="room"+(p.lit?" on":"");
        const span=node.firstChild;
        if(!span.firstChild){
          span.append(document.createElement("span"));
          span.firstChild.className="label";
        }
        span.firstChild.textContent=label;
        node.title=p.lit?label+"，"+p.count+" 盏灯亮着":label;
      }else{
        const down=p.active===false||["不可用","待核对","待上报","暂无状态"].includes(p.status);
        const icon=markerIcon(p);
        if(node.icon!==icon){node.firstChild.innerHTML=icon;node.icon=icon}
        node.className="pin"+(down?" down":p.lit?" on":"");
        node.title=label+"，"+(p.status||"暂无状态");
        node.setAttribute("aria-pressed",String(this.selected===p.id));
      }
      node.setAttribute("aria-label",node.title);
      if(lead)lines.push('<line x1="'+u+'" y1="'+v+'" x2="'+x+'" y2="'+y+'"/>');
    }
    const restoreFocus=this.pins.has(this.root.activeElement)&&!next.has(this.root.activeElement);
    for(const node of this.pins.keys())if(!next.has(node))node.remove();
    this.pins=next;
    this.leads.innerHTML=lines.join("");
    if(restoreFocus)this.canvas.focus({preventScroll:true});
  }
  clear(){
    this.visible=false;this.el.hidden=true;
    this.navigation.stop();
    if(this.paintScene)paintSpace(this.canvas,null);
    this.canvas.width=0;
    this.camera=this.key=this.paintScene=this.scene=this.selected=null;
    this.points=[];this.room=-1;
    this.markers.replaceChildren();this.leads.replaceChildren();this.pins.clear();
  }
  destroy(){
    if(this.destroyed)return;
    this.destroyed=true;
    this.resizer.disconnect();this.clear();
    this.onRoom=this.onDevice=null;
    this.el.remove();
  }
}
