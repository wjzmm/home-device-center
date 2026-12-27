// SPDX-License-Identifier: Apache-2.0
// One destination per integration. A pending HA flow may cover several
// devices, and several accounts may share a domain. Do not infer either.
import { brand, escapeText as esc } from "./inventory.js?rev=020";
import { icon } from "./icons.js?rev=020";
import { getGuides } from "./guides.js?rev=020";

const tasks = {
  reauth:   ["需要重新登录", "account", "用原账号登录，无需重复添加设备。", "去 HA 更新授权"],
  setup:    ["加载异常", "info", "请在 HA 中查看加载失败的原因。", "去 HA 查看异常"],
  discover: ["新发现", "discover", "在「已发现」里核对型号，再配对。", "去 HA 查看发现"],
  review:   ["待核对", "info", "有配置尚未完成。", "去 HA 核对配置"],
};
const normalize = v => String(v || "").normalize("NFKC").toLowerCase().replace(/[\s._-]+/gu, "");
const registryReady = data => data?.connected !== false &&
  ["devices","entities","entries"].every(k=>data?.availability?.[k]==="ready");
const validDomain = d => typeof d==="string" && /^[a-z0-9_]{1,100}$/.test(d);
const hasReading = d => d.type!=="disabled" && d.valid>0;
const guideLabels={xiaomi_home:"小米账号",uiot_home:"智能主机",midea:"局域网",haier:"社区集成",dreame_vacuum:"社区集成",matter:"手机配对",homekit_controller:"导入配件",zha:"需要协调器"};
const guideIcons = {midea:"device",haier:"fridge",dreame_vacuum:"vacuum",zha:"sensor",homekit_controller:"room"};

function generic(){
  return {id:"other",name:"其他品牌或协议",subtitle:"在 HA 中查找集成",icon:"discover",other:true};
}

// Use only the safe, projected task kind and domain, never entry titles,
// per-user flow IDs, pairing codes or configuration context.
export function connectRows(data,model,q=""){
  const a=data?.availability||{};
  const busy=a.flows==="loading"||a.entries==="loading";
  const complete=data?.connected!==false&&a.flows==="ready"&&a.entries==="ready";
  const counts=registryReady(data), byDomain=new Map();
  const get=domain=>{
    if(!byDomain.has(domain))byDomain.set(domain,{domain,counts:new Map(),devices:[],configured:[]});
    return byDomain.get(domain);
  };
  for(const g of getGuides(data))get(g.id).guide=g;
  for(const t of model?.pending||[]){
    if(!validDomain(t?.domain))continue;
    if((t.kind==="setup"?a.entries:a.flows)!=="ready"||data?.connected===false)continue;
    const key=Object.hasOwn(tasks,t.kind)?t.kind:"review";
    const map=get(t.domain).counts;
    map.set(key,(map.get(key)||0)+1);
  }
  if(counts){
    for(const d of model?.devices||[])for(const domain of new Set(d.domains||[])){
      if(validDomain(domain))get(domain).devices.push(d);
    }
  }
  for(const e of data?.entries||[]){
    if(a.entries==="ready"&&validDomain(e?.domain)&&byDomain.has(e.domain))get(e.domain).configured.push(e);
  }
  const words=String(q).trim().split(/\s+/).map(normalize).filter(Boolean);
  const pending=[],available=[],existing=[];
  const exact=new Set();
  for(const {domain,guide,counts:map,devices,configured} of byDomain.values()){
    const kinds=Object.keys(tasks).filter(k=>map.has(k));
    const kind=kinds[0];
    // Do not turn the initial setup list into an inventory of system services.
    // A search can also find a connected integration by device model or make.
    if(!kind&&!guide&&!words.length)continue;
    const n=kinds.reduce((sum,k)=>sum+map.get(k),0);
    const status=(devices.length&&guide?.status==="未找到配置"?"已有记录":guide?.status)||(configured.length?
      (configured.every(e=>e.disabled_by)?"已禁用":"已配置"):"已有记录");
    const name=guide?.name||brand(domain);
    const configuredHere=configured.length>0||devices.length>0;
    const reason=kinds.map(k=>tasks[k][0]).join("、");
    const subtitle=reason||(guide&&guideLabels[guide.id])||(name===domain?"":domain);
    const terms=[name,domain,guide?.terms,status,subtitle,kind==="reauth"?"续登":"",
      ...devices.flatMap(d=>[d.manufacturer,d.model,d.name])].map(normalize).join("\n");
    if(!words.every(w=>terms.includes(w)))continue;
    const row={
      id:"source."+domain,domain,name,n,status,kind,guide,
      subtitle,
      icon:kind?tasks[kind][1]:Object.hasOwn(guideIcons,domain)?guideIcons[domain]:"device",
      hint:n?(n===1?"":n+" 项"):status==="已禁用"?status:
        devices.length?devices.length+" 台":status==="未找到配置"?"":status,
    };
    // Prefer a brand phrase such as "Mi Home" over two accidental hits in
    // "Midea" and "MSmartHome". Fall back to token search across fields.
    if(words.length>1&&terms.includes(words.join("")))exact.add(row);
    if(kind)pending.push(row);
    else if(configuredHere)existing.push(row);
    else available.push(row);
  }
  const rows=[];
  for(const [group,title] of [[pending,"待处理"],[available,"品牌与协议"],[existing,"已添加"]]){
    const visible=exact.size?group.filter(r=>exact.has(r)):group;
    if(visible.length)visible[0].heading=title;
    rows.push(...visible);
  }
  const results=rows.length,total=pending.reduce((sum,row)=>sum+row.n,0);
  if(!results||!words.length)rows.push({...generic(),heading:results?"更多":""});
  return {
    rows,
    label:busy?"正在检查…":!complete?"待处理信息不完整":
      words.length?(results?results+" 个匹配项":"没有匹配的品牌或协议"):total?total+" 项待处理":"暂无待处理项",
    wait:"",
    noResult:"暂无匹配的接入方式",
  };
}

// Never construct a URL with search text or registry input. Community
// integrations may not be installed even if a guide is available.
const dashboard="/config/integrations/dashboard";
const nativePaths = {
  midea: "/config/integrations/dashboard/add?domain=midea",
  matter: "/config/integrations/dashboard/add?domain=matter",
  homekit_controller: "/config/integrations/dashboard/add?domain=homekit_controller",
  zha: "/config/integrations/dashboard/add?domain=zha",
};
function addPath(row,data,model){
  const domain=row.domain;
  if(row.other||row.kind||row.guide?.id!==domain||!Object.hasOwn(nativePaths,domain)||
      row.status!=="未找到配置"||!registryReady(data)||data.connected!==true||
      data.availability.flows!=="ready"||!Array.isArray(data.flows)||!Array.isArray(data.entries)||
      !Array.isArray(model?.pending)||!Array.isArray(model?.devices))return dashboard;
  // Recheck the snapshot, including disabled entries, before offering an add
  // flow. A previously selected guide may now require reauthentication.
  if([data.entries,data.flows,model.pending].some(rows=>rows.some(r=>r?.domain===domain))||
      model.devices.some(d=>d.domains?.includes(domain)))return dashboard;
  return nativePaths[domain];
}

function nextAction(row){
  if(row.other)return ["在「设备与服务」点「添加集成」，搜索品牌或协议。","去 HA 查找集成"];
  if(Object.hasOwn(tasks,row.kind))return tasks[row.kind].slice(2);
  if(row.status==="已禁用")return ["此配置已停用。","去 HA 查看配置"];
  if(row.status==="读取中"||row.status==="读取不完整")
    return ["暂时无法读取接入状态。","去 HA 查看集成"];
  if(row.status==="已配置"||row.status==="已有记录")
    return ["请先查看已有配置，避免重复添加。","去 HA 管理集成"];
  return [row.guide?.steps?.[0]||"在 HA 中按品牌查找集成。","去 HA 添加集成"];
}

export function connectDetail(chosen,data,model){
  const row=chosen||generic();
  const [instruction,link]=nextAction(row);
  const href=addPath(row,data,model);
  const name=row.name||"其他品牌或协议";
  const subtitle=(row.subtitle||"")+(row.n>1?"（"+row.n+" 项）":"");
  const title='<div class="title"><span class="icon big">'+icon(Object.hasOwn(tasks,row.kind)?tasks[row.kind][1]:Object.hasOwn(guideIcons,row.domain)?guideIcons[row.domain]:"discover")+
    '</span><div><h2>'+esc(name)+'</h2>'+(subtitle?'<p>'+esc(subtitle)+'</p>':"")+'</div></div>';
  const primary='<div class="sheet hcStep"><p>'+esc(instruction)+'</p>'+
    '<a class="link" href="'+href+'" target="_blank" rel="noopener noreferrer">'+
      esc(href===dashboard?link:"打开 HA 设置向导")+icon("arrow")+'</a></div>'+
    (!row.kind&&(row.other||row.status==="未找到配置")?'<p class="note">请在 HA 中授权或配对。</p>':"")+
    (href===dashboard?"":'<a class="hcFallback" href="'+dashboard+'" target="_blank" rel="noopener noreferrer">从「设备与服务」查找 '+icon("arrow")+'</a>');
  let related="";
  if(!row.other&&registryReady(data)&&validDomain(row.domain)){
    const matches=(model?.devices||[]).map((d,i)=>({d,i})).filter(({d})=>d.domains?.includes(row.domain));
    if(matches.length){
      const readable=matches.filter(({d})=>hasReading(d)).length;
      related='<div class="section"><h3>关联设备</h3><small>'+matches.length+' 台 · '+readable+' 台有读数</small></div>'+
        '<div class="sheet">'+matches.map(({d,i})=>
          '<button class="line wide" data-jump="'+i+'"><span>'+esc(d.name)+'<small>'+esc(d.area)+'</small></span>'+
          '<span class="value">'+esc(d.summary||d.label)+'</span></button>').join("")+'</div>';
    }else if(row.status==="已配置"){
      related='<p class="note">暂未找到关联设备。</p>';
    }
  }
  const steps=row.guide?.steps||[];
  const guide=steps.length?'<details><summary>接入指南</summary><div class="sheet"><ol class="steps">'+
    steps.map(step=>'<li>'+esc(step)+'</li>').join("")+'</ol></div></details>':"";
  return '<div class="hcConnect">'+title+primary+guide+related+'</div>';
}

export const connectStyle=`
.hcConnect .hcStep{display:flex;align-items:center;flex-wrap:wrap;gap:12px 18px;padding:18px}
.hcConnect .hcStep p{flex:1 1 220px;line-height:1.6}
.hcConnect .hcStep a{padding:0 16px;border-radius:10px;background:var(--blue);color:var(--paper);font-weight:560}
.hcConnect .hcStep a:focus-visible{outline-color:var(--paper)}
.hcConnect .hcFallback{font-size:13px;color:var(--muted);margin-inline:3px}
.hcConnect .hcFallback svg{width:15px;height:15px}
.hcConnect .section{flex-wrap:wrap}
.hcConnect .line .value{max-width:40%;font-size:14px;color:var(--muted)}
.hcConnect details{margin:0}
.hcConnect summary{color:var(--blue);font-weight:520}
:host([compact]) .hcConnect .hcStep a{justify-content:center;flex:1 0 auto}
`;
