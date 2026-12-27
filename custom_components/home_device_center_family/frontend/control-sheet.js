// SPDX-License-Identifier: Apache-2.0
import { escapeText as esc } from "./inventory.js?rev=020";
import { controlCatalog,resolveControl } from "./controls.js?rev=070";

function intent(cmd,action,hass){
  if(cmd.data.temperature!=null)return "将设定温度调至 "+cmd.data.temperature+hass.config.unit_system.temperature;
  if(cmd.data.brightness!=null)return "将亮度调至 "+Math.max(1,Math.round(100*cmd.data.brightness/255))+"%";
  return action.label;
}

export class ControlSheet{
  constructor(view){
    this.view=view;
    this.el=document.createElement("dialog");
    this.el.className="hcControl";this.el.setAttribute("aria-label","设备控制");
    view.host.shadowRoot.append(this.el);
    this.el.addEventListener("cancel",e=>{e.preventDefault();this.close()});
    this.el.addEventListener("click",e=>{
      e.stopPropagation();
      const button=e.target.closest("button");
      if(!button||button.disabled||!this.el.open)return;
      const {action,op}=button.dataset;
      if(op==="close")this.close();
      else if(op==="back")this.open();
      else if(op==="confirm")this.submit(e);
      else if(action)this.choose(action);
    });
    this.lockUntil=0;
  }
  get demo(){return this.view.host.hasAttribute("offline-demo")}
  ctx(){
    const v=this.view,h=v.host;
    return {hass:h._hass,data:h.data,inventory:h.model,scene:v.scene,positions:v.store?.value,selected:v.active,
      enabled:!!(v.store?.problem!=="invalid"&&h.isConnected&&v.visible&&v.section==="placed"&&!v.draft&&!v.writing&&!v.studio.open&&!v.importer.el.open&&
        v.conn===h._hass?.connection&&v.scene&&v.active?.room>=0)};
  }
  close(){
    clearTimeout(this.timer);
    this.current=null;
    if(this.el.open)this.el.close();
    this.el.replaceChildren();
  }
  open(){
    if(this.pending){this.view.host.flash("上一条指令尚在等待响应。");return}
    clearTimeout(this.timer);
    const p=this.view.active,ctx=this.ctx();
    if(!ctx.enabled||!p)return;
    const catalog=controlCatalog(ctx,p.id);
    this.current={demo:this.demo,id:p.id,entry:p,scene:ctx.scene,connection:ctx.hass.connection,catalog,at:Date.now()};
    this.render();
    if(!this.el.open)this.el.showModal();
    this.el.querySelector("[data-op=close]").focus();
    this.timer=setTimeout(()=>this.expire(),45000);
  }
  expire(){
    const c=this.current;
    if(!c||c.busy||c.result)return;
    c.expired=true;
    this.render();
  }
  sync(){
    const c=this.current;
    if(!c||c.busy||c.expired||c.result)return;
    const ctx=this.ctx();
    if(!ctx.enabled||ctx.scene!==c.scene||ctx.hass.connection!==c.connection||this.view.active?.id!==c.id){this.close();return}
    if(c.catalog.token!==controlCatalog(ctx,c.id).token)this.expire();
  }
  command(c,key){
    const ctx=this.ctx();
    if(!c||c.demo!==this.demo||this.current!==c||c.expired||c.result||c.busy||!ctx.enabled||c.scene!==ctx.scene||
      c.connection!==ctx.hass.connection||this.view.active?.id!==c.id||Date.now()-c.at>45000)return null;
    return resolveControl(ctx,c.id,key,c.catalog.token);
  }
  choose(key){
    const c=this.current;
    if(!c||c.key)return;
    const cmd=this.command(c,key);
    if(!cmd){this.expire();return}
    c.key=key;
    c.description=intent(cmd,c.catalog.actions.find(a=>a.key===key),this.ctx().hass);
    this.render();
    c.readyAt=performance.now()+(c.demo?0:700);
    if(!c.demo){
      const confirm=this.el.querySelector("[data-op=confirm]");
      confirm.disabled=true;
      setTimeout(()=>{if(this.current===c&&!c.expired)confirm.disabled=false},710);
    }
    // Explicit second choice. Focus the safe way back, never the commit button.
    this.el.querySelector("[data-op=back]").focus();
  }
  async submit(e){
    const c=this.current;
    if(!c||!c.key||c.busy||c.result||!this.el.open)return;
    const demo=this.demo;
    if(this.pending||performance.now()<c.readyAt||!demo&&(!e.isTrusted||document.hidden||e.detail>1))return;
    if(Date.now()<this.lockUntil){this.expire();return}
    const cmd=this.command(c,c.key);
    if(!cmd){this.expire();return}
    const {hass}=this.ctx();
    this.pending=c.busy=true;this.lockUntil=Date.now()+(demo?0:1500);
    clearTimeout(this.timer);
    this.render();
    let timer;
    try{
      const send=demo?this.view.host.dispatchEvent(new CustomEvent("hdc-simulate",{detail:cmd})):
        hass.callService(cmd.domain,cmd.service,cmd.data);
      await Promise.race([send,new Promise((_,reject)=>{timer=setTimeout(reject,10000)})]);
      c.result=demo?"已模拟操作。":"指令已提交，请查看设备状态。";
    }catch{
      c.result="未确认执行结果，请先核对实际状态。不会自动重试。";
    }finally{
      clearTimeout(timer);
      this.pending=c.busy=false;
      if(this.current===c)this.render();
    }
  }
  render(){
    const c=this.current,p=c.entry,a=c.catalog;
    let body;
    if(c.result||c.busy)body='<p role="status">'+(c.result||"正在发送…")+'</p>';
    else if(c.expired)body='<p role="alert">状态有变或确认已超时，指令未发送。</p><button data-op="back">重新核对</button>';
    else if(a.reason)body='<p>'+esc(a.reason)+'</p>';
    else if(c.key)body='<strong>'+esc(c.description)+'</strong><p>'+
      (this.demo?'本次只改变演示状态。':'确认后会操作真实设备，可能触发自动化。')+'</p>'+
      '<div class="hcActions"><button data-op="back">返回</button><button class="hcSend" data-op="confirm">'+(this.demo?"确认模拟":"确认执行")+'</button></div>';
    else body='<div class="hcActions">'+a.actions.map(action=>'<button data-action="'+esc(action.key)+'">'+esc(action.label)+'</button>').join("")+
      '</div>';
    const friendly=this.ctx().hass?.states?.[p.id]?.attributes?.friendly_name;
    const target=typeof friendly==="string"&&friendly!==p.name&&friendly!==c.id?friendly:"";
    const details=c.key||a.reason||c.expired;
    this.el.innerHTML='<header><small>'+esc([p.roomName,p.source].filter(Boolean).join(" · "))+'</small><button data-op="close">关闭面板</button></header>'+
      '<h2>'+esc(p.name)+'</h2><div class="hcRead">'+(c.result||c.busy?"操作前 · ":"")+esc(a.value||p.status)+'</div>'+
      '<small class="hcEntity">'+esc([target,details?c.id:""].filter(Boolean).join(" · "))+'</small>'+body;
  }
}

export const controlStyle=`
.hcControl{width:min(420px,94vw);max-height:90dvh;overflow:auto;padding:16px 22px 20px}
.hcControl header,.hcControl .hcActions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.hcControl header{justify-content:space-between}
.hcControl small,.hcControl p{font-size:13px;line-height:1.55;color:var(--muted);overflow-wrap:anywhere}
.hcControl strong{font-size:17px;overflow-wrap:anywhere}
.hcControl h2{font-size:21px;line-height:1.4;margin:9px 0 0;overflow-wrap:anywhere}
.hcControl .hcRead{font-size:28px;line-height:1.4;letter-spacing:-.4px;margin:4px 0;font-weight:560;font-variant-numeric:tabular-nums}
.hcControl .hcEntity{border-bottom:1px solid var(--line);padding:2px 0 18px;margin-bottom:18px}
.hcControl .hcEntity:empty{padding:0;margin:12px 0 16px;display:block}
.hcControl p{margin:12px 0 6px}
.hcControl button{color:var(--blue);font-weight:560;min-height:40px;font-size:15px}
.hcControl .hcActions button{background:var(--tint);border-radius:11px;min-width:82px;min-height:46px;flex:1}
.hcControl .hcActions .hcSend{background:#135fd0;color:white}
.hcControl .hcActions .hcSend:disabled{opacity:.48}\n.hcControl p+.hcActions{margin-top:14px}
#space .ops [data-act=control]{background:var(--tint);color:var(--blue);padding:0 15px;border-radius:10px}
`;
