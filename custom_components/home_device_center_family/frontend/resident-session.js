// SPDX-License-Identifier: Apache-2.0
// State always belongs to the current HA connection. Commands are never queued.
import {networkReading} from "./home-network.js";
const safeId=s=>typeof s==="string"&&/^[a-z_]+\.[\p{L}\p{N}_]+$/u.test(s);
const allowed=["light","switch","climate","fan","cover","vacuum","sensor","binary_sensor","lock","water_heater","humidifier","sun","scene","media_player","event","camera"];
const valid=(id,admin,user)=>safeId(id)&&(admin||(user?.is_admin&&id.startsWith("input_text."))||allowed.includes(id.split(".")[0]));
const failure=code=>Object.assign(new Error(code),{code});
export async function identity(conn){
  const me=await conn.sendMessagePromise({type:"auth/current_user"});
  if(typeof me?.id!=="string"||!me.id||typeof me.is_admin!=="boolean")throw failure("auth_invalid");
  return {id:me.id,name:typeof me.name==="string"?me.name:"",is_admin:me.is_admin};
}
export async function readAccess(conn,user){
  const data=await conn.sendMessagePromise({type:"hdc_family/read"});
  if(!Number.isSafeInteger(data?.revision)||data.revision<0||
     (user.is_admin?data.role!=="admin"||data.allowed!==null:
       !["view","control","blocked"].includes(data.role)||!Array.isArray(data.allowed)||
       !data.allowed.every(id=>safeId(id)))||
     !(data.areas===null||Array.isArray(data.areas)))throw failure("unauthorized");
  return data;
}
export class Session{
  constructor(conn,user,admin,update,denied,access=null){
    this.access=access;this.scope=access?.allowed?new Set(access.allowed):null;
    this.conn=conn;this.user=user;this.admin=admin;this.update=update;this.denied=denied;
    this.live=true;this.states=Object.create(null);this.pending=[];
  }
  async check(){
    const me=await identity(this.conn);
    if(!this.live||me.id!==this.user.id||me.is_admin!==this.user.is_admin){
      if(this.live)this.denied();
      throw failure("unauthorized");
    }
    if(this.access&&!(this.admin&&me.is_admin)){
      const latest=await readAccess(this.conn,me);
      if(!this.live||latest?.revision!==this.access.revision||latest?.role!==this.access.role||
         JSON.stringify(latest?.allowed)!==JSON.stringify(this.access.allowed)){
        if(this.live)this.denied();
        throw failure("unauthorized");
      }
    }
    return me;
  }
  async start(){
    const c=this.conn,admin=this.admin;
    if(this.access?.role==="blocked"||admin&&!this.user.is_admin)throw failure("unauthorized");
    const refresh=()=>{if(!this.tick)this.tick=setTimeout(()=>{this.tick=null;if(this.live)this.update()},170)};
    const receive=(id,value)=>{
      if(!valid(id,admin,this.user)||!this.live)return;
      if(this.scope&&!this.scope.has(id))return;
      if(!admin&&id.startsWith("input_text.")&&!networkReading({[id]:value}))value=null;
      if(value?.entity_id===id&&/^(camera|event)\./.test(id)){
        value={entity_id:id,state:value.state,last_updated:value.last_updated,last_changed:value.last_changed,
          attributes:{friendly_name:value.attributes?.friendly_name,restored:value.attributes?.restored,device_class:value.attributes?.device_class}};
      }
      if(value===null)delete this.states[id];
      else if(value?.entity_id===id)this.states[id]=value;
    };
    const sub=await c.subscribeEvents(e=>{
      if(!this.live)return;
      const {entity_id:id,new_state:value}=e?.data||{};
      if(!valid(id,admin,this.user))return;
      if(this.pending)this.pending.push([id,value]);else{receive(id,value);refresh()}
    },"state_changed");
    if(!this.live){await sub();return}
    this.sub=sub;
    const [states,config,services]=await Promise.all(["get_states","get_config","get_services"].map(type=>c.sendMessagePromise({type})));
    if(!this.live)return;
    if(!Array.isArray(states)||!config||!services)throw failure("offline");
    for(const s of states)receive(s.entity_id,s);
    for(const [id,value] of this.pending)receive(id,value);
    this.pending=null;
    this.hass={household:this.access,states:this.states,config:{time_zone:config.time_zone,unit_system:config.unit_system,language:config.language},
      services,user:this.user,connection:c,language:"zh-Hans",locale:{language:"zh-Hans"},
      callService:(d,s,data)=>this.call(d,s,data),
      callWS:msg=>c.sendMessagePromise(msg)};
    this.timer=setInterval(()=>{if(!document.hidden)this.check().catch(()=>{if(this.live)c.close()})},60000);
  }
  async call(domain,service,data){
    if(!this.live||!this.conn.connected||!Object.hasOwn(data||{},"entity_id")||
       Object.keys(data).some(k=>!["entity_id","temperature","hvac_mode","position","brightness","brightness_pct","percentage","color_temp_kelvin"].includes(k))||
       !safeId(data?.entity_id)||data.entity_id.split(".")[0]!==domain||
       !Object.hasOwn(this.states,data.entity_id)||!Object.hasOwn(this.hass.services[domain]||{},service))throw failure("unauthorized");
    if(!this.admin&&!["light","switch","climate","fan","cover","scene"].includes(domain))throw failure("unauthorized");
    if(this.access&&!this.user.is_admin){
      if(this.access.role!=="control"||!this.scope?.has(data.entity_id)||!["light","fan"].includes(domain)||
         !["turn_on","turn_off"].includes(service))throw failure("unauthorized");
      return this.conn.sendMessagePromise({type:"hdc_family/control",revision:this.access.revision,domain,service,data});
    }
    return this.conn.sendMessagePromise({type:"call_service",domain,service,service_data:data});
  }
  stop(){
    if(!this.live)return;
    this.live=false;clearTimeout(this.tick);clearInterval(this.timer);
    this.hass=null;this.states=Object.create(null);this.pending=null;
    try{Promise.resolve(this.sub?.()).catch(()=>{})}catch{}
  }
}
