// SPDX-License-Identifier: Apache-2.0
import { escapeText as esc } from "./inventory.js?rev=020";
import { composeStyle } from "./rule-compose.js?rev=112";
import { RuleDesk, rowTools, deskTools, deskStyle } from "./rule-desk.js?rev=112";
import { RuleWizard, ruleShelf } from "./rule-wizard.js?rev=112";
import { ruleStyle } from "./rule-style.js?rev=112";
import { icon } from "./icons.js?rev=020";

// Only project the four state domains needed by this screen. Never evaluate a
// condition or infer an execution from last_changed or last_updated.
const kinds={
  automation:{name:"规则",page:"/config/automation/dashboard",path:"M6 4h4v4H6zM14 16h4v4h-4zM8 8v5q0 5 6 5M8 10h6q4 0 4-4V4m-3 3 3-3 3 3"},
  scene:{name:"场景",page:"/config/scene/dashboard",path:"M11 3q1 8 8 9-7 1-8 9Q10 13 3 12q7-1 8-9ZM18 2v5m-2.5-2.5h5"},
  script:{name:"脚本",page:"/config/script/dashboard",path:"m8 6-6 6 6 6m8-12 6 6-6 6M14 3l-4 18"},
  schedule:{name:"日程",page:"/config/helpers",path:"M4 5h16v15H4zM8 3v4m8-4v4M4 10h16M8 14h2m3 0h3m-8 3h2"}
};
const sortNames=new Intl.Collator("zh-CN",{numeric:true,sensitivity:"base"});
const normalize=s=>s.normalize("NFKC").toLowerCase().replace(/[\s_·-]/gu,"");
const enabled=h=>h?.user?.is_admin===true&&!!h.user.id&&h.connection?.connected!==false;

function timestamp(s){
  if(typeof s!=="string"||s.length>40)return null;
  // Require an explicit zone. Avoid parser-dependent conversion of names,
  // numbers, local times or impossible dates into spurious run records.
  const match=/^(\d{4})-(\d\d)-(\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.exec(s);
  if(!match)return null;
  const [,y,m,d]=match,ms=Date.parse(s);
  return Number.isFinite(ms)&&Number(d)<=new Date(Date.UTC(+y,+m,0)).getUTCDate()?ms:null;
}
function statusOf(domain,state,n){
  if(state==="unavailable")return "不可用";
  if(domain==="scene"){
    if(timestamp(state)!=null)return "已激活过";
    if(state==="unknown")return "暂无记录";
  }else if(state==="on"||state==="off"){
    if(domain==="schedule")return state==="on"?"时段内":"时段外";
    if(domain==="script")return state==="on"?"运行中":"空闲";
    if(state==="off")return "已停用";
    return Number.isSafeInteger(n)&&n>0?"运行中":"已启用";
  }
  return "状态未知";
}

export function routineRows(states){
  const rows=[];
  if(!states||typeof states!=="object")return rows;
  for(const id of Object.keys(states)){
    const domain=id.split(".",1)[0];
    if(!Object.hasOwn(kinds,domain)||id.length>255||!/^\w+\.[\p{L}\p{N}_]+$/u.test(id))continue;
    const e=states[id];
    if(!e||typeof e!=="object"||e.entity_id!=null&&e.entity_id!==id)continue;
    const a=e.attributes||{},kind=kinds[domain],schedule=domain==="schedule";
    const raw=typeof a.friendly_name==="string"?a.friendly_name.slice(0,240):"";
    const name=raw.replace(/[\p{Cc}\p{Cf}]/gu," ").trim()||id;
    const status=statusOf(domain,e.state,a.current);
    const last=schedule?null:timestamp(domain==="scene"?e.state:a.last_triggered);
    const next=schedule&&["on","off"].includes(e.state)?timestamp(a.next_event):null;
    const attention=status==="不可用"||status==="状态未知";
    rows.push({id,name,domain,status,last,next,attention,
      search:normalize([name,id,kind.name,status].join(" "))});
  }
  return rows.sort((a,b)=>(b.last??-Infinity)-(a.last??-Infinity)||sortNames.compare(a.name,b.name)||sortNames.compare(a.id,b.id));
}

export function filterRoutines(rows,domain,filter,query,now=Date.now()){
  const words=query.trim().split(/\s+/u).map(normalize);
  return rows.filter(r=>{
    if(domain!=="all"&&domain!==r.domain||!words.every(word=>r.search.includes(word)))return false;
    switch(filter){
      case "recent":return r.last!==null&&r.last<=now&&r.last>=now-86400000;
      case "running":return r.status==="运行中";
      case "disabled":return r.status==="已停用";
      case "attention":return r.attention;
      default:return true;
    }
  });
}

function clock(zone){
  const options={year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"};
  let format;
  try{format=new Intl.DateTimeFormat("zh-CN",{...options,timeZone:zone||undefined})}
  catch{format=new Intl.DateTimeFormat("zh-CN",options)}
  return {zone:format.resolvedOptions().timeZone,format:ms=>format.format(ms)};
}
function glyph(kind){
  return '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="'+kind.path+'"/></svg>';
}
function controls(){
  const choices=[["all","全部"],...Object.entries(kinds).map(([key,k])=>[key,k.name])];
  return '<div class="rtWrap">'+ruleShelf()+deskTools()+
    '<div class="rtTop"><div class="rtTypes" role="group" aria-label="自动化类型">'+
    choices.map(([key,label])=>'<button type="button" data-kind="'+key+'">'+label+'</button>').join("")+
    '</div><div class="rtTools"><label>'+icon("search")+
    '<input id="rtSearch" type="search" placeholder="搜索名称" aria-label="搜索自动化" autocomplete="off" maxlength="120"></label>'+
    '<select id="rtFilter" aria-label="筛选自动化"><option value="all">全部状态</option>'+
    '<option value="recent">近 24 小时触发</option><option value="running">运行中</option>'+
    '<option value="disabled">已停用</option><option value="attention">状态异常</option></select></div></div>'+
    '<div class="rtSummary"><small id="rtCount" role="status"></small><span id="rtLink"></span></div>'+
    '<div id="rtList"></div></div>';
}
function nativeLink(domain){
  const {page,name}=kinds[domain==="all"?"automation":domain];
  const label=domain==="schedule"?"辅助元素":name;
  return '<a href="'+page+'" target="_blank" rel="noopener noreferrer">在 HA 查看'+label+icon("arrow")+'</a>';
}
function row(item,open,time,now,demo){
  const {id,domain,name,status,last,next,attention}=item;
  const k=kinds[domain],schedule=domain==="schedule";
  const nextKnown=next!==null&&next>now;
  const label=schedule?"下次变化":domain==="scene"?"上次激活":"上次触发";
  const reading=schedule?(nextKnown?time.format(next):"暂无时间"):
    last===null?"暂无记录":last>now?"时间待核对":time.format(last);
  const dated=schedule?nextKnown:last!==null&&last<=now;
  const tone=attention?"warn":status==="已启用"||status==="运行中"||status==="时段内"?"good":"";
  const detail=open?'<div class="rtBody">'+
    '<p>'+esc(label+" · "+reading)+(dated?" · "+esc(time.zone):"")+'</p>'+
    '<details><summary>实体 ID</summary><p class="rtId">'+esc(id)+'</p></details>'+
    (domain==="automation"||domain==="script"?'<p>已触发的动作可能尚未完成。</p>':"")+
    (domain==="automation"?rowTools(id):!demo?nativeLink(domain):"")+'</div>':"";
  const sub=open||(schedule?!nextKnown:last===null)?"":" · "+label+" "+reading;
  return '<div class="rtRow"><button type="button" data-routine="'+esc(id)+'" aria-expanded="'+open+'">'+
    '<span class="rtSymbol">'+glyph(k)+'</span><span class="rtName"><b>'+esc(name)+'</b>'+
    '<small>'+esc(k.name+sub)+'</small></span><span class="rtStatus '+tone+'">'+esc(status)+'</span>'+
    icon("forward")+'</button>'+detail+'</div>';
}

export class Routines{
  constructor(el,host){
    this.el=el;
    this.host=host;
    this.wizard=new RuleWizard(host);
    this.desk=new RuleDesk(host,this.wizard);
    this.q=selector=>this.el.querySelector(selector);
    this.reset();
    el.addEventListener("input",e=>{if(e.target.id==="rtSearch")this.changed()});
    el.addEventListener("change",e=>{if(e.target.id==="rtFilter")this.changed()});
    el.addEventListener("click",e=>{
      const b=e.target.closest("button");
      if(!b||this.el.hidden)return;
      if(b.dataset.desk)return this.desk.open(b.dataset.desk,b.dataset.for||"",this.q("#riPanel"),this.q("#rwEditor"));
      if(b.dataset.newRule)return this.wizard.start(b.dataset.newRule,this.q('#rwEditor'));
      const {kind,routine,clear}=b.dataset;
      if(kind==="all"||Object.hasOwn(kinds,kind)){
        this.kind=kind;
        this.q("#rtFilter").value="all";
        this.changed();
      }else if(clear!=null){
        this.kind="all";this.q("#rtSearch").value="";this.q("#rtFilter").value="all";
        this.changed();this.q("#rtSearch").focus();
      }else if(routine){
        this.open=this.open===routine?null:routine;
        this.render();
        this.q('[aria-expanded="true"]')?.parentElement?.scrollIntoView({block:"nearest"});
      }
    });
  }
  reset(){
    this.desk.close();this.wizard.clear();
    this.el.hidden=true;
    this.el.replaceChildren();
    this.kind="all";
    this.open=this.owner=this.html=this.link=this.clock=this.zone=null;
    this.rows=[];
  }
  hide(){this.desk.close();this.wizard.clear();this.el.hidden=true}
  memberStart(template,id){
    const row=this.wizard.devices().people.find(p=>p.id===id);
    if(!row)return false;
    this.wizard.start(template,this.q("#rwEditor"),{member:row.key});
    return true;
  }
  show(hass){
    if(!enabled(hass)){this.reset();return}
    if(hass.user.id!==this.owner){
      this.reset();
      this.owner=hass.user.id;
      this.el.innerHTML=controls();
    }
    const zone=typeof hass.config?.time_zone==="string"?hass.config.time_zone:"";
    if(this.zone!==zone){this.zone=zone;this.clock=clock(zone)}
    this.rows=routineRows(hass.states);
    this.el.hidden=false;
    this.desk.check();this.wizard.check();
    this.render();
  }
  changed(){
    this.open=null;
    this.el.scrollTop=0;
    this.render();
  }
  render(){
    if(this.el.hidden)return;
    const query=this.q("#rtSearch").value,filter=this.q("#rtFilter").value;
    const now=Date.now(),rows=filterRoutines(this.rows,this.kind,filter,query,now);
    const el=this.q("#rtList"),demo=this.host.hasAttribute("offline-demo");
    for(const b of this.el.querySelectorAll("button[data-kind]"))
      b.setAttribute("aria-pressed",String(this.kind===b.dataset.kind));
    this.q("#rtCount").textContent=rows.length+" 项 · 只读";
    const link=demo?"":nativeLink(this.kind);
    if(link!==this.link){this.q("#rtLink").innerHTML=link;this.link=link}
    if(!rows.some(r=>r.id===this.open))this.open=null;
    const html=rows.map(r=>row(r,r.id===this.open,this.clock,now,demo)).join("")||
      (query||filter!=="all"||this.kind!=="all"?'<div class="empty">没有符合条件的项目<br><button type="button" data-clear>清除筛选</button></div>':
        '<div class="empty"><b>暂无自动化记录</b></div>');
    if(this.html===html)return;
    const active=this.host.shadowRoot?.activeElement?.dataset?.routine;
    const top=this.el.scrollTop;
    this.html=html;el.innerHTML=html;
    if(active)for(const b of el.querySelectorAll("[data-routine]")){
      if(b.dataset.routine===active){b.focus({preventScroll:true});break}
    }
    this.el.scrollTop=top;
  }
}

export const routineStyle=deskStyle+composeStyle+ruleStyle+`
#routines{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;background:var(--paper);scroll-padding-bottom:20px}
#routines .rtWrap{max-width:980px;margin:0 auto;padding:25px clamp(18px,4vw,52px) max(30px,env(safe-area-inset-bottom))}
#routines .rtTop,#routines .rtTypes,#routines .rtTools,#routines .rtTools label,#routines .rtSummary{display:flex;align-items:center}
#routines .rtTop{gap:12px;justify-content:space-between;flex-wrap:wrap}
#routines .rtTypes{background:var(--tile);border-radius:12px;padding:3px;gap:2px}
#routines .rtTypes button{min-height:36px;flex:1;padding:0 13px;border-radius:9px;font-size:14px;color:var(--muted);white-space:nowrap;font-weight:550}
#routines .rtTypes button[aria-pressed=true]{background:var(--paper);color:var(--ink);box-shadow:0 1px 3px #0a1e451b}
#routines .rtTools{gap:8px;max-width:100%}
#routines .rtTools label{min-width:0;flex:1;gap:8px;min-height:41px;padding-left:11px;border:1px solid transparent;background:var(--soft);border-radius:11px;color:var(--muted)}
#routines .rtTools label:focus-within{background:var(--paper);border-color:var(--blue)}
#routines .rtTools svg{width:18px}
#routines .rtTools input{font-size:15px;width:166px;flex:1;background:transparent;outline:0;border:none;color:var(--ink);height:38px;padding:0 8px 0 0}
#routines .rtTools select{min-height:41px;padding:0 9px;font-size:14px;border:1px solid var(--line);border-radius:10px;background:var(--paper);max-width:48%}
#routines .rtSummary{min-height:55px;justify-content:space-between;gap:4px;margin:0 2px}
#routines a{font-size:14px;font-weight:510}
#routines a svg{width:16px}
#routines .rtRow{border-top:1px solid var(--line)}
#routines .rtRow button{width:100%;min-height:76px;gap:14px;text-align:start;padding:10px 4px}
#routines .rtSymbol{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;flex:none;color:var(--glyph);background:var(--tile)}
#routines .rtRow button[aria-expanded=true] .rtSymbol{color:var(--blue);background:var(--tint)}
#routines .rtRow button>svg{width:16px;color:var(--muted)}
#routines .rtRow button[aria-expanded=true]>svg{transform:rotate(90deg)}
#routines .rtName{min-width:0;flex:1}
#routines .rtName b{display:block;font-size:16px;font-weight:560;overflow-wrap:anywhere}
#routines .rtName small{display:block;margin-top:3px;font-variant-numeric:tabular-nums}
#routines .rtStatus{color:var(--muted);font-weight:500;font-size:14px;flex:none}
#routines .rtStatus.good{color:#14735f}
:host([dark]) #routines .rtStatus.good{color:#82d6bb}
#routines .rtStatus.warn{color:var(--hot)}
#routines .rtBody{overflow-wrap:anywhere;font-size:14px;color:var(--muted);line-height:1.7;background:var(--soft);border-radius:13px;margin:0 0 15px 58px;padding:13px 18px}
#routines .rtBody summary{cursor:pointer;padding:8px 0;width:fit-content}
#routines .rtId{font:13px/1.7 ui-monospace,monospace;margin:4px 0}
#routines [data-clear]{min-height:44px;color:var(--blue)}
@media(hover:hover){#routines .rtRow button:hover b,#routines .rtTypes button:hover{color:var(--blue)}}
:host([compact]) #routines .rtWrap{padding:16px 15px 36px}
:host([compact]) #routines .rtTypes,:host([compact]) #routines .rtTools{width:100%}
:host([compact]) #routines .rtTypes button{padding:0 6px;min-height:39px}
:host([compact]) #routines .rtRow button{gap:9px;padding:11px 0}
:host([compact]) #routines .rtName b,:host([compact]) #routines .rtTools input{font-size:16px}
:host([compact]) #routines .rtSymbol{width:34px;height:34px;border-radius:10px}
:host([compact]) #routines .rtBody{margin-left:0}
:host([compact]) #routines .rtSummary{min-height:46px}
:host([compact]) #routines .rtSummary small,:host([compact]) #routines .rtName small{font-size:12px}
:host([compact]) #routines .rtStatus,:host([compact]) #routines .rtSummary a{font-size:13px}
`;
