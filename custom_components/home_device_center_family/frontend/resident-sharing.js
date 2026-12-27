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
const addAccount='<a href="/config/person" target="_blank" rel="noopener noreferrer">在 HA 添加成员 ↗</a>';
const canInvite=u=>u?.is_active===true&&u.is_admin===false&&!!u.id;
const waiting=u=>Number.isSafeInteger(u.invite_expires)&&u.invite_expires*1000>Date.now();
const time=expires=>new Date(expires*1000).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit",hour12:false});
const inviteHint="修改该成员权限、更新家庭户型或重启 HA 后，这份邀请会失效。";
const notice=e=>({conflict:"其他人更新了共享设置，请重新读取。",unauthorized:"当前账号无权更改家庭设置。",
  invalid_invite:"邀请已使用或失效，请重新读取。",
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

export function inviteWrite(doc,userId,role,areas){
  if(!canInvite(doc.users?.find(u=>u.id===userId))||!["view","control"].includes(role)||
     (Array.isArray(areas)&&new Set(areas).size!==areas.length))throw Error();
  return {...policyWrite(doc,userId,role,areas),type:"hdc_family/invite"};
}

// Keep the one-use ticket out of HTTP requests and strip any sign-in query.
export function invitationLink(base,ticket){
  const page=new URL(base);
  if(!["https:","http:"].includes(page.protocol)||page.username||page.password||
     typeof ticket!=="string"||!/^[a-zA-Z0-9_-]{43}$/.test(ticket))throw Error();
  const link=new URL("./index.html",page);
  link.hash="invite="+ticket;
  return link.href;
}

async function renderCode(box,link){
  try{
    const {qrSvg}=await import("./resident-qr.js");
    if(box.isConnected)box.innerHTML=qrSvg(link);
  }catch{
    if(box.isConnected)box.outerHTML='<p role="status">暂时无法显示二维码，请复制邀请链接发给家人。</p>';
  }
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
    this.dialog.addEventListener("close",()=>{this.tick++;clearTimeout(this.expiry);this.pending=null;this.dialog.replaceChildren()});
    this.dialog.addEventListener("cancel",e=>{if(this.busy)e.preventDefault()});
    this.dialog.addEventListener("click",e=>this.click(e));
    this.dialog.addEventListener("change",()=>this.syncForm());
  }
  show(body,heading="家庭共享"){
    clearTimeout(this.expiry);
    this.dialog.innerHTML='<div class="sheetTop"><h2>'+esc(heading)+'</h2>'+button("完成","data-done")+'</div>'+body;
    this.dialog.scrollTop=0;
  }
  open(){
    if(!this.session.live||!this.session.user.is_admin||this.dialog.open)return;
    this.dialog.showModal();this.refresh();
  }
  async refresh(message="",inviting=false){
    const stamp=++this.tick;this.pending=null;this.show("<p>正在读取…</p>");
    try{
      const doc=await readAccess(this.c,this.session.user);
      if(stamp!==this.tick||!this.session.live)return;
      if(!Array.isArray(doc.users)||!Array.isArray(doc.area_options))throw Error();
      this.doc=doc;this.session.access=doc;this.session.hass.household=doc;
      if(inviting)this.inviteList();else this.summary(message);
    }catch(e){if(stamp===this.tick)this.fail(e)}
  }
  fail(e){this.pending=null;this.show('<p role="alert">'+esc(notice(e))+'</p>'+button("重新读取","data-refresh"))}
  summary(message=""){
    this.pending=null;const d=this.doc,scene=d.layout?.scene;
    const list=d.users.map((u,i)=>{
      const item='<span>'+esc(u.name||"未命名")+(u.id===this.session.user.id?' <small>我</small>':'')+'</span><small>'+
        esc(roleLabel(u))+(Array.isArray(u.areas)&&u.role!=="blocked"?" · "+u.areas.length+" 间":"")+
        (waiting(u)?" · 待接受":"")+'</small>';
      return u.is_admin?'<div class="familyRow">'+item+'</div>':'<button class="familyRow" data-member="'+i+'">'+item+' ›</button>';
    }).join("");
    const url=new URL("./index.html",location.href);
    this.show((message?'<p role="status">'+esc(message)+'</p>':"")+
      actions("",button("邀请成员","data-invite data-send"))+
      group("家庭户型",'<div class="familyRow"><span>'+esc(scene?.name||"尚未发布")+'</span><small>'+
        (scene?scene.rooms.length+" 间":"按房间显示")+'</small></div>'+
        '<div class="familyRow">'+button(scene?"更新户型":"选择户型","data-pick")+
          (scene?button("撤回","data-withdraw"):"")+'</div>')+
      group("成员",list)+
      '<p>新成员默认只能查看。这里的权限只在新版家庭页生效，原 HA 权限不变。</p>'+
      '<div class="familyRow">'+addAccount+
        button("复制家庭地址","data-copy")+'</div><input aria-label="家庭地址" class="familyLink" readonly value="'+esc(url.href)+'" hidden>');
  }
  inviteList(){
    this.pending=null;
    const list=this.doc.users.map((u,i)=>canInvite(u)?
      '<button class="familyRow" data-invite-user="'+i+'"><span>'+esc(u.name||"未命名")+
        '</span><small>'+(waiting(u)?"待接受":esc(roleLabel(u)))+'</small> ›</button>':"").join("");
    this.show((list?group("选择家人的账号",list):'<p>还没有可邀请的普通账号。</p>')+
      '<p>在 HA 的「人员」中为家人添加账号，允许登录，保留普通成员身份。已有账号可直接选择。</p>'+
      '<div class="familyRow">'+addAccount+button("刷新名单","data-refresh data-list")+'</div>'+
      '<p>二维码只供指定账号使用。邀请生效前，原有权限不变。</p>'+back(),"邀请成员");
  }
  member(i,invite=false,edit=false){
    const d=this.doc,u=d.users[i];if(!u||u.is_admin||invite&&!canInvite(u))return;
    this.active=u;this.index=i;this.inviting=invite;this.pending=null;
    const role=edit?this.role:invite?"view":u.role;
    const areas=edit?this.areas:invite?[]:u.role==="blocked"?null:u.areas;
    const choices=(invite?["view","control"]:["view","control","blocked"]).map(k=>'<option value="'+k+'" '+(role===k?"selected":"")+'>'+words[k]+'</option>').join("");
    this.show('<div class="familyRow"><label for="familyRole">访问权限</label><select id="familyRole">'+choices+'</select></div>'+
      '<p data-info></p><section data-ranges>'+
      '<label class="familyRow">全部房间<input type="checkbox" data-all '+(areas===null?"checked":"")+'></label>'+
      '<div data-areas>'+(d.area_options.length?d.area_options.map((v,j)=>'<label class="familyRow">'+esc(v.name)+'<input type="checkbox" data-area="'+j+'" '+(areas?.includes(v.id)?"checked":"")+'></label>').join(""):'<p>HA 尚未设置区域。可以先选择全部房间。</p>')+
      '<p>限定房间时，按 HA 区域显示清单，不显示整套户型和未分配设备。</p></div></section>'+
      (waiting(u)?'<div class="familyRow"><small>已有邀请，'+time(u.invite_expires)+' 到期</small>'+button("撤销邀请","data-revoke")+'</div>':"")+
      actions(invite?button("返回","data-invite"):back(),button("下一步","data-review data-send")),
      (invite?"邀请 ":"")+(u.name||"成员权限"));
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
  reviewInvite(){
    const u=this.active;
    this.pending=inviteWrite(this.doc,u.id,this.role,this.areas);
    const rooms=this.areas===null?"全部房间":this.doc.area_options.filter(a=>this.areas.includes(a.id)).map(a=>a.name).join("、");
    const item=(name,value)=>'<div class="familyRow"><small>'+name+'</small><span>'+esc(value)+'</span></div>';
    this.show(item("账号",u.name||"未命名")+item("权限",words[this.role])+item("房间",rooms)+
      '<p>家人用自己的账号登录并接受后，新权限才会生效。只限新版家庭页，其他 HA 入口不受影响。</p>'+
      (this.areas!==null&&u.areas===null?'<p>这个账号目前能查看全部房间。如需立即限制，请先返回成员列表修改权限。</p>':"")+
      (u.role==="blocked"?'<p>接受后，这个账号将恢复访问。</p>':"")+
      (this.areas===null&&this.doc.layout?'<p>加入后可查看已发布的整套户型。</p>':"")+
      (waiting(u)?'<p>新邀请会替换上一次邀请。</p>':"")+
      actions(button("返回修改","data-edit-invite"),button("生成邀请","data-commit data-send")),"核对邀请");
  }
  async issued(result){
    const {ticket,expires}=result||{};
    const link=invitationLink(location.href,ticket);
    if(!Number.isSafeInteger(expires)||expires<=0)throw Error();
    const remaining=expires*1000-Date.now();
    if(remaining<=0)return this.refresh("邀请已过期，请重新生成。");
    const who=esc(this.active.name||"该成员");
    this.show('<div class="inviteCode" data-invite-qr role="img" aria-label="家庭邀请二维码"></div>'+
      '<p>请 '+who+' 用手机扫码并登录。仅限该账号使用一次，15 分钟有效，'+time(expires)+' 到期。</p>'+
      actions(button("撤销邀请","data-revoke"),button("复制邀请链接","data-copy-invite data-send"))+
      '<input class="familyLink" aria-label="邀请链接" autocomplete="off" readonly hidden>'+
      '<p>'+inviteHint+'</p>'+button("查看成员","data-refresh"),"扫码加入家庭");
    this.dialog.querySelector(".familyLink").value=link;
    this.expiry=setTimeout(()=>{if(this.session.live)this.refresh("二维码已过期，请核对成员权限。")},Math.min(remaining,900000));
    // Copy stays usable while the optional QR encoder loads.
    void renderCode(this.dialog.querySelector("[data-invite-qr]"),link);
  }
  async click(event){
    const b=event.target.closest("button");if(!b||this.busy||b.disabled||!this.session.live)return;
    const d=b.dataset,stamp=this.tick;
    try{
      if(d.done!=null){this.dialog.close();return}
      if(d.refresh!=null)return this.refresh("",d.list!=null);
      if(d.copy!=null||d.copyInvite!=null){
        const link=this.dialog.querySelector(".familyLink");
        try{await navigator.clipboard.writeText(link.value);b.textContent="已复制"}
        catch{link.hidden=false;link.select();b.textContent="请选择并复制"}
        return;
      }
      if(d.invite!=null)return this.inviteList();
      if(d.inviteUser!=null)return this.member(Number(d.inviteUser),true);
      if(d.editInvite!=null)return this.member(this.index,true,true);
      if(d.revoke!=null){
        const u=this.active;
        return this.confirm({type:"hdc_family/cancel_invite",user_id:u.id},
          "撤销发给 "+(u.name||"该成员")+" 的当前邀请？账号已有的权限不变。","撤销邀请");
      }
      if(d.member!=null)this.member(Number(d.member));
      if(d.back!=null)return this.pending?.type==="hdc_family/cancel_invite"?this.refresh():this.summary();
      if(d.review!=null){
        if(this.inviting)return this.reviewInvite();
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
          const result=await this.c.sendMessagePromise(msg);
          if(!this.session.live||stamp!==this.tick)return;
          if(msg.type==="hdc_family/invite")await this.issued(result);
          else if(msg.type==="hdc_family/cancel_invite")await this.refresh(result?.cancelled?"邀请已撤销。":"请核对邀请状态。");
          else await this.refresh("已保存。其他设备刷新页面后即可查看。");
        }finally{this.busy=false}
      }
    }catch(e){if(stamp===this.tick&&this.session.live)this.fail(e)}
  }
  destroy(){this.tick++;clearTimeout(this.expiry);this.dialog.close();this.dialog.remove()}
}
