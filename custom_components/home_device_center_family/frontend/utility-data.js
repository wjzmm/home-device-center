// SPDX-License-Identifier: Apache-2.0
// Only HA registry records from these integrations may contribute a bill.
// Never pool meters or use the household number, balance or reading as usage.
const utilities=[
  {kind:"power",platform:"state_grid",name:"电费",unit:"度",fields:{
    usage:["latest_month_usage",/(上一结算月电量|Previous settled month usage)$/i],
    charge:["latest_month_charge",/(上一结算月电费|Previous settled month charge)$/i],
    due:["amount_due",/(应交金额|Amount due)$/i]
  }},
  {kind:"water",platform:"cdwater",name:"水费",unit:"m³",fields:{
    month:["bill_month",/(上期账单月|Last bill month)$/i],
    usage:["bill_usage",/(上期用水量|Last bill usage)$/i],
    charge:["bill_charge",/(上期水费|Last bill charge)$/i],
    due:["arrears",/(共计欠费|Total arrears)$/i]
  }},
  {kind:"gas",platform:"htxn_gas",name:"燃气费",unit:"m³",fields:{
    month:["bill_month",/(最近账单月份|Latest bill month)$/i],
    usage:["bill_usage",/(最近账单用气量|Latest billed usage)$/i],
    charge:["bill_charge",/(最近账单燃气费|Latest gas charge)$/i],
    due:["arrears",/(欠费总额|Total arrears)$/i]
  }}
];
const validRef=s=>typeof s==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
const sensor=s=>typeof s==="string"&&/^sensor\.[\p{L}\p{N}_]{1,248}$/u.test(s);
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const available=s=>s&&!s.attributes?.restored&&s.state!=null&&s.state!==""&&
  s.state!=="unavailable"&&s.state!=="unknown";
function number(value){
  if(typeof value==="string"&&value.length<=32&&/^\d+(?:\.\d+)?$/.test(value.trim()))value=Number(value);
  return Number.isFinite(value)&&value>=0&&value<=Number.MAX_SAFE_INTEGER?value:null;
}
function period(value){
  if(Number.isSafeInteger(value))value=String(value);
  if(typeof value!=="string"||value.length>20)return null;
  const m=/^((?:19|20)\d{2})(?:[-/.年]?)(0?[1-9]|1[0-2])月?$/.exec(value.trim());
  return m?m[1]+"-"+m[2].padStart(2,"0"):null;
}

// A changed reading within one period is ambiguous. Preserve the period
// and suppress only the disputed measure, never sum duplicates.
function history(sources){
  const months=new Map();
  for(const rows of sources){
    const batch=new Map();
    for(const row of rows){
      const month=period(row?.month);
      if(!month)continue;
      const out=batch.get(month)||{month,usage:null,charge:null};
      for(const field of ["usage","charge"]){
        const value=number(row[field]);
        if(value===null)continue;
        if(out[field]===null)out[field]=value;
        else if(out[field]!==value)out[field]=NaN;
      }
      batch.set(month,out);
    }
    for(const [month,row] of batch){
      // A monthly rollup can cover more than one line item. Never add
      // individual bills to it, nor replace it with the last sensor state.
      if(months.has(month)){
        const primary=months.get(month);
        if(primary.usage!=null&&row.usage!=null&&primary.usage!==row.usage)continue;
        primary.usage??=row.usage;
        primary.charge??=row.charge;
      }else if(row.usage!=null||row.charge!=null)months.set(month,row);
    }
  }
  return [...months.keys()].sort().slice(-12).map(month=>{
    const row=months.get(month);
    return {month,usage:number(row.usage),charge:number(row.charge)};
  });
}

// The same history may be repeated on multiple sensors of a meter.
function collect(records,key,metric=false){
  const rows=[];
  for(const {state} of records){
    const raw=state.attributes?.[key];
    if(!Array.isArray(raw)||raw.length>1200)continue;
    for(const r of raw){
      if(rows.length>=4800)return [];
      rows.push(metric?{month:r?.month,usage:r?.usage_m3,charge:r?.charge_cny}:r);
    }
  }
  return rows;
}

function matching(records,[key,pattern]){
  const hits=records.filter(({entry,state})=>{
    if(entry.translation_key)return entry.translation_key===key;
    const name=entry.original_name||state?.attributes?.friendly_name||entry.name;
    return typeof name==="string"&&pattern.test(name.trim());
  });
  return hits.length===1&&available(hits[0].state)?hits[0].state:null;
}

function bill(spec,group,index,total){
  const {kind,name,unit,fields}=spec;
  const item={kind,key:total>1?kind+(index+1):kind,name:total>1?name+" "+(index+1):name,unit,
    ref:group?.device||null,status:"missing",due:null,rows:[]};
  if(!group)return item;
  const records=group.records;
  if(group.entries.size>1)return {...item,status:"multiple"};
  const live=records.filter(r=>available(r.state));
  if(!live.length)return {...item,status:records.some(r=>r.state)?"unavailable":"pending"};
  const stale=live.some(r=>r.state.attributes?.data_stale===true);
  const values=Object.fromEntries(Object.entries(fields).map(([key,match])=>[key,matching(records,match)]));
  item.due=stale?null:number(values.due?.state);
  const attrs=values.usage?.attributes;
  const month=kind==="power"?attrs?.latest_bill_month:values.month?.state;
  const latest={month,usage:values.usage?.state,charge:values.charge?.state};
  const sources=[];
  if(kind==="water")sources.push(collect(live,"bills",true));
  else sources.push(collect(live,"monthly_bill_history"));
  if(kind==="gas")sources.push(collect(live,"recent_bills",true));
  item.rows=history([...sources,[latest]]);
  item.status=stale?"stale":item.rows.some(r=>r.usage!==null||r.charge!==null)?"ok":"pending";
  return item;
}

export function utilityData(states,entities){
  const registry=Array.isArray(entities)?entities:[];
  const snapshots=object(states)?states:{};
  return utilities.flatMap(spec=>{
    const meters=new Map();
    for(const entry of registry){
      if(entry?.platform!==spec.platform||entry.disabled_by||entry.hidden_by||!sensor(entry.entity_id))continue;
      const device=validRef(entry.device_id)?entry.device_id:null;
      const config=validRef(entry.config_entry_id)?entry.config_entry_id:null;
      if(!device&&!config)continue;
      const key=device?"device:"+device:"entry:"+config;
      const group=meters.get(key)||{device,records:[],entries:new Set()};
      const id=entry.entity_id;
      const state=Object.hasOwn(snapshots,id)?snapshots[id]:null;
      group.records.push({entry,state:object(state)&&(!state.entity_id||state.entity_id===id)?state:null});
      if(config)group.entries.add(config);
      meters.set(key,group);
    }
    // Ordinals are cosmetic. Persist only the opaque device reference when
    // a user explicitly chooses a meter; never interpolate it into markup.
    if(!meters.size)return [bill(spec)];
    return [...meters.keys()].sort().map((id,i)=>bill(spec,meters.get(id),i,meters.size));
  });
}
