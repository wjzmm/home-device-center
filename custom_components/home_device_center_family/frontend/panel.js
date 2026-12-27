// SPDX-License-Identifier: Apache-2.0
import { HaFeed } from "./feed.js?rev=110";
import { brand, escapeText as esc, filterDevices } from "./inventory.js?rev=020";
import { icon } from "./icons.js?rev=020";
import { style } from "./style.js?rev=100";

import { Preferences } from "./preferences.js?rev=020";
import { organize } from "./organize.js?rev=020";
import { Editor } from "./editor.js?rev=020";
import { tidyRows, tidyDetail } from "./workbench.js?rev=112";
import { connectRows, connectDetail, connectStyle } from "./connect.js?rev=112";
import { Family, familyStyle } from "./family.js?rev=100";
import { Routines, routineStyle } from "./routines.js?rev=112";
import { startStyle } from "./home-start.js?rev=112";

import { bindingStyle } from "./bindings.js?rev=080";
import { importStyle } from "./import-style.js?rev=070";
import { controlStyle } from "./control-sheet.js?rev=112";
import { studioStyle } from "./studio-style.js?rev=070";
import { SpaceView } from "./space.js?rev=112";
import { hubStyle } from "./home-hub.js?rev=112";
import { spaceStyle } from "./space-style.js?rev=112";

const management=new Set(["devices","rooms","tidy","inbox","family"]);
const empty=(title,note="")=>'<div class="empty"><b>'+esc(title)+'</b><p>'+esc(note)+'</p></div>';
const section=(title,count="")=>'<div class="section"><h3>'+esc(title)+'</h3><small>'+esc(count)+'</small></div>';
const line=(label,value,extra="")=>'<div class="line"><span>'+esc(label)+(extra?'<small>'+esc(extra)+'</small>':'')+'</span><span class="value'+(value==="不可用"?' warn':'')+'">'+esc(value)+'</span></div>';
const sheet=(s,plain=false)=>'<div class="sheet'+(plain?' plain':'')+'">'+s+'</div>';
const light=d=>d.summary==="开启"&&d.icon==="light";
const glyph=(d,big=false)=>'<span class="icon'+(big?' big':'')+(light(d)?' lit':'')+'">'+icon(d.icon)+'</span>';
const title=d=>'<div class="title">'+glyph(d,true)+'<div><h2>'+esc(d.name)+'</h2><p>'+esc(d.subtitle)+'</p></div></div>';

const sourceNames={devices:"设备",entities:"实体",areas:"区域",entries:"集成",flows:"待办"};
const flag=d=>["offline","partial"].includes(d.type)?"warn":"";
const status=d=>d.summary||d.label;
function deviceDetail(d){
  const entityRow=e=>line(e.name,e.state,[e.preferred?"常用入口":"",e.area&&d.rooms.length>1?d.rooms.find(a=>a.id===e.area)?.name:""].filter(Boolean).join(" · "));
  const rows=d.main.map(entityRow).join("");
  return title(d)+(d.editable?'<div class="buttonRow">'+
    '<button class="subAction" data-edit="device">整理设备</button><button class="subAction" data-locate="device">在地图上查看</button>'+(d.known?'<small>已知问题</small>':"")+'</div>':"")+
    (d.missingArea?'<p class="note">原房间已不存在，暂用 HA 的房间。</p>':"")+
    (d.bell?'<p class="note">'+esc([d.bell.working,d.bell.battery].filter(Boolean).join(" · "))+((d.bell.working||d.bell.battery)?"<br>":"")+'实时画面和对讲请在米家查看。</p>':"")+section("当前状态")+
    sheet(rows||empty(d.label,"暂无可显示的状态。"))+
    section("设备信息")+sheet([["房间",d.area],["HA 名称",d.alias&&d.haName],["HA 房间",d.area!==d.haArea&&d.haArea],["厂商",d.manufacturer],["型号",d.model],["来源",d.source]]
      .filter(([,value])=>value).map(([key,value])=>line(key,value)).join(""),true)+
    (d.suggestion?'<p class="note">尚未分配房间。建议放在「'+esc(d.suggestion)+'」。</p>':"")+
    (d.extra.length?'<details><summary>更多信息 · '+d.extra.length+'</summary>'+sheet(d.extra.map(entityRow).join(""),true)+'</details>':"")+
    (/^[a-zA-Z0-9_-]{1,100}$/.test(d.id)?'<a class="link" href="/config/devices/device/'+d.id+'" target="_blank" rel="noopener noreferrer">在 HA 中查看设备 '+icon("arrow")+'</a>':"");
}

function skeleton(){
  return '<style>' +style+spaceStyle +studioStyle+bindingStyle +importStyle+controlStyle+connectStyle+startStyle+familyStyle+routineStyle+hubStyle+'</style>'+ `
  <div class="frame">
    <header>
      <div class="heading"><button class="action" id="menu" aria-label="打开侧栏" hidden>${icon("menu")}</button><h1>设备中心</h1></div>
      <nav aria-label="主导航">
        <button data-view="space">我的家</button>
        <button data-view="automation">自动化</button>
        <button data-view="manage" aria-label="管理">管理<span class="counter" id="num" aria-hidden="true"></span></button>
      </nav>
      <div class="tools"><button id="refresh" class="action" aria-label="刷新清单" title="刷新清单">${icon("refresh")}</button></div>
    </header>
    <div id="alert" class="alert" role="status" hidden></div>
    <div id="space" hidden></div>
    <section id="routines" aria-label="自动化总览" hidden></section>
    <div id="management" role="group" aria-label="管理分类" hidden>
      <div class="hcCategories"><button data-view="devices">设备</button><button data-view="rooms">房间</button><button data-view="tidy">整理</button><button data-view="family">成员</button><button id="mapSettings">户型</button></div>
      <button id="enrollApp" class="link" hidden>账号申请</button>
      <button id="healthApp" class="link" hidden>系统健康</button>
      <a id="shareApp" class="link" href="/home-device-family-app/admin.html" target="_blank" rel="noopener noreferrer" hidden>家庭共享 ↗</a>
      <button class="hcAdd" data-view="inbox">${icon("discover")}接入设备</button>
    </div>
    <section id="family" aria-label="家庭成员管理" hidden></section>
    <div class="panes" hidden>
      <div class="left">
        <div class="bar">
          <div class="search">${icon("search")}<input id="search" type="search" aria-label="搜索" autocomplete="off" placeholder="搜索设备、房间或品牌"><button id="clear" aria-label="清空搜索" hidden>${icon("clear")}</button></div>
          <button id="filter" class="action" aria-expanded="false" aria-controls="selects" aria-label="筛选设备">${icon("filter")}</button>
        </div>
        <div class="selects" id="selects" hidden>
          <select aria-label="设备状态" id="status">
            <option value="all">全部状态</option><option value="issues">有不可用项</option><option value="pending">待上报</option>
            <option value="unassigned">未分配房间</option><option value="ready">已收到数据</option>
            <option value="empty">无主要状态</option><option value="disabled">已禁用</option>
          </select>
          <select aria-label="集成来源" id="source"><option value="">所有集成</option></select>
        </div>
        <div class="stats"><small id="count"></small><button id="reset" hidden>清除筛选</button></div>
        <div class="scroll" id="list" aria-label="清单"></div>
      </div>
      <div class="scroll detail" id="pane">
        <div class="detailInner">
          <button id="back" class="back" hidden>${icon("back")}返回</button>
          <div id="detail"></div>
        </div>
      </div>
    </div>
    <dialog id="editor" aria-labelledby="editTitle"></dialog>
    <div class="snack" id="snack" role="status" hidden></div>
    <div class="live" role="status" id="announcement"></div>
  </div>`;
}

export class HomeDeviceCenter extends HTMLElement {
  constructor(){
    super();
    this.attachShadow({mode:"open"}).innerHTML=skeleton();
    this.$=id=>this.shadowRoot.getElementById(id);
    this.view="space";
    this.picks={};
    this.markup=new Map();
    this.space=new SpaceView(this.$("space"),this);
    this.family=new Family(this.$("family"),this);
    this.routines=new Routines(this.$("routines"),this);
    this.editor=new Editor(this.$("editor"),this);
    this.storageEvent=event=>{if(this.store&&(!event.key||event.key===this.store.key))this.loadPrefs()};
    this.feed=new HaFeed(value=>{this.data=value;this.requestDraw()});
    this.shadowRoot.addEventListener("click",e=>this.click(e));
    for(const name of ["health","enroll"])this.$(name+"App").addEventListener("click",()=>this.openTool(name));
    this.$("search").addEventListener("input",()=>this.filterChanged());
    for(const key of ["source","status"])this.$(key).addEventListener("change",()=>this.filterChanged());
    this.shadowRoot.addEventListener("keydown",e=>{
      if(e.key==="Escape"&&this.detailOpen&&this.compact)this.back();
    });
    this.returned=()=>{if(!document.hidden&&this.following)this.checkReturn()};
  }

  clearReturn(){
    clearTimeout(this.noticeTimer);
    this.before=this.changes=this.recent=null;
    this.following=false;
  }
  checkReturn(){
    if(!this.before||!this._hass?.user?.is_admin||!this.data?.connected)return;
    this.following=false;
    clearTimeout(this.noticeTimer);
    this.noticeTimer=setTimeout(()=>{
      this.before=null;this.changes=null;this.requestDraw();
    },90000);
    this.changes=null;
    this.$("announcement").textContent="正在核对设备记录";
    this.feed.refresh();
    this.requestDraw();
  }
  refreshData(){
    if(this.following||this.before&&!this.recent)return this.checkReturn();
    if(this.view==="space")this.space.reset();
    this.feed.refresh();this.$("announcement").textContent="正在刷新";
  }
  navigate(view){
    if(!this.model||!this._hass?.user?.is_admin||!this.data?.connected)return;
    if(view==="manage")view=this.lastManagement||"devices";
    if(!management.has(view)&&!["space","automation"].includes(view))return;
    this.view=view;
    this.recent=null;
    this.$("status").value="all";this.$("source").value="";this.$("search").value="";
    this.$("filter").setAttribute("aria-expanded","false");
    this.filterChanged();
  }
  memberRule(template,personId){
    if(!["arrive","leave"].includes(template)||this.view!=="family"||!this.data?.connected||!this._hass?.user?.is_admin)return;
    this.navigate("automation");
    if(!this.routines.memberStart(template,personId))this.flash("成员状态已变化，请重新核对定位。");
  }
  openArea(id){
    if(!id||!this.model?.rooms.some(r=>r.id===id))return;
    this.picks.rooms="area."+id;
    this.navigate("rooms");
    this.detailOpen=true;this.layout();
    this.$("pane").scrollTop=0;
  }
  tabs(){
    const manage=management.has(this.view);
    if(manage)this.lastManagement=this.view;
    this.$("management").hidden=!manage;
    this.shadowRoot.querySelector(".panes").hidden=!manage||this.view==="family";
    for(const b of this.shadowRoot.querySelectorAll("nav button,#management button[data-view]")){
      const selected=b.dataset.view===(b.closest("nav")&&manage?"manage":this.view);
      b.setAttribute("aria-pressed",String(selected));
    }
  }

  flash(text,undo=false){
    const el=this.$("snack");
    clearTimeout(this.toastTimer);
    el.innerHTML='<span>'+esc(text)+'</span>'+(undo&&this.store?.canUndo?'<button data-edit="undo">撤销</button>':"");
    el.hidden=false;
    this.toastTimer=setTimeout(()=>{el.hidden=true;el.replaceChildren()},5200);
  }
  loadPrefs(){
    try{
      if(this.store?.reload()){
        this.draw();this.flash("已更新");
      }
    }catch{this.flash("无法读取本机整理记录。")}
  }
  edit(cmd){
    if(!this.store||!this.model||!this._hass?.user?.is_admin)return;
    if(cmd==="undo"){
      try{this.store.undo(this.store.revision);this.draw();this.flash("已撤销上次修改")}
      catch{this.loadPrefs();this.flash("记录已变化，无法撤销。")}
      return;
    }
    const [kind,index]=cmd.split(":");
    const target=kind==="device"?this.model.devices.find(d=>d.id===this.picks.devices):
      kind==="match"?this.model.matches[Number(index)]:null;
    this.$("snack").hidden=true;
    this.editor.open(kind,target);
  }
  set narrow(v){this.$("menu").hidden=!v}
  set hass(value){
    if(this.user!==value?.user?.id || !value?.user?.is_admin){
      this.wipe();
      this.user=value?.user?.id;
    }
    if(!this.store&&value?.user?.is_admin){
      let storage=null;
      try{if(!this.hasAttribute("offline-demo"))storage=window.localStorage}catch{}
      try{this.store=new Preferences(value.user.id,storage)}catch{this.store=new Preferences("temporary",null)}
    }
    if(this.tools&&this.tools.session.conn!==value?.connection)this.closeTools();
    this._hass=value;
    this.toggleAttribute("dark",!!value?.themes?.darkMode);
    if(this.isConnected){this.feed.update(value);this.requestDraw()}
  }
  connectedCallback(){
    for(const key of ["shareApp","healthApp","enrollApp"])this.$(key).hidden=location.pathname!=="/home-device-family";
    if(this._hass&&!this.store)this.hass=this._hass;
    this.resize=new ResizeObserver(([e])=>{
      this.compact=e.contentRect.width<750;
      this.toggleAttribute("compact",this.compact);
      this.layout();
    });
    this.resize.observe(this);
    document.addEventListener("visibilitychange",this.returned);
    window.addEventListener("focus",this.returned);
    window.addEventListener("storage",this.storageEvent);
    if(this._hass)this.feed.update(this._hass);
    this.requestDraw();
  }
  disconnectedCallback(){
    this.resize?.disconnect();
    document.removeEventListener("visibilitychange",this.returned);
    window.removeEventListener("focus",this.returned);
    window.removeEventListener("storage",this.storageEvent);
    this.feed.stop();
    this.wipe();
  }
  closeTools(){
    if(!this.tools)return;
    this.tools.health?.destroy();this.tools.enroll?.destroy();
    this.tools.host.remove();this.tools=null;
  }
  async openTool(name){
    const panel=this,{connection:conn,user}=this._hass||{};
    if(!user?.is_admin||!conn||location.pathname!=="/home-device-family")return;
    if(!this.tools){
      const host=document.createElement("div"),root=host.attachShadow({mode:"open"});
      this.shadowRoot.append(host);
      const session={conn,user,applicationBase:new URL("/home-device-family-app/admin.html",location.origin).href,
        get live(){return panel.isConnected&&panel.tools?.session===session&&panel._hass?.connection===conn&&panel._hass?.user?.id===user.id&&panel._hass.user.is_admin},
        async check(){
          const me=await conn.sendMessagePromise({type:"auth/current_user"});
          if(!this.live||me?.id!==user.id||!me.is_admin)throw Object.assign(Error(),{code:"unauthorized"});
        }};
      const css=document.createElement("link");css.rel="stylesheet";css.href=new URL("./resident.css",import.meta.url).href;
      const ready=new Promise((resolve,reject)=>{css.onload=resolve;css.onerror=reject});
      root.append(css);
      this.tools={session,host,root,ready};
    }
    const t=this.tools;
    try{
      await t.ready;
      const Tool=name==="health"?(await import("./resident-health.js")).Health:(await import("./resident-enroll.js")).Enroll;
      if(!t.session.live)return;
      t[name]??=new Tool(t.session,t.root);
      t[name].open();
    }catch{if(t===this.tools){this.closeTools();this.flash("暂时无法打开，请刷新页面。")}}
  }
  wipe(){
    this.closeTools();
    this.space.reset();this.routines.reset();this.family.reset();this.lastManagement=null;
    this.editor.close();this.store=null;
    clearTimeout(this.toastTimer);this.$("snack").hidden=true;this.$("snack").replaceChildren();
    clearTimeout(this.timer);clearTimeout(this.noticeTimer);
    this.timer=0;this.view="space";this.tabs();this.detailOpen=false;this.picks={};
    this.data=null;this.model=null;this.rows=[];this.following=false;this.changes=null;this.recent=null;this.before=null;
    this.$("search").value="";this.$("status").value="all";this.$("filter").setAttribute("aria-expanded","false");
    this.markup.clear();
    for(const id of ["list","detail","count","num","announcement","alert","source"])this.$(id).replaceChildren();
  }
  requestDraw(){
    if(!this.timer&&this.isConnected)this.timer=setTimeout(()=>{this.timer=0;this.draw()},120);
  }
  layout(){
    const page=!!(this.compact&&this.detailOpen);
    this.shadowRoot.querySelector(".left").hidden=page;
    this.$("pane").hidden=!!this.compact&&!page;
    this.$("back").hidden=!page;
  }
  html(id,html){
    if(this.markup.get(id)===html)return;
    const node=this.$(id), scroll=node.scrollTop;
    const focus=node.contains(this.shadowRoot.activeElement)?this.shadowRoot.activeElement:null;
    const open=node.querySelector("details")?.open;
    node.innerHTML=html;
    node.scrollTop=scroll;
    if(open&&node.querySelector("details"))node.querySelector("details").open=true;
    if(focus?.dataset.index!=null)node.querySelectorAll("[data-index]")[Number(focus.dataset.index)]?.focus({preventScroll:true});
    this.markup.set(id,html);
  }
  filterChanged(){
    this.detailOpen=false;this.$("list").scrollTop=0;this.$("pane").scrollTop=0;this.render();
  }
  back(){
    this.detailOpen=false;this.layout();
    this.$("list").querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  }
  click(event){
    const b=event.target.closest("button,a");
    if(!b||b.closest("#routines,#family"))return;
    if(b.dataset.edit)return this.edit(b.dataset.edit);
    if(b.dataset.locate){
      const key=b.dataset.locate;
      this.space.pending=key==="device"?{device:this.picks.devices}:{area:this.picks.rooms.slice(5)};
      this.view="space";this.detailOpen=false;this.render();return;
    }
    if(b.tagName==="A"){
      if(this.view==="inbox"&&this.data?.availability.devices==="ready"&&
         /^\/config\/integrations\/dashboard(?:\/add\?domain=(?:zha|matter|midea|homekit_controller))?$/.test(b.getAttribute("href")||"")){
        clearTimeout(this.noticeTimer);this.changes=null;
        this.before=new Set(this.data.devices.map(d=>d.id));
        this.following=true;this.notices();
      }
      return;
    }
    if(b.id==="back")return this.back();
    if(b.id==="menu")return this.dispatchEvent(new CustomEvent("hass-toggle-menu",{bubbles:true,composed:true}));
    if(b.id==="refresh")return this.refreshData();
    if(b.id==="checkReturn")return this.checkReturn();
    if(b.id==="endCheck"){this.clearReturn();this.render();return}
    if(b.id==="placeNew"){
      const scope=this.recent||new Set(this.changes);
      if(!scope.size||!this.space.scene||!this.model?.complete||this.space.loading||this.space.writing)return;
      this.navigate("space");
      if(!this.space.scene||this.space.draft||this.space.studio.open)return;
      this.space.studio.start();
      if(this.space.studio.open)this.space.studio.autoPreview(scope);
      return;
    }
    if(b.id==="seeChanges"&&this.changes?.length){
      this.recent=new Set(this.changes);
      this.view="devices";this.$("search").value="";this.$("status").value="all";
      this.$("source").value="";this.$("filter").setAttribute("aria-expanded","false");
      this.filterChanged();return;
    }
    if(b.id==="filter"){
      b.setAttribute("aria-expanded",String(b.getAttribute("aria-expanded")!=="true"));
      this.render();return;
    }
    if(b.id==="mapSettings"){this.navigate("space");this.space.hub.mode(true);return}
    if(b.dataset.view==="space"){this.navigate("space");this.space.hub.mode(false);return}
    if(b.dataset.view)return this.navigate(b.dataset.view);
    if(b.id==="reset"||b.id==="clear"){
      if(b.id==="reset"&&this.recent)this.clearReturn();
      if(b.id!=="clear"){
        this.recent=null;this.$("status").value="all";this.$("source").value="";
        this.$("filter").setAttribute("aria-expanded","false");
      }
      this.$("search").value="";
      if(b.id==="clear")this.$("search").focus();
      this.filterChanged();return;
    }
    if(b.dataset.index!=null || b.dataset.jump!=null){
      const jump=b.dataset.jump!=null;
      const row=jump?this.model.devices[Number(b.dataset.jump)]:this.rows[Number(b.dataset.index)];
      if(!row)return;
      if(jump){
        this.recent=null;this.view="devices";this.$("search").value="";this.$("source").value="";this.$("status").value="all";
      }
      this.picks[this.view]=row.id;this.detailOpen=true;
      this.$("pane").scrollTop=0;
      this.$("detail").querySelector("details")?.removeAttribute("open");
      this.render();
      if(this.compact)this.$("back").focus({preventScroll:true});
      else if(jump)this.$("list").querySelector('[aria-pressed=true]')?.scrollIntoView({block:"nearest"});
    }
  }
  openDevice(id){
    if(!id||!this.model?.devices.some(d=>d.id===id))return;
    this.view="devices";this.picks.devices=id;this.detailOpen=true;
    this.$("search").value="";this.$("status").value="all";this.$("source").value="";this.recent=null;
    this.$("pane").scrollTop=0;this.render();
    if(!this.compact)this.$("list").querySelector('[aria-pressed=true]')?.scrollIntoView({block:"nearest"});
  }
  draw(){
    const data=this.data, admin=this._hass?.user?.is_admin;
    if(!admin||!data?.connected||!this.store){
      this.space.reset();this.routines.reset();this.family.reset();this.clearReturn();
      this.$("management").hidden=true;this.shadowRoot.querySelector(".panes").hidden=false;
      this.$("alert").replaceChildren();this.$("announcement").replaceChildren();this.$("search").value="";
      this.$("snack").replaceChildren();
      this.editor.close();this.$("snack").hidden=true;
      this.model=null;this.rows=[];this.detailOpen=false;
      this.$("num").textContent="";this.$("count").textContent="";
      this.$("alert").hidden=true;this.$("refresh").disabled=!admin;
      this.html("source","");
      this.html("list",empty(!this._hass?"正在连接…":!admin?"需要管理员权限":"连接中断",""));
      this.html("detail","");this.layout();
      return;
    }
    const {availability:a}=data;
    this.$("refresh").disabled=false;
    const errors=Object.keys(a).filter(k=>a[k]==="error");
    this.$("alert").hidden=!errors.length;
    this.errorText=errors.length?"暂时无法读取"+errors.map(k=>sourceNames[k]).join("、")+"，请刷新重试。":"";
    this.model=organize(data,this._hass.states,this.store.value);
    if(this.before&&!this.following&&a.devices==="ready"){
      this.changes=this.model.devices.filter(d=>!this.before.has(d.id)).map(d=>d.id);
    }
    const values=[...new Set(this.model.devices.flatMap(d=>d.domains))].sort();
    const previous=this.$("source").value;
    const options=values.map(v=>'<option value="'+esc(v)+'">'+esc(brand(v))+'</option>').join("");
    if(a.devices==="ready"&&a.entities!=="loading"){
      this.html("source",'<option value="">所有集成</option>'+options);
      if(values.includes(previous))this.$("source").value=previous;
    }
    this.render();
  }
  render(){
    if(!this.model)return;
    const {devices,rooms,pending,orphans}=this.model;
    const a=this.data.availability, inbox=this.view==="inbox", byRoom=this.view==="rooms", tidy=this.view==="tidy";
    const q=this.$("search").value.trim().toLowerCase(), filter=this.$("status").value, domain=this.$("source").value;
    const filtered=filter!=="all"||!!domain||!!this.recent;
    this.$("search").placeholder=tidy?"搜索整理项目":inbox?"搜索品牌或接入方式":byRoom?"搜索房间":"搜索设备、房间或来源";
    this.$("clear").hidden=!q;
    this.$("filter").hidden=tidy||inbox||byRoom;
    this.$("filter").classList.toggle("active",filtered);
    this.$("selects").hidden=tidy||byRoom||inbox||this.$("filter").getAttribute("aria-expanded")!=="true";
    this.$("reset").hidden=!(filtered||q);
    this.$("num").textContent=pending.length||"";
    this.tabs();this.notices();
    if(this.view!=="family")this.family.hide();
    if(this.view!=="automation")this.routines.hide();
    if(this.view==="space"){
      this.space.enter();return;
    }
    if(this.space.visible)this.space.leave();
    if(this.view==="family"){this.family.show(this._hass);return}
    if(this.view==="automation"){this.routines.show(this._hass);return}
    let rows=[], wait="", label="", detail="", noResult="";
    if(tidy){
      rows=tidyRows(this.model,this.store).filter(d=>(d.name+d.subtitle).toLowerCase().includes(q));
      label=this.store.persistent?"仅在本机生效":"关闭页面后失效";
      noResult="没有整理项目";
    }else if(inbox){
      ({rows,label,wait,noResult}=connectRows(this.data,this.model,q));
    }else if(byRoom){
      if(a.areas!=="ready"||a.devices!=="ready"||a.entities!=="ready")wait=Object.values(a).includes("loading")?"正在读取房间…":"房间信息不完整";
      rows=rooms.map(r=>({...r,id:"area."+r.id,subtitle:r.devices.length+" 台设备",icon:"room"}));
      if(orphans.length)rows.push({id:"loose",name:"独立实体",subtitle:orphans.length+" 项 · 无所属设备",icon:"sensor",orphans:true});
      rows=rows.filter(r=>r.name.toLowerCase().includes(q));
      label=rows.length+" 个分组";noResult="暂时没有房间记录";
    }else{
      if(a.devices!=="ready")wait=a.devices==="error"?"设备清单不可用":"正在同步设备…";
      rows=filterDevices(this.recent?devices.filter(d=>this.recent.has(d.id)):devices,q,filter,domain).map(d=>({...d,
        subtitle:[d.area,d.source||d.manufacturer].filter(Boolean).join(" · "),
        hint:status(d)}));
      label=(this.recent?"本次新增 · ":"")+rows.length+" 台设备";
      const down=rows.filter(d=>flag(d)).length;
      if(down)label+=" · "+down+" 台有不可用项";
      noResult="没有设备记录";
    }
    this.rows=wait?[]:rows;
    this.$("count").textContent=wait||label;
    const chosen=this.rows.find(r=>r.id===this.picks[this.view])??this.rows[0];
    if(!chosen)this.detailOpen=false;
    if(chosen)this.picks[this.view]=chosen.id;
    const list=this.rows.map((d,i)=>(d.heading?'<h3 class="listHead">'+esc(d.heading)+'</h3>':"")+'<button class="item" data-index="'+i+'" aria-pressed="'+(chosen===d)+'">'+
      glyph(d)+'<span class="info"><span class="copy"><b>'+esc(d.name)+'</b><small>'+esc(d.subtitle)+'</small></span>'+
      (d.hint?'<span class="flag '+flag(d)+'">'+esc(d.hint)+'</span>':"")+'</span></button>').join("");
    const noRows=wait||((q||filtered)?"没有匹配结果":noResult);
    this.html("list",list||empty(noRows));
    if(chosen){
      if(tidy)detail=title(chosen)+tidyDetail(chosen,this.model,this.store);
      else if(inbox)detail=connectDetail(chosen,this.data,this.model);
      else if(byRoom){
        const preferred=(chosen.devices||[]).flatMap(d=>d.main.filter(e=>e.preferred).map(e=>({e,d})));
        const lamps=preferred.length?section("常用灯光")+sheet(preferred.map(({d,e})=>
          '<button class="line wide" data-jump="'+devices.indexOf(d)+'"><span>'+esc(e.name==="灯"||e.name==="灯光"?d.name:e.name)+
          '<small>'+esc(d.source)+'</small></span><span>'+esc(e.state)+'</span></button>').join(""))+section("全部设备"):"";
        const locate=chosen.orphans||chosen.id==="area."?"":'<button class="subAction" data-locate="room">在地图上查看</button>';
        detail=title(chosen)+locate+lamps+(chosen.orphans?
          sheet(orphans.map(e=>line(e.name,e.state,brand(e.platform))).join("")):
          sheet(chosen.devices.map(d=>'<button class="line" style="width:100%;text-align:start" data-jump="'+devices.indexOf(d)+'"><span>'+esc(d.name)+'<small>'+esc([d.source,d.suggestion?"建议归入"+d.suggestion:""].filter(Boolean).join(" · "))+'</small></span><span class="flag '+flag(d)+'">'+esc(status(d)||d.label)+'</span></button>').join("")))+
          (chosen.orphans?'<p class="note">这些项目没有关联设备。</p>':"");
      }else detail=deviceDetail(chosen);
    }else if(inbox&&!q)detail=empty("在 HA 中继续","在「设备与服务」中查看已发现的设备。");
    this.html("detail",detail);
    this.layout();
  }
  notices(){
    const box=this.$("alert"),err=this.errorText||"";
    const fresh=this.recent?.size||this.changes?.length||0;
    let note="",buttons="";
    const action=(id,name)=>'<button id="'+id+'">'+name+'</button>';
    if(this.recent||this.before){
      if(this.following){
        note="请在 HA 中完成接入。";
        buttons=action("checkReturn","现在核对");
      }else if(this.data.availability.devices!=="ready"||!this.changes&&!this.recent){
        note=this.data.availability.devices==="error"?"设备记录读取失败。":"正在核对设备记录…";
        if(this.data.availability.devices==="error")buttons=action("checkReturn","重试");
      }else if(fresh){
        note="新增 "+fresh+" 台设备。";
        if(!this.recent)buttons=action("seeChanges","查看新增");
        if(this.space.scene&&this.model.complete&&!this.space.loading&&!this.space.writing)buttons+=action("placeNew","预览新增点位");
      }else{
        note="未检测到新增设备。请在 HA 查看授权结果。";
        buttons=action("checkReturn","再次核对");
      }
      buttons+=action("endCheck",this.recent?"查看全部":"关闭");
    }
    box.hidden=!err&&!note;
    this.html("alert",esc([err,note].filter(Boolean).join(" "))+buttons);
  }
}
if(!customElements.get("home-device-family-panel"))customElements.define("home-device-family-panel",HomeDeviceCenter);
