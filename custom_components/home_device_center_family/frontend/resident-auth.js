// SPDX-License-Identifier: Apache-2.0
// No HA frontend storage, password or embedded privileged key. This OAuth client
// only talks to the HA instance that served its static entry point.
const PENDING="hdc.family.oauth.pending.v1", KEY="hdc.family.oauth.session.v1";
const GENERATION="hdc.family.oauth.generation.v1";
const enc=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const nonce=()=>enc(crypto.getRandomValues(new Uint8Array(32)));
const fail=code=>Object.assign(new Error(code),{code});
const text=x=>typeof x==="string"&&x.length>0&&x.length<16384;
export async function challenge(verifier,subtle=crypto.subtle){
  if(subtle)return enc(new Uint8Array(await subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
  // Private HTTP origins often lack SubtleCrypto. Require PKCE on those too.
  return enc((await import("./vendor-sha256.js")).digest(verifier));
}
const get=(store,key)=>{try{return JSON.parse(store.getItem(key))}catch{return null}};
const remove=(store,key)=>{try{store.removeItem(key)}catch{}};
function put(store,key,value){
  try{store.setItem(key,JSON.stringify(value))}catch{throw fail("storage")}
}
export class Auth {
  constructor(env=window){
    this.env=env;
    const {location}=env;
    if(!["https:","http:"].includes(location.protocol)||!/(?:^|\/)(?:admin|index)\.html$/.test(location.pathname))throw fail("invalid_url");
    this.path=location.pathname;
    this.origin=location.origin;
    this.client=new URL("./index.html",this.origin+this.path).href;
    try{this.session=env.sessionStorage}catch{}
    try{this.local=env.localStorage}catch{}
    this.epoch=0;
  }
  // A logout in another tab also cancels an authorization that is in progress.
  // Only a random marker is shared, even for temporary logins.
  invalidate(){
    this.epoch++;
    try{put(this.local,GENERATION,nonce())}catch{/* Browser denies local storage. */}
  }
  async begin(remember=false){
    const epoch=++this.epoch,generation=get(this.local,GENERATION);
    const verifier=nonce(),state=nonce();
    const q=new URLSearchParams({client_id:this.client,redirect_uri:this.origin+this.path,state,
      response_type:"code",code_challenge_method:"S256",code_challenge:await challenge(verifier)});
    if(epoch!==this.epoch||generation!==get(this.local,GENERATION))throw fail("cancel");
    put(this.session,PENDING,{state,verifier,path:this.path,time:Date.now(),remember:!!remember,generation});
    this.env.location.assign(this.origin+"/auth/authorize?"+q);
  }
  current(){
    const value=get(this.session,KEY)||get(this.local,KEY);
    return text(value?.refresh)&&typeof value.remember==="boolean"?value:null;
  }
  save(refresh,remember){
    if(!text(refresh))throw fail("auth_invalid");
    const previous=this.current();
    if(remember){
      put(this.local,KEY,{refresh,remember:true});
      remove(this.session,KEY);
      this.invalidate();
    }else{
      put(this.session,KEY,{refresh,remember:false});
      this.epoch++;
      if(previous?.remember&&get(this.local,KEY)?.refresh===previous.refresh){
        remove(this.local,KEY);
        this.invalidate();
      }
    }
  }
  clear(){
    const current=this.current(),shared=get(this.local,KEY);
    this.invalidate();
    remove(this.session,PENDING);
    if(shared?.refresh&&shared.refresh!==current?.refresh){
      // A different, remembered account opened in a peer tab. Do not erase it
      // or silently switch to it when signing out of this temporary session.
      try{put(this.session,KEY,{signedOut:true})}catch{remove(this.session,KEY)}
    }else{
      remove(this.session,KEY);
      remove(this.local,KEY);
    }
  }
  async post(endpoint,body){
    let response;
    try{
      response=await this.env.fetch(this.origin+endpoint,{method:"POST",body:new URLSearchParams(body),
        credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
    }catch{throw fail("offline")}
    if(response.status===400||response.status===401)throw fail("auth_invalid");
    if(!response.ok)throw fail("offline");
    return response;
  }
  async exchange(body){
    const response=await this.post("/auth/token",body);
    try{return await response.json()}catch{throw fail("offline")}
  }
  async login(){
    const q=new URLSearchParams(this.env.location.search);
    const callback=["code","error","state"].some(k=>q.has(k));
    if(!callback)return this.restore();
    this.env.history.replaceState(null,"",this.path);
    const pending=get(this.session,PENDING);remove(this.session,PENDING);
    const age=Date.now()-pending?.time;
    if(!pending||!text(pending.state)||pending.path!==this.path||!text(pending.verifier)||
        pending.generation!==get(this.local,GENERATION)||typeof pending.remember!=="boolean"||
        q.getAll("state").length!==1||q.get("state")!==pending.state||!Number.isFinite(age)||age<0||age>600000||
        q.has("error")||q.getAll("code").length!==1||!text(q.get("code")))throw fail("cancel");
    const epoch=++this.epoch,previous=this.current();
    const result=await this.exchange({grant_type:"authorization_code",client_id:this.client,
      code:q.get("code"),code_verifier:pending.verifier});
    if(!text(result?.refresh_token))throw fail("auth_invalid");
    const refresh=result.refresh_token;
    try{
      if(!text(result.access_token))throw fail("auth_invalid");
      if(epoch!==this.epoch||pending.generation!==get(this.local,GENERATION)||
          previous?.refresh!==this.current()?.refresh)throw fail("cancel");
      if(pending.remember){
        try{this.save(refresh,true)}catch{this.save(refresh,false)}
      }else this.save(refresh,false);
    }catch(error){
      // Never persist a grant after sign-out or an account change.
      if(refresh!==this.current()?.refresh)await this.post("/auth/revoke",{token:refresh}).catch(()=>{});
      throw error;
    }
    if(previous&&previous.refresh!==refresh){
      await this.post("/auth/revoke",{token:previous.refresh}).catch(()=>{});
      if(this.current()?.refresh!==refresh)throw fail("cancel");
    }
    return result.access_token;
  }
  async restore(){
    const current=this.current(),epoch=this.epoch;
    if(!current)return null;
    const active=()=>this.epoch===epoch&&this.current()?.refresh===current.refresh;
    try{
      const result=await this.exchange({grant_type:"refresh_token",client_id:this.client,refresh_token:current.refresh});
      if(!active()||!text(result?.access_token))throw fail("auth_invalid");
      if(text(result.refresh_token))this.save(result.refresh_token,current.remember);
      return result.access_token;
    }catch(e){
      if(e.code==="auth_invalid"&&active())this.clear();
      throw e;
    }
  }
  async logout(){
    const current=this.current();this.clear();
    if(current)await this.post("/auth/revoke",{token:current.refresh});
  }
}
