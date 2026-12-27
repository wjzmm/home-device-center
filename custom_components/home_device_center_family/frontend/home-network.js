// SPDX-License-Identifier: Apache-2.0
// Render only the coarse, bounded fields sent by the optional network monitor.
// Neither the router, its private control card nor a probe endpoint is contacted.
const message=/^[0-9]{10}\|(on|off|auth|idle|unknown)\|[01]\|[01]\|(JP[0-9]{1,3}|HK[0-9]{1,3}|AUTO|FALLBACK|OTHER|NA)\|(-[12]|[0-9]{1,5})\|(-[12]|[0-9]{1,5})\|(rule|global|direct|other)$/;
const svg=path=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="'+path+'"/></svg>';
const wifi=svg("M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8 16a6 6 0 0 1 8 0M12 20h.01");
const arrow=svg("m9 6 6 6-6 6");
const probe=ms=>ms>=0?"通过 · "+ms+" ms":ms===-1?"连接失败":"未检测";
const serverLabel=node=>node.startsWith("JP")?"日本 "+node.slice(2):node.startsWith("HK")?"香港 "+node.slice(2):
  ({AUTO:"自动选择",FALLBACK:"故障转移",OTHER:"其他节点",NA:"节点待确认"})[node];
export function networkReading(states){
  const matches=Object.entries(states||{}).filter(([id,v])=>id.startsWith("input_text.")&&
    (!v?.entity_id||v.entity_id===id)&&typeof v?.state==="string"&&v.state.length<=96&&message.test(v.state));
  return matches.length===1?matches[0][1]:null;
}
function snapshot(state,now){
  const text=state?.state;
  if(typeof text!=="string"||text.length>96||!message.test(text)||state.attributes?.restored||
     !Number.isFinite(now)){
    return {badge:state?"暂无检测":"未接入",summary:"等待旁路由更新",note:"尚未收到旁路由的检测结果。"};
  }
  const [stamp,yyt,oc,jp,node,yt,google,mode]=text.split("|");
  const timestamp=Number(stamp)*1000,age=now-timestamp;
  if(age>=360000||age< -90000){
    return {badge:"状态未更新",summary:age<0?"请核对设备时间":"旁路由数据已过期",
      note:age<0?"检测时间超前，请检查本机与旁路由时钟。":"超过 6 分钟没有新结果，请检查旁路由。"};
  }
  const when=new Date(timestamp).toLocaleTimeString("zh-CN",{hourCycle:"h23"});
  const primary=yyt==="on",secondary=oc==="1",both=primary&&secondary;
  const takeover=yyt==="idle"&&secondary&&mode==="other";
  const main=({on:"运行中",auth:"待登录",unknown:"待确认",idle:"仅本机代理",off:"已停止"})[yyt];
  const selected=both?"两套同时运行":takeover?"OpenClash · 自动备用":secondary?"OpenClash":
    primary?"一云梯 · "+serverLabel(node):"一云梯"+main;
  const tests=[Number(yt),Number(google)];
  const pass=tests.every(ms=>ms>=0),fail=tests.includes(-1);
  const badge=both?"线路冲突":!primary&&!secondary?(yyt==="unknown"?"待确认":"未接管"):pass?"检测通过":fail?"检测失败":
    tests.every(ms=>ms===-2)?"未检测":"部分检测";
  const tone=both?"warn":primary||secondary?pass?"good":fail?"warn":"":"";
  const modeLabel=({rule:"规则分流",global:"全局模式",direct:"直连模式",other:"模式待确认"})[mode];
  const rows=[["当前线路",selected],["一云梯",takeover?"独立检测中":primary?modeLabel:main],
    ["OpenClash",takeover?"备用内核接管中":secondary?"运行中":"未运行"],
    ["日本优先选线",jp==="1"?"进程运行中":"已停止"],
    ["自动切换",takeover?"已自动接管":"开关状态未上报"],
    ["YouTube",probe(tests[0])],["Google",probe(tests[1])],["上报时间",when]];
  return {badge,tone,summary:"旁路由 · "+selected,rows};
}

export function homeNetwork(states,now=Date.now(),detail=false,demo=false){
  const state=networkReading(states);
  const {badge,tone,summary,rows,note}=snapshot(state,now);
  const status='<span class="hnBadge '+(tone||"")+'">'+badge+'</span>';
  if(!detail)return '<button type="button" class="hnButton" data-hub="network">'+
    '<span class="hnTop">'+wifi+'<span>家庭网络</span>'+status+arrow+'</span>'+
    '<span class="hnSummary">'+summary+'</span></button>';
  const data=rows?'<dl>'+rows.map(([name,val])=>'<div><dt>'+name+'</dt><dd>'+val+'</dd></div>').join("")+'</dl>':
    '<p>'+note+'</p>';
  return '<div class="hnDetail"><div class="hnTop"><h2>家庭网络</h2>'+status+'</div>'+data+
    '<p>由旁路由检测，实际网速因设备而异。</p></div>';
}

export const homeNetworkStyle=`
button.hnButton{display:block;width:100%;text-align:start;min-height:65px;padding:7px 0;color:var(--ink);font-size:15px;font-weight:580}
.hnTop{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.hnTop>svg{width:20px;height:20px}
.hnTop>svg:last-child{width:16px;height:16px;color:var(--muted)}
.hnBadge{margin-inline-start:auto;font-size:13px;font-weight:480;display:inline-flex;align-items:center;gap:6px;color:var(--muted)}
.hnBadge:before{content:"";background:currentColor;height:6px;width:6px;border-radius:50%}
.hnBadge.good{color:#107054}
:host([dark]) .hnBadge.good{color:#72dcb9}
.hnBadge.warn{color:var(--hot)}
.hnSummary{display:block;margin-top:7px;font-size:13px;color:var(--muted);font-weight:400}
.hnButton:hover .hnSummary{color:var(--blue)}
.hnDetail dl{margin:16px 0}
.hnDetail dl>div{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:13px 0;border-bottom:1px solid var(--line);font-size:14px}
.hnDetail dt{color:var(--muted);flex:none}
.hnDetail dd{margin:0;text-align:end;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.hnDetail p{font-size:13px;line-height:1.65;color:var(--muted);margin:14px 0}
.hnDetail a{font-size:14px}
`;
