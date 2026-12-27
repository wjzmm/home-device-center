// SPDX-License-Identifier: Apache-2.0
import {escapeText as esc} from "./inventory.js";
import {readAccess} from "./resident-session.js";
import {PlanSync} from "./plan-sync.js";
import {validateBlueprint} from "./blueprint.js";
import {containsPoint} from "./geometry.js";
import {Positions} from "./positions.js";
import {normalizeHouse} from "./geometry.js";
import {readHouses,readHouse} from "./spatial.js";

const words={admin:"管理员",view:"仅查看",control:"灯光与风扇",blocked:"停用访问"};
const roleLabel=u=>words[u.role]||"待确认";
const button=(n,attrs)=>'<button type="button" '+attrs+'>'+esc(n)+'</button>';
const group=(title,body)=>'<h3>'+esc(title)+'</h3><div class="familyGroup">'+body+'</div>';
const actions=(a,b)=>'<div class="sheetButtons">'+a+b+'</div>';
const back=()=>button("返回","data-back");
const notice=e=>({conflict:"其他人更新了共享设置，请重新读取。",unauthorized:"当前账号无权更改家庭设置。",
  invalid:"户型或房间有变化，请重新核对。",storage:"保存失败，请检查本地存储。"}[e?.code]||"未能确认结果，请刷新后核对。");

export function publishable(input){
  const scene=validateBlueprint(input.scene);
  if(!scene.rooms.length)throw Error();
  const positions=Object.create(null);let omitted=0;
  for(const [ref,p] of Object.entries(input.positions||{})){
    const room=scene.rooms.find(r=>r.id===p?.room);
    if(room&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&containsPoint(room,[p.x,p.y])){
      positions[ref]={room:room.id,x:p.x,y:p.y};
    }else omitted++;
  }
  return {layout:{scene,positions},omitted};
}
export function policyWrite(doc,userId,role,areas){
  const u=doc.users?.find(v=>v.id===userId);
  if(doc.role!=="admin"||!u||u.is_admin||!["view","control","blocked"].includes(role))throw Error();
  if(role==="blocked")areas=[];
  else if(areas!==null&&(!Array.isArray(areas)||!areas.length||
    !areas.every(a=>doc.area_options.some(v=>v.id===a))))throw Error();
  return {type:"hdc_family/member",revision:doc.revision,user_id:userId,role,areas};
}

async function candidates(hass){
  const c=hass.connection,choices=[];
  const sync=new PlanSync(c,()=>c.connected===true);
  try{
    await sync.start();
    for(const p of sync.plans)choices.push({title:p.name,source:"个人方案",
      load:async()=>({scene:p.scene,positions:p.positions})});
  }catch{}finally{sync.stop()}
  try{
    for(const h of await readHouses(c))choices.push({title:h.name,source:"Homeslice",load:async()=>{
      const scene=normalizeHouse(await readHouse(c,h.id));scene.id=h.id;
      let positions={};
      try{positions=new Positions(hass.user.id,h.id,localStorage).value}catch{}
      return {scene,positions};
    }});
  }catch{}
  return choices;
}
export class Sharing{
  constructor(session,host){
    this.session=session;this.c=session.conn;this.tick=0;
    this.dialog=document.createElement("dialog");this.dialog.className="familyShare";
    this.dialog.setAttribute("aria-label","家庭共享");host.append(this.dialog);
    this.dialog.addEventListener("close",()=>{this.tick++;this.pending=null;this.dialog.replaceChildren()});
    this.dialog.addEventListener("cancel",e=>{if(this.busy)e.preventDefault()});
    this.dialog.addEventListener("click",e=>this.click(e));
    this.dialog.addEventListener("change",()=>this.syncForm());
  }
  show(body,heading="家庭共享"){
    this.dialog.innerHTML='<div class="sheetTop"><h2>'+esc(heading)+'</h2>'+button("完成","data-done")+'</div>'+body;
    this.dialog.scrollTop=0;
  }
  open(){
    if(!this.session.live||!this.session.user.is_admin||this.dialog.open)return;
    this.dialog.showModal();this.refresh();
  }
  async refresh(message=""){
    const stamp=++this.tick;this.pending=null;this.show("<p>正在读取…</p>");
    try{
      const doc=await readAccess(this.c,this.session.user);
      if(stamp!==this.tick||!this.session.live)return;
      if(!Array.isArray(doc.users)||!Array.isArray(doc.area_options))throw Error();
      this.doc=doc;this.session.access=doc;this.session.hass.household=doc;
      this.summary(message);
    }catch(e){if(stamp===this.tick)this.fail(e)}
  }
  fail(e){this.pending=null;this.show('<p role="alert">'+esc(notice(e))+'</p>'+button("重新读取","data-refresh"))}
  summary(message=""){
    this.pending=null;const d=this.doc,scene=d.layout?.scene;
    const list=d.users.map((u,i)=>{
      const item='<span>'+esc(u.name||"未命名")+(u.id===this.session.user.id?' <small>我</small>':'')+'</span><small>'+
        esc(roleLabel(u))+(Array.isArray(u.areas)&&u.role!=="blocked"?" · "+u.areas.length+" 间":"")+'</small>';
      return u.is_admin?'<div class="familyRow">'+item+'</div>':'<button class="familyRow" data-member="'+i+'">'+item+' ›</button>';
    }).join("");
    const url=new URL("./index.html",location.href);
    this.show((message?'<p role="status">'+esc(message)+'</p>':"")+
      group("家庭户型",'<div class="familyRow"><span>'+esc(scene?.name||"尚未发布")+'</span><small>'+
        (scene?scene.rooms.length+" 间":"按房间显示")+'</small></div>'+
        '<div class="familyRow">'+button(scene?"更新户型":"选择户型","data-pick")+
          (scene?button("撤回","data-withdraw"):"")+'</div>')+
      group("成员",list)+
      '<p>新成员默认只能查看。这里的权限只在新版家庭页生效，原 HA 权限不变。</p>'+
      '<div class="familyRow"><a href="/config/person" target="_blank" rel="noopener noreferrer">在 HA 添加成员 ↗</a>'+
        button("复制家庭地址","data-copy")+'</div><input aria-label="家庭地址" class="familyLink" readonly value="'+esc(url.href)+'" hidden>');
  }
  member(i){
    const d=this.doc,u=d.users[i];if(!u||u.is_admin)return;
    this.active=u;
    const choices=["view","control","blocked"].map(k=>'<option value="'+k+'" '+(u.role===k?"selected":"")+'>'+words[k]+'</option>').join("");
    this.show('<div class="familyRow"><label for="familyRole">访问权限</label><select id="familyRole">'+choices+'</select></div>'+
      '<p data-info></p><section data-ranges>'+
      '<label class="familyRow">全部房间<input type="checkbox" data-all '+(u.areas===null||u.role==="blocked"?"checked":"")+'></label>'+
      '<div data-areas>'+d.area_options.map((v,j)=>'<label class="familyRow">'+esc(v.name)+'<input type="checkbox" data-area="'+j+'" '+(u.areas?.includes(v.id)?"checked":"")+'></label>').join("")+
      '<p>限定房间时，按 HA 区域显示清单，不显示整套户型和未分配设备。</p></div></section>'+
      actions(back(),button("下一步","data-review")),u.name||"成员权限");
    this.syncForm();
  }
  syncForm(){
    const q=s=>this.dialog.querySelector(s),role=q("#familyRole")?.value;
    if(!role)return;
    q("[data-info]").textContent={blocked:"停用此账号在新版家庭页的访问。",view:"可以看设备状态，不能操作。",control:"可开关单独的灯和风扇，也可调节支持的灯光亮度。每次操作仍需确认。"}[role];
    q("[data-ranges]").hidden=role==="blocked";q("[data-areas]").hidden=q("[data-all]").checked;
    this.areas=q("[data-all]").checked?null:[...this.dialog.querySelectorAll("[data-area]:checked")].map(input=>this.doc.area_options[+input.dataset.area].id);
    q("[data-review]").disabled=role!=="blocked"&&this.areas?.length===0;
    this.role=role;
  }
  confirm(msg,text,label){
    this.pending=msg;
    this.show('<p>'+esc(text)+'</p>'+actions(back(),button(label,"data-commit")),"确认更改");
  }
  async click(event){
    const b=event.target.closest("button");if(!b||this.busy||b.disabled||!this.session.live)return;
    const d=b.dataset,stamp=this.tick;
    try{
      if(d.done!=null){this.dialog.close();return}
      if(d.refresh!=null)return this.refresh();
      if(d.copy!=null){
        const link=this.dialog.querySelector(".familyLink");
        try{await navigator.clipboard.writeText(link.value);b.textContent="已复制"}
        catch{link.hidden=false;link.select();b.textContent="请选择并复制"}
      }
      if(d.member!=null)this.member(Number(d.member));
      if(d.back!=null)this.summary();
      if(d.review!=null){
        const u=this.active,p=policyWrite(this.doc,u.id,this.role,this.areas);
        const names=this.doc.area_options.filter(a=>p.areas?.includes(a.id)).map(a=>a.name).join("、");
        this.confirm(p,(u.name||"该成员")+" · "+words[p.role]+(p.role==="blocked"?"":" · "+(names||"全部房间"))+"。仅对新版家庭页生效。","保存权限");
      }
      if(d.pick!=null){
        this.show("<p>正在读取已保存的户型…</p>");
        this.choices=await candidates(this.session.hass);
        if(stamp!==this.tick)return;
        this.show((this.choices.length?this.choices.map((v,i)=>'<button class="familyRow" data-plan="'+i+'"><span>'+esc(v.title)+'</span><small>'+esc(v.source)+' ›</small></button>').join(""):'<p>请先在「管理 → 户型」保存一份方案。</p>')+back(),"选择家庭户型");
      }
      if(d.plan!=null){
        this.show("<p>正在核对房间…</p>");
        let result;
        try{result=publishable(await this.choices[Number(d.plan)].load())}
        catch{if(stamp===this.tick)this.show('<p role="alert">无法发布这份户型。请检查房间轮廓、家具位置和门窗范围。</p>'+back());return}
        const {layout,omitted}=result;
        if(stamp!==this.tick)return;
        const rooms=layout.scene.rooms;
        this.confirm({type:"hdc_family/publish",revision:this.doc.revision,layout},
          (omitted?"将跳过 "+omitted+" 个失效点位。":"")+rooms.length+" 间 · "+rooms.map(r=>r.name).join("、")+"。有全部房间权限的成员会看到这份户型、家具和有权查看的点位。后续编辑需要重新发布。","发布到家庭");
      }
      if(d.withdraw!=null)this.confirm({type:"hdc_family/publish",revision:this.doc.revision,layout:null},"撤回后，家人只看到房间清单。管理员的个人方案会保留。","撤回户型");
      if(d.commit!=null&&this.pending&&event.isTrusted){
        const msg=this.pending;this.pending=null;this.busy=true;
        this.dialog.querySelectorAll("button").forEach(x=>x.disabled=true);
        try{
          await this.c.sendMessagePromise(msg);
          if(this.session.live&&stamp===this.tick)await this.refresh("已保存。其他设备刷新页面后即可查看。");
        }finally{this.busy=false}
      }
    }catch(e){if(stamp===this.tick&&this.session.live)this.fail(e)}
  }
  destroy(){this.tick++;this.dialog.close();this.dialog.remove()}
}
