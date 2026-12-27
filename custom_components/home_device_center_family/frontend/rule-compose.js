// SPDX-License-Identifier: Apache-2.0
import { escapeText as esc } from "./inventory.js?rev=020";

const names={air:"空调",heat:"地暖",cover:"窗帘",scene:"场景"};
const labels={on:"开启",off:"关闭",cool:"制冷模式",heat:"制热模式",temp:"设定温度",open:"打开",close:"合上",stop:"停止",position:"设定开度",activate:"激活场景"};
const option=(v,label,chosen)=>'<option value="'+esc(v)+'"'+(chosen?' selected':'')+'>'+esc(label)+'</option>';
const pick=(idx,attr,title,body)=>'<label class="rwField"><span>'+title+'</span><select aria-label="'+title+'" data-block="'+idx+'" data-part="'+attr+'">'+body+'</select></label>';
const compactName=r=>r.room&&!r.name.includes(r.room)?r.room+" · "+r.name:r.name;

function card(row,index,rows,c){
  const kind=row.kind,list=c[kind],target=list.find(x=>x.key===row.key);
  const select=pick(index,"key",kind==="scene"?"选择场景":"选择设备",
    option("","请选择",!target)+list.map((r,i)=>option(String(i),compactName(r),r.key===row.key)).join(""));
  const op=target&&kind!=="scene"?pick(index,"op","执行动作",option("","请选择",!row.op)+
    target.ops.map(x=>option(x,labels[x],row.op===x)).join("")):"";
  const number=target&&(row.op==="temp"||row.op==="position"),temp=row.op==="temp";
  const min=temp?target?.min:0,max=temp?target?.max:100,step=temp?target?.step:1;
  const title=temp?"设定温度 (°C)":"开度 (%)";
  const field=number?'<label class="rwField"><span>'+title+'</span><input data-block="'+index+'" data-part="value" aria-label="'+title+'" type="number" inputmode="decimal" min="'+min+'" max="'+max+'" step="'+step+'" placeholder="'+min+' – '+max+'" value="'+(Number.isFinite(row.value)?row.value:"")+'"></label>'+
    '<small>'+(temp?'可选 '+min+'–'+max+' °C，每档 '+step+' °C。调温不指定运行模式。':'0% 为完全合上，100% 为完全打开。')+'</small>':"";
  const ctrl=(cmd,title)=>'<button data-rule-act="'+cmd+':'+index+'" type="button" aria-label="'+title+'第 '+(index+1)+' 个动作">'+title+'</button>';
  return '<section class="rwBlock" aria-label="动作 '+(index+1)+' '+names[kind]+'"><div class="rwPick"><b>'+(index+1)+' · '+names[kind]+'</b><div>'+
    (index?ctrl("up","上移"):"")+(index<rows.length-1?ctrl("down","下移"):"")+ctrl("remove","移除")+'</div></div>'+
    select+op+field+(kind==="scene"?'<small>场景会整体执行，请在 HA 核对涉及的设备。</small>':"")+'</section>';
}

export function extraPanel(d,c){
  return '<div class="rwPicker" role="group" aria-label="添加动作">'+Object.keys(names).map(kind=>
    '<button data-rule-act="add:'+kind+'" type="button" aria-label="添加'+names[kind]+'动作，可选 '+c[kind].length+' 项">＋ '+names[kind]+
    '<small>'+c[kind].length+'</small></button>').join("")+'</div>'+
    (d.extraRows.length?'<small class="rwLegend">灯光优先，其余动作按顺序执行。</small>':"")+
    d.extraRows.map((r,i)=>card(r,i,d.extraRows,c)).join("");
}

export function moveAction(d,c,cmd){
  const [act,id]=cmd.split(":"),rows=d.extraRows;
  if(act==="add"&&Object.hasOwn(names,id)){
    if(!c[id].length){
      const n=c.unavailable?.[id]||0;
      return {error:n?names[id]+"有 "+n+" 项暂不可用，可能离线或不支持控制。":"没有符合条件的"+names[id]+"。请到「管理」查看接入状态。"};
    }
    if(rows.length>=12)return {error:"最多添加 12 个设备或场景动作。"};
    if(d.minutes)return {error:"延时关灯需独立设置。请先将延时改为「不自动关灯」。"};
    rows.push({kind:id,key:"",op:""});
    return {focus:rows.length-1};
  }
  const from=Number(id);
  if(!Number.isInteger(from)||from<0||from>=rows.length)return {};
  if(act==="remove"){rows.splice(from,1);return {focus:Math.min(from,rows.length-1)}}
  const to=act==="up"?from-1:act==="down"?from+1:-1;
  if(to>=0&&to<rows.length){
    [rows[from],rows[to]]=[rows[to],rows[from]];
    return {focus:to};
  }
  return {};
}
export function editAction(d,c,index,part,value){
  const r=d.extraRows[index];
  if(!r)return;
  const list=c[r.kind];
  if(part==="key"){
    const target=list[value];
    r.key=target?.key||"";
    r.op=target?.ops.length===1?target.ops[0]:"";
    delete r.value;
  }else if(part==="op"){
    r.op=list.find(x=>x.key===r.key)?.ops.includes(value)?value:"";
    delete r.value;
  }else if(part==="value"){
    r.value=value===""?undefined:Number(value);
  }
}
export const composeStyle=`
#rwEditor .rwPicker{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:13px 0 6px}
#rwEditor .rwPicker button{background:var(--tint);border-radius:10px;font-size:14px;gap:5px;white-space:nowrap}
#rwEditor .rwPicker small{color:inherit;font-variant-numeric:tabular-nums}
#rwEditor .rwLegend{display:block;margin-bottom:12px}
#rwEditor .rwBlock{padding:4px 14px 12px;margin-bottom:12px;border:1px solid var(--line);border-radius:14px}
#rwEditor .rwBlock .rwPick{margin:0}
#rwEditor .rwBlock button{padding:0 6px;font-size:14px}
#rwEditor .rwBlock .rwField{min-height:52px}
#rwEditor .rwBlock .rwField input{max-width:52%}
#rwEditor .rwBlock:focus-within{border-color:var(--blue)}
#rwEditor .rwLighting{margin-top:8px;border-block:1px solid var(--line);padding:4px 0}
#rwEditor .rwLighting summary{font-size:15px;line-height:44px;font-weight:560}
#rwEditor .rwHead li button{font-size:inherit;gap:5px;min-height:36px;color:inherit}
#rwEditor .rwHead li button[disabled]{opacity:1}
#rwEditor .rwHead li span{flex:none}
#rwEditor .rwBody .rwModify{min-height:34px;font-size:14px;margin-left:12px}
#rwEditor .rwBlock small{overflow-wrap:anywhere}
#rwEditor .rwHead ol{margin:4px 0 0}
:host([compact]) #rwEditor .rwPicker button{font-size:13px;gap:4px}
@media(max-width:370px){#rwEditor .rwPicker{grid-template-columns:repeat(2,1fr)}}
`;
