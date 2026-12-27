// SPDX-License-Identifier: Apache-2.0
import {takeInvite,rememberInvite,forgetInvite,previewInvite,acceptInvite,joinScreen} from "./resident-join.js";
import {Auth} from "./resident-auth.js";
import {connectHA} from "./resident-socket.js";
import {Session,identity,readAccess} from "./resident-session.js";
import {escapeText as esc} from "./inventory.js";

// Some browsers omit WebSocket schemes from CSP 'self'. Pin both transports
// to this origin before opening a session or starting any authorization flow.
const policy=document.createElement("meta");
policy.httpEquiv="Content-Security-Policy";
policy.content="connect-src 'self' "+(location.protocol==="https:"?"wss://":"ws://")+location.host;
document.head.append(policy);

const app=document.querySelector("#app"),admin=document.body.dataset.view==="admin";
const mode=matchMedia("(prefers-color-scheme: dark)");
const symbol=p=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+p+'"/></svg>';
const mark=symbol("M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10");
const person=symbol("M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0M15 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0M5.6 19a6.7 5.7 0 0 1 12.8 0");
let applying=false,enroll,health,invite=null,offered=false;
let auth,session,conn,page,sharing,revision=0,retries=0,timer,loginId,checking=false;
function clean(){
  offered=false;revision++;clearTimeout(timer);checking=false;
  enroll?.destroy();enroll=null;
  health?.destroy();health=null;
  sharing?.destroy();sharing=null;
  page?.destroy();page=null;
  session?.stop();session=null;
  const old=conn;conn=null;old?.close();loginId=null;
  app.replaceChildren();
}
function login(message=""){
  clean();
  if(invite===false){app.innerHTML=joinScreen(null,null);return}
  app.innerHTML='<main class="gate"><div class="gateBody"><div class="logo">'+mark+'</div>'+
    (invite?'<h1>加入家庭</h1><p>请使用收到邀请的 Home Assistant 账号登录，确认房间和权限后即可加入。</p>':'<h1>'+(admin?"家庭管理":"我的家")+'</h1><p>使用你的 Home Assistant 账号</p>')+
    '<button class="primary" data-login>登录</button>'+
    '<label class="remember"><input type="checkbox" id="remember">在这台设备上保持登录</label>'+
    (invite?'<button data-skip-invite>暂不加入</button>':"")+
    (message?'<p role="alert">'+esc(message)+'</p>':'')+'</div></main>';
}
function shell(user){
  const title=admin?"家庭管理":"我的家";
  app.innerHTML='<header class="siteHead">'+
    (admin?'<a class="back" href="./index.html">'+symbol("m15 5-7 7 7 7")+'我的家</a>':'')+
    '<h1>'+title+'</h1><div class="topActions">'+
    (admin&&user.is_admin?'<button data-sharing aria-label="家庭共享" disabled>共享</button><button data-open-enroll aria-label="账号申请" disabled>申请</button><button data-open-health aria-label="系统健康" disabled>健康</button>':'')+
    (!admin&&user.is_admin?'<a href="./admin.html">管理</a>':'')+
    '<button data-account aria-label="我的账号">'+person+'</button></div></header><div id="content">'+
    '<div role="status" class="opening">正在读取设备…</div></div>'+
    '<dialog id="account" aria-labelledby="accountTitle"><div class="sheetTop"><h2 id="accountTitle">我的账号</h2>'+
    '<button data-close>完成</button></div><p class="accountName">'+esc(user.name||"家庭成员")+'</p><small>'+
    (user.is_admin?"管理员":"家庭成员")+'</small><div class="accountButtons">'+
    (user.is_admin?(admin?'<a href="./index.html">我的家</a>':'<a href="./admin.html">家庭管理</a>'):'')+
    '<button data-logout>退出登录</button></div></dialog>';
  return app.querySelector("#content");
}
function offline(){
  clean();const round=revision;
  app.innerHTML='<div class="opening"><p>连接已断开</p><button data-retry>重新连接</button></div>';
  timer=setTimeout(()=>{if(round===revision)start()},Math.min(30000,1500*(2**Math.min(5,retries++))));
}
async function start(callback=false){
  clean();const round=revision,attempt=auth.current()?.refresh;
  app.innerHTML='<div class="opening" role="status">正在连接…</div>';
  try{
    const access=await (callback?auth.login():auth.restore());
    if(round!==revision)return;
    if(!access){login();return}
    loginId=auth.current()?.refresh;
    const c=await connectHA("/api/websocket",access);
    if(round!==revision){c.close();return}
    conn=c;c.addEventListener("disconnected",()=>{if(round===revision)offline()});
    const user=await identity(c);if(round!==revision)return;
    if(admin&&!user.is_admin){
      clean();app.innerHTML='<main id="denied" class="opening"><h1>仅限家庭管理员</h1><a href="./index.html">返回我的家</a><button data-logout>退出登录</button></main>';return;
    }
    if(invite!==null){
      let offer=null;
      if(invite&&!user.is_admin){
        try{offer=await previewInvite(c,invite)}
        catch(e){if(["offline","timeout","disconnected","auth_invalid"].includes(e.code))throw e}
      }
      if(round!==revision)return;
      offered=!!offer;
      app.innerHTML=joinScreen(user,offer);
      return;
    }
    let policy;
    try{policy=await readAccess(c,user)}
    catch(e){
      if(e.code!=="unknown_command"&&e.code!=="offline")throw e;
      if(round!==revision)return;
      clean();app.innerHTML='<main class="opening"><h1>家庭服务尚未启用</h1><p>请让管理员在 HA 添加「家庭中心」集成。</p><button data-retry>重新连接</button><button data-logout>退出登录</button></main>';return;
    }
    if(round!==revision)return;
    if(policy.role==="blocked"){
      clean();app.innerHTML='<main id="denied" class="opening"><h1>家庭访问已停用</h1><p>请联系家庭管理员。</p><button data-retry>重新检查</button><button data-logout>退出登录</button></main>';return;
    }
    const main=shell(user);
    session=new Session(c,user,admin,()=>page?.update(),()=>{if(round===revision)start()},policy);
    const current=session;
    await current.start();if(round!==revision)return;
    if(admin){
      const [{Sharing},{Enroll},{Health}]=await Promise.all([import("./resident-sharing.js"),import("./resident-enroll.js"),import("./resident-health.js"),import("./panel.js")]);if(round!==revision)return;
      sharing=new Sharing(current,app);
      enroll=new Enroll(current,app);
      health=new Health(current,app);
      for(const b of app.querySelectorAll("[data-sharing],[data-open-enroll],[data-open-health]"))b.disabled=false;
      const panel=document.createElement("home-device-family-panel");
      panel.hass={...current.hass,themes:{darkMode:mode.matches}};
      panel.view="devices";panel.narrow=false;
      const root=panel.shadowRoot;
      const style=document.createElement("style");
      style.textContent='.frame{height:100%;max-height:100%}.frame>header .heading{display:none}.frame>header{min-height:52px;display:flex;justify-content:space-between;gap:10px;padding:0 16px}.frame>header nav{flex:1;margin:0}.frame>header .tools{min-width:36px;width:auto}:host([compact]) .frame>header{min-height:52px;padding:0 8px}:host([compact]) .frame>header nav{margin:0;min-width:0}';
      root.append(style);
      root.querySelector('nav [data-view="space"]').textContent="家庭预览";
      main.replaceChildren(panel);
      page={update:()=>{panel.hass={...current.hass,themes:{darkMode:mode.matches}}},destroy:()=>panel.remove()};
    }else{
      const {Home}=await import("./resident-home.js");
      if(round!==revision)return;
      page=new Home(main,current);await page.start();
    }
    if(round===revision)retries=0;
  }catch(e){
    if(round!==revision)return;
    if(e.code==="auth_invalid"){
      const key=loginId||attempt;
      if(key&&key===auth.current()?.refresh)auth.clear();
      login("登录已过期，请重新登录。");
    }
    else if(e.code==="cancel"||e.code==="storage"||!auth.current())login(e.code==="storage"?"请允许此站点使用浏览器存储。":"登录未完成，请重试。");
    else if(e.code==="offline"||e.code==="timeout"||e.code==="disconnected"||!conn?.connected)offline();
    else{
      clean();app.innerHTML='<div class="opening" role="alert"><p>无法读取家庭信息</p><button data-retry>重试</button><button data-logout>退出登录</button></div>';
    }
  }
}
app.addEventListener("click",async e=>{
  const b=e.target.closest("button");if(!b||b.disabled)return;
  if(b.hasAttribute("data-skip-invite")){
    invite=null;forgetInvite(window);start();return;
  }
  if(b.hasAttribute("data-switch-account")){
    clean();app.innerHTML='<div class="opening">正在退出…</div>';
    try{await auth.logout();login()}catch{login("请重新登录。")}
    return;
  }
  if(b.hasAttribute("data-join")&&offered&&invite&&conn&&e.isTrusted){
    if(loginId!==auth.current()?.refresh){login("账号已更改，请重新登录。");return}
    const round=revision;
    offered=false;
    for(const btn of app.querySelectorAll("button"))btn.disabled=true;
    b.textContent="正在加入…";
    try{
      await acceptInvite(conn,invite);
      if(round!==revision)return;
      invite=null;forgetInvite(window);start();
    }catch{
      if(round!==revision)return;
      app.innerHTML='<main class="opening"><h1>未能确认加入结果</h1><p>请检查连接，或返回首页核对已生效的权限。</p><button data-retry>重新核对邀请</button><button data-skip-invite>返回首页</button></main>';
    }
    return;
  }
  if(b.hasAttribute("data-login")){
    b.disabled=true;
    try{if(invite)rememberInvite(window,invite);await auth.begin(app.querySelector("#remember").checked)}catch{forgetInvite(window);login("无法开始登录，请检查浏览器存储权限。")}
  }
  if(b.hasAttribute("data-open-enroll"))enroll?.open();
  if(b.hasAttribute("data-open-health"))health?.open();
  if(b.hasAttribute("data-sharing"))sharing?.open();
  if(b.hasAttribute("data-account"))app.querySelector("#account").showModal();
  if(b.hasAttribute("data-close"))app.querySelector("#account").close();
  if(b.hasAttribute("data-retry"))start();
  if(b.hasAttribute("data-logout")){
    clean();app.innerHTML='<div class="opening">正在退出…</div>';
    try{await auth.logout();login()}catch{login("已清除此设备的登录信息。服务器未确认退出，请在账号安全页核对。")}
  }
});
window.addEventListener("storage",e=>{
  if((!e.key||e.key==="hdc.family.oauth.session.v1")&&loginId&&auth.current()?.refresh!==loginId)login("登录信息已更改。");
});
window.addEventListener("pagehide",clean);
window.addEventListener("pageshow",e=>{if(e.persisted){applying=false;start()}});
window.addEventListener("online",()=>{if(!applying&&!conn&&auth.current())start()});
mode.addEventListener("change",()=>page?.update?.());
document.addEventListener("visibilitychange",async()=>{
  if(document.hidden||!session||checking)return;
  if(loginId!==auth.current()?.refresh){login();return}
  const round=revision;checking=true;
  try{await session.check();if(round===revision)page?.update()}
  catch{if(round===revision)offline()}
  finally{if(round===revision)checking=false}
});
async function application(){
  clean();applying=true;invite=null;
  const round=revision;
  const ticket=location.search?null:/^#apply=([a-zA-Z0-9_-]{43})$/.exec(location.hash)?.[1];
  try{
    history.replaceState(null,"",location.pathname);
    const {openApplication}=await import("./resident-enroll.js");
    if(round===revision)page=openApplication(app,ticket);
  }catch{if(round===revision)app.textContent="未能打开申请，请重新扫码。"}
}
try{
  if(window.top.location.origin!==location.origin)throw Error();
  if(!admin){
    if(!location.hash.startsWith("#apply"))invite=takeInvite(window);
    window.addEventListener("hashchange",()=>{
      if(location.hash.startsWith("#apply")){application();return}
      if(!location.hash.startsWith("#invite"))return;
      applying=false;
      invite=takeInvite(window);start();
    });
  }
  auth=new Auth();
  if(!admin&&location.hash.startsWith("#apply"))application();else start(true);
}catch{app.textContent="无法打开。请在浏览器中直接访问，并允许使用站点存储。"}
