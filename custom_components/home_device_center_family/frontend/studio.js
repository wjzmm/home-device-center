// SPDX-License-Identifier: Apache-2.0
import { escapeText as esc } from "./inventory.js?rev=020";
import { centerPoint } from "./geometry.js?rev=030";
import { spatialModel } from "./spatial.js?rev=070";
import { paintSpace, drawSpaceMarkers } from "./renderer.js?rev=070";
import { DesignSession,newId } from "./design-session.js?rev=040";
import { drawDraft,draftCamera,hitDraft } from "./drafting.js?rev=070";

import { BindingTray } from "./bindings.js?rev=080";

const pieces={
  bed:["床",1.6,2],sofa:["沙发",2.2,.88],chair:["椅子",.5,.5],armchair:["单人椅",.85,.85],
  table:["餐桌",1.45,.8],coffee_table:["茶几",1,.55],side_table:["边几",.45,.45],nightstand:["床头柜",.5,.4],
  wardrobe:["衣柜",1.7,.6],shelf:["置物架",1,.4],rug:["地毯",2,1.5],bench:["长凳",1.1,.4],tv:["电视",1.2,.18],
  kitchen:["橱柜",1.8,.6],sink:["水槽",.8,.6],fridge:["冰箱",.85,.7],washer:["洗衣机",.6,.6],
  shower:["淋浴间",.9,.9],toilet:["坐便器",.45,.7],plant:["绿植",.45,.45]
};
const paths={
  devices:"M9 17H15M10 21H14M9 14C9 11 6 11 6 7A6 6 0 1 1 18 7C18 11 15 11 15 14Z",
  cursor:"M5 3L20 13L13 14L10 21Z",
  room:"M3 21V3H21V21H15M3 12H10V3M10 18V21H3",
  hand:"M4 13L3 11Q3 8 6 10L8 13V5Q9 2 11 5V11V3Q12 1 14 3V11V5Q15 3 17 5V11V8Q19 5 20 9V14Q20 21 13 21Q9 21 4 13Z",
  undo:"M4 10H15A5 5 0 0 1 15 20H9M9 4L3 10L9 16",
  redo:"M20 10H9A5 5 0 0 0 9 20H15M15 4L21 10L15 16",
  preview:"M3 7L12 2L21 7V17L12 22L3 17ZM3 7L12 12L21 7M12 12V22",
  back:"M15 5L8 12L15 19",plus:"M5 12H19M12 5V19",minus:"M5 12H19",
  fit:"M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15",
  sofa:"M5 11V7Q5 5 8 5H16Q19 5 19 7V11M7 14H17V12Q17 9 21 11V18H3V11Q7 9 7 12ZM6 18V20M18 18V20",
  door:"M4 21H20M6 21V3H18V21M14 12H15",
  copy:"M9 8H20V21H9ZM15 5V3H4V16H6",remove:"M4 6H20M6 6L7 21H17L18 6M9 6V3H15V6M10 10V17M14 10V17",
  more:"M5 12h.3m6.5 0h.3m6.5 0h.3"
};
const glyph=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(k==="more"?3.5:1.7)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
const button=(cmd,label,key,cls="")=>'<button type="button" class="'+cls+'" data-tool="'+cmd+'" aria-label="'+label+'" title="'+label+'">'+(key?glyph(key):'')+(cls.includes("icOnly")?'':'<span>'+label+'</span>')+'</button>';
const opts=(pairs,current)=>pairs.map(([v,n])=>'<option value="'+esc(v)+'"'+(v===current?" selected":"")+'>'+esc(n)+'</option>').join("");
const field=(label,key,val,min=-500,max=500)=>'<label>'+label+'<input data-field="'+key+'" type="number" inputmode="decimal" min="'+min+'" max="'+max+'" step="0.01" value="'+Number(val.toFixed(3))+'"></label>';
const selector=(label,key,pairs,val)=>'<label>'+label+'<select data-field="'+key+'">'+opts(pairs,val)+'</select></label>';
const sideNames={north:"上侧",east:"右侧",south:"下侧",west:"左侧"};
const sizeOf=r=>r.extent.map((n,i)=>n-r.origin[i]);
const range=(v,min,max)=>Math.min(max,Math.max(min,v));
const snap=(n,step=.05)=>Math.round(n/step)*Math.round(step*100)/100;
const description=e=>String(e?.message||"无法完成此次修改。").slice(0,120);
const template=()=>`
 <div class="dsTop">
  ${button("exit","返回","back","dsBack")}
  <input id="dsName" maxlength="48" placeholder="户型名称" aria-label="户型名称" autocomplete="off">
  <div class="dsHistory">${button("undo","撤销","undo","icOnly")}${button("redo","重做","redo","icOnly")}</div>
  ${button("more","方案操作","more","icOnly")}
  ${button("save","保存并同步",null,"dsMain")}
  <div class="dsMenu" hidden>${button("copy","另存为新方案","copy")}${button("remove","删除此方案","remove","dsRed")}</div>
 </div>
 <div class="dsGrid">
  <div class="dsBoard">
   <div class="dsToolbar">
    ${button("pick","选择","cursor")}${button("draw","画房间","room")}${button("pan","平移","hand")}
    ${button("preview","立体预览","preview")}
   </div>
   <div class="dsView"><canvas aria-label="户型画布，可拖动和用方向键调整" tabindex="0"></canvas>
    <div id="dsBlank" hidden>拖出第一个房间<br><small>也可以在属性栏添加标准房间</small></div>
    <div class="dsZoom">${button("minus","缩小","minus","icOnly")}<button data-tool="fit" title="适应画布" aria-label="适应画布"></button>${button("plus","放大","plus","icOnly")}</div>
    <div class="dsDims"></div>
   </div>
   <div id="dsHint"></div>
  </div>
  <div class="dsAside">
   <div class="dsTabs">${button("room","房间","room")}${button("piece","家具","sofa")}${button("opening","门窗","door")}${button("devices","设备","devices")}</div>
   <div class="dsProps"></div>
  </div>
 </div>
 <div class="dsFoot"><small id="dsText" role="status"></small>${button("refresh","重新读取",null,"dsLink")}</div>
 <div class="dsGuard" hidden><div role="alertdialog" aria-labelledby="dsAsk"><h2 id="dsAsk"></h2><p></p>
  <div>${button("stay","取消")}${button("accept","确认",null,"dsRed")}</div></div></div>`;

export class Studio{
  constructor(view){
    this.view=view;
    this.host=view.host;
    const el=this.el=document.createElement("dialog");
    this.host.shadowRoot.append(el);el.className="hdStudio";
    el.setAttribute("aria-label","户型编辑器");
    this.q=s=>el.querySelector(s);
    this.tool=k=>this.q('[data-tool="'+k+'"]');
    el.addEventListener("cancel",e=>{e.preventDefault();this.click(this.guard?"stay":"exit")});
    el.addEventListener("click",e=>{
      e.stopPropagation();
      const b=e.target.closest("[data-tool]");
      if(!b||b.dataset.tool!=="more")this.q(".dsMenu").hidden=true;
      if(b&&!b.disabled)this.click(b.dataset.tool);
    });
    el.addEventListener("change",e=>{if(e.target.dataset.field)this.change(e.target)});
    el.addEventListener("keydown",e=>this.key(e));
    this.tray=new BindingTray(this);
    this.observer=new ResizeObserver(()=>this.paint());
  }
  get open(){return this.el.open}
  get title(){return this.q("#dsName").value.trim()}
  start(blank=false,imported=null,reference=null){
    const v=this.view;
    const source=imported||(blank?null:v.scene), origin=blank||imported?null:v.current;
    try{
      this.session=new DesignSession(source,source&&!imported?v.store.value:{},origin?.rev);
    }catch(e){this.host.flash("无法建立户型副本。"+description(e));return}
    this.reference=reference;
    this.el.innerHTML=template();
    this.canvas=this.q("canvas");
    this.q("#dsName").value=imported?"识别户型":this.session.scene.name;
    this.tool("more").hidden=!origin;
    this.busy=this.conflict=this.guard=this.drag=null;
    this.tab="room";this.mode=source?"pick":"draw";
    this.zoom=1;this.pan=[0,0];
    this.epoch=(this.epoch||0)+1;
    this.canvas.addEventListener("pointerdown",e=>this.down(e));
    this.canvas.addEventListener("pointermove",e=>this.move(e));
    this.canvas.addEventListener("pointerup",e=>this.up(e));
    for(const kind of ["pointercancel","lostpointercapture"])this.canvas.addEventListener(kind,()=>{if(this.drag){this.drag=null;this.paint()}});
    this.el.showModal();
    this.observer.observe(this.canvas);
    this.render();
    this.canvas.focus({preventScroll:true});
  }
  autoPreview(added=null){
    if(!this.open||this.busy||this.guard||this.drag||!this.session?.scene.rooms.length||this.tray.active||this.tray.planning)return;
    this.tab="devices";this.mode="pick";
    this.tray.reset();
    this.render();
    if(!this.host.model?.complete||this.host.data?.connected===false){
      this.note("等待设备清单同步，可稍后再试。");return;
    }
    if(!this.tray.rows.some(p=>p.room<0)){
      this.note(this.tray.rows.length?"所有可布置的设备都已放好。":"暂时没有可布置的设备。");
      return;
    }
    this.tray.startPlan(added);
  }
  close(){
    this.epoch=(this.epoch||0)+1;
    this.tray.reset();this.observer.disconnect();
    if(this.open)this.el.close();
    this.el.replaceChildren();
    this.reference=this.canvas=this.session=this.drag=this.guard=null;
  }
  note(msg="",warn=false){
    const node=this.q("#dsText");
    node.textContent=msg||(this.conflict?"其他设备已更新，请重新读取或另存为新方案。":
      this.host.hasAttribute("offline-demo")?"演示方案仅在本页有效，未连接 HA。":
      this.session.rev?"仅同步此账号的方案与点位。设备状态只读。":"保存为独立方案，在同一 HA 账号下同步。原图保持不变。");
    node.classList.toggle("dsRed",warn||!!this.conflict);
    this.tool("refresh").hidden=!this.conflict;
    this.tool("save").disabled=!!this.conflict||!!this.busy||this.tray.planning;
    this.tool("copy").disabled=this.tray.planning;
    if(this.tray.planning&&!msg&&!this.conflict)node.textContent="应用到草稿后可一次撤销，保存前不同步。";
  }
  changed(plans){
    if(!this.open||this.busy||!this.session.rev)return;
    if(plans.find(p=>p.id===this.session.scene.id)?.rev!==this.session.rev){
      this.conflict=true;this.note();
    }
  }
  points(data){
    const h=this.host;
    return spatialModel(data.scene,h.model,h.data,h._hass.states||{},data.positions).placed;
  }
  paint(){
    if(!this.open||!this.canvas?.clientWidth||!this.host.model)return;
    const data=this.drag?.next||this.tray.previewData||this.session.data;
    const {scene,selection}=data;
    const points=this.points(data);
    if(this.mode==="preview"&&scene.rooms.length){
      const camera=paintSpace(this.canvas,scene,{mode:"model",points,room:-1,night:false});
      // Keep unlit devices visible without changing the shared scene renderer.
      const c=this.canvas.getContext("2d");
      if(c&&this.canvas.clientHeight){
        c.save();
        c.setTransform(this.canvas.width/this.canvas.clientWidth,0,0,this.canvas.height/this.canvas.clientHeight,0,0);
        drawSpaceMarkers(c,camera,points,this.canvas.clientWidth,this.canvas.clientHeight);
        c.restore();
      }
      return;
    }
    this.camera=this.drag?.camera||draftCamera(scene,this.canvas.clientWidth,this.canvas.clientHeight,this.zoom,this.pan);
    drawDraft(this.canvas,scene,this.camera,{selection,ghost:this.drag?.ghost,invalid:!!this.drag?.error,dark:this.host.hasAttribute("dark"),markers:points.filter(p=>p.at)});
  }
  render(){
    const s=this.session,sel=s.selection,r=s.scene.rooms[sel?.room];
    const preview=this.mode==="preview";
    this.q(".dsGrid").classList.toggle("dsFull",preview);
    this.q(".dsAside").hidden=preview;
    for(const k of ["pick","draw","pan","preview"])this.tool(k).setAttribute("aria-pressed",String(this.mode===k));
    this.tool("preview").disabled=!s.scene.rooms.length;
    this.tool("undo").disabled=!s.undoStack.length;
    this.tool("redo").disabled=!s.redoStack.length;
    this.tool("remove").hidden=!s.rev||this.conflict;
    this.tool("fit").textContent=Math.round(this.zoom*100)+"%";
    this.q(".dsZoom").hidden=preview;
    this.q("#dsBlank").hidden=s.scene.rooms.length>0;
    this.canvas.style.cursor=preview?"default":this.mode==="draw"?"crosshair":this.mode==="pan"?"grab":"default";
    this.q("#dsHint").textContent=preview?"立体预览 · 点击「选择」继续编辑":this.mode==="draw"?"在空白区域按住拖出房间，边缘自动对齐":this.mode==="pan"?"拖动画布平移，点百分比恢复全图":sel?.piece!=null?"拖动家具调整位置，方向键每次移动 5 厘米":"点选房间或家具，拖动右下角圆点调整房间大小";
    if(this.mode==="pick"&&this.tab==="devices")this.q("#dsHint").textContent=this.tray.active?"在图上点选位置，按 Esc 取消":"拖动设备左侧手柄到房间，或先选设备再点画布";
    for(const k of ["room","piece","opening","devices"]){
      this.tool(k).setAttribute("aria-pressed",String(this.tab===k));
      this.tool(k).disabled=k==="devices"?!s.scene.rooms.length:!r&&k!=="room";
    }
    this.q(".dsDims").textContent="";
    if(!preview)this.props();
    if(this.tray.planning)this.q("#dsHint").textContent=preview?"点「选择」返回，核对设备后应用。":
      this.tray.batch.suggestions.length?"勾选的点位仅供预览":"点「手动放置」自行指定位置";
    this.note();this.paint();
  }
  props(){
    if(this.tab==="devices"){this.tray.render();return}
    this.tray.reset();
    const {selection:sel,scene}=this.session;
    const r=scene.rooms[sel?.room],idx=sel?.room??-1;
    const roomPicker=selector("当前房间","room",[[ -1, "选择房间" ],...scene.rooms.map((o,i)=>[i,o.name])],idx);
    const state=this.q(".dsProps");
    let html=scene.rooms.length?roomPicker:"";
    const group=content=>'<div class="dsPair">'+content+'</div>';
    const dims=(w,h)=>group(field("宽度 · 米","w",w,.05,200)+field("进深 · 米","h",h,.05,200));
    if(this.tab==="room"||!r){
      if(r){
        const [w,h]=sizeOf(r);
        html+='<label>房间名称<input data-field="name" value="'+esc(r.name)+'" maxlength="48"></label>'+
          dims(w,h)+group(field("左侧 X · 米","x",r.origin[0])+field("上方 Y · 米","y",r.origin[1]))+
          selector("地面材质","surface",[["wood","木地板"],["tile","瓷砖"],["stone","石材"]],r.surface);
        if(r.poly.length!==4)html+='<small>长宽按外接框计算，缩放时保留原有轮廓。</small>';
      }else html+='<div class="dsIntro"><b>从一个房间开始</b><small>按住拖动画出矩形，或先添加标准房间再调整尺寸。</small></div>';
      html+=button("add","添加标准房间","plus","dsAdd");
      if(r)html+=button("delete","移除房间","remove","dsRed");
    }else if(this.tab==="piece"){
      const p=r.furniture[sel.piece];
      html+=selector("已放置的家具","piece",[[-1,"选择家具"],...r.furniture.map((a,i)=>[i,(i+1)+" · "+pieces[a.type][0]])],sel.piece??-1);
      if(p){
        html+=dims(p.w,p.h)+group(field("中心 X · 米","px",p.at[0],0)+field("中心 Y · 米","py",p.at[1],0))+
          group(field("旋转 · 度","rotation",p.rotation,-360,360)+button("rotate","旋转 90°",null,"dsLink"))+
          button("delete","移除家具","remove","dsRed");
      }
      html+='<div class="dsLibrary"><b>添加家具</b><div>'+Object.entries(pieces).map(([k,[n]])=>button("place-"+k,n)).join("")+'</div></div>';
    }else{
      const openings=scene.openings.map((o,i)=>[i,o]).filter(([,o])=>o.room===idx);
      if(openings.length){
        html+=selector("已有门窗","opening",[[-1,"选择门窗"],...openings.map(([i,o])=>[i,sideNames[o.side]+(o.window?"窗":"门")+" · "+o.width+" 米"])],sel.opening??-1);
        if(sel.opening!=null)html+=button("delete","移除此门窗","remove","dsRed");
      }
      html+=selector("沿哪面墙","side",Object.entries(sideNames),"north")
        +group(field("起点 · 米","offset",.2,0)+field("宽度 · 米","width",.9,.1,100))
        +'<small>上下墙从左起算，左右墙从上起算。</small>'
        +group(button("door","添加门",null,"dsAdd")+button("window","添加窗",null,"dsAdd"));
    }
    state.innerHTML=html;state.scrollTop=0;
  }
  change(input){
    const key=input.dataset.field,s=this.session,sel=s.selection;
    if(["room","piece","opening"].includes(key)){
      const i=Number(input.value);
      if(key==="room")this.select(i<0?null:{room:i});
      else this.select(i<0?{room:sel.room}:{room:sel.room,[key]:i},key);
      return;
    }
    if(["side","width","offset"].includes(key)||!sel)return;
    const piece=sel.piece!=null&&this.tab==="piece";
    let value=input.type==="number"?input.valueAsNumber:input.value.trim();
    try{
      if(input.type==="number"&&(!Number.isFinite(value)||value<Number(input.min)||value>Number(input.max)))throw new Error("请检查尺寸和数值范围。");
      let edit={[key]:value};
      if(["px","py"].includes(key)){
        const at=[...s.scene.rooms[sel.room].furniture[sel.piece].at];
        at[key==="px"?0:1]=value;edit={at};
      }
      const next=s.preview({type:piece?"piece.edit":"room.edit",...sel,...edit});
      s.commit(next);
      if(key==="name")this.q('[data-field="room"]').selectedOptions[0].textContent=value;
      this.tool("undo").disabled=false;this.tool("redo").disabled=true;
      this.note();this.paint();
    }catch(e){this.props();this.note(description(e),true)}
  }
  select(sel,keep){
    this.session.selection=sel;
    this.tab=keep||(sel?.piece!=null?"piece":sel?.opening!=null?"opening":"room");
    this.mode="pick";this.render();
  }
  doAction(action,selection=this.session.selection,keep){
    try{
      this.session.commit(this.session.preview(action,selection));
      this.select(selection,keep);
    }catch(e){this.note(description(e),true)}
  }
  add(rect){
    const rooms=this.session.scene.rooms;
    const [x,y,w,h]=rect||[rooms.length?Math.max(...rooms.map(r=>r.extent[0])):0,rooms.length?Math.min(...rooms.map(r=>r.origin[1])):0,4,3];
    if(w<.4||h<.4){this.note("请拖出长宽至少 40 厘米的房间。",true);return}
    let n=rooms.length+1;
    while(rooms.some(r=>r.name==="房间 "+n))n++;
    this.doAction({type:"room.add",id:newId("r"),name:"房间 "+n,x,y,w,h,surface:"wood"},{room:rooms.length});
  }
  key(e){
    e.stopPropagation();
    if(this.guard||this.busy||e.target.matches("input,select"))return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){
      e.preventDefault();this.click(e.shiftKey?"redo":"undo");return;
    }
    if(this.tab==="devices"||e.target!==this.canvas||this.mode!=="pick")return;
    const sel=this.session.selection;
    if(!sel||sel.opening!=null)return;
    const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(!delta)return;
    e.preventDefault();this.doAction(this.motion(sel,delta.map(v=>v*(e.shiftKey?.25:.05))));
  }
  motion(sel,delta){
    const r=this.session.scene.rooms[sel.room];
    if(sel.piece!=null)return {type:"piece.edit",room:sel.room,piece:sel.piece,at:r.furniture[sel.piece].at.map((v,i)=>snap(v+delta[i],.01))};
    if(sel.resize){
      const [w,h]=sizeOf(r);
      return {type:"room.edit",room:sel.room,w:snap(w+delta[0],.01),h:snap(h+delta[1],.01)};
    }
    return {type:"room.edit",room:sel.room,x:snap(r.origin[0]+delta[0],.01),y:snap(r.origin[1]+delta[1],.01)};
  }
  xy(e){const b=this.canvas.getBoundingClientRect();return [e.clientX-b.left,e.clientY-b.top]}
  down(e){
    if(this.busy||this.guard||this.drag||this.mode==="preview"||e.button!==0||!this.camera)return;
    if(this.mode==="pick"&&this.tab==="devices"){this.tray.tap(this.xy(e));return}
    const start=this.xy(e),s=this.session;
    const hit=this.mode==="pick"?hitDraft(s.scene,this.camera,start,s.selection):null;
    this.canvas.focus({preventScroll:true});
    if(e.isTrusted)this.canvas.setPointerCapture?.(e.pointerId);
    this.drag={pointer:e.pointerId,hit,camera:this.camera,start,pan:this.pan};
  }
  move(e){
    const drag=this.drag;
    if(!drag||drag.pointer!==e.pointerId)return;
    const here=this.xy(e);
    const pixels=here.map((p,i)=>p-drag.start[i]);
    if(!drag.moved&&Math.hypot(...pixels)<4)return;
    drag.moved=true;
    const s=this.session,cam=drag.camera;
    drag.next=null;drag.error="";
    if(this.mode==="pan"){
      this.pan=drag.pan.map((v,i)=>v+pixels[i]);drag.camera=null;
    }else if(this.mode==="draw"){
      const align=arr=>arr.map((v,i)=>{
        const edges=s.scene.rooms.flatMap(r=>[r.origin[i],r.extent[i]]);
        const t=edges.sort((a,b)=>Math.abs(v-a)-Math.abs(v-b))[0];
        return Math.abs(t-v)*cam.scale<7?t:snap(v,.1);
      });
      const [x,y]=align(cam.unproject(drag.start)),[u,v]=align(cam.unproject(here));
      drag.ghost=[Math.min(x,u),Math.min(y,v),Math.abs(x-u),Math.abs(y-v)];
      this.q(".dsDims").textContent=drag.ghost.slice(2).map(v=>v.toFixed(2)).join(" × ")+" 米";
    }else if(drag.hit&&drag.hit.opening==null){
      const {resize,...sel}=drag.hit;
      const delta=pixels.map(n=>snap(n/cam.scale));
      const action=this.motion(drag.hit,delta);
      try{
        drag.next=s.preview(action,sel);
        if(resize)this.q(".dsDims").textContent=action.w.toFixed(2)+" × "+action.h.toFixed(2)+" 米";
        this.note();
      }catch(e){drag.error=description(e);this.note(drag.error,true)}
    }
    this.paint();
  }
  up(e){
    const d=this.drag;
    if(!d||d.pointer!==e.pointerId)return;
    this.drag=null;this.q(".dsDims").textContent="";
    if(d.error){this.paint();return}
    if(d.ghost){this.add(d.ghost);this.paint();return}
    if(this.mode==="pan"){this.paint();return}
    if(this.mode==="draw"){this.note("按住并拖出矩形，或点「添加标准房间」。");return}
    if(d.next)this.session.commit(d.next);
    const {resize,...sel}=d.hit||{};
    this.select(d.hit?sel:null);
  }
  ask(title,content,label,action){
    this.guard=action;
    this.q("#dsAsk").textContent=title;this.q(".dsGuard p").textContent=content;
    this.tool("accept").textContent=label;this.tool("accept").setAttribute("aria-label",label);
    this.q(".dsGuard").hidden=false;
    for(const n of this.el.children)if(!n.classList.contains("dsGuard"))n.inert=true;
    this.tool("stay").focus();
  }
  click(k){
    if(!this.open||this.busy)return;
    if(this.guard){
      if(!["accept","stay"].includes(k))return;
      const run=this.guard;this.guard=null;
      this.q(".dsGuard").hidden=true;
      for(const n of this.el.children)n.inert=false;
      if(k==="accept")run();
      return;
    }
    const s=this.session,sel=s.selection,r=s.scene.rooms[sel?.room];
    if(k==="exit"){
      const exit=()=>{this.close();this.view.reconcile()};
      if(s.dirty||s.scene.name!==this.title)this.ask("放弃本次修改？","尚未同步的内容将丢失，已保存的方案不受影响。","放弃修改",exit);
      else exit();
      return;
    }
    if(k==="more"){const m=this.q(".dsMenu");m.hidden=!m.hidden;return}
    if(k==="refresh"){
      this.ask("重新读取方案？","放弃本次草稿，使用同一账号下最新的版本。","重新读取",()=>this.persist("refresh"));return;
    }
    if(k==="remove"){
      this.ask("删除此方案？","「"+s.scene.name+"」及其点位会从此账号的所有设备移除。原图和真实设备保留。","确认删除",()=>this.persist(k));return;
    }
    if(k==="save"||k==="copy"){this.persist(k);return}
    if(["undo","redo"].includes(k)){
      s[k]();this.select(s.selection,this.tab==="devices"&&s.scene.rooms.length?"devices":null);return;
    }
    if(["draw","pan","pick","preview"].includes(k)){
      this.mode=this.mode===k?"pick":k;
      // Keep the same filter and checkboxes on return from the read-only 3D view.
      if(this.mode==="preview")this.tray.endDrag();
      this.render();return;
    }
    if(["plus","minus","fit"].includes(k)){
      if(k==="fit"){this.zoom=1;this.pan=[0,0]}
      else this.zoom=range(this.zoom*(k==="plus"?1.25:.8),.4,5);
      this.render();return;
    }
    if(["room","piece","opening","devices"].includes(k)){
      const keep=this.tab===k&&sel;
      this.select(keep||(r?{room:sel.room}:null),k);return;
    }
    if(k==="add"){this.add();return}
    if(!r)return;
    const room=sel.room;
    if(k.startsWith("place-")){
      const kind=k.slice(6),[,w,h]=pieces[kind];
      this.doAction({type:"piece.add",room,kind,at:centerPoint(r),w,h,rotation:0},{room,piece:r.furniture.length});return;
    }
    if(k==="rotate"){
      this.doAction({type:"piece.edit",...sel,rotation:(r.furniture[sel.piece].rotation+90)%360});return;
    }
    if(k==="delete"){
      if(this.tab==="room"){
        this.ask("移除「"+r.name+"」？","房间内的家具和关联点位会一起从草稿移除。同步前可以撤销。","移除房间",()=>{
          this.doAction({type:"room.remove",room},s.scene.rooms.length>1?{room:0}:null);
        });
      }else this.doAction({type:this.tab+".remove",...sel},{room},this.tab);
      return;
    }
    if(k==="window"||k==="door"){
      const val=n=>this.q('[data-field="'+n+'"]').value;
      const side=val("side"),offset=parseFloat(val("offset")),width=parseFloat(val("width"));
      if(s.scene.openings.some(a=>a.room===room&&a.side===side&&a.offset+1e-6<offset+width&&offset+1e-6<a.offset+a.width)){
        this.note("此处已有门窗，请调整起点。",true);return;
      }
      this.doAction({type:"opening.add",room,side,offset,width,window:k==="window"},{room,opening:s.scene.openings.length});
    }
  }
  async persist(kind){
    if(this.tray.planning){this.note("请先应用或取消自动布置。",true);return}
    const s=this.session,turn=this.epoch,v=this.view;
    if(!v.cloud||!v.ready){this.note("同步暂不可用，请检查 HA 连接并重试。",true);return}
    this.busy=true;
    this.el.querySelectorAll(".dsGrid,.dsTop").forEach(el=>el.inert=true);
    this.note("正在核对同一账号下的版本…");
    try{
      let saved=null;
      if(kind==="remove")await v.cloud.remove(s.scene.id,s.rev);
      else if(kind==="refresh")await v.cloud.refresh();
      else{
        const fork=kind==="copy";
        const title=fork&&this.title===s.scene.name?this.title.slice(0,42)+" · 副本":this.title;
        saved=await v.cloud.save(s.payload(title,fork),fork?null:s.rev);
      }
      if(this.epoch!==turn)return;
      this.close();
      if(saved)v.showPlan(saved);
      else v.reconcile();
      this.host.flash(kind==="remove"?"已移除方案。":kind==="refresh"?"已重新读取。":this.host.hasAttribute("offline-demo")?"方案已保存至演示会话。":"已同步到此 HA 账号。");
    }catch(e){
      if(this.epoch!==turn)return;
      this.busy=false;this.el.querySelectorAll(".dsGrid,.dsTop").forEach(el=>el.inert=false);
      if(e.code==="conflict")this.conflict=true;
      this.note(description(e),true);
    }
  }
}
