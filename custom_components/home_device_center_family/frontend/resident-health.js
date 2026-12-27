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
  '#familyHealth .diagnosis{padding:18px 0 0}#familyHealth .diagnosis h3{margin:0 0 6px}\n'+
  '#familyHealth .diagnosis details{border-bottom:1px solid var(--line)}\n'+
  '#familyHealth .diagnosis summary{padding:12px 0;cursor:pointer;min-height:46px}\n'+
  '#familyHealth .diagnosis summary::marker{color:var(--muted)}\n'+
  '#familyHealth .diagnosis p,#familyHealth .diagnosis h4{font-size:.9rem;color:var(--muted);margin:0 0 10px;font-weight:400}\n'+
  '#familyHealth .diagnosis h4{font-weight:600;margin:14px 0 3px;color:var(--ink)}\n'+
  '#familyHealth .diagnosis ul{list-style:none;margin:0 0 12px;padding:0}\n'+
  '#familyHealth .diagnosis li{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:5px 0;min-height:44px;font-size:.95rem}\n'+
  '#familyHealth .diagnosis li+li{border-top:1px solid var(--line)}\n'+
  '#familyHealth .diagnosis li>span{min-width:0;overflow-wrap:anywhere}#familyHealth .diagnosis small{display:block;margin-top:3px}\n'+
  '#familyHealth .diagnosis a{flex:none;font-size:.9rem}\n'+
  '@media(max-width:800px){#familyHealth{max-width:100vw}}\n</style>';
const known={xiaomi_home:"米家",uiot_home:"UIOT",uiot_floor:"地暖",midea:"美的",homekit:"HomeKit",
  homekit_controller:"HomeKit 设备",mqtt:"MQTT",matter:"Matter",esphome:"ESPHome",zha:"Zigbee",
  hue:"Hue",thread:"Thread",bluetooth:"蓝牙",backup:"备份",hassio:"Supervisor",other:"其他集成",
  mobile_app:"移动应用",cast:"Google Cast",dlna_dmr:"DLNA",dreame_vacuum:"追觅"};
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

const groups={
  unavailable:["全部不可用","先在品牌 App 查看设备。若那里也无法使用，请核对供电和连接。若那里正常，查看 HA 集成是否提示重新登录。"],
  partial:["部分不可用","部分功能仍有数据。打开设备详情，核对哪些功能不可用以及集成是否支持。"],
  unknown:["状态待确认","部分功能还没有明确状态。等待下次上报后刷新，事件类设备可能只在触发时上报。"],
  empty:["无主要功能","没有可用于判断的主要功能。设备可能只有配置或诊断信息，也可能有功能已被隐藏或停用。"]
};
const notes={
  gateway:"上级网关报告断开。先检查网关的供电和网络。",
  entry:"对应的集成加载异常。先到集成页查看提示。",
  missing:"HA 未收到当前状态，历史值不参与判断。"
};
function diagnosticRow(item,index){
  const name=typeof item.name==="string"&&item.name.trim()&&item.name.length<=48?item.name:"设备 "+index;
  const reason=typeof item.reason==="string"&&Object.hasOwn(notes,item.reason)?notes[item.reason]:"";
  const detail=[item.kind==="partial"?item.down+" / "+item.total+" 项不可用":"",reason].filter(Boolean).join("。");
  const id=item.device_id;
  const link=typeof id==="string"&&/^[a-f0-9]{32}$/.test(id)?
    '<a href="/config/devices/device/'+id+'" target="_blank" rel="noopener noreferrer" aria-label="查看'+esc(name)+'的设备详情">详情 ↗</a>':"";
  return '<li><span>'+esc(name)+(detail?'<small>'+esc(detail)+'</small>':"")+'</span>'+link+'</li>';
}
function diagnoses({diagnostics,devices}){
  if(!Array.isArray(diagnostics)||!totals(devices,["ready","disabled","partial","unavailable","unknown"]))return "";
  const count=devices.unavailable+devices.partial+devices.unknown;
  if(!count)return "";
  const buckets=new Map(),used=new Set();
  let n=0;
  for(const item of diagnostics.slice(0,250)){
    if(!item||typeof item.kind!=="string"||!Object.hasOwn(groups,item.kind)||
        !valid(item.total)||!valid(item.down)||item.down>item.total||
        (item.kind==="empty")!==(item.total===0)||
        (item.kind==="unavailable"&&item.down!==item.total)||
        (item.kind==="partial"&&(!item.down||item.down===item.total))||
        (item.kind==="unknown"&&item.down))continue;
    if(item.device_id&&used.has(item.device_id))continue;
    if(item.device_id)used.add(item.device_id);
    const source=typeof item.source==="string"&&Object.hasOwn(known,item.source)?known[item.source]:"其他集成";
    if(!buckets.has(item.kind))buckets.set(item.kind,new Map());
    const group=buckets.get(item.kind);
    if(!group.has(source))group.set(source,[]);
    group.get(source).push(item);
    n++;
  }
  const body=Object.entries(groups).map(([key,[title,hint]])=>{
    const bySource=buckets.get(key);if(!bySource)return "";
    let total=0;
    const lists=[...bySource.entries()].sort((a,b)=>b[1].length-a[1].length).map(([source,items])=>{
      total+=items.length;
      const label=source==="其他集成"&&key==="empty"?"来源待确认":source;
      const multi=key==="unavailable"&&source!=="其他集成"&&items.length>1;
      const advice=multi?'<p>多台设备来自同一集成，建议先检查该集成和共用网关。</p>':"";
      const listed=items.filter(x=>key!=="empty"||x.name||x.device_id);
      const anonymous=items.length-listed.length;
      const lines=listed.map((item,i)=>diagnosticRow(item,i+1)).join("");
      return '<h4>'+esc(label)+' · '+items.length+' 台</h4>'+advice+
        (lines?'<ul>'+lines+'</ul>':"")+(anonymous?'<p>'+anonymous+' 台没有可见功能，无法进一步判断。</p>':"");
    }).join("");
    return '<details data-diagnosis="'+key+'"><summary>'+title+' · '+total+' 台</summary><p>'+hint+'</p>'+lists+'</details>';
  }).join("");
  const more=n<count?'<p>已列出 '+n+' / '+count+' 台。其余请到设备列表查看。</p>':"";
  const note=buckets.has("empty")?'<p>「状态待确认」中没有主要功能的设备已单独列出。</p>':"";
  return '<section class="diagnosis" aria-label="设备诊断"><h3>设备诊断</h3>'+note+more+body+'</section>';
}

export function healthReport(report){
  if(!clock(report?.checked_at))throw Error("invalid");
  const now=report.checked_at;
  return '<dl>'+core(report.core)+storage(report.storage)+backups(report.backup,now)+
    integrations(report.integrations)+gateways(report.gateways)+equipment(report.devices)+'</dl>'+
    diagnoses(report)+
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
