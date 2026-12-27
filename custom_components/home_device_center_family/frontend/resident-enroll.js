// SPDX-License-Identifier: Apache-2.0
// A request is not a login. Only an authenticated administrator can issue
// a link, view the queue and approve a new local account.
import {escapeText as esc} from "./inventory.js";

const style='<style>'+
  '.enrollGate,.enrollSheet{overflow-wrap:anywhere}'+
  '.enrollGate .appFields{width:100%;text-align:left}'+
  '.enrollGate label{display:block;font-size:.94rem;font-weight:550;margin:12px 0 4px}'+
  '.enrollGate input,.enrollSheet input[type=text]{font:inherit;background:var(--soft);color:var(--ink);width:100%;min-height:48px;border:1px solid var(--line);border-radius:10px;padding:10px 12px}'+
  '.enrollGate small{display:block;margin-top:6px}'+
  '.enrollGate [role=alert]:empty{display:none}'+
  '.enrollGate .primary{margin-top:8px}'+
  '.enrollGate .appCode,.enrollSheet .appCode{display:block;letter-spacing:.14em;font-size:1.85rem;font-weight:600;font-variant-numeric:tabular-nums}'+
  '.enrollSheet .entry{display:flex;align-items:center;gap:16px;width:100%;min-height:50px;padding:10px 0;border-bottom:1px solid var(--line);justify-content:space-between;text-align:left}'+
  '.enrollSheet .entry span{color:var(--ink);min-width:0}'+
  '.enrollSheet .entry small{display:block;font-weight:400}'+
  '.enrollSheet .entry input{width:21px;height:21px;flex:none;accent-color:var(--blue)}'+
  '.enrollSheet select{max-width:60%;font:inherit;color:var(--ink);background:var(--soft);border:0;border-radius:8px;padding:8px}'+
  '.enrollSheet p,.enrollGate p{font-size:.94rem;line-height:1.55}'+
  '.enrollSheet .qr{margin:14px auto;background:white;border-radius:9px;width:min(248px,100%);padding:4px}'+
  '.enrollSheet .qr svg{display:block;width:100%;height:auto}'+
  '.enrollSheet .qr:empty{display:none}'+
  '.enrollGate .appWarning{color:var(--hot);font-weight:550;margin:14px 0 4px}'+
  '.enrollGate label.appTrust{display:flex;align-items:center;gap:10px;min-height:44px;margin:0}'+
  '.enrollGate .appTrust input{width:21px;height:21px;min-height:0;flex:none;margin:0;padding:0;accent-color:var(--blue)}'+
  '.enrollSheet button:disabled{cursor:default}'+
  '.enrollSheet .caution,.enrollSheet [role=alert]{color:var(--hot)}'+
  '.enrollSheet .mainAction{background:#0866d8;color:white;font-weight:600}'+
  '.enrollSheet h3{font-size:1rem;font-weight:550}'+
  '</style>';

const fail=code=>Object.assign(Error(code),{code});
const need=(value,code="invalid")=>{if(!value)throw fail(code)};
const text=x=>typeof x==="string"&&x.trim().length>0;
const ticketOK=t=>typeof t==="string"&&/^[A-Za-z0-9_-]{43}$/.test(t);
const codeOK=c=>typeof c==="string"&&/^[0-9]{6}$/.test(c);
const timeOK=t=>Number.isSafeInteger(t)&&t>0&&t<8640000000000;
const timeLabel=t=>new Date(t*1000).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit",hour12:false});
const notice=(code,table)=>Object.hasOwn(table,code)?table[code]:table.unknown;
const publicNotice={
  invalid:"请核对昵称和登录名，或向管理员索取新二维码。",
  expired:"申请码已失效，请联系管理员重新生成。",
  busy:"暂时无法提交，请稍后重试。",
  unknown:"未能确认是否提交成功，请先与管理员核对。"
};
const adminNotice={
  unavailable:"当前无法创建本地账号，请检查 HA 登录方式。",
  unauthorized:"请用管理员账号重新登录。",
  expired:"这份申请或二维码已失效，请刷新。",
  invalid:"请核对账号、房间和权限。",
  conflict:"家庭设置已有变化，请刷新后重新核对。",
  duplicate:"登录名已被使用。请家人换一个登录名重新申请。",
  storage:"未能保存权限，请刷新后重新核对。",
  partial:"暂时无法确认审批结果，请刷新核对。",
  failed:"未能确认处理结果，请刷新申请列表。",
  unknown:"无法确认处理结果，请刷新列表核对。"
};
const titleLink='<a href="./index.html">去登录</a>';

export function applicationLink(base,ticket){
  const page=new URL(base);
  need(/^https?:$/.test(page.protocol)&&!page.username&&!page.password&&ticketOK(ticket));
  const link=new URL("./index.html",page);
  link.hash="apply="+ticket;
  return link.href;
}

export function applicationFields(name,username){
  need(text(name)&&Array.from(name.trim()).length<=32&&!/[\p{C}<>\u2028\u2029]/u.test(name),"nickname");
  need(text(username)&&/^[a-z][a-z0-9_]{2,31}$/.test(username.trim()),"username");
  return {name:name.trim(),username:username.trim()};
}

// No login cookie, URL parameters or redirects. Never echo raw transport errors.
async function post(step,fields,signal){
  const ctrl=new AbortController(),abort=()=>ctrl.abort();
  if(signal?.aborted)throw fail("unknown");
  signal?.addEventListener("abort",abort,{once:true});
  const timer=setTimeout(abort,15000);
  let response,body;
  try{
    response=await fetch("/api/hdc_family/"+step,{
      method:"POST",mode:"same-origin",credentials:"omit",redirect:"error",cache:"no-store",
      referrerPolicy:"strict-origin",headers:{"Content-Type":"application/json"},
      body:JSON.stringify(fields),signal:ctrl.signal
    });
    body=await response.json();
  }catch{throw fail("unknown")}
  finally{clearTimeout(timer);signal?.removeEventListener("abort",abort)}
  if(!response.ok||body?.error){
    const allowed=step==="finish"?["expired","busy","invalid","partial","failed","duplicate"]:["expired","busy","invalid"];
    throw fail(response.status===410?"expired":allowed.includes(body?.error)?body.error:"unknown");
  }
  return body;
}

export async function submitApplication(ticket,name,username,signal){
  need(ticketOK(ticket),"expired");
  const fields=applicationFields(name,username);
  const body=await post("apply",{flow:"self",ticket,...fields},signal);
  need(codeOK(body?.code)&&timeOK(body.expires)&&ticketOK(body.receipt),"unknown");
  return {code:body.code,expires:body.expires,receipt:body.receipt};
}

export async function requestStatus(receipt,signal){
  need(ticketOK(receipt),"expired");
  const body=await post("status",{receipt},signal);
  need(["pending","approved"].includes(body?.state)&&timeOK(body.expires),"unknown");
  return {state:body.state,expires:body.expires};
}

export function passwordValid(value,login){
  return text(value)&&value.trim().toLowerCase()!==login&&value.length<=72&&Array.from(value).length>=12&&
    !/[\p{C}\u2028\u2029]/u.test(value)&&new TextEncoder().encode(value).length<=72;
}

export async function createAccount(receipt,password,login,signal){
  need(ticketOK(receipt),"expired");
  need(passwordValid(password,login));
  const result=await post("finish",{receipt,password},signal);
  need(result?.created===true,"unknown");
}

const finishNotice={
  invalid:"密码不符合要求，请重新设置。",
  busy:"操作太频繁，请稍后再试。",
  duplicate:"该登录名已被使用，请重新扫码申请其他登录名。",
  partial:"需要管理员核对账号和权限，请先联系管理员。",
  failed:"未能创建账号，请联系管理员核对后重新申请。",
  unknown:"暂时无法确认账号状态。请先尝试登录，或联系管理员核对。"
};

// The browser that submitted the application keeps the receipt in memory.
// Reloading or leaving the page abandons this flow. A code is never a receipt.
export function openApplication(app,ticket){
  const root=document.createElement("main");
  const controller=new AbortController();
  const q=s=>root.querySelector(s);
  let receipt=null,login=null,poll,expiry;
  const active=()=>root.isConnected&&!controller.signal.aborted;
  const clear=()=>{
    clearTimeout(poll);clearTimeout(expiry);
    for(const field of root.querySelectorAll("input[type=password]"))field.value="";
  };
  const render=body=>{
    clear();
    root.innerHTML=style+'<div class="gateBody">'+body+'</div>';
  };
  const stop=()=>{
    ticket=receipt=login=null;clear();controller.abort();
    root.replaceChildren();root.remove();
  };
  const finish=body=>{
    ticket=receipt=login=null;controller.abort();render(body+titleLink);
  };
  const invalid=()=>finish('<h1>申请已失效</h1><p role="alert">申请已过期或被撤销，请联系管理员重新生成申请码。</p>');
  root.className="gate enrollGate";
  app.replaceChildren(root);
  if(!ticketOK(ticket)){invalid();return {destroy:stop}}
  render('<h1>申请家庭账号</h1><p>通过后在此设置密码。请保留本页，不要刷新。</p>'+
    '<div class="appFields">'+
    '<label for="applyName">昵称</label><input id="applyName" data-apply-name required autocomplete="off" maxlength="64">'+
    '<label for="applyUsername">登录名</label><input id="applyUsername" data-apply-username required autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" aria-describedby="usernameHelp" maxlength="32">'+
    '<small id="usernameHelp">3 至 32 位，小写字母开头，可用数字和下划线。</small></div>'+
    '<p role="alert"></p><button class="primary" data-apply-submit>提交申请</button>'+
    '<a href="./index.html">已有账号，去登录</a>');
  const name=q("[data-apply-name]"),username=q("[data-apply-username]");
  const submit=q("[data-apply-submit]"),error=q("[role=alert]");
  const send=async event=>{
    if(!event.isTrusted||submit.disabled||!ticket||!active())return;
    let fields;
    try{fields=applicationFields(name.value,username.value)}
    catch(e){
      const nick=e.code==="nickname";
      error.textContent=nick?"昵称为 1 至 32 个字，请勿使用尖括号或控制字符。":"登录名请用小写字母开头，限 3 至 32 位小写字母、数字或下划线。";
      (nick?name:username).focus();return;
    }
    submit.disabled=name.disabled=username.disabled=true;
    submit.textContent="正在提交…";error.textContent="";
    try{
      const result=await submitApplication(ticket,fields.name,fields.username,controller.signal);
      if(!active())return;
      ticket=null;receipt=result.receipt;login=fields.username;
      waitForReview(result.code,result.expires);
    }catch(e){
      if(!active())return;
      if(e.code==="expired"){invalid();return}
      error.textContent=notice(e.code,publicNotice);
      if(e.code==="busy"||e.code==="invalid"){
        submit.disabled=name.disabled=username.disabled=false;
        submit.textContent="提交申请";
      }else{ticket=null;submit.textContent="请与管理员核对"}
    }
  };
  submit.addEventListener("click",send);
  username.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.isComposing)send(e)});
  return {destroy:stop};

  function waitForReview(code,expires){
    render('<h1>等待管理员确认</h1><p>请当面出示核对码</p>'+
      '<strong class="appCode" data-apply-code>'+code+'</strong>'+
      '<small>'+timeLabel(expires)+' 到期</small>'+
      '<p>请保留本页，通过后即可设置密码。</p><small role="status"></small>'+
      '<button data-apply-check>检查进度</button>');
    const check=q("[data-apply-check]"),status=q("[role=status]");
    const schedule=()=>{
      clearTimeout(poll);
      if(active()&&!document.hidden&&check.isConnected&&!check.disabled)poll=setTimeout(refresh,5000);
    };
    const visibility=()=>{if(document.hidden)clearTimeout(poll);else refresh()};
    async function refresh(){
      if(!active()||document.hidden||!check.isConnected||check.disabled)return;
      clearTimeout(poll);check.disabled=true;status.textContent="";
      try{
        const result=await requestStatus(receipt,controller.signal);
        if(!active()||!check.isConnected)return;
        if(result.state==="approved"){
          document.removeEventListener("visibilitychange",visibility);
          askPassword(result.expires);return;
        }
        status.textContent="还在等待审批";
      }catch(e){
        if(!active()||!check.isConnected)return;
        if(e.code==="expired"){invalid();return}
        status.textContent="暂时无法查询，稍后自动重试。";
      }finally{check.disabled=false;schedule()}
    }
    document.addEventListener("visibilitychange",visibility,{signal:controller.signal});
    check.addEventListener("click",refresh);
    schedule();
    // Allow a last-minute approval to extend the server-side expiry.
    expiry=setTimeout(invalid,1800000);
  }

  function askPassword(expires){
    const http=location.protocol!=="https:";
    render('<h1>设置密码</h1><p>'+esc(login)+' 已通过审批，请在 '+timeLabel(expires)+' 前完成。</p>'+
      '<div class="appFields">'+
      '<label for="newSecret">新密码</label><input id="newSecret" data-apply-password type="password" autocomplete="new-password" required aria-describedby="secretHelp">'+
      '<small id="secretHelp">至少 12 个字符，最多 72 字节，不能与登录名相同。</small>'+
      '<label for="repeatSecret">确认密码</label><input id="repeatSecret" data-apply-repeat type="password" autocomplete="new-password" required>'+
      (http?'<p class="appWarning">当前使用 HTTP，密码会以明文发送。建议改用 HTTPS。请勿在公共网络上继续。</p>'+
        '<label class="appTrust"><input type="checkbox" data-apply-trust>我正在使用可信的家庭网络</label>':"")+
      '</div><p role="alert"></p><button class="primary" data-apply-finish'+(http?" disabled":"")+'>设置密码并创建账号</button>');
    const first=q("[data-apply-password]"),second=q("[data-apply-repeat]"),trust=q("[data-apply-trust]");
    const button=q("[data-apply-finish]"),message=q("[role=alert]");
    const expireAt=Date.now()+900000;
    expiry=setTimeout(invalid,900000);
    trust?.addEventListener("change",()=>{button.disabled=!trust.checked});
    const save=async event=>{
      if(!event.isTrusted||button.disabled||!button.isConnected||!active()||document.hidden||(http&&!trust?.checked))return;
      if(!passwordValid(first.value,login)){
        message.textContent="请核对长度，避免只用空格、使用控制字符或重复登录名。";first.focus();return;
      }
      if(first.value!==second.value){
        message.textContent="两次输入不一致，请再确认一次。";second.value="";second.focus();return;
      }
      button.disabled=first.disabled=second.disabled=true;
      if(trust)trust.disabled=true;
      button.textContent="正在创建…";message.textContent="";
      clearTimeout(expiry);
      try{
        const submitted=createAccount(receipt,first.value,login,controller.signal);
        first.value=second.value="";
        await submitted;
        if(active())finish('<h1>账号已创建</h1><p>请在家中网络使用 '+esc(login)+' 登录。</p>');
      }catch(e){
        if(!active())return;
        if(e.code==="expired"){invalid();return}
        const reason=notice(e.code,finishNotice);
        if(e.code!=="invalid"&&e.code!=="busy"){
          finish('<h1>请核对账号</h1><p role="alert">'+reason+'</p>');return;
        }
        expiry=setTimeout(invalid,Math.max(0,expireAt-Date.now()));
        button.disabled=first.disabled=second.disabled=false;
        if(trust)trust.disabled=false;
        button.textContent="设置密码并创建账号";message.textContent=reason;first.focus();
      }
    };
    button.addEventListener("click",save);
    second.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.isComposing)save(e)});
  }
}

const btn=(key,label,primary=false)=>'<button type="button" data-enroll-'+key+
  (primary?' class="mainAction"':'')+'>'+esc(label)+'</button>';
const actions=(...items)=>'<div class="sheetButtons">'+items.join("")+'</div>';
const row=(key,value)=>'<div class="entry"><small>'+key+'</small><span>'+esc(value)+'</span></div>';
const roles={view:"仅查看",control:"灯光与风扇"};
const warning=role=>'<p class="caution">'+(role==="view"?
  'HA 只读账号可在原生 HA 中查看其他房间的设备。':
  'HA 普通账号可在原生 HA 中查看和控制其他房间的设备。')+
  '房间与设备限制仅在家庭页生效。</p>';

export function parseQueue(doc){
  need(Number.isSafeInteger(doc?.revision)&&doc.revision>=0&&typeof doc.available==="boolean");
  need(Array.isArray(doc.area_options)&&Array.isArray(doc.pending));
  need(doc.link_expires===null||timeOK(doc.link_expires));
  const area_options=doc.area_options.map(({id,name})=>{
    need(text(id)&&text(name));return {id,name};
  });
  const pending=doc.pending.map(({id,name,username,code,expires,state})=>{
    need(state==="pending"||state==="approved");
    need(text(id)&&timeOK(expires)&&codeOK(code));
    const clean=applicationFields(name,username);
    need(clean.name===name&&clean.username===username);
    return {id,name,username,code,expires,state};
  });
  for(const items of [area_options,pending])need(new Set(items.map(v=>v.id)).size===items.length);
  return {revision:doc.revision,available:doc.available,link_expires:doc.link_expires,area_options,pending};
}

export function approveMessage(doc,id,role,areas,verified){
  const request=doc.pending.find(r=>r.id===id);
  need(doc.available&&request?.state==="pending"&&verified===true&&Object.hasOwn(roles,role)&&typeof role==="string");
  need(request.expires*1000>Date.now(),"expired");
  need(areas===null||(Array.isArray(areas)&&areas.length>0&&new Set(areas).size===areas.length&&
    areas.every(a=>doc.area_options.some(v=>v.id===a))));
  return {type:"hdc_family/enroll_approve",flow:"self",request_id:id,revision:doc.revision,role,areas:areas?.slice()??null};
}

export class Enroll{
  constructor(session,host){
    this.session=session;
    this.dialog=document.createElement("dialog");
    this.dialog.className="enrollSheet";
    this.dialog.setAttribute("aria-label","账号申请");
    this.dialog.addEventListener("cancel",e=>{
      if(this.busy)e.preventDefault();
      else this.reset();
    });
    this.dialog.addEventListener("close",()=>{if(!this.dialog.open)this.reset()});
    this.dialog.addEventListener("change",()=>this.sync());
    this.dialog.addEventListener("click",e=>this.click(e));
    host.append(this.dialog);
    this.tick=0;
  }
  active(stamp){
    return this.session.live&&this.session.user.is_admin&&this.dialog.open&&this.dialog.isConnected&&stamp===this.tick;
  }
  q(selector){return this.dialog.querySelector(selector)}
  reset(){
    this.tick++;
    this.clearSecrets();
    this.pending=null;this.doc=null;this.request=null;this.busy=false;
    this.dialog.replaceChildren();
  }
  destroy(){
    this.reset();this.dialog.close();this.dialog.remove();
  }
  open(){
    if(this.dialog.open||!this.dialog.isConnected||!this.session.live||!this.session.user.is_admin)return;
    this.dialog.showModal();
    this.refresh();
  }
  clearSecrets(){
    clearTimeout(this.expiry);
    const link=this.q("[data-enroll-link]");
    if(link)link.value="";
  }
  show(heading,body){
    this.clearSecrets();this.pending=null;
    this.dialog.innerHTML=style+'<div class="sheetTop"><h2>'+esc(heading)+'</h2>'+
      btn("close","完成")+'</div>'+body;
    this.dialog.scrollTop=0;
  }
  failure(code){
    this.show("账号申请",'<p role="alert">'+notice(code,adminNotice)+'</p>'+
      '<a href="/config/person" target="_blank" rel="noopener noreferrer">查看 HA 用户 ↗</a>'+
      actions(btn("refresh","刷新列表")));
  }
  async refresh(message=""){
    const stamp=++this.tick;
    this.show("账号申请",'<p role="status">正在读取…</p>');
    try{
      const result=await this.session.conn.sendMessagePromise({type:"hdc_family/enroll_list"});
      if(!this.active(stamp))return;
      this.doc=parseQueue(result);
      this.summary(message);
    }catch(e){if(this.active(stamp))this.failure(e?.code)}
  }
  summary(message=""){
    const d=this.doc;
    const active=d.link_expires&&d.link_expires*1000>Date.now();
    const list=d.pending.map((r,i)=>'<button class="entry" data-enroll-request="'+i+'"><span>'+
      esc(r.name)+'<small>'+esc(r.username)+(r.state==="approved"?' · 待设置密码':' · 待审批')+'</small></span><small>'+timeLabel(r.expires)+' 到期 ›</small></button>').join("");
    this.show("账号申请",(message?'<p role="status">'+esc(message)+'</p>':"")+
      '<div class="entry"><h3>进行中'+(list?' · '+d.pending.length:'')+'</h3>'+btn("refresh","刷新")+'</div>'+
      (list||'<p>暂无新申请</p>')+
      (d.available?'<p>家人扫码填写昵称和登录名。请保留扫码页面，通过后由本人设置密码。</p>':
        '<p role="alert">'+adminNotice.unavailable+'</p>')+
      (active?'<p>上次的二维码将在 '+timeLabel(d.link_expires)+' 失效。</p>':"")+
      actions(active?btn("cancel","撤销二维码"):"",d.available?btn("start",active?"重新生成":"生成申请码",true):""));
  }
  async issued({ticket,expires}){
    const link=applicationLink(this.session.applicationBase||location.href,ticket);
    need(timeOK(expires)&&expires*1000>Date.now(),"expired");
    this.show("扫码申请账号",'<div class="qr" data-enroll-qr role="img" aria-label="账号申请二维码"></div>'+
      '<p>仅供一人申请，15 分钟有效，'+timeLabel(expires)+' 到期。请家人保持扫码页打开。</p>'+
      actions(btn("cancel","撤销二维码"),btn("copy","复制申请链接"))+
      '<input type="text" aria-label="账号申请链接" readonly hidden autocomplete="off" data-enroll-link>'+
      '<p>家人提交后，请点「查看申请」并当面核对。</p>'+actions(btn("refresh","查看申请",true)));
    this.q("[data-enroll-link]").value=link;
    this.expiry=setTimeout(()=>{if(this.active(this.tick))this.refresh("申请码已到期。")},Math.min(900000,expires*1000-Date.now()));
    const box=this.q("[data-enroll-qr]");
    try{
      const {qrSvg}=await import("./resident-qr.js");
      if(box.isConnected)box.innerHTML=qrSvg(link);
    }catch{
      if(box.isConnected)box.outerHTML='<p>二维码暂不可用，请复制申请链接。</p>';
    }
  }
  edit(i,back=false){
    const r=this.doc.pending[i];
    need(r);this.request=r;this.index=i;
    if(r.state==="approved"){
      this.show("待设置密码",row("昵称",r.name)+row("登录名",r.username)+
        '<p>请家人在 '+timeLabel(r.expires)+' 前回到原扫码页面设置密码。设置完成后账号才会创建。</p>'+
        actions(btn("back","返回列表"),btn("deny","撤销批准")));
      return;
    }
    if(!back){this.role="view";this.areas=[];this.verified=false}
    const d=this.doc;
    this.show("核对申请",row("昵称",r.name)+row("登录名",r.username)+
      '<p>请与家人当面核对这 6 位数字</p><strong class="appCode">'+r.code+'</strong>'+
      '<label class="entry">已和本人核对<input type="checkbox" data-enroll-verified'+(this.verified?" checked":"")+'></label>'+
      '<label class="entry">家庭页权限<select data-enroll-role>'+Object.entries(roles).map(([k,v])=>
        '<option value="'+k+'"'+(this.role===k?" selected":"")+'>'+v+'</option>').join("")+'</select></label>'+
      '<div data-enroll-warning></div><h3>家庭页可见房间</h3>'+
      '<label class="entry">全部房间<input type="checkbox" data-enroll-all'+(this.areas===null?" checked":"")+'></label>'+
      '<section data-enroll-rooms>'+d.area_options.map((a,j)=>'<label class="entry">'+esc(a.name)+
        '<input type="checkbox" data-enroll-area="'+j+'"'+(this.areas?.includes(a.id)?" checked":"")+'></label>').join("")+'</section>'+
      (!d.available?'<p role="alert">'+adminNotice.unavailable+'</p>':"")+
      actions(btn("deny","拒绝"),btn("review","下一步",true))+btn("back","返回列表"));
    this.sync();
  }
  sync(){
    const select=this.q("[data-enroll-role]");if(!select)return;
    this.role=select.value;
    this.verified=this.q("[data-enroll-verified]").checked;
    const all=this.q("[data-enroll-all]").checked;
    this.q("[data-enroll-rooms]").hidden=all;
    this.areas=all?null:Array.from(this.dialog.querySelectorAll("[data-enroll-area]:checked"),
      x=>this.doc.area_options[Number(x.dataset.enrollArea)]?.id);
    this.q("[data-enroll-warning]").innerHTML=warning(this.role);
    this.q("[data-enroll-review]").disabled=!this.verified||this.areas?.length===0||!this.doc.available;
  }
  review(){
    const r=this.request;
    const msg=approveMessage(this.doc,r.id,this.role,this.areas,this.verified);
    const rooms=this.areas===null?"全部房间":this.doc.area_options.filter(a=>this.areas.includes(a.id)).map(a=>a.name).join("、");
    this.show("确认通过申请",row("昵称",r.name)+row("登录名",r.username)+row("家庭页权限",roles[this.role])+
      row("可见房间",rooms)+'<p>家人设置密码后，将创建仅限本地登录的 HA '+(this.role==="view"?"只读":"普通")+'账号，无管理员权限。</p>'+
      warning(this.role)+actions(btn("edit","返回修改"),btn("approve","通过申请",true)));
    this.pending=msg;
  }
  received(result){
    need(result?.approved===true&&timeOK(result.expires)&&!Object.hasOwn(result,"password"),"partial");
    this.show("申请已通过",row("登录名",this.request.username)+
      '<p>请家人在 '+timeLabel(result.expires)+' 前回到原扫码页面，自行设置密码。设置完成后才能在家中网络登录。</p>'+
      actions(btn("refresh","查看申请")));
  }
  async commit(msg,stamp){
    this.busy=true;
    this.dialog.querySelectorAll("button,input,select").forEach(el=>el.disabled=true);
    try{
      await this.session.check();
      if(!this.active(stamp))return;
      const result=await this.session.conn.sendMessagePromise(msg);
      if(!this.active(stamp))return;
      switch(msg.type){
        case "hdc_family/enroll_start":return await this.issued(result);
        case "hdc_family/enroll_cancel":
          need(result?.cancelled===true);return await this.refresh("二维码已撤销。");
        case "hdc_family/enroll_deny":
          need(result?.done===true);return await this.refresh(this.request.state==="approved"?"已撤销批准。":"已拒绝申请。");
        case "hdc_family/enroll_approve":this.received(result);break;
      }
    }finally{this.busy=false}
  }
  async click(event){
    const b=event.target.closest("button");
    const stamp=this.tick;
    if(!b||this.busy||b.disabled||!this.active(stamp))return;
    const d=b.dataset;
    try{
      if(d.enrollClose!=null){this.reset();this.dialog.close();return}
      if(d.enrollRefresh!=null)return this.refresh();
      if(d.enrollBack!=null)return this.summary();
      if(d.enrollRequest!=null)return this.edit(Number(d.enrollRequest));
      if(d.enrollEdit!=null)return this.edit(this.index,true);
      if(d.enrollReview!=null)return this.review();
      if(d.enrollDeny!=null){
        const approved=this.request.state==="approved";
        this.show(approved?"撤销这次批准？":"拒绝这份申请？",row("昵称",this.request.name)+row("登录名",this.request.username)+
          '<p>不会创建账号。家人需要重新扫码申请。</p>'+actions(btn("edit","返回"),btn("reject",approved?"确认撤销":"确认拒绝")));
        this.pending={type:"hdc_family/enroll_deny",request_id:this.request.id};return;
      }
      if(!event.isTrusted)return;
      if(d.enrollCopy!=null){
        const el=this.q("[data-enroll-link]");
        try{await navigator.clipboard.writeText(el.value);b.textContent="已复制"}
        catch{el.hidden=false;el.select();b.textContent="请手动复制"}
        return;
      }
      if(d.enrollStart!=null&&this.doc.available){
        if(this.doc.link_expires*1000>Date.now()){
          this.show("重新生成申请码？",'<p>上次的二维码会立即失效。</p>'+
            actions(btn("back","返回"),btn("replace","重新生成",true)));
          return;
        }
        return await this.commit({type:"hdc_family/enroll_start"},stamp);
      }
      if(d.enrollReplace!=null)return await this.commit({type:"hdc_family/enroll_start"},stamp);
      if(d.enrollCancel!=null)return await this.commit({type:"hdc_family/enroll_cancel"},stamp);
      if((d.enrollReject!=null&&this.pending?.type==="hdc_family/enroll_deny")||
         (d.enrollApprove!=null&&this.pending?.type==="hdc_family/enroll_approve")){
        const msg=this.pending;this.pending=null;
        await this.commit(msg,stamp);
      }
    }catch(e){if(this.active(stamp))this.failure(e?.code)}
  }
}
