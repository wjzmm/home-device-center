// SPDX-License-Identifier: Apache-2.0
import {escapeText as esc} from "./inventory.js?rev=020";
import {editVersion,prepare} from "./organize.js?rev=020";

const options=(m,current,original)=>'<option value="">'+esc(original)+'</option>'+m.areas.map(a=>
  '<option value="'+esc(a.id)+'"'+(a.id===current?" selected":"")+'>'+esc(a.name)+'</option>').join("");
const textField=(label,original,current,i)=>'<label class="field"><span>'+esc(label)+'</span><input data-field="'+i+
  '" maxlength="80" autocomplete="off" type="text" placeholder="'+esc(original)+'" value="'+esc(current)+'"></label>';
const errMsg=e=>({storage:"浏览器未能保存。请检查可用空间和权限。",invalid:"本机偏好或输入无效，请检查名称和选项。",conflict:"本机偏好有新版本，请关闭后重新核对。"})[e.message]||e.message;

export class Editor {
  constructor(dialog,host){
    this.el=dialog;
    this.host=host;
    this.q=selector=>this.el.querySelector(selector);
    this.el.addEventListener("click",event=>{
      event.stopPropagation();
      const action=event.target.closest("button")?.dataset.action;
      if(action)this.action(action);
    });
    this.el.addEventListener("keydown",event=>event.stopPropagation());
    this.el.addEventListener("cancel",event=>{event.preventDefault();this.close()});
    this.el.addEventListener("input",event=>{
      if(event.target.id==="batchQuery")this.filter();
    });
    this.el.addEventListener("change",event=>{
      if(event.target.hasAttribute("data-room"))this.count();
    });
  }
  close(){
    if(this.el.open)this.el.close();
    this.el.replaceChildren();
    this.plan=this.model=this.source=this.target=this.version=null;
  }
  open(kind,target){
    const m=this.host.model, store=this.host.store;
    if(!m||!store||this.el.open)return;
    if(!m.complete&&kind!=="reset")return this.host.flash("清单读取完整后才能整理。");
    if(store.problem==="invalid"&&kind!=="reset")return this.host.flash("本机偏好无法读取，可在「整理 → 本机设置」清除后重试。");
    this.model=m;this.kind=kind;this.target=target;this.source=store.value;
    this.revision=store.revision;this.version=editVersion(m);this.plan=null;
    let title,body,lead;
    if(kind==="device"){
      const d=target;
      if(!d?.editable)return;
      title="整理设备";lead=d.haName+" · "+(d.source||"其他");
      body=textField("显示名称",d.haName,d.alias||"",0)+
        '<label class="field"><span>显示房间</span><select id="oneRoom">'+options(m,d.assigned,"跟随 HA · "+d.haArea)+'</select></label>'+
        '<label class="choice"><input type="checkbox" id="known"'+(d.known?" checked":"")+'><span>标为已知问题<small>保留实际状态，仍在问题清单中显示。</small></span></label>';
    }else if(kind==="batch"){
      title="批量分配房间";lead="只处理未分配的设备。可以为每台设备指定不同房间。";
      body='<div class="batchActions"><input id="batchQuery" type="search" autocomplete="off" placeholder="搜索设备或来源" aria-label="过滤未分配设备">'+
        '<span id="batchCount"></span></div><div class="batchActions"><select id="fillRoom" aria-label="统一选择房间">'+options(m,null,"选择房间")+
        '</select><button data-action="fill">填入筛选结果</button></div>'+
        (m.loose.some(d=>d.suggestionId)?'<button class="subAction" data-action="suggest">填入筛选结果中的建议</button>':"")+
        '<p id="batchNone" class="note" hidden>没有匹配的设备</p>'+m.loose.map((d,i)=>
          '<label class="field two" data-batch="'+i+'"><span>'+esc(d.name)+'<small>'+esc(d.source)+(d.suggestion?" · 建议"+esc(d.suggestion):"")+
          '</small></span><select data-room="'+i+'">'+options(m,null,"保持原样")+'</select></label>').join("");
    }else if(kind==="aliases"){
      title="房间别名";lead="左边是 HA 的原名。留空即可恢复原名，设备和区域关联保持不变。";
      body=m.areas.map((a,i)=>textField(a.original,"跟随 HA",a.original===a.name?"":a.name,i)).join("");
    }else if(kind==="match"){
      if(!target?.editable)return;
      title="选择常用入口";lead=target.room+" · "+target.name+"。仅在设备中心标记常用入口，保留所有原始读数。";
      const pick=this.source.picks[target.key]||"";
      const radio=(value,label,small)=>'<label class="choice"><input type="radio" name="pick" value="'+esc(value)+'"'+
        (value===pick?" checked":"")+'><span>'+esc(label)+'<small>'+esc(small)+'</small></span></label>';
      body=target.items.map(it=>radio(it.ref,it.name,[it.source,it.state,m.devices.find(d=>d.id===it.deviceId)?.haName].filter(Boolean).join(" · "))).join("")+
        radio("-","保持独立","这些入口分别对应不同的灯。")+radio("","暂不判断","保留在待核对清单。");
    }else if(kind==="reset"){
      title="清除本机整理记录？";lead="将清除本浏览器当前账号的所有房间分配、别名、问题标记和常用入口。此操作无法撤销。";
      body="";
    }else return;
    const scope=store.persistent?"仅保存到当前浏览器的本账号，不修改 HA。":"浏览器未提供存储，只在当前面板会话内生效。";
    this.el.innerHTML='<div class="editHead"><h2 id="editTitle">'+title+'</h2><p>'+esc(lead)+'</p></div>'+
      '<div class="editBody" id="fields">'+body+'</div><div class="editBody" id="review" hidden></div>'+
      '<div class="editFoot"><p role="alert" class="warn" id="editError"></p><small>'+scope+'</small>'+
      '<div><button data-action="cancel">取消</button><button data-action="previous" hidden>上一步</button>'+
      '<button class="solid" data-action="next">'+(kind==="reset"?"确认清除":"预览修改")+'</button></div></div>';
    this.el.showModal();
    if(kind==="batch")this.count();
  }
  filter(){
    const q=this.q("#batchQuery").value.trim().toLowerCase();
    let n=0;
    for(const r of this.el.querySelectorAll("[data-batch]")){
      r.hidden=!this.model.loose[Number(r.dataset.batch)].search.includes(q);
      if(!r.hidden)n++;
    }
    this.q("#batchNone").hidden=!!n;
  }
  count(){
    const n=[...this.el.querySelectorAll("[data-room]")].filter(s=>s.value).length;
    this.q("#batchCount").textContent="已选 "+n+" 台";
  }
  request(){
    const kind=this.kind;
    if(kind==="device")return {kind,id:this.target.id,alias:this.q("[data-field]").value,
      known:this.q("#known").checked,area:this.q("#oneRoom").value};
    if(kind==="batch")return {kind,rooms:Object.fromEntries([...this.el.querySelectorAll("[data-room]")].filter(s=>s.value)
      .map(s=>[this.model.loose[Number(s.dataset.room)].id,s.value]))};
    if(kind==="aliases")return {kind,names:Object.fromEntries(this.model.areas.map((a,i)=>[a.id,this.q('[data-field="'+i+'"]').value]))};
    if(kind==="match")return {kind,key:this.target.key,choice:this.q("input:checked").value};
  }
  review(on){
    this.q("#fields").hidden=on;
    this.q("#review").hidden=!on;
    this.q('[data-action="previous"]').hidden=!on;
    this.q('[data-action="next"]').textContent=on?"确认保存":"预览修改";
    if(on){
      this.q("#review").innerHTML='<h3>将修改 '+this.plan.changes.length+' 项</h3>'+this.plan.changes.map(change=>
        '<div class="diff"><small>'+esc(change.name)+'</small><div>'+esc(change.from)+' <span aria-label="改为">→</span> <b>'+esc(change.to)+'</b></div></div>').join("");
      this.q("#review").scrollTop=0;
      this.q('[data-action="previous"]').focus();
    }else this.plan=null;
  }
  action(action){
    const store=this.host.store;
    this.q("#editError").textContent="";
    try{
      if(action==="cancel")return this.close();
      if(action==="previous")return this.review(false);
      if(action==="fill"||action==="suggest"){
        const room=this.q("#fillRoom").value;
        if(action==="fill"&&!room)throw new Error("请先选择一个房间。");
        for(const el of this.el.querySelectorAll("[data-batch]:not([hidden]) select")){
          if(action==="fill")el.value=room;
          else if(!el.value)el.value=this.model.loose[Number(el.dataset.room)].suggestionId||"";
        }
        return this.count();
      }
      if(action!=="next")return;
      if(!store||store.revision!==this.revision)throw new Error("conflict");
      if(this.kind==="reset")store.reset(this.revision);
      else{
        if(!this.host.model||editVersion(this.host.model)!==this.version)
          throw new Error("设备或房间清单有变化，请关闭后重试。");
        if(!this.plan){
          this.plan=prepare(this.model,this.source,this.request());
          return this.review(true);
        }
        store.commit(this.plan.next,this.revision);
      }
      const message=this.kind==="reset"?"已清除本机整理记录":store.persistent?"已保存到本机":"已保存在当前会话";
      this.close();this.host.draw();this.host.flash(message,true);
    }catch(e){
      if(e.message==="conflict")this.host.loadPrefs();
      this.q("#editError").textContent=errMsg(e);
    }
  }
}
