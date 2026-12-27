// SPDX-License-Identifier: Apache-2.0
import {escapeText as esc} from "./inventory.js";

const style='<style>\n'+
  '#familyHealth{padding-top:0;max-width:min(500px,calc(100vw - 26px));overscroll-behavior:contain}\n'+
  '#familyHealth .sheetTop{position:sticky;top:0;background:var(--paper);border-bottom:1px solid var(--line);padding:8px 0;margin:0;z-index:1}\n'+
  '#familyHealth .healthTime{display:flex;justify-content:space-between;align-items:center;gap:8px}\n'+
  '#familyHealth .healthTime small{overflow-wrap:anywhere}#familyHealth [data-refresh-health]{flex:none;min-width:44px}\n'+
  '#familyHealth dl{margin:0}#familyHealth dl>div{padding:13px 0;border-bottom:1px solid var(--line)}\n'+
  '#familyHealth dt{display:flex;justify-content:space-between;gap:14px;align-items:baseline;font-weight:550}\n'+
  '#familyHealth dt span{text-align:right;color:var(--muted);font-size:.94rem;font-weight:450;max-width:62%}\n'+
  '#familyHealth dd{margin:4px 0 0;color:var(--muted);font-size:.905rem;line-height:1.52}\n'+
  '#familyHealth .warn dt span,#familyHealth [role=alert]{color:var(--hot);font-weight:560}\n'+
  '#familyHealth nav{display:flex;gap:4px 20px;flex-wrap:wrap;font-size:.92rem;margin-top:8px}\n'+
  '#familyHealth .healthHint{font-size:.875rem;margin:5px 0 0}\n'+
  '@media(max-width:800px){#familyHealth{max-width:100vw}}\n</style>';
const known={xiaomi_home:"米家",uiot_home:"UIOT",uiot_floor:"地暖",midea:"美的",homekit:"HomeKit",
  homekit_controller:"HomeKit 设备",mqtt:"MQTT",matter:"Matter",esphome:"ESPHome",zha:"Zigbee",
  hue:"Hue",thread:"Thread",bluetooth:"蓝牙",backup:"备份",hassio:"Supervisor",other:"其他集成"};
const valid=n=>Number.isSafeInteger(n)&&n>=0;
const clock=n=>valid(n)&&n>0&&n<253402300800;
const pad=n=>String(n).padStart(2,"0");
function stamp(n){
  const d=new Date(n*1000);
  return d.getFullYear()+"/"+pad(d.getMonth()+1)+"/"+pad(d.getDate())+" "+pad(d.getHours())+":"+pad(d.getMinutes());
}
function size(n){
  const units=["B","KiB","MiB","GiB","TiB","PiB"];
  let i=0;
  while(n>=1024&&i<units.length-1){i++;n/=1024}
  return Number(n.toFixed(1))+" "+units[i];
}
function totals(x,metrics){
  return valid(x?.total)&&metrics.every(k=>valid(x[k]))&&metrics.reduce((total,k)=>total+x[k],0)===x.total;
}
function row(label,value="暂无数据",details="",warn=false){
  return '<div'+(warn?' class="warn"':"")+'><dt>'+esc(label)+'<span>'+esc(value)+'</span></dt>'+
    (details?'<dd>'+esc(details)+'</dd>':"")+'</div>';
}
function core(x){
  const version=typeof x?.version==="string"&&/^\d{1,4}\.\d{1,2}\.\d{1,3}[.a-z0-9-]{0,20}$/.test(x.version)?x.version:"";
  const state=x?.state==="running"?"运行中":x?.state==="starting"?"正在启动":"状态未知";
  return row("HA Core",[version,state].filter(Boolean).join(" · "));
}
function storage(x){
  if(!valid(x?.total)||!x.total||!valid(x?.free)||x.free>x.total)return row("配置盘");
  const ratio=x.free/x.total;
  const low=ratio<.1||x.free<1024**3;
  const note="共 "+size(x.total)+(low?"。可用不足 10% 或 1 GiB，请先检查备份和历史数据的占用。":"");
  return row("配置盘","剩余 "+size(x.free),note,low);
}
function backups(x,now){
  const last=clock(x?.success)&&x.success<=now?x.success:0;
  const event=clock(x?.event_at)&&x.event_at<=now?x.event_at:0;
  const success=Math.max(last,x?.event==="completed"?event:0);
  const failed=x?.event==="failed"&&event>success;
  const busy=x?.event==="in_progress"&&event>success&&now-event<3600&&x.manager!=="idle";
  const stale=!!success&&now-success>7*86400;
  const next=clock(x?.next)&&x.next>now?"下次计划 "+stamp(x.next):"";
  let value=success?stamp(success):"暂无成功记录",reason="";
  if(failed){value="上次失败";reason="在 HA 备份页核对失败原因。"}
  else if(busy)value="正在备份";
  else if(x?.manager==="blocked"){value="暂不可用";reason="启动后再检查。"}
  else if(stale)reason="超过 7 天未见成功记录，请检查自动备份计划。";
  else if(!success)reason="检查自动备份是否启用。";
  const when=(failed||busy||x?.manager==="blocked")&&success?"上次成功 "+stamp(success):"";
  return row("自动备份",value,[when,next,reason].filter(Boolean).join(" · "),failed||stale);
}
function equipment(x){
  if(!totals(x,["ready","disabled","partial","unavailable","unknown"]))return row("设备");
  const info=[x.unavailable&&x.unavailable+" 台全部不可用",x.partial&&x.partial+" 台部分不可用",
    x.unknown&&x.unknown+" 台状态待确认",x.disabled&&x.disabled+" 台已停用"].filter(Boolean);
  const issue=!!(x.unavailable||x.partial);
  if(issue)info.push("在设备列表中核对供电和连接。");
  return row("设备",x.ready+" / "+x.total+" 台状态可读",info.join(" · "),issue);
}
function gateways(x){
  if(!totals(x,["connected","disconnected","unknown"]))return row("网关");
  if(!x.total)return row("网关","未识别","HA 没有提供网关关联。");
  const info=[x.disconnected&&x.disconnected+" 个报告断开",x.unknown&&x.unknown+" 个连接状态未知",
    x.disconnected?"请先检查网关供电和网络。":"按 HA 的设备关联和连接传感器统计。"].filter(Boolean);
  return row("网关",x.connected+" / "+x.total+" 个报告连接",info.join(" · "),!!x.disconnected);
}
function integrations(x){
  if(!totals(x,["loaded","failed","pending","disabled"]))return row("集成");
  const labels=Array.isArray(x.issues)?x.issues.filter(i=>i&&typeof i.source==="string"&&
    Object.hasOwn(known,i.source)&&valid(i.count)&&i.count).map(i=>known[i.source]).join("、"):"";
  const info=[x.failed&&x.failed+" 项异常"+(labels?"（"+labels+"）":""),x.pending&&x.pending+" 项未就绪",
    x.disabled&&x.disabled+" 项已停用",x.failed&&"请在集成页查看提示。"].filter(Boolean);
  return row("集成",x.loaded+" / "+x.total+" 项已加载",info.join(" · "),!!x.failed);
}

export function healthReport(report){
  if(!clock(report?.checked_at))throw Error("invalid");
  const now=report.checked_at;
  return '<dl>'+core(report.core)+storage(report.storage)+backups(report.backup,now)+
    integrations(report.integrations)+gateways(report.gateways)+equipment(report.devices)+'</dl>'+
    '<nav aria-label="前往 Home Assistant">'+
    '<a href="/config/integrations" target="_blank" rel="noopener noreferrer">集成 ↗</a>'+
    '<a href="/config/devices" target="_blank" rel="noopener noreferrer">设备列表 ↗</a>'+
    '<a href="/config/backup" target="_blank" rel="noopener noreferrer">备份 ↗</a></nav>'+
    '<p class="healthHint">仅显示当前 HA 数据。设备功能不可用未必是整机离线。自动备份不含手动备份，也未验证文件可恢复。</p>';
}

export class Health{
  constructor(session,host){
    this.session=session;this.tick=0;
    this.dialog=document.createElement("dialog");
    this.dialog.id="familyHealth";
    this.dialog.setAttribute("aria-labelledby","familyHealthTitle");
    this.dialog.innerHTML=style+'<div class="sheetTop"><h2 id="familyHealthTitle">系统健康</h2>'+
      '<button data-close-health>完成</button></div>'+
      '<div class="healthTime"><small role="status"></small><button data-refresh-health>刷新</button></div>'+
      '<div data-health-result></div>';
    this.button=this.dialog.querySelector("[data-refresh-health]");
    this.status=this.dialog.querySelector("[role=status]");
    this.body=this.dialog.querySelector("[data-health-result]");
    this.dialog.querySelector("[data-close-health]").addEventListener("click",()=>this.dialog.close());
    this.button.addEventListener("click",()=>this.refresh());
    this.dialog.addEventListener("close",()=>{
      if(this.dialog.open)return;
      this.clear();
    });
    host.append(this.dialog);
  }
  clear(){
    this.tick++;this.status.textContent="";this.body.replaceChildren();this.button.disabled=false;
  }
  open(){
    if(!this.session?.live||!this.session.user?.is_admin||this.dialog.open)return;
    this.clear();this.dialog.showModal();this.dialog.scrollTop=0;this.refresh();
  }
  async refresh(){
    const s=this.session;
    if(!this.dialog.open||this.button.disabled||!s?.live||!s.user?.is_admin)return;
    const turn=++this.tick;
    this.button.disabled=true;this.body.replaceChildren();this.status.textContent="正在检查…";
    const active=()=>turn===this.tick&&this.dialog.open&&s.live&&s.user?.is_admin;
    try{
      const report=await s.conn.sendMessagePromise({type:"hdc_family/health"});
      if(!active())return;
      this.body.innerHTML=healthReport(report);
      this.status.textContent="检查于 "+stamp(report.checked_at);
    }catch(e){
      if(!active())return;
      this.status.textContent="";
      this.body.innerHTML='<p role="alert">'+(e?.code==="unauthorized"?"仅限家庭管理员查看。":"未能读取系统状态，请稍后刷新。")+'</p>';
    }finally{
      if(active())this.button.disabled=false;
    }
  }
  destroy(){
    this.clear();this.session=null;this.dialog.close();this.dialog.remove();
  }
}
