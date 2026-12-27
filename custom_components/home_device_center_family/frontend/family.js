// SPDX-License-Identifier: Apache-2.0
import { escapeText as esc } from "./inventory.js?rev=020";
import { icon } from "./icons.js?rev=020";

// Use the existing session's person attributes. Do not look up HA users,
// retain tracker identifiers, infer physical locations or load avatar URLs.
const safeId=s=>typeof s==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(s);
const validPerson=s=>typeof s==="string"&&/^person\.[\p{L}\p{N}_]{1,248}$/u.test(s);
const cleanName=s=>typeof s==="string"?s.replace(/[\p{Cc}\p{Cf}]/gu," ").trim().slice(0,100):"";
const normalize=s=>s.normalize("NFKC").replace(/\s+/gu,"").toLowerCase();
const sorter=new Intl.Collator("zh-CN",{numeric:true,sensitivity:"base"});
const validAlias=s=>typeof s==="string"&&s.length<=32&&s===s.trim()&&!/[\p{Cc}\p{Cf}]/u.test(s);
const allowed=h=>h?.user?.is_admin===true&&!!h.user.id&&h.connection?.connected===true;
const base="/config/person";
const prefix="home-device-family:member-alias:v1:";

export function familyRows(states){
  const rows=[],counts=new Map();
  for(const id of Object.keys(states||{})){
    if(!validPerson(id))continue;
    const state=states[id];
    if(!state||typeof state!=="object"||state.entity_id!=null&&state.entity_id!==id)continue;
    const a=state.attributes||{};
    const uid=safeId(a.id)?a.id:null;
    const name=cleanName(a.friendly_name)||"未命名成员";
    const sources=a.device_trackers;
    const count=Array.isArray(sources)&&sources.length<=256&&
      Array.from(sources).every(s=>typeof s==="string"&&/^device_tracker\.[\p{L}\p{N}_]{1,240}$/u.test(s))?
      new Set(sources).size:null;
    const online=["home","not_home"].includes(state.state)&&!a.restored;
    const kind=count===0?"unlinked":count&&online?"ready":"check";
    const status=kind==="ready"?"可用于联动":kind==="unlinked"?"未设定位":
      count===null?"定位配置待核对":state.state==="unavailable"?"状态不可用":"等待有效状态";
    if(uid)counts.set(uid,(counts.get(uid)||0)+1);
    rows.push({id,name,uid,count,kind,status,editable:a.editable===true?true:a.editable===false?false:null});
  }
  for(const r of rows){
    if(counts.get(r.uid)!==1)r.uid=null;
    r.path=r.uid&&r.editable===true?base+"/edit/"+r.uid:base;
  }
  return rows.sort((a,b)=>sorter.compare(a.name,b.name)||sorter.compare(a.id,b.id));
}

function shell(){
  return '<div class="fmWrap"><div class="fmHeader"><h2>家庭成员</h2>'+
    '<button type="button" data-fm="add">'+icon("discover")+'添加成员</button></div>'+
    '<div class="fmTools"><label>'+icon("search")+
    '<input id="fmSearch" type="search" placeholder="搜索姓名或备注" aria-label="搜索家庭成员" autocomplete="off" maxlength="100"></label>'+
    '<select id="fmFilter" aria-label="筛选家庭成员"><option value="all">全部成员</option>'+
    '<option value="ready">可用于联动</option><option value="unlinked">未设定位</option>'+
    '<option value="check">待核对</option></select></div>'+
    '<p role="status" id="fmCount"></p><div id="fmList"></div>'+
    '<p id="fmMsg" role="status"></p>'+
    '<p class="fmFoot">家庭成员用于回家、离家联动。登录账号和访问权限在 HA 中单独管理。设置定位前，请先征得成员同意。</p>'+
    '<dialog id="fmEditor" aria-labelledby="fmTitle"></dialog></div>';
}
const btn=(act,label,n="")=>'<button type="button" data-fm="'+act+'" data-index="'+n+'">'+label+'</button>';
const link=(url,text)=>'<a href="'+url+'" target="_blank" rel="noopener noreferrer">'+text+icon("arrow")+'</a>';
function details(row,n,demo){
  const intro=row.kind==="ready"?"已设置 "+row.count+" 个定位来源。创建联动前，请在 HA 中确认定位更新正常。":
    row.kind==="unlinked"?"没有设置定位来源。取得成员同意后，将已接入 HA 的手机或其他定位设备关联到该成员。":
    row.count===null?"无法确认定位配置。请在 HA 的人员页面检查。":
    "已设置 "+row.count+" 个定位来源，当前没有可用于回家或离家联动的状态。请检查设备上报。";
  const guidance=row.editable===false?"成员由 YAML 管理，请在原配置中修改。":
    row.path===base?"在 HA 人员列表选择该成员，核对姓名和定位设备。":"在 HA 编辑姓名或定位设备，保存后返回这里核对。";
  return '<div class="fmDetail"><p>'+intro+'</p><p>'+guidance+'</p><div class="fmLinks">'+
    (row.kind==="ready"?btn("arrive","回家联动",n)+btn("leave","离家联动",n):"")+
    (row.uid?btn("alias","本机备注",n):"")+
    (demo?"":link(row.path,row.path===base?"查看 HA 人员":"在 HA 编辑"))+'</div></div>';
}
function renderMember(row,n,open,demo){
  return '<div class="fmItem"><button type="button" class="fmRow" aria-expanded="'+open+'" data-index="'+n+'" data-fm="expand">'+
    '<span class="fmAvatar">'+icon("account")+'</span><span class="fmName">'+esc(row.alias||row.name)+
    (row.alias?'<small>'+esc(row.name)+'</small>':"")+'</span><span class="fmFlag '+row.kind+'">'+row.status+'</span>'+
    icon("forward")+'</button>'+(open?details(row,n,demo):"")+'</div>';
}
function addDialog(demo){
  return '<div class="fmModal"><h2 id="fmTitle">添加家庭成员</h2>'+
    '<ol><li>先检查现有人员，避免重复添加。</li><li>在 HA 人员页点「添加人员」，填写姓名。</li>'+
    '<li>如需回家与离家联动，请先取得成员同意，再选择其定位设备。保存后返回查看。</li></ol>'+
    '<p>成员无需拥有 HA 登录权限。新增人员时请留意账号选项。</p>'+
    (demo?'<p>离线演示不会打开 HA。</p>':"")+
    '<div class="fmActions">'+btn("close","返回")+(demo?"":link(base,"前往 HA 人员"))+'</div></div>';
}
function aliasDialog(row,local){
  return '<div class="fmModal"><h2 id="fmTitle">本机备注</h2><p>HA 姓名 · '+esc(row.name)+'</p>'+
    '<label>成员备注<input id="fmAlias" type="text" maxlength="32" aria-label="成员备注" autocomplete="off" placeholder="留空恢复原名"></label>'+
    '<p>'+(local?"备注仅保存在此浏览器当前账号的成员列表。共用浏览器时请留意隐私。":"备注仅在本次成员页面有效。")+
    '不会修改 HA 的人员、权限或自动化。</p><p id="fmError" role="alert"></p>'+
    '<div class="fmActions">'+btn("close","取消")+btn("save","保存备注")+'</div></div>';
}

export class Family{
  constructor(el,host){
    this.el=el;this.host=host;el.classList.add("fmRoot");
    this.q=id=>el.querySelector("#"+id);
    this.reset();
    el.addEventListener("input",e=>{if(e.target.id==="fmSearch")this.filter()});
    el.addEventListener("change",e=>{if(e.target.id==="fmFilter")this.filter()});
    el.addEventListener("click",e=>{
      const button=e.target.closest("button[data-fm]");
      if(button&&!this.el.hidden)this.click(button.dataset.fm,button.dataset.index);
    });
  }
  reset(){
    if(this.owner)this.close();
    this.owner=this.conn=this.storage=this.open=this.editing=null;
    this.el.replaceChildren();this.el.hidden=true;
    this.rows=[];this.visible=[];this.aliases=new Map();
    this.html=null;
  }
  hide(){if(this.owner)this.reset();else this.el.hidden=true}
  show(hass){
    if(!allowed(hass)){this.hide();return}
    if(this.owner!==hass.user.id||this.conn!==hass.connection){
      this.reset();
      this.owner=hass.user.id;this.conn=hass.connection;
      this.demo=this.host.hasAttribute("offline-demo");
      this.el.innerHTML=shell();
      this.q("fmEditor").oncancel=e=>{e.preventDefault();this.close()};
      if(!this.demo&&safeId(this.owner)){
        try{this.storage=window.localStorage}catch{}
      }
    }
    this.el.hidden=false;
    this.loaded=!!hass.states&&typeof hass.states==="object";
    this.rows=familyRows(hass.states);
    for(const r of this.rows){
      if(!r.uid)continue;
      if(!this.aliases.has(r.uid)){
        let alias="";
        if(this.storage)try{alias=this.storage.getItem(this.key(r.uid))||""}catch{this.storage=null}
        this.aliases.set(r.uid,validAlias(alias)?alias:"");
      }
      r.alias=this.aliases.get(r.uid);
    }
    if(this.editing&&!this.rows.some(r=>r.id===this.editing.id&&r.uid===this.editing.uid&&r.name===this.editing.name)){
      this.close();this.q("fmMsg").textContent="成员信息已变化，请重新选择。";
    }
    this.render();
  }
  key(uid){return prefix+this.owner+":"+uid}
  filter(){
    if(!this.owner)return;
    this.open=null;this.q("fmMsg").textContent="";this.render();
  }
  render(){
    const term=normalize(this.q("fmSearch").value),kind=this.q("fmFilter").value;
    const list=this.rows.filter(r=>(kind==="all"||r.kind===kind)&&
      (!term||normalize(r.name).includes(term)||normalize(r.alias||"").includes(term)));
    this.visible=list;
    if(!list.some(r=>r.id===this.open))this.open=null;
    const ready=this.rows.filter(r=>r.kind==="ready").length;
    const text=!this.loaded?"正在读取成员…":kind!=="all"||term?list.length+" 位匹配成员":
      this.rows.length+" 位成员 · "+ready+" 位可用于联动";
    if(this.q("fmCount").textContent!==text)this.q("fmCount").textContent=text;
    const html=list.map((r,i)=>renderMember(r,i,r.id===this.open,this.demo)).join("")||
      (this.rows.length?'<div class="empty">没有匹配的成员<br>'+btn("clear","清除筛选")+'</div>':
      this.loaded?'<div class="empty">暂无可显示的家庭成员</div>':"");
    if(this.html===html)return;
    this.html=html;
    const root=this.q("fmList"),focus=this.host.shadowRoot?.activeElement;
    const focused=focus&&root.contains(focus)?focus.dataset?.fm:null;
    root.innerHTML=html;
    if(focused)root.querySelector('[aria-expanded="true"]')?.focus({preventScroll:true});
  }
  fresh(id){
    const h=this.host._hass;
    if(!allowed(h)||h.user.id!==this.owner||h.connection!==this.conn){this.reset();return null}
    return familyRows(h.states).find(r=>r.id===id);
  }
  click(act,index){
    const h=this.host._hass;
    if(!allowed(h)||h.user.id!==this.owner||h.connection!==this.conn){this.reset();return}
    if(act==="close"){this.close();return}
    if(act==="save"){this.save();return}
    if(act==="clear"){
      this.q("fmFilter").value="all";this.q("fmSearch").value="";
      this.filter();this.q("fmSearch").focus();return;
    }
    if(act==="add"){this.dialog(addDialog(this.demo));return}
    const row=this.visible[index];
    if(!row)return;
    if(act==="expand"){this.open=row.id===this.open?null:row.id;this.render();return}
    const current=this.fresh(row.id);
    if(!current||current.uid!==row.uid||current.name!==row.name)return;
    if(act==="alias"&&row.uid){
      this.editing={uid:row.uid,id:row.id,name:row.name,original:row.alias};
      this.dialog(aliasDialog(row,!!this.storage));
      this.q("fmAlias").value=row.alias;this.q("fmAlias").focus();
    }else if(["arrive","leave"].includes(act)&&row.kind==="ready"&&current.kind==="ready"){
      this.host.memberRule(act,row.id);
    }
  }
  dialog(html){
    const box=this.q("fmEditor");
    box.innerHTML=html;box.showModal();
  }
  close(){
    this.editing=null;
    const box=this.q("fmEditor");
    if(box?.open)box.close();
    box?.replaceChildren();
  }
  save(){
    const edit=this.editing;
    if(!edit||!this.q("fmEditor").open)return;
    const current=this.fresh(edit.id);
    if(!current||current.uid!==edit.uid||current.name!==edit.name){this.close();return}
    const alias=this.q("fmAlias").value.trim(),error=this.q("fmError");
    if(!validAlias(alias)){error.textContent="请填写 32 个字符以内的普通文字。";return}
    if(this.storage)try{
      const key=this.key(edit.uid),old=this.storage.getItem(key)||"";
      if(!validAlias(old)){error.textContent="本机记录无法读取，未覆盖。";return}
      if(old!==edit.original){
        this.aliases.set(edit.uid,old);this.close();this.show(this.host._hass);
        this.q("fmMsg").textContent="其他页面已更新备注，已读取新内容。请重新编辑。";return;
      }
      if(alias)this.storage.setItem(key,alias);
      else this.storage.removeItem(key);
    }catch{error.textContent="浏览器不能保存本机备注。";return}
    this.aliases.set(edit.uid,alias);this.close();
    this.q("fmSearch").value="";this.show(this.host._hass);
    this.q("fmMsg").textContent=alias?"已更新本机备注":"已恢复 HA 姓名";
  }
}

export const familyStyle=`
.fmRoot{flex:1;min-height:0;overflow:auto;background:var(--paper);overscroll-behavior:contain}
.fmWrap{max-width:860px;margin:0 auto;padding:20px clamp(18px,4vw,52px) max(32px,env(safe-area-inset-bottom))}
.fmHeader,.fmTools,.fmTools label,.fmRow,.fmLinks,.fmActions{display:flex;align-items:center;gap:10px}
.fmHeader,.fmActions{justify-content:space-between}
.fmHeader h2,.fmModal h2{font-size:19px}
.fmWrap button,.fmWrap a{font-weight:520;min-height:44px;color:var(--blue);font-size:14px}
.fmHeader button{gap:6px;white-space:nowrap}
.fmHeader button svg{width:17px;height:17px}
.fmTools{padding:12px 0 14px}
.fmTools label{flex:1;min-width:0;min-height:42px;border-radius:11px;gap:8px;background:var(--soft);color:var(--muted);padding-inline:12px}
.fmTools label svg,.fmLinks svg,.fmActions svg{width:17px}
.fmTools label:focus-within{outline:2px solid var(--blue)}
.fmTools input{border:0;color:var(--ink);outline:0;min-width:0;width:100%;background:transparent;font-size:16px}
.fmTools select,.fmModal input{border:1px solid var(--line);border-radius:11px;color:var(--ink);background:var(--paper);padding:0 10px;min-height:42px;font-size:15px}
.fmTools select{max-width:43%}
#fmCount,.fmFoot,#fmMsg:not(:empty){font-size:13px;line-height:1.65;color:var(--muted)}
#fmCount{padding-bottom:14px}
.fmItem{border-top:1px solid var(--line)}
.fmItem button.fmRow{display:flex;text-align:start;gap:14px;width:100%;min-height:72px;padding:10px 2px;color:var(--ink)}
.fmRow>svg{width:16px;color:var(--muted)}
.fmRow[aria-expanded=true]>svg{transform:rotate(90deg)}
.fmAvatar{display:grid;place-items:center;flex:none;width:40px;height:40px;background:var(--tile);color:var(--glyph);border-radius:50%}
.fmRow[aria-expanded=true] .fmAvatar{background:var(--tint);color:var(--blue)}
.fmName{font-size:16px;flex:1;min-width:0;overflow-wrap:anywhere}
.fmName small{display:block;font-weight:400}
.fmFlag{font-size:14px;font-weight:480;text-align:end;max-width:43%;color:var(--muted)}
.fmFlag.ready{color:#14735f}
:host([dark]) .fmFlag.ready{color:#82d6bb}
.fmDetail{margin:0 0 16px 56px;padding:14px 18px 5px;background:var(--soft);border-radius:14px}
.fmDetail p,.fmModal p,.fmModal ol{font-size:14px;color:var(--muted);line-height:1.7;overflow-wrap:anywhere}
.fmDetail p+p{margin-top:5px}
.fmLinks{gap:0 20px;flex-wrap:wrap;margin-top:6px}
.fmFoot{border-top:1px solid var(--line);padding-top:16px}
#fmMsg:not(:empty){padding:10px 0}
#fmError:not(:empty){color:var(--hot)}
.fmModal{padding:22px 24px 14px;overflow:auto}
.fmModal h2,.fmModal p{margin-bottom:12px}
.fmModal label{display:block;margin:10px 0;font-weight:550}
.fmModal input{display:block;width:100%;margin-top:8px;font-weight:400}
.fmModal ol{padding-left:20px}
.fmModal li{margin:10px 0}
.fmActions{margin-top:10px}
.fmActions button:first-child{color:var(--muted)}
:host([compact]) .fmWrap{padding:14px 16px 36px}
:host([compact]) .fmHeader h2{font-size:18px}
:host([compact]) .fmItem button.fmRow{gap:9px;padding:10px 0}
:host([compact]) .fmAvatar{width:34px;height:34px}
:host([compact]) .fmDetail{margin-left:0;padding-inline:14px}
:host([compact]) .fmFlag{font-size:13px}
:host([compact]) .fmTools{gap:7px}
:host([compact]) .fmTools select{padding-inline:5px}
@media(hover:hover){.fmRow:hover .fmName{color:var(--blue)}}
`;
