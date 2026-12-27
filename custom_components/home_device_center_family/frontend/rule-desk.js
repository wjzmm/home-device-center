// SPDX-License-Identifier: Apache-2.0
import { escapeText as esc } from "./inventory.js?rev=020";
import { ruleCheck, checkMarkup, readHistory, readRule, ruleOutline, originalLink } from "./rule-inspect.js?rev=112";
import { copyDraft } from "./rule-copy.js?rev=100";

const clockIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 9a9 9 0 1 1-.2 5M4 4v5h5M12 7v5l3 2"/></svg>';
const checkIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="m7 12 3 3 7-7"/></svg>';

export function deskTools(){
  return '<div class="riTools"><button data-desk="check">'+checkIcon+'冲突检测</button>'+
    '<button data-desk="history">'+clockIcon+'运行记录</button></div>'+
    '<dialog id="riPanel" aria-labelledby="riTitle"></dialog>';
}
export function rowTools(id){
  return '<div class="riLinks"><button data-desk="edit" data-for="'+esc(id)+'">查看与编辑</button>'+
    '<button data-desk="history" data-for="'+esc(id)+'">运行记录</button></div>';
}
function timeline(rows,zone){
  if(!rows)return '<p>无法读取运行记录。请检查连接、权限和规则 ID 后重试。</p>';
  let fmt;
  try{fmt=new Intl.DateTimeFormat("zh-CN",{month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23",timeZone:zone||undefined})}
  catch{fmt=new Intl.DateTimeFormat("zh-CN",{dateStyle:"short",timeStyle:"medium"})}
  if(!rows.length)return '<p>HA 暂无相关记录。上次触发时间可在规则列表查看。</p>';
  const summary='<p class="riNote">最多显示 HA 保留的 100 条记录。规则已完成，设备仍可能未响应。</p>';
  return summary+'<ol class="riLog">'+rows.map(x=>{
    const duration=x.duration==null?"":x.duration<1000?x.duration+" ms":(x.duration/1000).toFixed(1)+" 秒";
    return '<li><div><b>'+esc(x.name)+'</b><small>'+esc(fmt.format(x.start))+(duration?" · "+duration:"")+'</small></div>'+
      '<span class="'+(x.failed?"riWarn":"")+'">'+esc(x.status)+'</span></li>';
  }).join("")+'</ol>';
}

function diagram(name,outline,path,copy){
  const graph=outline?'<ol class="riFlow">'+outline.map((x,i)=>'<li><b>'+["什么时候","满足什么条件","做什么"][i]+'</b>'+
    '<p>'+esc(x.items.join(" · ")||(i===1?"不限条件":"暂未识别"))+(x.count>10?" 等 "+x.count+" 项":"")+'</p></li>').join("")+'</ol>':
    '<p>暂时无法读取规则结构。</p>';
  return '<h3>'+esc(name)+'</h3>'+graph+
    (path?'<a class="riNative" target="_blank" rel="noopener noreferrer" href="'+esc(path)+'">'+(path==="/config/automation/dashboard"?"在 HA 查看规则列表":"在 HA 编辑原规则")+' ↗</a>':"")+
    (copy?'<button class="riCopy" data-desk="copy">编辑副本</button>'+
      '<p class="riNote">副本会另存为新规则，可能与原规则重复执行。</p>':
      '<p class="riNote">这里只显示摘要。请到 HA 查看完整规则并确认修改。</p>');
}

export class RuleDesk{
  constructor(host,wizard){this.host=host;this.wizard=wizard;this.seq=0}
  close(){
    this.seq++;
    if(this.box?.open)this.box.close();
    if(this.box){this.box.oncancel=null;this.box.replaceChildren()}
    this.box=this.bound=this.copy=this.request=null;
  }
  check(){
    const h=this.host._hass;
    if(this.bound&&(!h?.user?.is_admin||!h.connection?.connected||h.connection!==this.bound.connection||
       h.user.id!==this.bound.id||this.host.view!=="automation"||
       this.bound.target&&h.states?.[this.bound.target]?.attributes?.id!==this.bound.key))this.close();
  }
  async open(cmd,target,el,wizardEl){
    if(cmd==="dismiss"){this.close();return}
    this.check();
    if(cmd==="copy"&&this.copy&&this.box?.open){
      const draft=this.copy;this.close();
      this.wizard.start("custom",wizardEl,{draft});return;
    }
    if(cmd==="again"&&this.request)[cmd,target]=this.request;
    if(!["edit","check","history"].includes(cmd))return;
    const h=this.host._hass;
    if(!h?.user?.is_admin||!h.user.id||!h.connection?.connected||this.host.view!=="automation")return;
    if(target&&(!/^automation\.[\p{L}\p{N}_]+$/u.test(target)||!h.states[target]))return;
    this.close();
    const seq=this.seq;
    const heading=cmd==="history"?"运行记录":cmd==="edit"?"查看与编辑":"冲突检测";
    this.request=[cmd,target];
    this.bound={id:h.user.id,connection:h.connection,target,key:h.states?.[target]?.attributes?.id};
    this.box=el;
    el.oncancel=e=>{e.preventDefault();this.close()};
    el.innerHTML='<div class="riBar"><h2 id="riTitle">'+heading+'</h2><button data-desk="dismiss">关闭</button></div>'+
      '<div class="riContent" aria-live="polite"><small>正在读取…</small></div>';
    el.showModal();
    const active=()=>{this.check();return this.seq===seq&&el.open};
    let html;
    try{
      if(cmd==="check"){
        const report=await ruleCheck(h,null,active);
        html=checkMarkup(report);
      }else if(cmd==="history"){
        html=timeline(await readHistory(h,target),h.config?.time_zone);
      }else{
        const config=await readRule(h,target);
        if(!active())return;
        const label=h.states[target]?.attributes?.friendly_name||"已有规则";
        const path=this.host.hasAttribute("offline-demo")?"":originalLink(h,target)||"/config/automation/dashboard";
        this.copy=config?copyDraft(config,this.wizard.devices(),h.states):null;
        html=diagram(label,ruleOutline(config),path,this.copy);
      }
    }catch{html="<p>暂时无法读取，请稍后重试。</p>"}
    if(!active())return;
    el.querySelector(".riContent").innerHTML=html+'<button data-desk="again">重新读取</button>';
  }
}

export const deskStyle=`
#routines .rwCards{margin-bottom:8px}
#routines .riTools,.riBar,.riLog li,.riLinks{display:flex;align-items:center;gap:16px}
#routines .riTools{margin-bottom:18px;padding-bottom:8px;border-bottom:1px solid var(--line);gap:26px}
#routines .riTools button,#riPanel button,#routines .riLinks button{display:inline-flex;align-items:center;justify-content:center;min-height:42px;gap:6px;color:var(--blue);font-size:14px;font-weight:550;width:auto;padding:0}
#routines .riTools svg{width:18px;height:18px}
#routines .riLinks{flex-wrap:wrap;gap:0 22px;margin-top:8px}
#riPanel{width:min(520px,calc(100vw - 26px));max-height:85dvh}
.riBar,.riLog li{justify-content:space-between}
.riBar{padding:10px 20px;border-bottom:1px solid var(--line)}
.riBar h2{font-size:19px}
.riContent{overflow:auto;padding:18px 20px 12px;overscroll-behavior:contain}
.riContent p,.riReport,.riLog b,.riFlow li,.riContent h3{overflow-wrap:anywhere;line-height:1.55}
.riContent .riNote{color:var(--muted);font-size:14px;margin-bottom:12px}
.riContent small,.riReport small{display:block;margin:5px 0 10px}
.riLog,.riFlow{padding:0;list-style:none;margin:0 0 8px}
.riLog li,.riIssue{border-top:1px solid var(--line);padding:12px 0}
.riLog li span{flex:none;color:var(--muted);font-size:14px}
.riLog li small{margin:3px 0 0}
.riLog li>div{min-width:0}
.riLog b,.riReport b{font-weight:580}
.riWarn,.riLog li .riWarn{color:var(--hot)}
#rwEditor .riReport{margin:14px 0 2px;border-radius:13px;background:var(--soft);padding:12px 16px;font-size:14px}
.riIssue small,.riReport>small:last-child{margin-bottom:0}
.riFlow{margin:18px 0}
.riFlow li{border-left:2px solid var(--line);padding:0 0 17px 21px;position:relative;margin-left:6px}
.riFlow li:last-child{border-color:transparent;padding-bottom:0}
.riFlow li:before{content:"";position:absolute;top:2px;left:-8px;width:10px;height:10px;border:2px solid var(--blue);background:var(--paper);border-radius:100%}
.riFlow li b{display:block;font-size:13px;color:var(--muted);margin-bottom:3px}
#routines #riPanel .riNative{display:flex;justify-content:center;background:#1660cc;color:white;border-radius:12px;font-weight:550;margin:14px 0}
#routines #riPanel button.riCopy{display:flex;width:100%;margin-bottom:8px;border-radius:10px;background:var(--tint)}
:host([compact]) #routines .riTools{margin:0 0 12px;padding-bottom:4px}
`;
