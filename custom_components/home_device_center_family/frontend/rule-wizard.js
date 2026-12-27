// SPDX-License-Identifier: Apache-2.0
import { escapeText as esc } from "./inventory.js?rev=020";
import { ruleDevices } from "./rule-devices.js?rev=090";
import { extraDevices } from "./rule-actions.js?rev=100";
import { extraPanel, editAction, moveAction } from "./rule-compose.js?rev=112";
import { ruleCheck, checkMarkup } from "./rule-inspect.js?rev=112";
import { ruleTemplates, startRule, ruleTriggers, ruleSources, ruleLabel, buildRule, ruleYAML, validateRule } from "./rule-draft.js?rev=100";

const steps=["什么时候","满足什么条件","做什么"];
const symbol=t=>'<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="'+t.symbol+'"/></svg>';
const button=(act,label,kind="")=>'<button type="button" data-rule-act="'+act+'" class="'+kind+'">'+esc(label)+'</button>';
const caption=s=>'<p class="rwHint">'+esc(s)+'</p>';
const option=(value,label,current)=>'<option value="'+esc(String(value))+'"'+(String(current)===String(value)?" selected":"")+'>'+esc(label)+'</option>';
const select=(key,label,opts)=>'<label class="rwField"><span>'+label+'</span><select data-field="'+key+'" aria-label="'+label+'">'+opts+'</select></label>';
const tick=(key,label,yes)=>'<label class="rwToggle"><input type="checkbox" data-field="'+key+'"'+(yes?" checked":"")+'>'+esc(label)+'</label>';
const timeInput=(key,label,value)=>'<label class="rwField"><span>'+label+'</span><input type="time" data-field="'+key+'" aria-label="'+label+'" value="'+esc(value)+'"></label>';
const options=(choices,current)=>Object.entries(choices).map(([k,v])=>option(k,v,current)).join("");
const rows=(list,current)=>list.map((r,i)=>option(i,ruleLabel(r),r.key===current?i:-1)).join("");

export function ruleShelf(){
  return '<div class="rwHeading"><h2>新建自动化</h2><button data-new-rule="custom">'+symbol(ruleTemplates.custom)+'自定义</button></div>'+
    '<div class="rwCards">'+Object.entries(ruleTemplates).filter(([id])=>id!=="custom").map(([id,t])=>
      '<button data-new-rule="'+id+'" aria-label="'+t.name+'"><span>'+symbol(t)+'</span><b>'+t.name+'</b><small>'+t.purpose+'</small></button>').join("")+
    '</div><dialog id="rwEditor" aria-labelledby="rwTitle"></dialog>';
}

function triggerStep(d,c,zone){
  const choices=ruleTriggers(c),list=ruleSources(d.type,c);
  const signal=d.template==="arrive"||d.template==="leave";
  const missing=signal&&!c.people.length?"暂无成员定位。请在 HA 设置定位，或换一种触发方式。":
    d.template==="night"&&!c.motion.length?"暂无可用的人体感应器。可改用灯光或定时触发。":"";
  let html=(missing?caption(missing):"")+
    select("type","触发方式",option("","请选择",d.type)+options(choices,d.type));
  if(list)html+=select("source",["home","away"].includes(d.type)?"家庭成员":"触发设备",
    option("","请选择",d.source)+rows(list,d.source));
  if(d.type==="clock")html+=timeInput("at","触发时间",d.at)+caption("使用 HA 时区"+(zone?"（"+zone+"）":"")+"。");
  if(signal&&d.type&&!["home","away","first","last"].includes(d.type))html+=caption("此触发方式不会判断家里是否有人。");
  if(["home","away"].includes(d.type))html+=caption("只看所选成员的到家或外出状态，忽略其他成员和自定义区域。");
  if(["first","last"].includes(d.type))html+=caption("按家中人数变化触发，请先确认每位成员的定位准确。");
  if(d.type==="door")html+=caption("门磁无法判断进出方向，请确认选择的是入户门。");
  return html;
}
function conditionStep(d,c){
  return caption("所有条件都满足时才执行。")+
    select("period","执行日期",options({all:"每天",work:"周一至周五",weekend:"周六和周日"},d.period))+
    tick("window","限定时间段",d.window)+(d.window?'<div class="rwTimes">'+timeInput("after","从",d.after)+timeInput("before","到",d.before)+'</div>'+
      caption((d.after>d.before?"跨午夜，按触发当天判断星期。":"")+"不含结束时刻。"):"")+
    (c.sun&&d.type!=="sunrise"?tick("dark","仅日落后至日出前",d.dark):"");
}
function targets(d,c){
  const list=c.lights.filter(x=>x.key!==d.source);
  if(!list.length)return '<p class="rwHint">暂无可选灯具。请检查灯具是否在线。用于触发的灯不能再选。</p>';
  // Keep the ID searchable, but show it only when the room and name are ambiguous.
  const labels=new Map();
  for(const x of list){const label=ruleLabel(x);labels.set(label,(labels.get(label)||0)+1)}
  const tiled=list.map(x=>'<label class="rwLamp"><input type="checkbox" data-lamp="'+c.lights.indexOf(x)+'"'+
    (d.targets.includes(x.key)?" checked":"")+'><span><b>'+esc(ruleLabel(x))+'</b><small'+(labels.get(ruleLabel(x))>1?"":" hidden")+'>'+esc(x.id)+'</small></span>'+
    '<small>'+(x.dim?"可调光":"开关")+'</small></label>');
  return '<div class="rwPick"><b>选择灯具</b><small id="rwSelected">已选 '+d.targets.length+' 路</small></div>'+
    (list.length>5?'<input class="rwSearch" type="search" aria-label="搜索灯具" placeholder="搜索房间或灯具" autocomplete="off">':"")+
    '<div class="rwLamps">'+tiled.join("")+'<p class="rwHint" id="rwNone" hidden>没有匹配的灯具</p></div>';
}
function extra(d,c){
  const selected=c.lights.filter(x=>d.targets.includes(x.key));
  let s="";
  if(selected.length&&d.power==="on"){
    if(selected.every(x=>x.dim))s+=select("level","开灯亮度",options({0:"沿用灯具设置",5:"5%",10:"10%",20:"20%",40:"40%",60:"60%",80:"80%",100:"100%"},d.level));
    if(selected.length===1&&!d.extraRows.length)s+=select("minutes","延时关灯",options({0:"不自动关灯",1:"1 分钟",3:"3 分钟",5:"5 分钟",10:"10 分钟",15:"15 分钟",30:"30 分钟"},d.minutes));
    if(d.minutes)s+=caption("灯原本关闭时才执行。计时中手动开灯仍会按时关灯，HA 重启可能中断计时。");
  }
  return s;
}
function actionStep(d,c){
  return '<div id="rwBlocks">'+extraPanel(d,c)+'</div>'+
    '<details class="rwLighting"'+(!d.extraRows.length||d.targets.length?" open":"")+'><summary>照明 · <span id="rwLightCount">'+d.targets.length+' 路</span></summary>'+select("power","照明动作",options({on:"打开",off:"关闭"},d.power))+
    targets(d,c)+'<div id="rwExtra">'+extra(d,c)+'</div></details>'+
    '<label class="rwField"><span>规则名称</span><input data-field="alias" aria-label="规则名称" type="text" maxlength="64" placeholder="根据动作自动命名" autocomplete="off" value="'+esc(d.alias)+'"></label>';
}
function review(plan,demo){
  const fields=[["规则名称",plan.config.alias],["触发",plan.when],["条件",plan.checks],["动作",plan.what]];
  return '<p class="rwSuccess">'+(demo?"草稿预览":"HA 校验通过 · 尚未保存")+'</p>'+
    '<dl>'+fields.map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join("")+'</dl>'+
    checkMarkup(plan.report)+(plan.report?.count?tick("ack","已核对以上联动提醒",false):"")+
    caption(demo?"演示使用虚构设备，不连接 HA。":"请先检查与其他自动化的联动。在 HA 保存后，规则可能立即生效。")+
    '<details><summary>查看 YAML</summary><textarea aria-label="规则 YAML" spellcheck="false" readonly></textarea>'+
    button("copy","复制 YAML")+'<small role="status"></small></details>';
}

export class RuleWizard{
  constructor(host){this.host=host}
  clear(){
    clearTimeout(this.wait);
    this.epoch=(this.epoch||0)+1;
    this.busy=false;
    this.bound=this.plan=this.draft=this.catalog=null;this.maxStep=1;
    if(this.el){
      if(this.el.open)this.el.close();
      this.el.replaceChildren();
      this.el.oncancel=this.el.onclick=this.el.oninput=this.el.onchange=null;
      this.el=null;
    }
  }
  active(){
    const h=this.host._hass;
    return this.el?.open&&this.host.isConnected&&this.host.view==="automation"&&h?.user?.is_admin===true&&
      this.bound?.id===h.user.id&&h.connection===this.bound?.connection&&h.connection?.connected===true&&this.host.data?.connected;
  }
  devices(){
    const args=[this.host._hass,this.host.model,this.host.data];
    return {...ruleDevices(...args),...extraDevices(...args)};
  }
  start(template,el,context={}){
    this.clear();
    const h=this.host._hass;
    if(!el||!h?.user?.is_admin||!h.user.id||!h.connection?.connected||!Object.hasOwn(ruleTemplates,template))return;
    this.bound={id:h.user.id,connection:h.connection};
    this.demo=this.host.hasAttribute("offline-demo");
    this.catalog=this.devices();
    this.draft=context.draft||startRule(template,this.catalog);
    if(context.draft)this.maxStep=3;
    if(context.member){
      this.draft.type=template==="arrive"?"home":"away";
      this.draft.source=context.member;
    }
    this.step=1;
    this.el=el;
    el.oncancel=e=>{e.preventDefault();this.clear()};
    el.onclick=e=>{
      const cmd=e.target.closest("button")?.dataset.ruleAct;
      if(cmd&&this.active())this.act(cmd,e);
    };
    el.oninput=e=>{
      if(e.target.classList.contains("rwSearch"))this.search(e.target.value);
      if(e.target.dataset.field==="alias")this.draft.alias=e.target.value;
    };
    el.onchange=e=>{if(this.active())this.change(e.target)};
    this.paint();
    el.showModal();
    el.querySelector("#rwTitle").focus({preventScroll:true});
  }
  check(){
    if(!this.el)return;
    if(!this.active()){this.clear();return}
    if(this.plan&&!this.matches(this.plan)){
      this.plan=null;this.step=3;
      this.paint("所选设备或规则已变化，请重新选择并校验。");
    }
  }
  matches(plan){
    const fresh=buildRule(this.draft,this.devices(),this.host._hass.states);
    return !fresh.error&&JSON.stringify(fresh.config)===JSON.stringify(plan.config);
  }
  search(q){
    let n=0;
    for(const node of this.el.querySelectorAll(".rwLamp")){
      node.hidden=!node.textContent.toLowerCase().includes(q.trim().toLowerCase());
      if(!node.hidden)n++;
    }
    this.el.querySelector("#rwNone").hidden=!!n;
  }
  change(input){
    const d=this.draft,c=this.catalog,key=input.dataset.field;
    if(this.plan||this.busy)return;
    if(input.dataset.block!=null){
      const n=Number(input.dataset.block),part=input.dataset.part;
      editAction(d,c,n,part,input.value);
      if(part!=="value")this.paintBlocks(n,part==="key"?"op":"value");
      this.note("");return;
    }
    if(input.dataset.lamp!=null||key==="power"){
      if(key==="power")d.power=input.value;
      const checked=[...this.el.querySelectorAll("[data-lamp]:checked")];
      d.targets=checked.map(n=>c.lights[n.dataset.lamp].key);
      if(d.power==="off"||checked.length!==1)d.minutes=0;
      if(d.power==="off"||!checked.length||checked.some(n=>!c.lights[n.dataset.lamp].dim))d.level=0;
      this.el.querySelector("#rwLightCount").textContent=checked.length+" 路";
      const count=this.el.querySelector("#rwSelected");
      if(count)count.textContent="已选 "+checked.length+" 路";
      this.el.querySelector("#rwExtra").innerHTML=extra(d,c);
    }else if(key==="source"){
      d.source=ruleSources(d.type,c)?.[input.value]?.key||"";
      if(d.targets.includes(d.source)){d.targets=[];d.level=d.minutes=0}
    }else if(key==="type"){
      d.type=input.value;d.source="";
      if(d.type==="sunrise")d.dark=false;
      this.paint();
    }else if(["at","after","before","alias","period"].includes(key))d[key]=input.value;
    else if(key==="dark"||key==="window"){
      d[key]=input.checked;
      if(key==="window")this.paint();
    }else if(key==="level"||key==="minutes"){
      d[key]=Number(input.value);
      if(key==="minutes")this.el.querySelector("#rwExtra").innerHTML=extra(d,c);
    }
    this.note("");
  }
  paintBlocks(n,field="key"){
    const el=this.el,d=this.draft,c=this.catalog;
    el.querySelector("#rwBlocks").innerHTML=extraPanel(d,c);
    el.querySelector("#rwExtra").innerHTML=extra(d,c);
    const id='[data-block="'+n+'"]';
    const input=el.querySelector(id+'[data-part="'+field+'"]')||el.querySelector(id);
    if(input){
      input.focus({preventScroll:true});
      input.closest(".rwBlock").scrollIntoView({block:"nearest"});
    }
  }
  note(text){const el=this.el.querySelector("#rwError");el.hidden=!text;el.textContent=text}
  paint(error=""){
    const d=this.draft,c=this.catalog,step=this.step;
    this.maxStep=Math.max(this.maxStep,step);
    const section=this.plan?review(this.plan,this.demo):step===1?triggerStep(d,c,this.host._hass.config?.time_zone):
      step===2?conditionStep(d,c):actionStep(d,c);
    const next=this.plan?(this.demo?"完成预览":"在 HA 中核对"):step===3?(this.demo?"预览草稿":"校验草稿"):"下一步";
    this.el.innerHTML='<div class="rwHead"><div><h2 id="rwTitle" tabindex="-1">'+ruleTemplates[d.template].name+'自动化</h2>'+button("cancel","取消")+'</div>'+
      '<ol>'+steps.map((s,i)=>'<li'+(step===i+1?' aria-current="step"':'')+'><button type="button" data-rule-act="step:'+(i+1)+'"'+(i+1>this.maxStep?' disabled':'')+'><span>'+(i+1)+'</span>'+s+'</button></li>').join("")+'</ol></div>'+
      '<div class="rwBody">'+section+'</div><div class="rwBottom"><p role="alert" id="rwError" hidden></p><div>'+
      (this.plan?button("edit","返回修改"):step>1?button("back","上一步"):"<small>仅生成草稿</small>")+
      button(this.plan?"handoff":"next",next,"rwPrimary")+'</div></div>';
    if(this.plan)this.el.querySelector("textarea").value=ruleYAML(this.plan.config);
    if(error)this.note(error);
    if(this.el.open)this.el.querySelector("#rwTitle")?.focus({preventScroll:true});
  }
  async act(cmd,event){
    if(cmd==="cancel"){this.clear();return}
    if(this.busy)return;
    if(cmd.startsWith("step:")){
      const next=Number(cmd.slice(5));
      if(next>=1&&next<=this.maxStep){this.plan=null;this.step=next;this.paint()}
      return;
    }
    if(!this.plan&&this.step===3&&/^(add|remove|up|down):/.test(cmd)){
      const result=moveAction(this.draft,this.catalog,cmd);
      this.note(result.error||"");
      if(result.focus!=null){
        if(!this.draft.targets.length)this.el.querySelector(".rwLighting").open=!this.draft.extraRows.length;
        this.paintBlocks(result.focus);
      }
      return;
    }
    if(cmd==="back"&&this.step>1&&!this.plan){this.step--;this.paint();return}
    if(cmd==="edit"){this.plan=null;this.paint();return}
    if(cmd==="copy"&&this.plan){
      const area=this.el.querySelector("textarea");
      area.focus();area.select();
      const info=this.el.querySelector("details small");
      info.textContent="已选中，请手动复制";
      if(event.isTrusted&&navigator.clipboard?.writeText)try{
        await navigator.clipboard.writeText(area.value);info.textContent="已复制";
      }catch{}
      return;
    }
    if(cmd==="handoff"&&this.plan){
      if(this.plan.report?.count&&!this.el.querySelector('[data-field="ack"]')?.checked){
        this.note("请核对联动提醒，或返回修改本次草稿。");return;
      }
      if(this.demo){this.clear();return}
      if(!event.isTrusted||document.visibilityState!=="visible")return;
      if(!this.matches(this.plan)){this.check();return}
      this.busy=true;
      const step=this.epoch;
      this.wait=setTimeout(()=>{
        if(this.epoch!==step||!this.active())return;
        this.busy=false;
        this.note("如果页面没有打开，可复制 YAML，粘贴到 HA 新建自动化的 YAML 编辑器。");
      },2400);
      this.host.dispatchEvent(new CustomEvent("hass-automation-editor",{bubbles:true,composed:true,
        detail:{data:JSON.parse(JSON.stringify(this.plan.config)),expanded:true}}));
      return;
    }
    if(cmd!=="next"||this.plan)return;
    const d=this.draft;
    const fresh=this.devices();
    const plan=buildRule(d,fresh,this.host._hass.states);
    if(plan.error&&plan.step<=this.step){
      if(plan.step!==this.step){this.step=plan.step;this.paint()}
      this.note(plan.error);
      return;
    }
    if(this.step<3){this.step++;this.paint();return}
    const id=this.epoch;
    this.busy=true;
    this.el.querySelector(".rwBody").inert=true;
    const btn=this.el.querySelector(".rwPrimary");
    btn.textContent="正在校验…";btn.disabled=true;
    const result=this.demo?"":await validateRule(this.host._hass,plan.config);
    if(this.epoch!==id||!this.active())return;
    this.busy=false;
    if(result){this.paint(result);return}
    if(!this.matches(plan)){this.paint("所选设备有变化，请重新选择。");return}
    const current=()=>this.epoch===id&&this.active();
    this.busy=true;
    btn.textContent="检查冲突…";
    plan.report=await ruleCheck(this.host._hass,plan.config,current);
    if(!current())return;
    this.busy=false;
    if(!this.matches(plan)){this.paint("所选设备已变化，请重新校验。");return}
    this.plan=plan;this.paint();
  }
}
