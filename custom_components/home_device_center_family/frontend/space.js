// SPDX-License-Identifier: Apache-2.0
import { escapeText as esc } from "./inventory.js?rev=020";
import { icon } from "./icons.js?rev=020";
import { Positions } from "./positions.js?rev=030";
import { normalizeHouse, containsPoint } from "./geometry.js?rev=030";
import { spatialModel, readHouses, readHouse, locateDraft } from "./spatial.js?rev=070";
import { markerIcon } from "./markers.js?rev=070";
import { startView } from "./home-start.js?rev=112";
import { HomeHub, deviceStatus } from "./home-hub.js?rev=112";
import { Navigation } from "./navigation.js?rev=070";
import { paintSpace, layoutMarkers } from "./renderer.js?rev=070";

import { ControlSheet } from "./control-sheet.js?rev=112";
import { Studio } from "./studio.js?rev=080";
import { ImportView } from "./import-view.js?rev=070";
import { PlanSync } from "./plan-sync.js?rev=040";

const localError=e=>({invalid:"本机点位记录无法读取。可确认清除后重试。",conflict:"另一页面已更新，请重新选择点位。",storage:"浏览器未能保存，请检查可用空间和权限。"})[e.message]||"无法保存，本次调整未提交。";
const op=(action,text,extra="")=>'<button data-act="'+action+'" '+extra+'>'+esc(text)+'</button>';
const category={all:"全部类型",lights:"照明",climate:"温控",cover:"窗帘",fan:"风扇",other:"其他"};
const glyph=(path)=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
const tool=(id,title,path)=>'<button type="button" data-act="'+id+'" title="'+title+'" aria-label="'+title+'">'+glyph(path)+'</button>';
const warning=p=>["不可用","待核对","待上报","暂无状态"].includes(p.status);
const fmt=at=>at.map(n=>n.toFixed(2)).join(" × ")+" 米";
const filterText=v=>v.normalize("NFKC").replace(/[\s_·-]/gu,"").toLowerCase();
const selectRooms=(s,i)=>s.rooms.map((r,j)=>'<option value="'+j+'"'+(j===i?" selected":"")+'>'+esc(r.name)+'</option>').join("");
const skeleton=()=>`
<div class="spStatus" role="status"></div>
<dialog id="meterNames" aria-labelledby="mnTitle"></dialog>
<div class="surface" hidden>
  <div class="inspector"><button class="hhExit" data-hub="exit">${glyph("m15 6-6 6 6 6")} 返回家庭概览</button>
    <button class="spQuick spConnect" data-act="connect" hidden>接入设备</button>
    <div class="category switcher">${op("placed","已定位")}${op("todo","待定位")}</div>
    <div class="bar"><div class="search">${icon("search")}<input id="spSearch" type="search" autocomplete="off" aria-label="搜索空间设备" placeholder="搜索设备或房间"></div></div>
    <div class="spSegment"><small id="spCount"></small><select id="spCategory" aria-label="按设备类型筛选">${Object.entries(category).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join("")}</select></div>
    <button class="spQuick" data-act="arrange" hidden>预览自动布置</button>
    <div class="list" id="spList"></div>
    <div class="resetZone" id="spSaved"></div>
  </div>
  <div class="canvasWrap">
    <div class="topTools">
      <div class="spTitle"><select id="spHouse" aria-label="切换户型"></select>
        <div class="summaryText" id="spSummary"></div></div>
      <div class="switcher">${op("model","立体")}${op("plan","平面")}</div>
      <details class="spMenu"><summary>户型 ${glyph("M6 9l6 6 6-6")}</summary>
        <div class="planActions"><small id="spSync"></small>${op("sync","同步")}${op("studio","编辑户型")}${op("arrange","预览自动布置")}${op("photo","导入户型图")}${op("new","新建空白户型")}</div>
      </details>
    </div>
    <div class="mapFrame">
      <canvas aria-label="空间设备图，点按房间放大。方向键旋转，加减键缩放，按 0 复位。调整点位时方向键移动。" tabindex="0"></canvas>
      <svg class="leads" aria-hidden="true"></svg><div class="pins"></div>
    </div>
    <div class="mapInfo">
      <div class="spNav">
        ${tool("allRooms","返回全屋并复位","M8 4H4v4m12-4h4v4M8 20H4v-4m12 4h4v-4M8 12l4-4 4 4v4H8z")}
        ${tool("turn","旋转 45°","M3 11a9 7 0 1 1 3 6M3 6v5h5")}
        ${tool("less","缩小","M5 12h14")}
        ${tool("more","放大","M5 12h14M12 5v14")}
      </div>
      <div class="spViews">
        <label>${glyph("M3 8l9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5")}<select id="spLayer" aria-label="图上显示"><option value="0">设备</option><option value="1">房间</option><option value="2">纯净</option></select></label>
        <label><span id="spLight"></span><select id="spDay" aria-label="画面明暗"><option value="auto">自动</option><option value="day">日间</option><option value="night">夜间</option></select></label>
        ${tool("expand","展开空间","M4 9V4h5M15 4h5v5M4 15v5h5M15 20h5v-5")}
      </div>
    </div>
    <div class="selection" id="spFocus"></div>
  </div>
  <aside id="homeHub" aria-label="家庭信息" hidden></aside>
</div>`;

export class SpaceView{
  constructor(el,host){
    this.host=host;
    this.el=el;
    this.q=s=>this.el.querySelector(s);
    this.el.innerHTML=skeleton();
    this.canvas=this.q("canvas");
    this.epoch=0;
    this.hub=new HomeHub(this);
    this.navigation=new Navigation(this);
    this.controls=new ControlSheet(this);
    this.studio=new Studio(this);
    this.importer=new ImportView(this);
    this.reset();
    this.el.addEventListener("click",e=>{
      e.stopPropagation();
      const b=e.target.closest("button");
      if(b&&!b.disabled)this.click(b);
    });
    this.el.addEventListener("pointerdown",e=>{
      if(!e.target.closest(".spMenu"))this.q(".spMenu").open=false;
    });
    this.el.addEventListener("focusin",e=>{
      if(!e.target.closest(".spMenu"))this.q(".spMenu").open=false;
    });
    this.el.addEventListener("input",e=>{
      if(e.target.id==="spSearch"){this.layer=0;this.pick=null;this.draw()}
    });
    this.el.addEventListener("change",e=>{
      if(e.target.id==="spDay"){this.day=e.target.value;this.draw()}
      if(e.target.id==="spLayer"){
        const layer=Number(e.target.value);
        this.layer=layer;this.overview=false;this.draw();
      }
      if(e.target.id==="spCategory"){this.layer=0;this.pick=null;this.draw()}
      if(e.target.id==="spHouse"){
        const v=e.target.value,i=Number(v.slice(1));
        if(v.startsWith("p"))this.showPlan(this.plans[i]);
        else this.load(this.houses[i]?.id);
      }
      if(e.target.id==="spTarget")this.chooseRoom(Number(e.target.value));
    });
    this.el.addEventListener("keydown",e=>{
      e.stopPropagation();
      if(e.key==="Escape"&&this.q(".spMenu").open){this.q(".spMenu").open=false;this.q("summary").focus();return}
      if(!this.draft){
        if(e.key==="Escape"&&this.hub.home&&!this.expanded&&this.hub.page!=="home"&&!this.el.querySelector("dialog[open]")){this.hub.mode(false);return}
        if(e.key==="Escape"&&this.expanded)this.click(this.q('[data-act="expand"]'));
        return;
      }
      if(e.key==="Escape"){this.cancel();return}
      if(e.target!==this.canvas)return;
      const v={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if(v&&this.draft.at){
        e.preventDefault();
        this.shift(this.draft.at.map((n,i)=>n+v[i]*(e.shiftKey?.25:.05)));
      }
    });
    this.canvas.addEventListener("pointerdown",e=>{
      if(!this.visible||!this.camera||e.button!==0)return;
      if(!this.draft)return;
      this.drag=e.pointerId;this.canvas.setPointerCapture?.(e.pointerId);
      this.pointAt(e);
    });
    this.canvas.addEventListener("pointermove",e=>{
      if(this.drag===e.pointerId&&this.draft)this.pointAt(e);
    });
    for(const t of ["pointerup","pointercancel","lostpointercapture"])
      this.canvas.addEventListener(t,()=>{this.drag=null});
    this.resizer=new ResizeObserver(()=>{if(this.visible&&this.scene&&this.model)this.paint()});
    this.sync=e=>{
      if(!this.current&&this.store&&(!e.key||e.key===this.store.key)){
        try{
          if(this.store.reload()){
            this.draft=null;this.update();this.host.flash("已同步本机的点位调整。");
          }
        }catch{this.host.flash("无法读取最新点位。")}
      }
    };
  }
  reset(){
    this.hub.reset();this.controls.close();this.importer.close();this.studio.close();this.cloud?.stop();
    this.cloud=this.current=null;this.plans=[];
    this.startError="";this.syncing=this.syncError=false;this.q(".spStatus").classList.remove("start");
    this.loading=this.ready=this.writing=false;this.q(".surface").inert=false;
    this.q("#spSync").textContent="";
    this.epoch++;clearTimeout(this.timer);
    this.scene=this.store=this.draft=this.pick=this.model=this.pending=this.camera=this.drag=null;
    this.memo=new WeakMap();this.paintKey=null;this.conn=null;this.visible=false;this.mode="model";this.day="auto";
    this.navigation.reset();this.layer=0;this.expanded=false;this.q(".spMenu").open=false;
    this.section="placed";this.room=-1;this.houses=[];this.rows=[];this.active=null;
    this.resizer?.disconnect();
    if(this.sync)window.removeEventListener("storage",this.sync);
    this.el.hidden=true;
    this.q(".surface").hidden=true;
    this.q("#spSearch").value="";
    this.q("#spCategory").value="all";
    for(const s of ["#spSummary","#spCount","#spList","#spSaved","#spHouse","#spFocus",".pins",".leads",".spStatus"])this.q(s).replaceChildren();
    paintSpace(this.canvas,null);
  }
  leave(){
    this.hub.stop();this.hub.editor=null;if(this.hub.page==="custom")this.hub.open("home");
    this.navigation.stop();this.q(".spMenu").open=false;
    this.controls.close();
    this.el.hidden=true;this.visible=false;this.draft=null;this.drag=null;
    this.resizer.disconnect();
  }
  enter(){
    const h=this.host._hass;
    if(!h?.user?.is_admin||!this.host.data?.connected)return;
    if(this.conn&&this.conn!==h.connection)this.reset();
    if(!this.visible){
      this.visible=true;this.el.hidden=false;
      this.resizer.observe(this.canvas);
      window.addEventListener("storage",this.sync);
    }
    if(!this.conn){this.conn=h.connection;this.load();this.startCloud()}
    else if(this.scene)this.update();
    else this.welcome();
  }
  async startCloud(){
    const connection=this.conn,user=this.host.user;
    this.cloud?.stop();this.ready=false;this.syncing=true;this.syncError=false;
    const cloud=this.cloud=new PlanSync(connection,()=>this.conn===connection&&this.host._hass?.connection===connection&&
      this.host.user===user&&this.host._hass.user?.is_admin&&this.host.data?.connected&&this.host.isConnected,
      plans=>{
        this.plans=plans;this.houseMenu();
        if(this.studio.open)this.studio.changed(plans);
        else if(!this.writing&&this.current)this.reconcile();
        else if(!this.scene&&this.ready&&!this.loading&&plans.length)this.showPlan(plans[0]);
      },err=>{this.ready=false;this.syncError=true;this.houseMenu();this.welcome();this.host.flash(err.message)});
    try{
      await cloud.start();
      if(this.cloud!==cloud)return;
      this.ready=true;this.houseMenu();
      if(!this.loading&&!this.scene&&this.plans.length&&!this.studio.open)this.showPlan(this.plans[0]);
    }catch(e){
      if(this.cloud!==cloud)return;
      this.ready=false;this.syncError=true;this.houseMenu();this.host.flash(e.message);
    }finally{
      if(this.cloud===cloud){this.syncing=false;this.welcome()}
    }
  }
  houseMenu(){
    const choices=(items,key)=>items.map((h,i)=>'<option value="'+key+i+'">'+esc(h.name)+'</option>').join("");
    const list=this.q("#spHouse");
    list.innerHTML=(this.houses.length?'<optgroup label="Homeslice 原图">'+choices(this.houses,"h")+'</optgroup>':"")+
      (this.plans.length?'<optgroup label="我的方案 · 同账号同步">'+choices(this.plans,"p")+'</optgroup>':"");
    list.value=this.current?"p"+this.plans.findIndex(p=>p.id===this.current.id):"h"+this.houses.findIndex(h=>h.id===this.scene?.id);
    const note=this.q("#spSync");
    note.textContent=this.host.hasAttribute("offline-demo")?"模拟同步 · 本次会话":!this.ready?"同步未就绪":
      this.current?(this.cloud.live?"已同步 · 同一账号":"手动同步 · 同一账号"):
      this.plans.length?"原图 · "+this.plans.length+" 个同步方案":"原图 · 可另存副本";
    this.q('[data-act="sync"]').hidden=this.ready&&this.cloud.live;
  }
  reconcile(){
    if(this.studio.open||this.writing)return;
    if(!this.current){
      if(!this.scene&&this.plans.length&&!this.loading)this.showPlan(this.plans[0]);
      return;
    }
    const fresh=this.plans.find(p=>p.id===this.current.id);
    if(fresh?.rev===this.current.rev)return;
    if(this.draft){this.host.flash("此方案已在其他设备更新，请取消后核对最新位置。");return}
    if(fresh)this.showPlan(fresh,true);
    else if(this.plans.length)this.showPlan(this.plans[0]);
    else this.load();
  }
  showPlan(plan,keep=false,undo=null){
    if(!plan||!this.conn)return;
    clearTimeout(this.timer);this.epoch++;this.loading=false;
    this.current=plan;this.scene=plan.scene;this.camera=this.paintKey=null;
    this.store={persistent:true,value:plan.positions,revision:plan.rev,canUndo:!!undo,undo};
    this.draft=this.drag=null;
    if(!keep){this.pick=null;this.clearFilter();this.firstLook=true;this.section="placed";this.reveal=true}
    else if(!this.scene.rooms[this.room])this.room=-1;
    this.q(".spStatus").hidden=true;this.q(".spStatus").replaceChildren();this.q(".surface").hidden=false;
    this.houseMenu();this.update();
  }
  async writePlan(act){
    if(this.writing||!this.ready){this.host.flash("同步暂未就绪，请稍后重试。");return}
    const plan=this.current,d=this.draft,p=this.active,s=this.store,cloud=this.cloud;
    if(!plan||!cloud)return;
    try{
      let positions=structuredClone(plan.positions);
      if(act==="undo"){
        if(!s.undo)return;
        positions=s.undo;
      }else if(act==="restore"){
        if(!p?.edited)return;
        delete positions[p.ref];
      }else if(act==="save"){
        if(!p?.movable||!d?.at||d.error||d.ref!==p.ref||d.id!==p.id||d.rev!==plan.rev)return;
        positions[p.ref]=locateDraft(plan.scene,p,d.index,d.at);
      }else return;
      this.writing=true;this.q(".surface").inert=true;
      const {id,name,scene}=plan;
      const updated=await cloud.save({id,name,scene,positions},plan.rev);
      if(cloud!==this.cloud||this.current!==plan)return;
      this.clearFilter();this.reveal=true;
      this.section=p&&!p.hasOriginal&&!Object.hasOwn(positions,p.ref)?"todo":"placed";
      this.showPlan(updated,true,act==="undo"?null:plan.positions);
      this.host.flash(this.host.hasAttribute("offline-demo")?"已更新演示点位。":"点位已同步到此 HA 账号。");
    }catch(e){
      if(this.cloud!==cloud)return;
      if(e.code==="conflict")this.draft=null;
      this.host.flash(e.message);
    }finally{
      if(this.cloud===cloud){this.writing=false;this.q(".surface").inert=false;this.reconcile()}
    }
  }
  welcome(){
    this.importer?.refresh();
    if(!this.visible||this.loading||this.scene||!this.host.model)return;
    const intro=this.q(".spStatus");
    this.pending=null;
    intro.hidden=false;intro.classList.add("start");
    this.q(".surface").hidden=true;
    this.patch(".spStatus",startView(this.host.data,this.host.model,{
      error:this.startError,syncing:this.syncing,syncError:this.syncError
    }));
  }
  async load(id){
    const turn=++this.epoch;
    this.current=null;this.loading=true;
    const conn=this.conn;
    clearTimeout(this.timer);
    this.model=this.scene=this.draft=this.pick=this.camera=this.store=null;
    this.room=-1;this.section="placed";this.clearFilter();this.firstLook=true;
    paintSpace(this.canvas,null);
    this.startError="";
    const intro=this.q(".spStatus");intro.hidden=false;intro.classList.remove("start");
    this.q(".surface").hidden=true;this.patch(".spStatus","<p>正在打开我的家…</p>");
    if(!conn)return;
    this.timer=setTimeout(()=>{
      if(turn!==this.epoch)return;
      this.epoch++;this.loading=false;this.startError="读取原户型超时。";
      if(this.plans.length)this.showPlan(this.plans[0]);else this.welcome();
    },14000);
    try{
      if(!id){
        const houses=await readHouses(conn);
        if(turn!==this.epoch)return;
        this.houses=houses;id=houses[0]?.id;
      }
      if(!id)return;
      const raw=await readHouse(conn,id);
      if(turn!==this.epoch||!this.host._hass?.user?.is_admin)return;
      const scene=normalizeHouse(raw);
      this.scene=scene;this.scene.id=id;
      // Source view uses local overrides. Only an explicit save creates a synced copy.
      let storage=null;
      try{if(!this.host.hasAttribute("offline-demo"))storage=window.localStorage}catch{}
      try{this.store=new Positions(this.host._hass.user.id,id,storage)}
      catch{this.store=new Positions("temporary","one",null)}
      this.houseMenu();
      this.q(".spStatus").hidden=true;this.q(".spStatus").replaceChildren();this.q(".surface").hidden=false;
      if(this.visible)this.update();
    }catch(e){
      if(turn!==this.epoch)return;
      this.scene=null;
      this.startError=e?.code==="unknown_command"?"":"无法读取已有户型。请检查权限和文件格式。";
    }finally{
      if(turn===this.epoch){
        clearTimeout(this.timer);this.loading=false;
        if(!this.scene&&this.plans.length&&!this.studio.open)this.showPlan(this.plans[0]);
        else if(!this.scene)this.welcome();
      }
    }
  }
  clearFilter(){
    this.navigation.reset();this.layer=0;this.overview=false;
    this.q("#spSearch").value="";this.q("#spCategory").value="all";this.room=-1;
  }
  update(){
    this.importer?.refresh?.();
    if(!this.visible||!this.scene||!this.store||!this.host.model)return;
    this.model=spatialModel(this.scene,this.host.model,this.host.data,this.host._hass.states||{},this.store.value);
    if(this.draft){
      const original=this.model.items.find(p=>p.id===this.draft.id);
      if(!original?.movable||original.ref!==this.draft.ref){
        this.draft=null;this.host.flash("设备清单已变化，请重新核对。");
      }
    }
    if(this.firstLook&&this.host.model.complete){
      this.firstLook=false;
      if(!this.pending&&!this.pick&&this.hub.home)this.overviewMode();
    }
    if(this.pending&&this.host.model.complete){
      this.hub.tools=true;
      const {device,area}=this.pending;this.pending=null;this.clearFilter();
      const candidates=device?this.model.items.filter(p=>p.dId===device&&(p.room>=0||p.movable)):[];
      const target=candidates.find(p=>p.id===this.pick)||candidates.find(p=>p.lit)||candidates[0];
      if(target){
        this.section=target.room>=0?"placed":"todo";this.pick=target.id;this.reveal=true;
      }else if(area){
        const idx=this.model.areaRooms.get(area);
        if(idx>=0){this.room=idx;this.navigation.reset(idx);this.section="placed";this.pick=null}
        else this.host.flash("无法确定对应的空间，请在图中选房间。");
      }else if(device)this.host.flash("此设备暂无可放置的主实体。");
    }
    this.draw();
  }
  overviewMode(){
    this.overview=this.scene.rooms.length>1&&this.model.placed.length>(this.hub.home?0:16);
    this.layer=this.overview?1:0;
    this.pick=null;
  }
  patch(selector,html){
    const node=this.q(selector);
    if(this.memo?.get(node)===html&&node.childNodes.length)return;
    if(!this.memo)this.memo=new WeakMap();
    const pos=node.scrollTop;node.innerHTML=html;node.scrollTop=pos;
    this.memo.set(node,html);
  }
  draw(){
    if(!this.model||!this.scene||!this.visible)return;
    const {placed,todo,unmatched}=this.model;
    const editing=!!this.draft;
    const q=filterText(this.q("#spSearch").value),group=this.q("#spCategory").value;
    const unplaced=this.section==="todo";
    const filtered=(unplaced?todo:placed).filter(p=>(group==="all"||p.group===group)&&
      (this.room<0||p.room===this.room)&&p.search.includes(q));
    this.rows=filtered;
    this.active=filtered.find(p=>p.id===this.pick)||(unplaced||q||group!=="all"?filtered[0]:null)||null;
    this.q("#spFocus").hidden=!this.active||(!editing&&this.layer!==0);
    this.pick=this.active?.id;
    const current=editing?this.draft.index:unplaced?(this.active?.hint?.index??-1):this.room;
    this.q(".surface").classList.toggle("moving",editing);
    this.q(".mapFrame").classList.toggle("isMoving",editing);
    this.q("#spHouse").disabled=editing;
    this.q(".spMenu").inert=editing;
    this.q(".spMenu").hidden=editing;
    this.q(".spQuick[data-act=arrange]").hidden=!unplaced||!todo.length||!this.host.model.complete;
    this.q(".spConnect").hidden=!this.host.model.complete||(!unplaced&&!!this.host.model.devices.length);
    this.q(".surface").classList.toggle("expanded",this.expanded);
    this.q(".mapInfo").hidden=editing;
    this.q("#spLayer").value=String(this.layer);
    this.q('[data-act="turn"]').hidden=this.mode==="plan";
    const expand=this.q('[data-act="expand"]');
    expand.title=this.expanded?"退出展开":"展开空间";
    expand.setAttribute("aria-label",expand.title);
    expand.setAttribute("aria-pressed",String(!!this.expanded));
    if(this.studio.open&&!this.studio.drag){this.studio.paint();this.studio.tray.refresh()}
    this.q(".inspector").inert=editing;
    for(const b of this.el.querySelectorAll(".switcher button")){
      const op=b.dataset.act;
      const pressed=op===this.section||op===(editing?"plan":this.mode);
      b.setAttribute("aria-pressed",String(pressed));
      b.disabled=editing;
      if(op==="placed")b.textContent="已定位 "+placed.length;
      if(op==="todo")b.textContent="待定位 "+todo.length;
    }
    const sun=this.host._hass.states?.["sun.sun"]?.state;
    this.night=this.day==="night"||(this.day==="auto"&&sun==="below_horizon");
    this.q(".canvasWrap").classList.toggle("night",this.night);
    const daylight=this.day==="auto"?(sun==="below_horizon"?"自动 · 夜间":sun==="above_horizon"?"自动 · 日间":"未读取日照"):"仅预览";

    const day=this.q("#spDay");
    day.value=this.day;
    this.q("#spLight").innerHTML=glyph(this.night?"M19 15A8 8 0 0 1 9 4a8.5 8.5 0 1 0 10 11Z":"M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5");
    day.title=daylight+" · 切换显示模式";
    const scope=this.scene.rooms[current]?.name||"全屋";
    const lights=placed.filter(p=>p.group==="lights"&&(current<0||p.room===current));
    const bad=lights.filter(warning).length;
    const lit=lights.filter(p=>p.lit).length;
    const summary=this.q("#spSummary");
    const text=lit?lit+" 盏灯亮着":bad?"":lights.length?"灯已全关":"";
    summary.textContent=[scope,text,bad?bad+" 盏灯状态未知":""].filter(Boolean).join("，");
    summary.hidden=!bad&&(current<0&&!lights.length||this.hub.home&&!editing&&this.section==="placed"&&!this.expanded&&(current<0||!lights.length));
    this.q("#spCount").textContent=!this.host.model.complete?"正在读取清单…":unplaced?
      filtered.filter(p=>p.hint).length+" 项可推荐房间":filtered.length+" 项";
    this.patch("#spList",filtered.map((p,i)=>{
      const note=unplaced?(p.hint?"建议放在"+this.scene.rooms[p.hint.index].name:"待选房间"):p.roomName;
      return '<button class="item" data-sp-row="'+i+'" aria-pressed="'+(p===this.active)+'"><span class="icon'+(p.lit?' lit':'')+'">'+markerIcon(p)+'</span>'+
        '<span class="info"><span class="copy"><b>'+esc(p.name)+'</b><small>'+esc(note)+'</small></span>'+
        '<span class="flag'+(warning(p)?" warn":"")+'">'+esc(deviceStatus(p))+'</span></span></button>';
    }).join("")||'<div class="empty">'+(q||group!=="all"?"没有匹配的设备":unplaced?"暂无可放置设备":"这个房间暂无点位")+'</div>');
    if(this.reveal){
      const list=this.q("#spList"),node=list.querySelector('[aria-pressed=true]');
      if(node&&!this.host.compact){
        const dy=node.getBoundingClientRect().top-list.getBoundingClientRect().top;
        if(dy<0||dy+node.offsetHeight>list.clientHeight)list.scrollTop+=dy-65;
      }
      if(this.host.compact){
        this.q(".surface").scrollTop=0;
        if(this.host.getBoundingClientRect().top<0)this.host.scrollIntoView({block:"start",behavior:"instant"});
      }
      this.reveal=false;
    }
    const saved=Object.keys(this.store.value).length;
    const msg=this.store.problem==="invalid"?"本机记录无法读取":!this.store.persistent?"临时会话":saved?
      "本机保存了 "+saved+" 处调整"+(unmatched?"，"+unmatched+" 处待确认":""):"位置仅保存在本机";
    if(this.current)this.patch("#spSaved","<small>"+(this.syncError?"同步失败":!this.ready?"等待同步":this.host.hasAttribute("offline-demo")?"仅限演示":"随账号同步")+(unmatched?"，"+unmatched+" 处待确认":"")+"</small>"+(this.store.canUndo?op("undo","撤销并同步"):""));
    else this.patch("#spSaved","<small>"+esc(msg)+"</small>"+(this.store.canUndo?op("undo","撤销"):"")+
      (saved||this.store.problem==="invalid"?op("erase","清除点位偏好"):""));
    this.controls.sync();
    this.focusRow();
    this.hub.draw();
    this.paint();
  }
  focusRow(){
    const p=this.active,d=this.draft;
    if(!p){
      this.patch("#spFocus","");return;
    }
    const line=deviceStatus(p);
    const start='<div class="barLine"><strong>'+esc(p.name)+'</strong><span class="'+(warning(p)?"warn":"")+'">'+esc(line)+'</span></div>';
    if(d){
      const room=this.scene.rooms[d.index];
      const status=d.error||(d.at?fmt(d.at):room?"在图上选位置":"先选房间");
      const selected='<select id="spTarget" aria-label="选择点位房间"><option value="-1">选择房间</option>'+selectRooms(this.scene,d.index)+'</select>';
      const changed=room&&d.at&&(p.room!==d.index||!p.at||p.at.some((n,i)=>Math.abs(n-d.at[i])>.00001));
      const preview=start+'<div class="barLine">'+selected+'<small id="spCoords" aria-live="polite"></small></div>'+
        (!this.store.persistent?'<small>关闭页面后，位置会还原。</small>':"")+
        '<div class="ops">'+op("save",this.current?"保存并同步":this.store.persistent?"保存到本机":"暂存本次",'class="save"')+
        op("cancel","取消")+(this.store.canUndo?op("undo",this.current?"撤销并同步":"撤销上次"):"")+'</div>';
      this.patch("#spFocus",preview);
      this.q("#spCoords").textContent=status;
      this.q("#spCoords").classList.toggle("warn",!!d.error);
      this.q('[data-act="save"]').disabled=!changed||!!d.error;
      return;
    }
    const tools=!this.hub.home||this.section==="todo";
    const room=p.room>=0?p.roomName:p.hint?"建议放在"+this.scene.rooms[p.hint.index].name:"未选房间";
    const sub=room&&!p.name.startsWith(room)?'<small>'+esc(room)+'</small>':"";
    const summary='<span class="spSelectedName"><strong>'+esc(p.name)+'</strong>'+sub+'</span>'+
      '<span class="spState'+(warning(p)?" warn":"")+'">'+esc(line)+'</span>';
    const detail=p.dId?'<button class="spEntry" data-act="device">'+summary+
      '<span class="spMore">'+glyph("M9 6l6 6-6 6")+'</span><span class="spReadable">设备详情</span></button>':
      '<div class="spEntry">'+summary+'</div>';
    const controls=p.room>=0&&["climate","lights","cover"].includes(p.group)?op("control",tools?"设备控制":"控制",'class="save" aria-label="设备控制"'):"";
    const active=p.movable&&this.store.problem!=="invalid";
    const actions=controls+(tools?
      (active?op("move",p.at?"调整点位":"放置设备",controls?"":'class="save"'):"")+
      (p.edited?op("restore",this.current?"恢复并同步":"恢复默认"):"")+
      (this.store.canUndo?op("undo",this.current?"撤销并同步":"撤销上次"):""):"");
    const reason=tools&&p.room<0&&p.hint?.reason?'<small>'+esc(p.hint.reason)+'</small>':"";
    this.patch("#spFocus",detail+reason+(actions?'<div class="ops">'+actions+'</div>':""));
  }
  paint(){
    if(!this.scene||!this.visible||!this.model||!this.canvas.clientWidth)return;
    const d=this.draft;
    const sel=d?d.index:this.section==="todo"?(this.active?.hint?.index??-1):this.room;
    const mode=d?"plan":this.mode;
    const placed=this.model.placed;
    const pose=d?{}:this.navigation.pose;
    const key=JSON.stringify([this.canvas.clientWidth,this.canvas.clientHeight,mode,this.night,sel,pose,
      placed.filter(p=>p.lit).map(p=>[p.id,p.room,p.at,p.brightness,p.tint,p.kelvin])]);
    if(this.paintKey!==key||!this.camera){
      this.camera=paintSpace(this.canvas,this.scene,{points:placed,room:sel,mode,pose,night:this.night});
      this.paintKey=key;
    }
    const picks=d?d.at?[{...this.active,room:d.index,at:d.at}]:[]:
      this.section==="placed"?this.rows:placed.filter(p=>p.room===this.active?.hint?.index);
    const pins=[],guides=[];
    const width=this.canvas.clientWidth,height=this.canvas.clientHeight;
    const layer=d?0:this.layer;
    if(layer===1){
      const labels=this.scene.rooms.map((room,i)=>({room:i,name:room.name}))
        .filter(p=>this.overview?placed.some(x=>x.room===p.room):this.room<0||this.room===p.room);
      for(const {p,x,y,u,v,lead} of layoutMarkers(this.camera,labels,width,height,this.host.compact?53:68)){
        const count=placed.filter(item=>item.room===p.room&&item.lit).length;
        if(lead)guides.push('<line x1="'+u+'" y1="'+v+'" x2="'+x+'" y2="'+y+'" stroke="'+(this.night?"#dfe9fa":"#4b6256")+'" stroke-width="1.2"/>');
        pins.push('<button class="spTag" data-act="room" data-index="'+p.room+'" style="left:'+x+'px;top:'+y+'px">'+
          (count?'<i aria-hidden="true"></i>':'')+esc(p.name)+'</button>');
      }
    }else if(!layer){
      const sorted=[...picks].sort((a,b)=>Number(b.id===this.pick)-Number(a.id===this.pick));
      for(const {p,u,v,x,y,lead} of layoutMarkers(this.camera,sorted,width,height,this.host.compact?30:35)){
        if(lead)guides.push('<line x1="'+u+'" y1="'+v+'" x2="'+x+'" y2="'+y+'" stroke="'+(this.night?"#dde5ec":"#41546a")+'" stroke-width="1.1"/>');
        const label=esc(p.name+" · "+p.status);
        const state=(p.lit?" isOn":"")+(p.id===this.pick?" selected":"")+(warning(p)?" isDown":"")+(d?" ghost":"");
        pins.push('<button class="pin'+state+'" data-pin="'+esc(p.id)+'" title="'+label+'" aria-label="'+label+'" aria-pressed="'+(p.id===this.pick)+'" style="left:'+x+'px;top:'+y+'px"'+(d?" disabled":"")+'>'+markerIcon(p)+'</button>');
      }
    }
    this.patch(".leads",guides.join(""));
    this.patch(".pins",pins.join(""));
  }
  click(b){
    if(!this.host._hass?.user?.is_admin)return;
    this.q(".spMenu").open=false;
    if(b.dataset.hub)return this.hub.click(b);
    const act=b.dataset.act;
    if(act==="connect")return this.host.navigate("inbox");
    if(act==="allDevices")return this.host.navigate("devices");
    if(act==="retryAll")return this.host.refreshData();
    if(act==="openArea")return this.host.openArea(b.dataset.area);
    if(act==="retry"){this.load();this.startCloud();return}
    if(act==="photo"&&this.visible&&!this.draft&&!this.writing){this.importer.start();return}
    if(act==="arrange"&&this.visible&&this.scene&&!this.draft&&!this.writing){
      this.studio.start();if(this.studio.open)this.studio.autoPreview();return;
    }
    if(act==="sync"){this.startCloud();return}
    if((act==="studio"||act==="new")&&this.visible&&!this.draft&&!this.writing){
      this.studio.start(act==="new");return;
    }
    if(!this.visible||!this.scene||!this.model)return;
    if(b.dataset.pin||b.dataset.spRow!==undefined){
      if(this.draft)return;
      const p=b.dataset.pin?this.model.placed.find(x=>x.id===b.dataset.pin):this.rows[Number(b.dataset.spRow)];
      if(!p)return;
      if(this.hub.home&&b.dataset.pin){this.expanded=false;this.hub.open("room");if(this.room!==p.room){this.room=p.room;this.navigation.reset(this.room,true)}}
      if(b.dataset.pin&&this.section==="todo"){this.clearFilter();this.section="placed"}
      if(p.room>=0&&this.layer!==0)this.layer=0;
      if(!b.dataset.pin&&p.room>=0)this.navigation.reset(this.room,true);
      this.pick=p.id;this.reveal=true;
    }
    switch(act){
      case "model":case "plan":this.mode=act;this.navigation.reset(this.room);break;
      case "turn":this.navigation.turn(45);return;
      case "more":this.navigation.zoom(1.25);return;
      case "less":this.navigation.zoom(.8);return;
      case "expand":this.expanded=!this.expanded;break;
      case "room":this.focusRoom(Number(b.dataset.index));return;
      case "placed":case "todo":this.section=act;this.clearFilter();this.pick=null;this.q("#spList").scrollTop=0;break;
      case "allRooms":this.hub.open("home");this.clearFilter();this.overviewMode();this.section="placed";break;
      case "control":this.controls.open();return;
      case "device":this.host.openDevice(this.active?.dId);return;
      case "move":{
        const p=this.active;
        if(!p?.movable)return;
        this.navigation.stop();this.layer=0;
        this.draft={id:p.id,ref:p.ref,rev:this.store.revision,index:-1,at:null};
        this.reveal=true;
        this.chooseRoom(p.room>=0?p.room:p.hint?.index??-1);
        this.canvas.focus({preventScroll:true});
        return;
      }
      case "save":case "undo":case "restore":case "erase":this.write(act);return;
      case "cancel":this.cancel();return;
    }
    this.draw();
  }
  cancel(){
    this.draft=null;this.drag=null;this.reconcile();this.draw();
  }
  chooseRoom(index){
    const d=this.draft,p=this.active;
    if(!d)return;
    d.index=index;d.error="";d.at=null;
    if(index>=0){
      try{
        const choice=locateDraft(this.scene,p,index,index===p.room?p.at:null);
        d.at=[choice.x,choice.y];
      }catch{d.error="请在房间内点选位置。"}
    }
    this.draw();
  }
  shift(at){
    const d=this.draft;
    if(!d)return;
    try{
      const pos=locateDraft(this.scene,this.active,d.index,at);
      d.at=[pos.x,pos.y];d.error="";
    }catch{d.error=d.index<0?"请先选择一个房间。":"位置超出所选房间，请在房间内点选。"}
    this.focusRow();this.paint();
  }
  pointAt(e){
    const box=this.canvas.getBoundingClientRect();
    const world=this.camera.unproject(e.clientX-box.left,e.clientY-box.top);
    const relative=r=>[world[0]-r.origin[0],world[1]-r.origin[1]];
    if(this.draft){
      const r=this.scene.rooms[this.draft.index];
      if(!r){
        const i=this.scene.rooms.findIndex(r=>containsPoint(r,relative(r)));
        if(i<0)return;
        this.chooseRoom(i);
      }
      this.shift(relative(this.scene.rooms[this.draft.index]));return;
    }
    this.focusRoom(this.scene.rooms.findIndex(r=>containsPoint(r,relative(r))));
  }
  focusRoom(index){
    const target=this.room===index?-1:index;
    if(this.hub.home){this.expanded=false;this.hub.open(target<0?"home":"room")}
    this.q("#spSearch").value="";this.q("#spCategory").value="all";
    this.room=target;this.overview=false;this.layer=0;this.navigation.reset(target,true);
    if(target<0)this.overviewMode();
    this.section="placed";this.pick=null;this.q("#spList").scrollTop=0;this.draw();
  }
  write(act){
    const p=this.active,s=this.store,d=this.draft;
    if(!s||!this.host._hass.user?.is_admin||this.host._hass.connection?.connected===false||!this.host.data?.connected)return;
    if(this.current){this.writePlan(act);return}
    try{
      let message="";
      const revision=d?.rev??s.revision;
      if(act==="undo"){s.undo(revision);message="已撤销上次点位修改。"}
      else if(act==="erase"){
        if(!window.confirm("清除当前浏览器此账号在这个户型的全部点位偏好？清除后无法撤销，HA 原始户型保持不变。"))return;
        s.reset(revision);message="已清除本机点位。";
      }else{
        if(!p?.movable)return;
        const value=s.value;
        if(act==="restore"){delete value[p.ref];message="已恢复默认位置。"}
        else{
          if(!d?.at||d.error||d.ref!==p.ref||d.id!==p.id)return;
          value[p.ref]=locateDraft(this.scene,p,d.index,d.at);
          message=s.persistent?"点位已保存到本机。":"点位已暂存到当前会话。";
        }
        s.commit(value,revision);
      }
      this.draft=null;this.drag=null;this.clearFilter();this.reveal=true;
      this.section=p&&!p.hasOriginal&&!Object.hasOwn(s.value,p.ref)?"todo":"placed";
      this.update();this.host.flash(message);
    }catch(e){
      if(e.message==="conflict"){this.draft=null;this.sync({key:s.key});this.update()}
      this.host.flash(localError(e));
    }
  }
}
