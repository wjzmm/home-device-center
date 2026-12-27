// SPDX-License-Identifier: Apache-2.0
import { escapeText as esc } from "./inventory.js?rev=020";

// Labels belong to one HA user. Never persist an ordinal, the provider's
// customer number, a meter reading or a billing record.
const KEY="home_device_center_family_meter_names_v1";
const validRef=r=>typeof r==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(r);
const validName=x=>typeof x==="string"&&x.length<=16&&x===x.trim()&&!/[\p{Cc}\p{Cf}]/u.test(x);
const bad="无法读取电表名称。请刷新后重试。";
const changed="电表或名称已变化，请刷新后重新核对。";
function decode(value){
  if(value===null)return new Map();
  if(value?.version!==1||Object.keys(value).length!==2||!Array.isArray(value.names)||value.names.length>100)
    throw Error(bad);
  const m=new Map();
  for(const row of value.names){
    if(!Array.isArray(row)||row.length!==2||!validRef(row[0])||!validName(row[1])||!row[1]||m.has(row[0]))throw Error(bad);
    m.set(row[0],row[1]);
  }
  return m;
}
const same=(a,b)=>a.size===b.size&&[...a].every(([k,v])=>b.get(k)===v);
const editable=rows=>rows.filter(m=>m.kind==="power"&&validRef(m.ref)&&m.status!=="multiple");
const signature=rows=>JSON.stringify(editable(rows).map(m=>[m.ref,m.key]));

export class MeterNames{
  constructor(host,source,refresh,dialog){
    this.host=host;this.source=source;this.refresh=refresh;this.dialog=dialog;
    this.demo=host.hasAttribute("offline-demo");
    if(dialog){
      dialog.addEventListener("click",e=>{
        e.stopPropagation();
        const cmd=e.target.closest("button")?.dataset.meter;
        if(cmd==="cancel")this.close();
        if(cmd==="save"&&!this.busy&&dialog.open)this.submit();
      });
      dialog.addEventListener("cancel",e=>{e.preventDefault();if(!this.busy)this.close()});
      dialog.addEventListener("keydown",e=>e.stopPropagation());
    }
    this.reset();
  }
  close(){
    if(this.dialog?.open)this.dialog.close();
    this.dialog?.replaceChildren();
    this.edit=null;
  }
  reset(){
    this.close();this.session=null;this.names=new Map();this.state="idle";this.busy=false;
  }
  active(ctx){
    const h=this.host._hass;
    return !!ctx&&this.session===ctx&&h?.connection===ctx.conn&&ctx.conn?.connected===true&&
      !!ctx.uid&&h.user?.is_admin===true&&h.user.id===ctx.uid&&this.host.data?.connected===true;
  }
  async query(ctx,value){
    if(!this.active(ctx))throw Error(changed);
    if(this.demo){
      if(value!==undefined)ctx.value=value;
      return decode(ctx.value??null);
    }
    const request=value===undefined?{type:"frontend/get_user_data",key:KEY}:
      {type:"frontend/set_user_data",key:KEY,value};
    let timer;
    try{
      const result=await Promise.race([ctx.conn.sendMessagePromise(request),new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error(bad)),9000);
      })]);
      if(!this.active(ctx))throw Error(changed);
      if(value===undefined)return decode(result?.value);
    }catch{throw Error(bad)}
    finally{clearTimeout(timer)}
  }
  async load(){
    const h=this.host._hass;
    if(!this.active(this.session)){
      this.reset();this.session={uid:h?.user?.id,conn:h?.connection};
    }
    const ctx=this.session;
    if(!this.active(ctx)||this.busy||this.state==="loading"||this.edit)return;
    this.state="loading";
    try{
      const names=await this.query(ctx);
      if(!this.active(ctx))return;
      this.names=names;this.state="ready";
    }catch{if(this.active(ctx))this.state="error"}
    if(this.active(ctx))this.refresh();
  }
  project(items){
    if(!editable(items).length)return items;
    if(this.state==="idle"||!this.active(this.session))void this.load();
    if(!this.active(this.session))return items;
    return items.map(m=>m.kind==="power"&&this.names.has(m.ref)?{...m,name:this.names.get(m.ref)}:m);
  }
  async save(items,values){
    const ctx=this.session;
    if(!this.active(ctx)||this.busy||this.state!=="ready")throw Error(changed);
    const refs=editable(items),snapshot=signature(items);
    const fresh=()=>this.active(ctx)&&signature(this.source())===snapshot;
    if(!fresh()||!Array.isArray(values)||!refs.length||values.length!==refs.length)throw Error(changed);
    const next=new Map(this.names),seen=new Set();
    for(const [i,m] of refs.entries()){
      const name=values[i];
      if(!validName(name))throw Error("每个名称最多 16 个字符，请使用普通文字。");
      const key=(name||m.name).normalize("NFKC").toLowerCase();
      if(seen.has(key))throw Error("请给不同电表设置不同名称。");
      seen.add(key);
      if(name)next.set(m.ref,name);else next.delete(m.ref);
    }
    if(next.size>100)throw Error("电表名称数量已达上限。");
    this.busy=true;
    try{
      const original=await this.query(ctx);
      if(!fresh()||!same(original,this.names))throw Error(changed);
      if(!same(original,next)){
        await this.query(ctx,next.size?{version:1,names:[...next]}:null);
        const verified=await this.query(ctx);
        if(!fresh()||!same(verified,next))throw Error(changed);
      }
      this.names=next;
    }finally{if(this.session===ctx)this.busy=false}
  }
  open(){
    if(this.state!=="ready"||!this.active(this.session)){void this.load();return}
    const items=this.source(),targets=editable(items),el=this.dialog;
    if(!el||el.open||this.busy||!targets.length)return;
    this.edit=items;
    el.innerHTML='<div class="mnBody"><h2 id="mnTitle">修改电表名称</h2>'+
      '<p>'+(this.demo?"离线演示仅本次有效。":"名称随当前 HA 账号同步，仅在设备中心显示。")+'留空恢复默认名称。</p>'+
      targets.map(m=>'<label><span>'+esc(m.name)+'</span><input type="text" maxlength="16" autocomplete="off" placeholder="默认名称" value="'+esc(this.names.get(m.ref)||"")+'"></label>').join("")+
      '<div role="alert"></div></div><div class="mnFoot"><button data-meter="cancel">取消</button><button data-meter="save">保存名称</button></div>';
    el.showModal();
  }
  async submit(){
    const el=this.dialog,items=this.edit,ctx=this.session;
    if(!items||!this.active(ctx))return;
    const fields=[...el.querySelectorAll("input")],values=fields.map(i=>i.value.trim());
    const controls=[...fields,...el.querySelectorAll("button")];
    controls.forEach(t=>t.disabled=true);
    try{
      await this.save(items,values);
      if(!this.active(ctx))return;
      this.close();this.refresh();this.host.flash(this.demo?"已更新预览":"电表名称已保存");
    }catch(e){
      if(!this.active(ctx)||items!==this.edit)return;
      controls.forEach(t=>t.disabled=false);
      el.querySelector('[role="alert"]').textContent=e.message===bad?"同步未确认，请刷新后核对。":e.message;
    }
  }
}
export const meterStyle=`
#meterNames{width:min(410px,calc(100vw - 32px));max-height:80dvh}
#meterNames .mnBody{overflow:auto;padding:22px 22px 12px}
#meterNames h2{font-size:20px;font-weight:620;margin:0}
#meterNames p{font-size:14px;color:var(--muted);margin:10px 0 20px;line-height:1.6}
#meterNames label{display:flex;gap:12px;align-items:center;justify-content:space-between;margin:12px 0}
#meterNames input{width:72%;font-size:16px;background:var(--soft);border:1px solid var(--line);border-radius:10px;padding:9px 12px}
#meterNames [role=alert]{font-size:14px;color:var(--hot)}
#meterNames .mnFoot{display:flex;justify-content:flex-end;align-items:center;border-top:1px solid var(--line);padding:11px 18px;gap:8px}
#meterNames button{padding:9px 15px;min-height:42px;color:var(--blue);font-weight:550;border-radius:10px}
#meterNames [data-meter=save]{background:#146b59;color:white}
`;

