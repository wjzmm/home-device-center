// SPDX-License-Identifier: Apache-2.0
import {escapeText as esc} from "./inventory.js";

const pending="hdc.family.invite.return.v1";
const valid=s=>typeof s==="string"&&/^[a-zA-Z0-9_-]{43}$/.test(s);

// The invitation is never a login credential. Strip it before OAuth or navigation.
// Only the originating tab carries the ticket across a sign-in redirect.
export function takeInvite(env){
  const {location,history}=env;
  const hash=location.hash, q=new URLSearchParams(location.search);
  const callback=q.has("state")&&(q.has("code")||q.has("error"));
  let saved;
  try{
    const s=env.sessionStorage;
    saved=s.getItem(pending);
    s.removeItem(pending);
  }catch{}
  if(hash?.startsWith("#invite")){
    history.replaceState(null,"",location.pathname+location.search);
    const token=hash.slice("#invite=".length);
    return !callback&&hash.startsWith("#invite=")&&valid(token)?token:false;
  }
  if(callback&&saved){
    try{
      const {ticket,time,path}=JSON.parse(saved);
      const age=Date.now()-time;
      if(valid(ticket)&&Number.isSafeInteger(time)&&age>=0&&age<900000&&path===location.pathname)return ticket;
    }catch{}
    return false;
  }
  return null;
}

export function rememberInvite(env,ticket){
  if(!valid(ticket))throw Error("invalid_invite");
  env.sessionStorage.setItem(pending,JSON.stringify({path:env.location.pathname,time:Date.now(),ticket}));
}
export function forgetInvite(env){
  try{env.sessionStorage.removeItem(pending)}catch{}
}
export function offerText(doc){
  if(!["control","view"].includes(doc?.role)||!Array.isArray(doc.rooms))throw Error("invalid_invite");
  if(doc.areas===null){
    if(doc.rooms.length!==0)throw Error("invalid_invite");
  }else if(!Array.isArray(doc.areas)||!doc.areas.length||doc.areas.length!==doc.rooms.length||
    doc.rooms.some(s=>typeof s!=="string"||!s.trim()))throw Error("invalid_invite");
  return {rooms:doc.areas===null?"全部房间":doc.rooms.join("、"),
    access:doc.role==="view"?"仅查看":"查看状态，控制单灯和风扇"};
}
export async function previewInvite(conn,ticket){
  if(!valid(ticket))throw Error("invalid_invite");
  return offerText(await conn.sendMessagePromise({type:"hdc_family/inspect",ticket}));
}
export async function acceptInvite(conn,ticket){
  if(!valid(ticket))throw Error("invalid_invite");
  const receipt=await conn.sendMessagePromise({type:"hdc_family/join",ticket});
  if(!Number.isSafeInteger(receipt?.revision)||receipt.revision<1)throw Error("invalid_invite");
}
export function joinScreen(user,offer){
  const item=(k,v)=>'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>';
  const switcher='<button data-switch-account>换个账号登录</button>';
  return '<main class="gate"><div class="gateBody joinBody">'+
    (offer?'<h1>加入家庭</h1><dl>'+item("账号",user.name||"家庭成员")+
      item("房间",offer.rooms)+item("权限",offer.access)+'</dl>'+
      '<p>确认后，这些设置将替换你在家庭页的原有权限。</p>'+
      '<button class="primary" data-join>确认加入</button>'
    :'<h1>无法使用邀请</h1><p role="alert">请核对登录账号。邀请可能已使用、过期或被撤销。</p>'+
       (user?.name?'<p>当前账号为 '+esc(user.name)+'</p>':""))+
    '<div class="joinLinks">'+(user?switcher:"")+'<button data-skip-invite>'+
    (offer?"暂不加入":"返回首页")+'</button></div></div></main>';
}
