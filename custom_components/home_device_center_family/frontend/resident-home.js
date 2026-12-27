// SPDX-License-Identifier: Apache-2.0
import {escapeText as esc} from "./inventory.js";
import {ResidentMap} from "./resident-map.js";
import {markerIcon} from "./markers.js";
import {summary} from "./resident-capabilities.js";
import {HomePreferences,PersonalEditor,personalHome} from "./resident-personal.js";
import {snapshot,optionsFor,readBills} from "./resident-model.js";
import {utilityCharts,utilityChartStyle} from "./utility-charts.js";
import {homeNetwork,homeNetworkStyle,networkReading} from "./home-network.js";

const chevron='<svg class="next" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.5"/></svg>';
const icon=path=>'<svg class="symbol" viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const play=icon("M6 4v16l13-8z");
const back=icon("M15 5l-7 7 7 7");
const safeStorage=()=>{try{return window.localStorage}catch{return null}};
const empty=m=>'<p class="empty">'+m+'</p>';
const roomIcon=r=>{
  if(/厨房|餐/.test(r))return icon("M5 3v7a3 3 0 0 0 6 0V3m-3 0v18m10 0V3q-4 3-4 10h4");
  if(/卧|房间|儿童/.test(r))return icon("M3 20v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7m-18-3h18M5 11V6a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v5M8 9h2m4 0h2");
  if(/卫|浴/.test(r))return icon("M2 12h20M5 12V5a2 2 0 0 1 4 0M4 12l1 5q1 2 3 2h8q2 0 3-2l1-5M7 19v2m10-2v2");
  if(/客厅|起居/.test(r))return icon("M5 11V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4M7 14h10v-2a2 2 0 0 1 4 0v5q0 2-2 2H5q-2 0-2-2v-5a2 2 0 0 1 4 0zM6 19v2m12-2v2");
  return icon("M4 20V9l8-6 8 6v11h-6v-7h-4v7z");
};
const filters={lights:"灯光",attention:"待查看",events:"最近事件"};
const alert=icon("M12 3 2 20h20ZM12 9v4m0 3v.2");
const clock=icon("M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2");
const homeAdmin=h=>h.user.is_admin&&(!h.household||h.household.role==="admin");
const subline=s=>s?"<small>"+esc(s)+"</small>":"";
function row(p,i,context=false){
  const where=context&&!p.name.includes(p.roomName)?p.roomName:"";
  const event=p.meta.event&&p.meta.eventTime&&!p.unavailable;
  const text=event&&!p.bell?p.meta.rows[0]?.[1]:p.statusText;
  const caption=event&&!p.bell?p.statusText:where;
  const tint=p.lit?" lit":p.meta.issue?" trouble":"";
  return '<button class="listRow" data-item="'+i+'"><span class="rowIcon'+tint+'">'+markerIcon(p)+'</span>'+
    '<span class="rowTitle">'+esc(p.name)+subline(caption)+'</span><span class="rowStatus'+tint+'">'+esc(text)+'</span>'+chevron+'</button>';
}
function roomRow(r,i){
  const {on,attention}=summary(r.points);
  const reading=r.points.find(p=>p.meta.measurement==="temperature"&&!p.unavailable);
  const status=on.length?on.length+" 盏亮着":reading?reading.statusText:r.points.length+" 项";
  const note=attention.length?attention.length+" 项待查看":on.length&&reading?reading.statusText:"";
  return '<button class="listRow" data-room="'+i+'"><span class="rowIcon'+(on.length?' lit':'')+'">'+roomIcon(r.name)+'</span>'+
    '<span class="rowTitle">'+esc(r.name)+subline(note)+'</span>'+
    '<span class="rowStatus'+(on.length?' lit':'')+'">'+esc(status)+'</span>'+chevron+'</button>';
}
function overviewCounts(groups){
  const {lights,on,events,attention}=groups;
  const link=(key,symbol,text,tint="")=>'<button data-filter="'+key+'" class="'+tint+'">'+symbol+esc(text)+chevron+'</button>';
  let html="";
  if(lights.length)html+=link("lights",markerIcon({type:"lamp"}),on.length?on.length+" 盏灯亮着":
    lights.every(p=>!p.unavailable&&p.status==="关闭")?"灯已全关":"灯光",on.length?"lit":"");
  if(events.length)html+=link("events",clock,"最近事件");
  if(attention.length)html+=link("attention",alert,attention.length+" 项待查看","trouble");
  return html?'<div class="houseSummary">'+html+'</div>':"";
}
function capabilityDetail(point,choices){
  if(!point||point.scene)return "";
  const {rows,caption,help,event}=point.meta;
  const text=choices?"可控制":event||help||point.unavailable?"":"仅供查看";
  const lines=rows.filter(([key,value])=>value&&point.statusText!==value&&point.statusText!==key+" "+value);
  return '<div class="ability">'+(text?'<span>'+esc(text)+'</span>':"")+
    (caption&&caption!==point.statusText&&caption!=="设备状态"?'<span>'+esc(caption)+'</span>':"")+'</div>'+
    (lines.length?'<dl class="observations">'+lines.map(([key,value])=>'<div><dt>'+esc(key)+'</dt><dd>'+esc(value)+'</dd></div>').join("")+'</dl>':"")+
    (help?'<p>'+esc(help)+'</p>':"");
}
export class Home {
  constructor(root,session){
    this.root=root;this.session=session;this.hass=session.hass;this.room=null;this.view="rooms";this.metric="usage";
    this.bills=[];this.q=s=>root.querySelector(s);this.live=true;
  }
  async start(){
    this.prefs=new HomePreferences(this.session);
    const [snap]=await Promise.all([snapshot(this.hass,safeStorage()),this.prefs.load()]);
    if(!this.live)return;
    this.snap=snap;
    this.root.innerHTML='<style>'+utilityChartStyle+homeNetworkStyle+'</style>'+
      '<main id="resident"><section id="homeMap" aria-label="户型"></section>'+
      '<section class="roomPane"><nav id="dailyNav" aria-label="家庭"></nav><div id="roomList"></div></section></main>'+
      '<dialog id="deviceSheet" aria-labelledby="deviceTitle"></dialog>'+
      '<dialog id="personalSheet" aria-labelledby="personalTitle"></dialog>';
    this.personal=new PersonalEditor(this,this.q("#personalSheet"));
    this.map=new ResidentMap(this.q("#homeMap"),id=>this.openRoom(id),id=>this.choose(id));
    this.sheet=this.q("#deviceSheet");
    this.sheet.addEventListener("close",()=>{this.target=null;this.review=null;this.msg=null});
    this.sheet.addEventListener("cancel",e=>{if(this.busy)e.preventDefault()});
    this.listener=e=>this.click(e);
    this.root.addEventListener("click",this.listener);
    this.update();
    if(homeAdmin(this.hass)){
      this.reloadBills();
      this.interval=setInterval(()=>{if(!document.hidden)this.reloadBills()},120000);
    }
  }
  async reloadBills(){
    this.bills=await readBills(this.hass,this.snap.registry).catch(()=>[]);
    if(this.live)this.render();
  }
  update(){
    if(!this.live||!this.snap)return;
    this.home=this.snap.model();this.personal.check();this.render();
    if(this.sheet.open&&this.target&&!this.busy&&!this.msg)this.detail();
  }
  patch(el,markup){
    if(el._rendered===markup)return;
    const old=el.contains(document.activeElement)?[...el.querySelectorAll("button")].indexOf(document.activeElement):-1;
    el.innerHTML=markup;el._rendered=markup;
    if(old>=0)el.querySelectorAll("button")[old]?.focus({preventScroll:true});
  }
  openRoom(room){
    this.view="rooms";this.filter=null;this.room=room;this.render();
    this.scrollTop();
  }
  scrollTop(){
    this.q(".roomPane").scrollTop=0;
    if(this.q(".roomPane").getBoundingClientRect().top<0)this.q(".roomPane").scrollIntoView({block:"start"});
  }
  render(){
    const {scene,rooms,placed,scenes,items}=this.home;
    const groups=summary(items);
    const active=rooms.find(r=>r.id===this.room);
    if(!active)this.room=null;
    this.q("#homeMap").hidden=!scene;
    this.q("#resident").classList.toggle("plain",!scene);
    this.map.update(scene,placed,this.room,this.hass.states["sun.sun"]?.state==="below_horizon");
    const tabs=[["rooms",scene?"房间":"概览"]];
    if(scenes.length)tabs.push(["scenes","场景"]);
    if(homeAdmin(this.hass)){
      if(this.bills.length)tabs.push(["bills","账单"]);
      if(networkReading(this.hass.states))tabs.push(["network","网络"]);
    }
    if(!tabs.some(([k])=>k===this.view))this.view="rooms";
    this.q("#dailyNav").hidden=tabs.length===1;
    this.q("#resident").classList.toggle("overview",!scene&&this.view==="rooms"&&!active&&!this.filter);
    this.patch(this.q("#dailyNav"),tabs.length===1?'<h2>房间</h2>':tabs.map(([k,title])=>
      '<button data-tab="'+k+'" aria-pressed="'+(k===this.view)+'">'+title+'</button>').join(""));
    let html="";
    this.targets=[];
    if(this.view==="rooms"&&(active||this.filter)){
      this.targets=active?active.points:groups[this.filter];
      const title=active?active.name:filters[this.filter];
      html='<button data-up class="roomBack" aria-label="返回所有房间">'+back+esc(title)+'</button>'+
        (this.targets.map((p,i)=>row(p,i,!active)).join("")||empty(this.filter==="attention"?"没有待查看的设备":"暂无设备"));
    }else if(this.view==="rooms"){
      if(!rooms.length)html=empty("还没有可显示的设备");
      else{
        const {pins,rest,devices}=personalHome(this.home,this.prefs.value);
        this.targets=devices;
        const section=(title,rows,cls)=>rows.length?
          '<section class="'+cls+'"><h2>'+title+'</h2>'+rows.join("")+'</section>':"";
        const room=r=>roomRow(r,rooms.indexOf(r));
        const quick=section("快速查看",devices.map((p,i)=>row(p,i,true)),"personalQuick");
        const pinned=section("置顶房间",pins.map(room),"personalPins");
        const others=section(pins.length?"其他房间":"房间",rest.map(room),"personalRooms");
        html='<div class="personalTop">'+overviewCounts(groups)+this.personal.toolbar()+'</div>'+
          '<div class="houseColumns'+(quick?' split':'')+'">'+
          pinned+(pinned||rooms.length>4?quick+others:others+quick)+'</div>';
      }
    }else if(this.view==="scenes"){
      this.targets=scenes;
      html=scenes.map((p,i)=>'<button class="listRow" data-item="'+i+'"><span class="rowIcon">'+play+'</span><span class="rowTitle">'+esc(p.name)+'</span>'+chevron+'</button>').join("");
    }else if(this.view==="bills"){
      const item=this.bills.find(x=>x.key===this.bill);
      html='<div class="billTop">'+(item?'<button data-bills>'+back+esc(item.name)+'</button>':'<h2>生活账单</h2>')+
        '<div class="metrics">'+["usage","charge"].map(k=>'<button data-metric="'+k+'" aria-pressed="'+(k===this.metric)+'">'+(k==="usage"?"用量":"费用")+'</button>').join("")+
        '</div></div>'+utilityCharts(item?[item]:this.bills,this.metric,!!item);
    }else if(this.view==="network")html=homeNetwork(this.hass.states,Date.now(),true,true);
    this.patch(this.q("#roomList"),html);
  }
  click(event){
    const b=event.target.closest("button");if(!b||b.disabled||!this.live)return;
    const d=b.dataset;
    if(d.tab){this.view=d.tab;this.filter=null;this.room=null;this.bill=null;this.render();this.scrollTop()}
    if(d.editHome!=null)this.personal.open();
    if(d.later!=null){this.personal.later=true;this.render()}
    if(Object.hasOwn(filters,d.filter)){this.filter=d.filter;this.room=null;this.render();this.scrollTop()}
    if(d.room!=null)this.openRoom(this.home.rooms[Number(d.room)]?.id??null);
    if(d.up!=null)this.openRoom(null);
    if(d.item!=null)this.choose(this.targets[Number(d.item)]?.id);
    if(d.metric){this.metric=d.metric;this.render()}
    if(d.hub==="bill"||d.bills!=null){this.bill=d.key;this.render()}
    if(!this.sheet.open||!this.sheet.contains(b)||this.busy)return;
    if(d.dismiss!=null){this.sheet.close();return}
    if(d.cancel!=null){this.review=null;this.detail()}
    if(d.option!=null){
      const c=optionsFor(this.home,this.target);
      const item=c?.commands.find(x=>x.key===d.option);if(!item||c.token!==this.offered)return;
      this.review={key:item.key,token:c.token,until:Date.now()+30000};
      this.detail();
    }
    if(d.send!=null&&event.isTrusted)this.send();
  }
  choose(id){
    if(!id||this.sheet.open||this.busy)return;
    this.target=id;this.review=this.msg=null;this.detail();this.sheet.showModal();
  }
  detail(){
    const point=[...this.home.items,...this.home.scenes].find(p=>p.id===this.target);
    const choices=point&&optionsFor(this.home,this.target);
    this.offered=choices?.token;
    const state=point?.statusText;
    const heading='<div class="sheetTop"><span>'+esc(point?.roomName||"")+'</span><button data-dismiss '+(this.busy?"disabled":"")+'>完成</button></div>'+
      '<h2 id="deviceTitle">'+esc(point?.name||"设备不可用")+'</h2>';
    let content=this.msg||this.busy?'<p role="status">'+esc(this.msg||"正在发送…")+'</p>':"";
    if(!content&&this.review){
      const item=choices?.commands.find(x=>x.key===this.review.key);
      if(!item||this.review.token!==choices.token||Date.now()>this.review.until)content='<p role="alert">状态有变，请重新选择。</p><button data-cancel>返回</button>';
      else content='<h3>'+esc(item.label)+(item.data.temperature!=null?" 至 "+item.data.temperature+esc(this.hass.config.unit_system.temperature):"")+'</h3>'+
        '<small>'+esc(point.id)+'</small><p>'+(point.scene?'场景可能同时操作多台设备。':'确认后会操作真实设备，可能触发自动化。')+'</p>'+
        '<div class="sheetButtons"><button data-cancel>取消</button><button data-send>确认执行</button></div>';
    }
    if(!content){
      content=(state?'<p class="reading">'+esc(state)+'</p>':"")+capabilityDetail(point,choices)+(choices?
        '<div class="sheetButtons">'+choices.commands.map(o=>'<button data-option="'+o.key+'">'+esc(o.label)+'</button>').join("")+'</div>':
        point&&!point.scene?"":'<p>当前无法操作</p>');
    }
    this.patch(this.sheet,heading+content);
  }
  async send(){
    const review=this.review;
    if(!review||this.busy||!this.live)return;
    this.busy=true;this.detail();let sent=false;
    try{
      await Promise.all([this.session.check(),this.snap.refresh()]);
      if(!this.live||!this.sheet.open||this.review!==review||Date.now()>review.until)throw Error();
      const opts=optionsFor(this.snap.model(),this.target);
      const cmd=opts?.commands.find(x=>x.key===review.key);
      if(!cmd||opts.token!==review.token)throw Error();
      sent=true;
      await this.session.call(cmd.domain,cmd.service,cmd.data);
      this.msg="指令已提交，请查看设备状态。";
    }catch(e){
      this.msg=["unauthorized","forbidden"].includes(e.code)?"此账号没有操作权限。":sent?"未能确认结果，请先检查设备。":"状态有变，未发送指令。";
    }finally{
      this.busy=false;this.review=null;
      if(this.live&&this.sheet.open)this.detail();
    }
  }
  destroy(){
    this.live=false;clearInterval(this.interval);
    if(this.listener)this.root.removeEventListener("click",this.listener);
    this.personal?.dialog.close();this.sheet?.close();this.map?.destroy();this.root.replaceChildren();
  }
}
