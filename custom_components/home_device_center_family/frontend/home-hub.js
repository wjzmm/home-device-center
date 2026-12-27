// SPDX-License-Identifier: Apache-2.0
import { MeterNames, meterStyle } from "./meter-names.js?rev=111";
import { escapeText as esc } from "./inventory.js?rev=020";
import { markerIcon } from "./markers.js?rev=070";
import { utilityData } from "./utility-data.js?rev=110";
import { utilityCharts, utilityChartStyle } from "./utility-charts.js?rev=110";
import { homeNetwork, homeNetworkStyle, networkReading } from "./home-network.js?rev=112";

const glyph=d=>'<svg aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'"/></svg>';
const arrow=glyph("m9 6 6 6-6 6"),back=glyph("m15 6-6 6 6 6");
const locations=glyph("M3 4h18v16H3zM12 4v8m0 4v4m0-8h9");
const tune=glyph("M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0m6 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0");
const layers={numbers:"全屋状态",bills:"生活账单",network:"家庭网络",stars:"常用设备"};
const invalid=p=>["不可用","待核对","待上报","暂无状态"].includes(p.status);
const keyOK=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,160}$/.test(x);
const prefState=raw=>({
  shown:Object.keys(layers).filter(k=>!Array.isArray(raw?.shown)||raw.shown.includes(k)),
  stars:Array.isArray(raw?.stars)?[...new Set(raw.stars.filter(keyOK))].slice(0,12):null,
  metric:raw?.metric==="charge"?"charge":"usage"
});
const groupFilters={
  light:p=>p.group==="lights"&&p.lit,
  heat:p=>p.type==="heat",
  attention:invalid
};
const names={light:"亮着的灯",heat:"地暖",attention:"待关注",all:"图上设备",rooms:"全部房间"};
const action=(op,html,cls="",attrs="")=>'<button type="button" class="'+cls+'" data-hub="'+op+'" '+attrs+'>'+html+'</button>';
const line=(a,b="")=>'<div class="hhTop">'+a+b+'</div>';
const h2=title=>'<h2>'+esc(title)+'</h2>';
const lead=title=>'<h3>'+esc(title)+'</h3>';
const empty=t=>'<p class="hhNote">'+esc(t)+'</p>';
const backButton=()=>action("back",back+"家庭概览","hhLink hhBack");
const goAll=()=>action("all","图上设备"+arrow,"hhLink");
function tabs(metric){
  return '<div class="hhTabs" role="group" aria-label="账单趋势">'+["usage","charge"].map(k=>
    action(k,k==="usage"?"用量":"费用","","aria-pressed="+(metric===k))).join("")+'</div>';
}
export function deviceStatus(point){
  switch(point.status){
    case "开启":return point.lit&&point.brightness<1?"亮度 "+Math.round(point.brightness*100)+"%":"已开启";
    case "关闭":return "已关闭";
    case "待上报":return "等待更新";
    case "待核对":return "待确认";
    default:return point.status;
  }
}
function label(point,h){
  if(!invalid(point)&&point.group==="climate"){
    const t=h.states?.[point.id]?.attributes?.temperature;
    if(Number.isFinite(t)&&h.config?.unit_system?.temperature==="°C")return "设定 "+t+"°C";
  }
  return deviceStatus(point);
}
function preferred(placed){
  const ordered=[...placed].filter(p=>!invalid(p)&&keyOK(p.ref));
  const groups=new Set(),picked=[];
  for(const p of ordered){
    const key=p.room+"-"+p.group;if(groups.has(key))continue;
    groups.add(key);picked.push(p.ref);
    if(picked.length===3)break;
  }
  return picked;
}

// The home rail projects existing map points. No additional HA subscriptions,
// account lookups, scene execution or control logic live here.
export class HomeHub{
  constructor(space){
    this.space=space;
    this.el=space.q("#homeHub");
    this.demo=space.host.hasAttribute("offline-demo");
    this.rawMeters=()=>utilityData(space.host._hass?.states||{},space.host.data?.entities||[]);
    this.labels=new MeterNames(space.host,this.rawMeters,()=>{
      if(this.home&&space.visible&&space.scene&&this.el.isConnected)this.draw();
    },space.q("#meterNames"));
    this.reset();
  }
  get home(){return !this.tools}
  reset(){
    this.labels.reset();
    this.stop();this.tools=false;this.page="home";this.scope=this.config=this.storage=null;
    this.editor=this.bill=null;this.prefs=prefState();this.metric="usage";this.rows=[];
    this.el.replaceChildren();
  }
  stop(){
    this.labels.close();
    clearInterval(this.timer);this.timer=0;
    if(this.visibility)document.removeEventListener("visibilitychange",this.visibility);
  }
  clock(){
    if(this.timer)return;
    this.visibility=()=>{
      if(!document.hidden&&this.space.visible&&this.home&&this.space.scene&&
        (this.page==="network"||this.page==="home"))this.draw();
    };
    this.timer=setInterval(this.visibility,30000);
    document.addEventListener("visibilitychange",this.visibility);
  }
  scopePrefs(){
    const s=this.space;
    const id=JSON.stringify([s.host.user,!!s.current,s.scene.id]);
    if(this.scope===id)return;
    this.scope=id;this.editor=this.bill=null;this.page="home";
    this.key="home-device-family:dashboard:v1:"+id;
    this.storage=null;let value=null;
    try{
      if(!this.demo)this.storage=window.localStorage;
      const raw=this.storage?.getItem(this.key);
      if(raw&&raw.length<=4096)value=JSON.parse(raw);
    }catch{this.storage=null}
    this.prefs=prefState(value);this.metric=this.prefs.metric;
  }
  open(page){
    this.page=page;
    if(page!=="custom")this.editor=null;
    if(page!=="bill")this.bill=null;
    this.el.scrollTop=0;
    this.scrollToContent=["bill","network","custom","rooms","all","light","heat","attention"].includes(page);
    if(this.space.host.compact)this.space.q(".surface").scrollTop=0;
  }
  mode(tools){
    const s=this.space;
    if(s.draft||s.writing||s.studio.open)return;
    const resume=tools&&this.tools;
    this.tools=tools;this.open("home");s.expanded=false;
    if(resume){s.draw();return}
    if(!s.scene||!s.model)return;
    s.clearFilter();s.pick=null;s.section="placed";
    if(!tools)s.overviewMode();
    s.draw();
  }
  stars(){
    return this.prefs.stars??preferred(this.space.model.placed);
  }
  list(items){
    const s=this.space;
    this.rows=items;
    return '<div class="hhList">'+(items.map((p,i)=>{
      const state=label(p,s.host._hass);
      return action("select",'<span class="hhIcon'+(p.lit?' lit':'')+'">'+markerIcon(p)+'</span>'+
        '<span class="hhName">'+esc(p.name)+'</span><span class="hhValue'+(invalid(p)?' warn':p.lit?' active':'')+'">'+esc(state)+'</span>'+arrow,
        "hhRow",'data-order="'+i+'" aria-pressed="'+(p.id===s.pick)+'"');
    }).join("")||empty("还没有设备。"))+'</div>';
  }
  options(){
    const {shown,stars,metric}=this.editor;
    const toggle=(op,key,text,yes)=>action(op,'<span>'+esc(text)+'</span><i>'+(yes?"✓":"")+'</i>',"hhCheck",'data-key="'+key+'" aria-pressed="'+yes+'"');
    const choices=this.space.model.placed.filter(p=>keyOK(p.ref));this.rows=choices;
    return '<div class="hhEdit">'+line(h2("自定义首页"),action("cancel","取消","hhLink")+action("save","保存","hhLink"))+'</div>'+
      empty(this.storage?"仅在此浏览器生效。":"仅本次预览有效。")+
      '<section>'+lead("首页信息")+Object.entries(layers).map(([k,v])=>toggle("show",k,v,shown.includes(k))).join("")+'</section>'+
      '<section>'+line(lead("默认趋势"),tabs(metric))+'</section><section>'+line(lead("常用设备"),'<small>'+stars.length+' / 12</small>')+
      choices.map((p,i)=>toggle("star",i,p.name,stars.includes(p.ref))).join("")+
      (choices.length?"":empty("暂无可选设备。"))+'</section>';
  }
  content(){
    const s=this.space,h=s.host._hass,placed=s.model.placed,shown=this.prefs.shown;
    const network=detail=>homeNetwork(h.states,Date.now(),detail,this.demo);
    this.rows=[];
    if(this.page==="custom"&&this.editor)return this.options();
    const base=backButton();
    if(this.page==="network")return base+network(true);
    const source=()=>this.labels.project(this.rawMeters());
    if(this.page==="bill"){
      const found=source().find(m=>m.key===this.bill?.key&&m.ref===this.bill.ref);
      if(!found)return base+empty("账单有变，请返回重选。");
      return base+line(h2(found.name),tabs(this.metric))+
        (found.kind==="power"&&found.ref&&found.status!=="multiple"?action("rename",this.labels.state==="error"?"重新读取表名":"修改表名","hhLink hhMeter",this.labels.state==="loading"?"disabled":""):"")+
        utilityCharts([found],this.metric,true);
    }
    if(this.page==="rooms"){
      return base+line(h2("全部房间"),goAll())+'<div class="hhList">'+
        s.scene.rooms.map((r,i)=>action("room",'<span class="hhName">'+esc(r.name)+'</span><small>'+placed.filter(p=>p.room===i).length+' 项</small>'+arrow,"hhRow",'data-index="'+i+'"')).join("")+'</div>';
    }
    if(this.page==="room"&&s.room>=0){
      const inRoom=placed.filter(p=>p.room===s.room);
      return base+line(h2(s.scene.rooms[s.room].name),action("rooms",locations+"换房间","hhLink"))+
        this.list(inRoom);
    }
    if(Object.hasOwn(names,this.page)){
      const items=Object.hasOwn(groupFilters,this.page)?placed.filter(groupFilters[this.page]):placed;
      return base+line(h2(names[this.page]),action("rooms",locations+"全部房间","hhLink"))+
        (items.length?this.list(items):empty(({light:"没有开着的灯",attention:"没有需要处理的设备",heat:"图上还没有地暖"})[this.page]||"图上还没有设备"));
    }
    const meters=shown.includes("bills")?source():[];
    const due=meters.filter(m=>m.status==="ok"&&m.due>0).length;
    const numbers=[["light","亮着的灯"],["heat","地暖"],["attention","待关注"]].map(([k,v])=>
      action(k,"<b>"+placed.filter(groupFilters[k]).length+"</b><small>"+v+"</small>")).join("");
    const stars=this.stars().map(key=>placed.find(p=>p.ref===key)).filter(Boolean);
    return line(h2("家庭概览"),action("rooms",locations+"全部房间","hhLink")+
      action("custom",tune,"hhLink hhTune",'aria-label="自定义首页" title="自定义首页"'))+
      (shown.includes("numbers")?'<div class="hhNumbers">'+numbers+'</div>':"")+
      (shown.includes("bills")?'<section>'+line(lead("生活账单"),(due?'<small class="hhDue">'+due+' 项待缴</small>':"")+tabs(this.metric))+utilityCharts(meters,this.metric)+'</section>':"")+
      (shown.includes("network")&&networkReading(h.states)?'<section>'+network(false)+'</section>':"")+
      (shown.includes("stars")?'<section>'+line(lead("常用设备"),goAll())+(stars.length?this.list(stars):
        action("custom","选择常用设备","hhLink"))+'</section>':line(goAll()));
  }
  draw(){
    const s=this.space;
    if(!s.visible||!s.model||!s.scene||!s.host._hass?.user?.is_admin||!s.host.data?.connected)return;
    this.scopePrefs();
    const daily=this.home&&!s.draft&&s.section==="placed";
    s.q(".surface").classList.toggle("daily",daily);
    s.q(".inspector").hidden=daily;this.el.hidden=!daily||s.expanded;
    if(!daily){this.stop();return}
    this.clock();
    const focused=s.active&&s.layer===0;
    if(focused&&this.page!=="room"&&!Object.hasOwn(names,this.page))this.open("all");
    if(this.page==="room"&&s.room<0)this.open("home");
    let html;
    try{html=this.content()}catch{html=backButton()+empty("概览暂不可用，请刷新后重试。")}
    const surface=s.q(".surface"),scroll=surface.scrollTop;
    const focus=this.el.getRootNode().activeElement;
    const identity=b=>[b.dataset.hub,b.dataset.key,b.dataset.order,b.dataset.index].join("/");
    s.patch("#homeHub",html);
    if(focus?.dataset?.hub&&!focus.isConnected){
      [...this.el.querySelectorAll("[data-hub]")].find(b=>identity(b)===identity(focus))?.focus({preventScroll:true});
    }
    if(this.scrollToContent&&s.host.compact)surface.scrollTop=Math.max(0,s.q(".canvasWrap").offsetHeight-12);
    else surface.scrollTop=scroll;
    this.scrollToContent=false;
  }
  click(b){
    const s=this.space,host=s.host;
    if(!s.visible||!s.scene||!s.model||!host.data?.connected||!host._hass?.user?.is_admin||s.draft||s.writing)return;
    if(b.dataset.hub==="exit"){this.mode(false);return}
    if(!this.home||!this.el.contains(b))return;
    const {hub:cmd,key,order,index}=b.dataset;
    if(cmd==="rename"&&this.page==="bill"){this.labels.open();return}
    if(cmd==="select"){
      const p=this.rows[Number(order)];
      if(!p||!s.model.placed.includes(p))return;
      if(s.room!==p.room)s.focusRoom(p.room);
      else this.open("room");
      s.pick=p.id;s.layer=0;s.reveal=true;s.draw();return;
    }
    if(cmd==="room"){
      const i=Number(index);if(!s.scene.rooms[i])return;
      if(s.room!==i)s.focusRoom(i);else{this.open("room");s.draw()}
      return;
    }
    if(cmd==="back"||cmd==="cancel"){this.mode(false);return}
    if(cmd==="usage"||cmd==="charge"){
      if(this.editor)this.editor.metric=cmd;else this.metric=cmd;
      this.draw();return;
    }
    if(cmd==="custom"){
      this.open(cmd);
      const available=new Set(s.model.placed.map(p=>p.ref));
      this.editor={...this.prefs,shown:[...this.prefs.shown],stars:this.stars().filter(ref=>available.has(ref))};
    }else if(this.editor){
      const e=this.editor;
      if(cmd==="save"){
        const result=prefState(e);
        if(this.storage){
          try{this.storage.setItem(this.key,JSON.stringify(result))}
          catch{host.flash("无法保存本机设置。请检查浏览器存储。");return}
        }
        this.prefs=result;this.metric=result.metric;
        this.mode(false);return;
      }
      if(cmd==="show"&&Object.hasOwn(layers,key))e.shown=e.shown.includes(key)?e.shown.filter(k=>k!==key):[...e.shown,key];
      if(cmd==="star"){
        const ref=this.rows[Number(key)]?.ref;if(!keyOK(ref))return;
        if(e.stars.includes(ref))e.stars=e.stars.filter(x=>x!==ref);
        else if(e.stars.length>=12){host.flash("最多选择 12 个常用设备。");return}
        else e.stars.push(ref);
      }
    }else if(cmd==="bill"){
      const target=utilityData(host._hass.states,host.data.entities).find(m=>m.key===key);
      if(!target)return;
      this.open(cmd);this.bill={key,ref:target.ref};
    }else if(Object.hasOwn(names,cmd)||cmd==="network"){
      s.pick=null;this.open(cmd);
    }
    s.draw();
  }
}
export const hubStyle=utilityChartStyle+homeNetworkStyle+meterStyle+`
#space .surface.daily:not(.expanded){grid-template-columns:minmax(0,1fr) clamp(342px,33%,446px)}
#space #homeHub{min-height:0;min-width:0;overflow:auto;overscroll-behavior:contain;border-left:1px solid var(--line);padding:19px clamp(19px,2vw,34px) 30px;scrollbar-width:thin;background:var(--paper);--hhGreen:#146b59}
:host([dark]) #space #homeHub{--hhGreen:#86dec1}
#homeHub .hhTop{display:flex;gap:8px;align-items:center;min-height:37px}
#homeHub h2,#homeHub h3{flex:1;overflow-wrap:anywhere;margin:0;font-weight:610;letter-spacing:-.3px}
#homeHub h2{font-size:21px}#homeHub h3{font-size:16px}
#homeHub section{border-top:1px solid var(--line);padding:14px 0 11px}
#homeHub .hhTop+section{margin-top:12px}
#homeHub small,#homeHub .hhNote{font-size:13px;color:var(--muted)}
#homeHub small.hhDue{color:var(--hot);font-size:12px}
#homeHub .hhNote{line-height:1.6;margin:13px 0}
#homeHub .hhLink{min-height:39px;gap:5px;color:var(--hhGreen);font-weight:550;font-size:14px}
#homeHub .hhLink svg{width:17px;height:17px}
#homeHub .hhBack{margin-bottom:6px}#homeHub .hhTune{min-width:34px}#homeHub .hhTune svg{width:20px;height:20px}
#homeHub .hhNumbers{display:flex;padding:18px 0 21px}
#homeHub .hhNumbers button{align-items:flex-start;flex-direction:column;flex:1;gap:5px;border-right:1px solid var(--line);padding-left:6%}
#homeHub .hhNumbers button:first-child{padding-left:0}
#homeHub .hhNumbers button:last-child{border:0}
#homeHub .hhNumbers b{font-size:28px;line-height:1.15;font-weight:550;font-variant-numeric:tabular-nums}
#homeHub .hhTabs{border-radius:10px;background:var(--tile);display:flex;padding:3px}
#homeHub .hhTabs button{color:var(--muted);min-height:29px;font-size:13px;padding:0 11px;border-radius:8px}
#homeHub .hhTabs button[aria-pressed=true]{background:var(--paper);color:var(--ink);box-shadow:0 1px 3px #10201215;font-weight:570}
#homeHub .hhRow,#homeHub .hhCheck{display:flex;width:100%;text-align:start;align-items:center;min-height:57px;border-bottom:1px solid var(--line);gap:10px;font-size:14px}
#homeHub .hhCheck{min-height:45px;justify-content:space-between;overflow-wrap:anywhere}
#homeHub .hhCheck i{flex:none;width:21px;height:21px;border-radius:50%;display:grid;place-items:center;font-style:normal;background:var(--tile)}
#homeHub .hhCheck[aria-pressed=true] i{background:#196855;color:white}
#homeHub .hhName{flex:1;font-weight:520;overflow-wrap:anywhere}
#homeHub .hhValue{max-width:42%;color:var(--muted);overflow-wrap:anywhere;font-size:13px}
#homeHub .hhValue.warn{color:var(--hot)}
#homeHub .hhValue.active,#homeHub .hhRow[aria-pressed=true] .hhName{color:var(--hhGreen)}
#homeHub .hhRow[aria-pressed=true]{background:var(--soft);border-radius:10px}
#homeHub .hhRow:last-child{border-bottom:none}
#homeHub .hhRow>svg{width:15px;height:15px;color:var(--muted)}
#homeHub .hhIcon{display:grid;place-items:center;height:35px;width:35px;flex:none;border-radius:50%;background:var(--soft);color:var(--glyph)}
#homeHub .hhIcon.lit{background:var(--lit);color:var(--lamp)}
#homeHub .hhIcon svg{width:20px;height:20px}
#homeHub .hhEdit{position:sticky;top:-20px;padding:9px 0;background:var(--paper);z-index:1}
#homeHub .hhEdit button{min-width:43px}
#homeHub .hhNumbers button:hover b,#homeHub .hhRow:hover .hhName{color:var(--hhGreen)}
#space .daily .spMenu{display:none}
#space .daily .selection .ops [data-act=control]{color:var(--blue);background:var(--tint);font-size:15px;min-width:68px;font-weight:550}
@container space (min-width:345px){
  #space .daily .selection{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:18px;align-items:center}
  #space .daily .selection .spEntry:only-child{grid-column:1/-1}
  #space .daily .selection .ops{grid-row:1;grid-column:2;justify-content:flex-end;margin:0}
}
@container space (max-width:420px){
  #space .daily .selection{padding-inline:16px}
  #space .daily .selection .spEntry{gap:6px}
}
#space .daily:not(.expanded) .spNav button:is([data-act=less],[data-act=more]){display:none}
#space .daily .spTag{font-size:13px;box-shadow:0 3px 10px #1a231f26;border-radius:18px}
#space .daily .spTag:hover{background:#185e51;color:white}
#space .hhExit{min-height:38px;margin:5px 14px 0;color:var(--blue);justify-content:flex-start}
#space .hhExit svg{width:17px;height:17px}
:host([compact]) #space #homeHub{border-left:none;padding:14px 19px 38px;overflow:visible;flex:none}
:host([compact]) #homeHub .hhNumbers{padding:12px 0 16px}
:host([compact]) #space .daily:not(.expanded) .mapFrame{min-height:clamp(235px,35dvh,410px)}
:host([compact]) #space .daily .spTag{font-size:11px;padding:5px 7px}
:host([compact]) #management .hcCategories button{padding-inline:clamp(4px,1.55vw,12px);white-space:nowrap}
:host([compact]) #management{padding-inline:7px;gap:4px;flex-wrap:wrap}
:host([compact]) #management .hcAdd{margin-left:auto}
@media(max-width:380px){:host([compact]) #management .hcAdd svg{display:none}}
`;
