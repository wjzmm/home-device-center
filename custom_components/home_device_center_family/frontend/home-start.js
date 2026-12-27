// SPDX-License-Identifier: Apache-2.0
import { escapeText as esc } from "./inventory.js?rev=020";
import { icon } from "./icons.js?rev=020";

// New and returning homes use the same live snapshot. No "completed setup"
// flag, account name, floor plan or pairing token is written to preferences.
export function startView(data,model,{error="",syncing=false,syncError=false}={}){
  const a=data?.availability||{};
  const ready=a.devices==="ready",blocked=a.devices==="error";
  const devices=ready?model.devices:[];
  const n=devices.length;
  const flowReady=a.flows==="ready"&&a.entries==="ready";
  const tasks=flowReady?model.pending.length:0;
  const detected=flowReady?model.pending.filter(t=>t.kind==="discover").length:0;
  const rooms=model.complete?model.rooms.filter(r=>r.id&&r.devices.length):[];
  const button=(act,label,primary=false)=>'<button data-act="'+act+'"'+(primary?' class="first"':'')+'>'+esc(label)+'</button>';
  const cta=detected?"查看新发现":tasks?"查看待处理":"接入设备";
  const title=blocked?"暂时无法读取设备":!ready?"正在读取设备…":n?n+" 台设备":"接入第一台设备";
  const body=!ready?"":detected?"发现 "+detected+" 个待确认的项目":tasks?tasks+" 项待处理":n?"":"选择品牌或协议，在 HA 中授权或配对。";
  const intro='<div class="hcHello"><div class="hcWelcome"><span class="hcMark">'+icon(n?"room":"discover")+'</span><h2>'+title+'</h2>'+(body?'<p>'+body+'</p>':"")+
    '<div class="hcStartButtons">'+(blocked?button("retryAll","重新读取",true):!ready?"":n?
      button("allDevices","查看设备",true)+button("connect",cta):button("connect",cta,true))+'</div></div>';
  const roomList=rooms.map(r=>{
    const lights=r.devices.filter(d=>d.icon==="light"&&d.summary==="开启").length;
    return '<button data-act="openArea" data-area="'+esc(r.id)+'"><span>'+esc(r.name)+'</span><small>'+r.devices.length+' 台'+(lights?" · "+lights+" 盏灯开着":"")+'</small>'+icon("forward")+'</button>';
  }).join("");
  const plans='<section class="hcStartPlan"><h3>户型</h3><p>图片只在本机处理。</p>'+
    '<div class="hcStartButtons">'+button("photo","导入户型图")+button("new","新建户型")+'</div></section>';
  const note=error|| (syncing?"正在读取户型…":syncError?"户型暂时无法同步。":"");
  return intro+(note?'<div class="hcStartNotice">'+esc(note)+(syncing?"":button("retry","重试"))+'</div>':"")+
    (rooms.length?'<section class="hcStartRooms"><h3>房间（'+rooms.length+'）</h3>'+roomList+'</section>':"")+plans+'</div>';
}

export const startStyle=`
#space .spStatus.start{max-width:none;width:100%;min-height:0;overflow:auto;flex:1;padding:0 20px 40px;background:var(--soft);text-align:left}
#space .hcHello{margin:0 auto;width:100%;max-width:670px}
#space .hcWelcome{padding:clamp(30px,6vh,78px) 0 24px}
#space .hcMark{display:grid;place-items:center;border-radius:18px;width:55px;height:55px;color:var(--blue);background:var(--tint);margin-bottom:19px}
#space .hcMark svg{width:31px;height:31px}
#space .hcHello h2{font-size:clamp(24px,3vw,32px);font-weight:610;letter-spacing:-.035em}
#space .hcHello h3{font-size:17px;font-weight:600;margin:8px 0 12px}
#space .hcHello p,#space .hcStartNotice{color:var(--muted);line-height:1.65;font-size:15px;margin:6px 0 14px}
#space .hcStartButtons{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}
#space .hcStartButtons button{font-size:14px;font-weight:550;color:var(--blue);border-radius:11px;background:var(--paper);padding:0 16px;min-height:44px}
#space .hcStartButtons .first{color:white;background:#1762cd}
#space .hcStartRooms{margin:5px 0 24px}
#space .hcStartRooms button{width:100%;min-height:54px;display:flex;text-align:left;gap:12px;padding:8px 16px;color:var(--ink);background:var(--paper)}
#space .hcStartRooms button:first-of-type{border-radius:14px 14px 0 0}
#space .hcStartRooms button:last-of-type{border-radius:0 0 14px 14px}
#space .hcStartRooms button:only-of-type{border-radius:14px}
#space .hcStartRooms button+button{border-top:1px solid var(--line)}
#space .hcStartRooms button span{flex:1;overflow-wrap:anywhere}
#space .hcStartRooms svg{width:16px;color:var(--muted)}
#space .hcStartPlan{border-top:1px solid var(--line);padding:16px 0}
#space .hcHello button:hover{filter:brightness(.94)}
`;
