// SPDX-License-Identifier: Apache-2.0
// Render only the normalized billing projection. A missing month breaks the
// curve. A single observation is a dot, never a line from an assumed zero.
import { escapeText as esc } from "./inventory.js?rev=020";

const titles={power:"电费",water:"水费",gas:"燃气费"};
const notices={missing:"未接入",unavailable:"暂不可用",multiple:"需核对账户",pending:"等待同步",stale:"同步延迟",ok:""};
const valid=x=>Number.isFinite(x)&&x>=0&&x<=Number.MAX_SAFE_INTEGER;
const amount=(x,metric)=>valid(x)?x.toLocaleString("zh-CN",{minimumFractionDigits:metric==="charge"?2:0,
  maximumFractionDigits:metric==="charge"?2:3}):"—";
const mm=r=>r.month.slice(2,4)+"/"+r.month.slice(5);
const round=x=>Math.round(x*100)/100;

function cleanRows(input){
  const unique=new Map();
  if(!Array.isArray(input))return [];
  for(const row of input){
    const m=row?.month;
    if(typeof m!=="string"||!/^\d{4}-(0[1-9]|1[0-2])$/.test(m))continue;
    unique.set(m,unique.has(m)?null:{...row,n:Number(m.slice(0,4))*12+Number(m.slice(5))});
  }
  return [...unique.values()].filter(Boolean).sort((a,b)=>a.n-b.n).slice(-12);
}

// Cubic Hermite interpolation. The slope is zero at a local extremum and
// bounded by the smaller secant elsewhere. This keeps each span monotone.
function curve(points){
  const slope=points.map((p,i)=>{
    const a=i?p.y-points[i-1].y:0,b=points[i+1]?points[i+1].y-p.y:0;
    return a*b>0?Math.sign(a)*Math.min(Math.abs(a),Math.abs(b)):0;
  });
  let d="M"+points[0].x+","+points[0].y;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],dx=(b.x-a.x)/3;
    d+=" C"+round(a.x+dx)+","+round(a.y+slope[i-1]/3)+" "+round(b.x-dx)+","+
      round(b.y-slope[i]/3)+" "+b.x+","+b.y;
  }
  return d;
}

function plot(rows,metric,unit,detail,id){
  const samples=rows.filter(r=>valid(r[metric]));
  if(!samples.length)return '<span class="ucEmpty">暂无'+(metric==="charge"?"费用":"用量")+'记录</span>';
  const W=detail?300:144,H=detail?126:32;
  const values=samples.map(r=>r[metric]),high=Math.max(...values)||1;
  const scale=10**Math.floor(Math.log10(high));
  const top=detail?Math.ceil(high/scale*2)*scale/2:high;
  const bottom=detail?0:Math.min(Math.min(...values)*.87,top*.8);
  const first=rows[0],last=rows.at(-1),span=last.n-first.n;
  const x=r=>span?round(W*(r.n-first.n)/span):W/2;
  const y=r=>round(H*(top-r[metric])/(top-bottom));
  const groups=[];
  for(const r of samples){
    if(groups.at(-1)?.at(-1).n!==r.n-1)groups.push([]);
    groups.at(-1).push({x:x(r),y:y(r),n:r.n});
  }
  const lines=groups.map(group=>{
    const start=group[0],end=group.at(-1),d=curve(group);
    const trace=group.length>1?'<path d="'+d+' L'+end.x+','+H+' H'+start.x+' Z" fill="url(#'+id+')"/>'+
      '<path class="ucLine" d="'+d+'" stroke="currentColor" fill="none" vector-effect="non-scaling-stroke"/>':"";
    return trace+group.filter(p=>detail||p===end).map(p=>
      '<circle cx="'+p.x+'" cy="'+p.y+'" r=".1" stroke="currentColor" stroke-width="'+
      (p.n===last.n?6:4)+'" vector-effect="non-scaling-stroke"/>').join("");
  }).join("");
  const axes=detail?[top,top/2,0].map((v,i)=>'<span class="ucGrid" style="top:'+i*50+
    '%"><span>'+amount(v,metric)+'</span></span>').join(""):"";
  const mid=rows[Math.floor(rows.length/2)];
  const ticks=!detail?"":rows.filter(r=>r===first||r===last||r===mid&&x(r)>W*.3&&x(r)<W*.7)
    .map(r=>'<span class="ucTick" style="left:'+round(100*x(r)/W)+'%">'+mm(r)+'</span>').join("");
  const title=samples.map(r=>r.month+" "+amount(r[metric],metric)+unit).join("，");
  return '<span class="ucPlot" role="img" aria-label="'+title+'">'+axes+
    '<svg aria-hidden="true" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none">'+
      '<defs><linearGradient id="'+id+'" x1="0" x2="0" y1="0" y2="1">'+
      '<stop stop-color="currentColor" stop-opacity=".24"/>'+
      '<stop offset="1" stop-color="currentColor" stop-opacity=".025"/></linearGradient></defs>'+
      lines+'</svg>'+ticks+'</span>';
}

function render(item,metric,detail,i){
  const {kind,status}=item;
  const key=typeof item.key==="string"&&/^[a-zA-Z0-9_-]{1,48}$/.test(item.key)?item.key:kind;
  const label=esc(typeof item.name==="string"&&item.name?item.name.slice(0,32):titles[kind]);
  const unit=metric==="charge"?"元":kind==="power"?"度":"m³";
  const readable=status==="ok"||status==="stale";
  const message=Object.hasOwn(notices,status)?notices[status]:"暂不可用";
  const rows=readable?cleanRows(item.rows):[];
  const last=rows.at(-1);
  const n=rows.filter(r=>valid(r[metric])).length;
  const value=valid(last?.[metric])?'<b>'+amount(last[metric],metric)+'</b><small>'+unit+'</small>':"—";
  const chart=plot(rows,metric,unit,detail,"uc-"+kind+(detail?"-d":"-s")+i);
  if(!detail){
    const sub=last?last.month:"暂无账期";
    return '<button type="button" class="ucRow uc'+kind+'" data-hub="bill" data-key="'+key+'">'+
      '<span class="ucName">'+label+'<small>'+sub+'</small></span>'+
      (readable?chart:'<span class="ucEmpty">'+message+'</span>')+
      '<span class="ucValue">'+value+(status==="stale"?'<em>同步延迟</em>':
        n===1?'<em>仅 1 期</em>':!valid(last?.[metric])&&n?'<em>本期缺值</em>':"")+'</span>'+
      '<svg class="ucArr" aria-hidden="true" viewBox="0 0 16 16"><path d="m6 3 5 5-5 5" stroke="currentColor" stroke-width="1.5" fill="none"/></svg></button>';
  }
  const due=readable&&valid(item.due)?amount(item.due,"charge")+" 元":"待确认";
  const note=status==="stale"?"同步延迟，展示上次数据。":message;
  const gap=n>0&&last.n-rows[0].n+1>n;
  const table=rows.length?'<div class="ucScroll" tabindex="0" role="region" aria-label="'+label+'分期明细">'+
    '<table><thead><tr><th>账期</th><th>用量（'+(kind==="power"?"度":"m³")+'）</th><th>费用（元）</th></tr></thead><tbody>'+
    rows.slice().reverse().map(r=>'<tr><th scope="row">'+r.month+'</th><td>'+amount(r.usage,"usage")+
      '</td><td>'+amount(r.charge,"charge")+'</td></tr>').join("")+'</tbody></table></div>':"";
  return '<div class="ucDetail uc'+kind+'">'+(note?'<p class="ucNote">'+note+'</p>':"")+
    '<div class="ucSummary"><span><small>'+(last?last.month+" · ":"")+(metric==="charge"?"费用":"用量")+
    '</small>'+value+'</span><span><small>待缴</small>'+due+'</span></div>'+
    (readable?chart:"")+
    (n===1?'<small>仅 1 期有效数据，暂不连线。</small>':gap?'<small>未上报的月份留空。</small>':"")+
    table+'</div>';
}

export function utilityCharts(items,metric="usage",detail=false){
  if(!Array.isArray(items))return "";
  const mode=metric==="charge"?"charge":"usage";
  return '<div class="ucCharts">'+items.filter(x=>typeof x?.kind==="string"&&Object.hasOwn(titles,x.kind))
    .map((x,i)=>render(x,mode,detail,i)).join("")+'</div>';
}

export const utilityChartStyle=`
.ucCharts{font-variant-numeric:tabular-nums;min-width:0;width:100%;line-height:1.4}
.ucpower{--uc:#cf8716}.ucwater{--uc:#3184d6}.ucgas{--uc:#198d76}
:host([dark]) .ucpower{--uc:#f5bc60}:host([dark]) .ucwater{--uc:#78baff}:host([dark]) .ucgas{--uc:#59cfb1}
.ucCharts button.ucRow{display:grid;grid-template-columns:minmax(54px,19%) minmax(0,1fr) minmax(68px,auto) 12px;gap:8px;align-items:center;justify-content:initial;width:100%;padding:8px 0;min-height:62px;text-align:left;color:var(--ink);border-radius:0}
.ucRow+.ucRow{border-top:1px solid var(--line)}
.ucCharts .ucRow:hover .ucName{color:var(--blue)}
.ucCharts .ucName{font-weight:530;font-size:14px;overflow-wrap:anywhere}
.ucCharts .ucName small,.ucSummary small:first-child{display:block;margin-top:2px}
.ucCharts .ucRow small,.ucEmpty,.ucValue em{font-size:12px;font-weight:400;color:var(--muted)}
.ucCharts .ucValue{text-align:right;max-width:102px;overflow-wrap:anywhere}
.ucValue b,.ucSummary b{font-size:16px;font-weight:600;letter-spacing:-.022em}
.ucValue b+small,.ucSummary b+small{margin-left:3px;white-space:nowrap}
.ucCharts .ucValue em,.ucCharts .ucNote{font-style:normal;color:var(--hot);display:block}
.ucCharts .ucArr{color:var(--muted);opacity:.68;width:13px;height:16px}
.ucCharts .ucPlot{display:block;position:relative;height:30px;margin:0 6px;color:var(--uc);isolation:isolate}
.ucCharts .ucPlot svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;color:var(--uc)}
.ucLine{stroke-linecap:round;stroke-linejoin:round;stroke-width:2}
.ucEmpty{display:block;text-align:center;overflow-wrap:anywhere}
.ucDetail .ucEmpty{padding:26px 0}
.ucCharts .ucNote{font-size:13px;margin:10px 0}
.ucDetail .ucSummary{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;overflow-wrap:anywhere}
.ucSummary b{font-size:22px}
.ucSummary span+span{text-align:right;font-size:14px}
.ucDetail .ucPlot{height:122px;margin:28px 24px 39px 52px}
.ucGrid,.ucTick{position:absolute;font-size:11px;color:var(--muted);font-weight:400}
.ucGrid{left:0;right:0;border-top:1px dashed var(--line)}
.ucGrid span{position:absolute;right:calc(100% + 9px);transform:translateY(-52%);white-space:nowrap}
.ucTick{top:calc(100% + 9px);transform:translateX(-50%)}
.ucScroll{max-height:280px;overflow:auto;margin:16px 0;overscroll-behavior:contain}
.ucScroll table{width:100%;border-spacing:0;text-align:right;font-size:14px;white-space:nowrap}
.ucScroll thead{position:sticky;top:0;background:var(--paper);font-size:12px;color:var(--muted)}
.ucScroll th,.ucScroll td{padding:10px 0 10px 6px;border-bottom:1px solid var(--line);font-weight:400}
.ucScroll th:first-child{text-align:left;padding-left:0}
`;
