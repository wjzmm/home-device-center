// SPDX-License-Identifier: Apache-2.0
import {escapeText as esc} from "./inventory.js";
import {shortcuts} from "./resident-capabilities.js";

// HA scopes this key to the active account. Store only stable references, never
// labels or device states. An empty selection keeps automatic suggestions.
const key="home_device_center_family_home_v1";
const limits={rooms:3,devices:4};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const validId=id=>typeof id==="string"&&id.length>0&&id.length<=384&&!/[\u0000-\u001f]/.test(id);
const requireThat=(ok,code="invalid")=>{if(!ok)throw Object.assign(Error(code),{code})};
function parse(value){
  if(value===null)return null;
  requireThat(value?.version===1&&Object.keys(value).length===3);
  const out={version:1};
  for(const [k,max] of Object.entries(limits)){
    const ids=value[k];
    requireThat(Array.isArray(ids)&&ids.length<=max&&new Set(ids).size===ids.length&&ids.every(validId));
    out[k]=ids.slice();
  }
  return out;
}

// Only the already filtered daily model may supply visible labels or targets.
// A shared floor plan can reuse room IDs from another plan.
function choices(home){
  const rooms=home.rooms.map(r=>({
    id:home.scene?JSON.stringify([home.scene.id,r.id]):r.id,
    label:r.name,room:r
  })).filter(o=>o.room.id!=="unplaced:"&&validId(o.id));
  const devices=home.rooms.flatMap(r=>r.points.map(p=>({
    id:p.ref,label:p.name,room:r,point:p
  }))).filter(o=>validId(o.id));
  const unique=items=>{
    const seen=new Set(),duplicates=new Set();
    for(const {id} of items)if(seen.has(id))duplicates.add(id);else seen.add(id);
    return items.filter(o=>!duplicates.has(o.id));
  };
  return {rooms:unique(rooms),devices:unique(devices)};
}
function pick(options,profile){
  const select=k=>{
    const choices=new Map(options[k].map(item=>[item.id,item]));
    return (profile?.[k]||[]).map(id=>choices.get(id)).filter(Boolean);
  };
  return {rooms:select("rooms"),devices:select("devices")};
}
export function personalHome(home,profile){
  const selected=pick(choices(home),profile);
  const pins=selected.rooms.map(v=>v.room);
  const rest=home.rooms.filter(r=>!pins.includes(r));
  const devices=selected.devices.map(v=>v.point);
  if(!devices.length){
    const points=[...pins,...rest].flatMap(r=>r.points);
    devices.push(...shortcuts(points,limits.devices));
    // Homes that only expose readings should still get useful shortcuts.
    for(const p of points){
      if(devices.length===limits.devices)break;
      if(!p.unavailable&&!devices.includes(p)&&(p.meta?.measurement==="temperature"||p.bell))devices.push(p);
    }
  }
  return {pins,rest,devices};
}

export class HomePreferences{
  constructor(session){
    this.session=session;this.user=session.user.id;this.conn=session.hass.connection;
    this.value=null;this.ready=false;
  }
  active(){
    const s=this.session;
    requireThat(s.live&&this.user&&this.user===s.user.id&&s.hass?.connection===this.conn&&this.conn.connected,"inactive");
  }
  async read(){
    this.active();
    const result=await this.conn.sendMessagePromise({type:"frontend/get_user_data",key});
    this.active();
    return parse(result?.value);
  }
  async load(){
    try{this.value=await this.read();this.ready=true}
    catch{this.value=null;this.ready=false}
  }
  async save(value,home){
    requireThat(!this.busy&&this.ready,"inactive");
    const next=parse(value);
    requireThat(next);
    this.busy=true;
    try{
      const old=await this.read();
      requireThat(same(old,this.value),"conflict");
      await this.session.check();
      this.active();
      const allowed=pick(choices(home()),next);
      for(const k of Object.keys(limits))requireThat(allowed[k].length===next[k].length,"changed");
      if(!same(old,next)){
        await this.conn.sendMessagePromise({type:"frontend/set_user_data",key,value:next});
        requireThat(same(next,await this.read()),"conflict");
      }
      this.active();this.value=next;
    }finally{this.busy=false}
  }
}

const signature=opts=>JSON.stringify([opts.rooms,opts.devices].map(arr=>arr.map(o=>[o.id,o.label,o.room.id,o.room.name])));
const label=(o,k,i,checked)=>'<label><span>'+esc(o.label)+'</span><input type="checkbox" data-pin-'+
  (k==="rooms"?"room":"device")+'="'+i+'"'+(checked?' checked':'')+'></label>';
export class PersonalEditor{
  constructor(owner,dialog){
    this.owner=owner;this.prefs=owner.prefs;this.dialog=dialog;
    dialog.addEventListener("cancel",e=>{if(this.working)e.preventDefault()});
    dialog.addEventListener("close",()=>{this.signature=null;dialog.replaceChildren()});
    dialog.addEventListener("change",()=>this.count());
    dialog.addEventListener("click",e=>{
      const b=e.target.closest("button");
      if(!b||b.disabled||this.working||!dialog.open)return;
      const d=b.dataset;
      if(d.closeHome!=null)dialog.close();
      if(d.resetHome!=null){
        for(const input of dialog.querySelectorAll("input"))input.checked=false;
        this.count();
      }
      if(d.saveHome!=null)this.save();
    });
  }
  toolbar(){
    if(!this.prefs.ready)return '<div class="personalBar"><small>暂时无法同步首页</small><button data-edit-home>重试</button></div>';
    const first=!this.prefs.value&&!this.owner.hass.user.is_admin&&!this.later;
    return '<div class="personalBar"><button data-edit-home>'+
      (first?"选常用房间和设备":"编辑首页")+'</button>'+(first?'<button data-later>稍后</button>':'')+'</div>';
  }
  check(){
    if(this.dialog.open&&this.signature&&this.signature!==signature(choices(this.owner.home)))this.dialog.close();
  }
  async open(){
    const {owner,dialog,prefs}=this;
    if(dialog.open||this.working)return;
    this.signature=null;
    dialog.innerHTML='<h2 id="personalTitle">编辑首页</h2><p role="status">正在读取…</p><button data-close-home>取消</button>';
    dialog.showModal();
    const round=this.round=(this.round||0)+1;
    try{
      await Promise.all([owner.session.check(),owner.snap.refresh(),prefs.load()]);
      if(!owner.live||!dialog.open||round!==this.round)return;
      owner.update();requireThat(prefs.ready);
      this.build(choices(owner.home));
    }catch{
      if(owner.live&&dialog.open&&round===this.round)
        dialog.querySelector("[role=status]").textContent="暂时无法读取首页设置，请稍后再试。";
    }
  }
  build(opts){
    const {dialog}=this;
    this.opts=opts;this.signature=signature(opts);
    const chosen=pick(opts,this.prefs.value);
    const groups=new Map();
    opts.devices.forEach((o,i)=>{
      if(!groups.has(o.room))groups.set(o.room,[]);
      groups.get(o.room).push(label(o,"devices",i,chosen.devices.includes(o)));
    });
    dialog.innerHTML='<header class="sheetTop"><button data-close-home>取消</button><h2 id="personalTitle">编辑首页</h2>'+
      '<button data-save-home>保存</button></header><div class="personalOptions">'+
      (opts.rooms.length?'<h3>置顶房间<small data-total="rooms"></small></h3>'+
        opts.rooms.map((o,i)=>label(o,"rooms",i,chosen.rooms.includes(o))).join(""):"")+
      (groups.size?'<h3>快速查看<small data-total="devices"></small></h3><p>留空时自动推荐设备。</p>'+
        [...groups].map(([room,rows])=>'<details'+(groups.size===1||chosen.devices.some(o=>o.room===room)?" open":"")+
          '><summary>'+esc(room.name)+'</summary>'+rows.join("")+'</details>').join(""):"")+
      '<button data-reset-home>恢复自动推荐</button><p>保存后，同一账号的其他设备刷新即可看到。</p>'+
      '<p role="alert"></p></div>';
    this.count();
    dialog.querySelector("[data-close-home]").focus({preventScroll:true});
  }
  count(){
    for(const [k,max] of Object.entries(limits)){
      const selector=k==="rooms"?"[data-pin-room]":"[data-pin-device]";
      const inputs=[...this.dialog.querySelectorAll(selector)];
      const n=inputs.filter(i=>i.checked).length;
      for(const i of inputs)i.disabled=!i.checked&&n>=max;
      const label=this.dialog.querySelector('[data-total="'+k+'"]');
      if(label)label.textContent=n+" / "+max;
    }
  }
  async save(){
    const {dialog,owner,prefs}=this;
    const ids=(k,selector)=>[...dialog.querySelectorAll(selector+":checked")].map(i=>this.opts[k][Number(i.dataset.pinRoom??i.dataset.pinDevice)].id);
    const value={version:1,rooms:ids("rooms","[data-pin-room]"),devices:ids("devices","[data-pin-device]")};
    this.working=true;
    for(const el of dialog.querySelectorAll("input,button"))el.disabled=true;
    try{
      await owner.snap.refresh();
      if(!owner.live||!dialog.open)return;
      owner.update();
      await prefs.save(value,()=>{requireThat(dialog.open,"changed");return owner.home});
      if(owner.live){dialog.close();owner.render();owner.scrollTop()}
    }catch(e){
      if(!owner.live||!dialog.open)return;
      dialog.querySelector("[role=alert]").textContent=e.code==="conflict"?
        "首页已在其他设备上修改，请重新打开。":"保存未确认，请重新打开核对。";
      dialog.querySelector("[data-close-home]").disabled=false;
    }finally{this.working=false}
  }
}
