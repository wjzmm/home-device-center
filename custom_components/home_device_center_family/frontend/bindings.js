// SPDX-License-Identifier: Apache-2.0
import { autoPlace, applyReference } from "./auto-place.js?rev=061";
import { escapeText as esc } from "./inventory.js?rev=020";
import { containsPoint } from "./geometry.js?rev=030";
import { spatialModel, locateDraft } from "./spatial.js?rev=070";

const normalize = s => s.normalize("NFKC").replace(/[\s_·-]/gu,"").toLowerCase();
const same = (a,b) => a.ref===b.ref && a.entity===b.entity && a.dId===b.dId;
const samePosition = (a,b) => a?.room===b.room && a.x===b.x && a.y===b.y;

// A name is never a binding key. Rebuild this projection at drop time too,
// so a re-paired device cannot inherit a gesture intended for its predecessor.
function candidates(studio) {
  const {session:s,host:h}=studio;
  const states=h._hass?.states;
  if(!s || !h.model?.complete || !states || !h.data?.entities) return [];
  const model=spatialModel(s.scene,h.model,h.data,states,s.positions);
  const devices=new Map(h.model.devices.map(d=>[d.id,d]));
  const refs=new Map(), ids=new Map();
  for(const e of h.data.entities) {
    refs.set(e.id,(refs.get(e.id)||0)+1);
    ids.set(e.entity_id,(ids.get(e.entity_id)||0)+1);
  }
  const rows=[...model.todo,...model.placed].filter(p=>{
    if(!p.movable || !p.active || !p.ref || refs.get(p.ref)!==1 || ids.get(p.entity)!==1 ||
       !Object.hasOwn(states,p.entity) || !states[p.entity] ||
       (Object.hasOwn(s.positions,p.ref) && !p.edited)) return false;
    const d=devices.get(p.dId), e=d?.main.find(e=>e.id===p.entity);
    if(!d?.editable || !e || e.reason) return false;
    // Unmapped floor thermostats can appear as ordinary climate controls.
    return p.type!=="heat" && e.platform!=="uiot_floor" &&
      !/地暖|地热|underfloor|floor[ _-]?heat/i.test([e.name,p.entity,p.name].join(" "));
  });

  // The inventory already knows which switches might operate the same light.
  // Never change the group preference or remove any existing positions here.
  const byId=new Map(applyReference(rows,s.scene,studio.reference).map(p=>[p.entity,p]));
  for(const group of h.model.matches) {
    if(group.ignored) continue;
    const entries=group.items.map(item=>byId.get(item.entityId)).filter(Boolean);
    const keep=entries.find(p=>p.hasOriginal) || entries.find(p=>p.edited) ||
      entries.find(p=>p.entity===group.selected?.entityId) || entries.find(p=>p.fromReference) || entries[0];
    for(const item of entries) if(item!==keep) byId.delete(item.entity);
  }
  return [...byId.values()];
}

function rowHtml(p,i,rooms) {
  const location=p.roomName || (p.hint?"建议 "+rooms[p.hint.index].name:"");
  const detail=[p.source,location].filter(Boolean).join(" · ");
  return '<div class="dsBindRow"><span class="dsBindGrab" data-bind-grab="'+i+'" aria-hidden="true" title="拖到户型图">'+
    '<svg viewBox="0 0 16 22" fill="currentColor">'+
    [5,11].map(x=>[5,11,17].map(y=>'<circle cx="'+x+'" cy="'+y+'" r="1.5"/>').join("")).join("")+
    '</svg></span><button type="button" class="dsBindPick" data-bind-item="'+i+'" title="'+esc(p.label||p.name)+'">'+
    '<span><b>'+esc(p.name)+'</b><small>'+esc(detail)+'</small></span>'+
    '<small class="dsBindState">'+esc(p.status)+'</small></button></div>';
}

export class BindingTray {
  constructor(studio) {
    this.studio=studio;
    this.reset();
  }
  get active() { return !!this.selected; }
  get planning() { return !!this.batch; }
  get previewData() {
    const b=this.batch, s=this.studio.session;
    if(!b || b.data!==s?.data) return null;
    const positions={...s.positions};
    for(const p of b.suggestions) if(b.checked.has(p.ref)) positions[p.ref]={...p.position};
    return {...s.data,positions};
  }

  reset() {
    this.endDrag();
    this.listeners?.abort();
    this.listeners=null;
    this.batch=null;
    this.selected=null;
    this.list=null;
    this.search="";
    this.rows=[];
    this.visible=[];
    this.scroll=0;
    this.root=null;
  }

  ready() {
    const v=this.studio;
    return v.tab==="devices" && v.mode==="pick" && v.session?.scene.rooms.length &&
      !v.busy && !v.guard && !v.drag;
  }

  render() {
    const v=this.studio, s=v.session, root=v.q(".dsProps");
    if(!s || !root || v.tab!=="devices") return;
    this.endDrag();
    if(root!==this.root) {
      this.listeners?.abort();
      this.root=root;
      this.listeners=new AbortController();
      const {signal}=this.listeners;
      root.addEventListener("pointerdown",e=>this.down(e),{signal});
      root.addEventListener("click",e=>this.click(e),{signal});
      root.addEventListener("input",e=>{
        if(e.target.matches(".dsBindSearch")) {
          this.search=e.target.value;
          this.results();
        }
      },{signal});
      root.addEventListener("change",e=>{
        if(this.batch && e.target.matches("[data-bind-choice]") && this.ready()) {
          const item=this.batch.suggestions[Number(e.target.dataset.bindChoice)];
          if(!item) return;
          if(e.target.checked) this.batch.checked.add(item.ref);
          else this.batch.checked.delete(item.ref);
          this.updateCount();
          v.paint?.();
        }
        if(this.selected && e.target.matches(".dsBindRoom")) this.selected.room=Number(e.target.value);
      },{signal});
      v.el.addEventListener("keydown",e=>{
        if(e.key!=="Escape" || (!this.active&&!this.drag&&!this.planning) || v.guard || v.busy) return;
        e.preventDefault();
        e.stopPropagation();
        this.cancel();
      },{capture:true,signal});
    }
    if(!s.scene.rooms.length || v.mode!=="pick" || !v.host.model?.complete) {
      this.selected=null;
      this.batch=null;
      this.rows=this.visible=[];
      root.innerHTML='<small>'+(!s.scene.rooms.length?"请先添加房间。":v.mode!=="pick"?
        "点「选择」继续放置设备。":"等待设备清单同步。")+'</small>';
      return;
    }
    this.rows=candidates(v);
    if(this.batch && this.batch.data!==s.data) this.batch=null;
    if(this.batch) { this.showPlan();return; }
    if(this.selected && (this.selected.data!==s.data || !this.rows.some(p=>same(p,this.selected.item))))
      this.selected=null;
    if(this.selected) {
      const current=this.rows.find(p=>same(p,this.selected.item));
      const options=s.scene.rooms.map((room,i)=>'<option value="'+i+'"'+
        (i===this.selected.room?" selected":"")+'>'+esc(room.name)+'</option>').join("");
      root.innerHTML='<div class="dsBindTarget"><div><b>'+esc(current.name)+
        '</b><button type="button" class="dsLink" data-bind-cancel>取消</button></div>'+
        '<small>点选图中位置，或选择房间居中放置。</small>'+
        '<div><select aria-label="放置房间" class="dsBindRoom">'+options+'</select>'+
        '<button type="button" class="dsAdd" data-bind-center>居中放置</button></div>'+
        (current.edited?'<button type="button" class="dsLink" data-bind-reset>'+
          (current.hasOriginal?"恢复原点位":"解除绑定")+'</button>':"")+'</div>';
      root.scrollTop=0;
      return;
    }
    this.list??=this.rows.some(p=>p.room<0)?"todo":"placed";
    root.innerHTML='<div class="dsBind"><input class="dsBindSearch" type="search" maxlength="80" autocomplete="off" '+
      'aria-label="搜索设备、房间或来源" placeholder="搜索设备、房间或来源"><div class="dsBindResults"></div></div>';
    root.querySelector(".dsBindSearch").value=this.search;
    this.results();
    root.scrollTop=this.scroll;
  }

  results() {
    const rooms=this.studio.session.scene.rooms;
    const terms=this.search.trim().split(/\s+/u).map(normalize);
    const found=this.rows.filter(p=>terms.every(t=>p.search.includes(t)));
    const groups={todo:found.filter(p=>p.room<0),placed:found.filter(p=>p.room>=0)};
    const filter=(k,title)=>'<button type="button" data-bind-list="'+k+'" aria-pressed="'+(k===this.list)+'">'+
      title+' '+groups[k].length+'</button>';
    this.visible=groups[this.list];
    const target=this.root.querySelector(".dsBindResults");
    target.innerHTML='<div class="dsBindFilter">'+filter("todo","未放置")+filter("placed","已放置")+'</div>'+
      (this.list==="todo"&&this.visible.length?'<button type="button" data-bind-auto class="dsAdd">自动布置</button>':"")+
      (this.visible.map((p,i)=>rowHtml(p,i,rooms)).join("") || '<small class="dsBindEmpty">'+
        (this.search?"此列表没有匹配设备。":this.list==="todo"?"没有待放置的设备。":"暂时没有可调整的点位。")+'</small>');
  }

  propose(rows,added=null) {
    const v=this.studio,s=v.session;
    const terms=this.search.trim().split(/\s+/u).map(normalize);
    const scope=rows.filter(p=>p.room>=0 || ((!added||added.has(p.dId))&&terms.every(t=>p.search.includes(t))));
    return autoPlace(s.scene,scope,s.positions,v.host.model||{});
  }

  startPlan(added=null) {
    if(!this.ready() || this.batch || this.active || !this.studio.host.model?.complete) return;
    const v=this.studio;
    const scope=added instanceof Set?new Set(added):null;
    const plan=this.propose(candidates(v),scope);
    this.batch={...plan,scope,data:v.session.data,checked:new Set(plan.suggestions.filter(p=>p.checked).map(p=>p.ref))};
    this.scroll=this.root.scrollTop;
    v.render();
    this.root.scrollTop=0;
    this.root.querySelector("[data-bind-back]")?.focus({preventScroll:true});
  }

  showPlan() {
    const {suggestions,pending,checked}=this.batch;
    const rooms=this.studio.session.scene.rooms;
    let last=-1;
    const rows=suggestions.map((p,i)=>{
      const heading=last===p.room?"":'<h3>'+esc(rooms[p.room].name)+'</h3>';
      last=p.room;
      return heading+'<label><input type="checkbox" data-bind-choice="'+i+'"'+(checked.has(p.ref)?" checked":"")+'>'+
        '<span><b>'+esc(p.name)+'</b><small>'+esc(p.reason)+'</small></span></label>';
    }).join("");
    this.root.innerHTML='<div class="dsBindPlan"><div class="dsBindActions">'+
      '<button type="button" class="dsLink" data-bind-back>'+(suggestions.length?"取消":"手动放置")+'</button>'+
      '<button type="button" class="dsMain" data-bind-apply'+(suggestions.length?'':' hidden')+'></button></div>'+
      '<small>'+(this.batch.scope?"仅核对本次新增设备。":"")+(suggestions.length?"建议 "+suggestions.length+" 个点位，按房间核对。":"暂无可靠建议，可手动选择房间。")+'</small>'+rows+
      (pending.length?'<details'+(rows?"":" open")+'><summary>暂不放置 · '+pending.length+'</summary>'+
        pending.map(p=>'<small>'+esc(p.name)+' · '+esc(p.reason)+'</small>').join("")+'</details>':"")+'</div>';
    this.updateCount();
  }

  updateCount() {
    const button=this.root.querySelector("[data-bind-apply]");
    button.disabled=!this.batch.checked.size;
    button.textContent="应用 "+this.batch.checked.size+" 项";
  }

  applyPlan() {
    const b=this.batch,v=this.studio,s=v.session;
    if(!b?.checked.size || !this.ready()) return;
    // Rebuild against the current registry. A selection must never silently
    // move to another room or another device between preview and confirmation.
    const now=this.propose(candidates(v),b.scope);
    const fresh=new Map(now.suggestions.map(p=>[p.ref,p]));
    const selected=b.suggestions.filter(p=>b.checked.has(p.ref));
    if(b.data!==s.data || selected.some(p=>{
      const q=fresh.get(p.ref);
      return !q || !same(q,p) || q.reason!==p.reason || q.name!==p.name ||
        q.room!==p.room || !samePosition(q.position,p.position);
    })) {
      this.batch=null;
      v.render();
      v.note("清单或户型已变化，请重新预览。",true);
      return;
    }
    s.commit({...this.previewData,selection:{room:selected[0].room}});
    this.batch=null;
    this.list="placed";
    this.search="";
    this.scroll=0;
    v.render();
    v.note("已在草稿中添加 "+selected.length+" 个点位，可一次撤销。");
  }

  // HA state updates should not interrupt typing, focus or a pointer capture.
  refresh() {
    const v=this.studio;
    if(!this.root || !this.ready() || this.drag) return;
    if(this.batch) {
      if(!v.host.model?.complete || this.batch.data!==v.session.data) {
        this.batch=null;
        v.render();
      }
      return;
    }
    if(!this.active && !this.root.querySelector(".dsBindResults")) {
      if(v.host.model?.complete) this.render();
      return;
    }
    const latest=candidates(v);
    if(!v.host.model?.complete || latest.length!==this.rows.length || latest.some((p,i)=>{
      const old=this.rows[i];
      return !same(p,old) || old.search!==p.search || p.room!==old.room || old.edited!==p.edited;
    })) {
      if(!this.selected && this.root.querySelector(".dsBindResults") && v.host.model?.complete) {
        this.rows=latest;
        this.results();
      } else this.render();
      return;
    }
    if(this.active) return;
    const states=new Map(latest.map(p=>[p.ref,p.status]));
    this.rows.forEach(p=>p.status=states.get(p.ref));
    this.root.querySelectorAll(".dsBindState").forEach((label,i)=>{
      if(label.textContent!==this.visible[i].status) label.textContent=this.visible[i].status;
    });
  }

  click(e) {
    const b=e.target.closest("button");
    if(!this.ready() || this.drag || !b || b.disabled) return;
    const k=b.dataset;
    if(this.planning) {
      if(k.bindApply!=null) this.applyPlan();
      else if(k.bindBack!=null) this.cancel();
      return;
    }
    if(k.bindAuto!=null) this.startPlan();
    else if(k.bindList==="todo" || k.bindList==="placed") {
      this.list=k.bindList;
      this.scroll=0;
      this.results();
      this.root.querySelector('[data-bind-list="'+this.list+'"]').focus({preventScroll:true});
    } else if(k.bindItem!=null) this.pick(this.visible[Number(k.bindItem)]);
    else if(k.bindCancel!=null) this.cancel();
    else if(k.bindCenter!=null) this.place(this.selected,{room:Number(this.root.querySelector(".dsBindRoom").value)});
    else if(k.bindReset!=null) this.place(this.selected,null);
  }

  pick(item) {
    if(!item || !this.ready()) return;
    const v=this.studio,s=v.session;
    this.scroll=this.root.scrollTop;
    this.selected={item,data:s.data,room:item.room>=0?item.room:item.hint?.index??s.selection?.room??0};
    v.render();
    if(this.active) this.root.querySelector(".dsBindRoom").focus({preventScroll:true});
    else v.note("清单已更新，请重新选择设备。",true);
  }

  cancel() {
    const item=this.selected?.item || this.drag?.item;
    this.endDrag();
    const planning=this.planning;
    this.batch=null;
    this.selected=null;
    this.studio.render();
    if(planning) this.root.querySelector("[data-bind-auto]")?.focus({preventScroll:true});
    const i=this.visible.findIndex(p=>item&&same(p,item));
    if(i>=0) this.root.querySelector('[data-bind-item="'+i+'"]')?.focus({preventScroll:true});
  }

  hit(xy) {
    const v=this.studio,c=v.camera;
    if(!c || !Array.isArray(xy) || xy.length!==2 || !xy.every(Number.isFinite)) return null;
    const {width,height}=c.width&&c.height?c:v.canvas.getBoundingClientRect();
    if(xy[0]<0 || xy[1]<0 || xy[0]>width || xy[1]>height) return null;
    const [x,y]=c.unproject(xy);
    for(const [room,r] of v.session.scene.rooms.entries()) {
      const at=[x-r.origin[0],y-r.origin[1]];
      if(containsPoint(r,at)) return {room,at};
    }
    return null;
  }

  tap(xy) {
    if(this.planning) return true;
    if(!this.active) return false;
    if(this.ready()) this.drop(this.selected,xy);
    return true;
  }

  drop(source,xy) {
    const hit=this.hit(xy);
    if(hit) this.place(source,hit);
    else this.studio.note("请放在房间轮廓内。",true);
  }

  place(source,target) {
    const v=this.studio,s=v.session;
    if(!source || !this.ready()) return;
    const p=source.data===s.data && candidates(v).find(item=>same(item,source.item));
    if(!p || (!target&&!p.edited)) {
      this.selected=null;
      v.render();
      v.note("清单或户型已变化，请重新选择设备。",true);
      return;
    }
    const positions={...s.positions};
    let room;
    if(target) {
      let pos;
      try { pos=locateDraft(s.scene,p,target.room,target.at); }
      catch { v.note("请在房间轮廓内重新选择位置。",true);return; }
      if(samePosition(positions[p.ref],pos)) { this.cancel(); return; }
      if(!p.edited && Object.keys(positions).length>=2000) { v.note("本方案已达到 2000 个点位上限。",true);return; }
      positions[p.ref]=pos;
      room=target.room;
    } else {
      delete positions[p.ref];
      room=p.hasOriginal?p.originalRoom:p.room;
    }
    s.commit({...s.data,positions,selection:{room}});
    this.selected=null;
    this.list=target||p.hasOriginal?"placed":"todo";
    this.scroll=0;
    v.render();
    v.note(target?p.name+" · 已放到"+s.scene.rooms[room].name:
      p.hasOriginal?"已恢复原点位。":"已从草稿移除点位，设备保留。");
  }

  down(e) {
    const grip=e.target.closest(".dsBindGrab");
    if(!grip || !this.ready() || this.drag || this.active || this.planning || e.button!==0 || e.isPrimary===false) return;
    const item=this.visible[Number(grip.dataset.bindGrab)];
    if(!item) return;
    e.preventDefault();
    const v=this.studio;
    const controller=new AbortController();
    const opts={capture:true,signal:controller.signal};
    this.drag={item,grip,controller,data:v.session.data,id:e.pointerId,x:e.clientX,y:e.clientY};
    const end=()=>this.endDrag();
    const listen=(type,fn)=>window.addEventListener(type,ev=>{
      if(this.drag && ev.pointerId===this.drag.id) fn(ev);
    },opts);
    listen("pointermove",ev=>this.track(ev,false));
    listen("pointerup",ev=>this.track(ev,true));
    listen("pointercancel",end);
    window.addEventListener("blur",end,opts);
    grip.addEventListener("lostpointercapture",end,opts);
    if(e.isTrusted) grip.setPointerCapture?.(e.pointerId);
  }

  track(e,finish) {
    const d=this.drag,v=this.studio;
    if(!this.ready() || d.data!==v.session.data) { this.endDrag();return; }
    const {clientX:x,clientY:y}=e;
    const b=v.canvas.getBoundingClientRect();
    const xy=[x-b.left,y-b.top];
    if(!d.ghost && Math.hypot(x-d.x,y-d.y)<5) {
      if(finish) { this.endDrag(); this.pick(d.item); }
      return;
    }
    if(finish) {
      this.endDrag();
      this.drop(d,xy);
      return;
    }
    if(!d.ghost) {
      d.ghost=document.createElement("div");
      d.ghost.className="dsBindGhost";
      d.ghost.setAttribute("aria-hidden","true");
      d.label=document.createElement("span");
      d.ghost.append(d.label);
      v.el.append(d.ghost);
    }
    const hit=this.hit(xy);
    d.ghost.style.transform="translate("+x+"px,"+y+"px)";
    d.ghost.classList.toggle("dsBindOver",!!hit);
    d.label.textContent=hit?v.session.scene.rooms[hit.room].name:d.item.name;
  }

  endDrag() {
    const d=this.drag;
    if(!d) return;
    this.drag=null;
    d.controller.abort();
    d.ghost?.remove();
    if(d.grip.hasPointerCapture?.(d.id)) d.grip.releasePointerCapture(d.id);
  }
}

export const bindingStyle=`
.hdStudio .dsBind,.hdStudio .dsBindTarget{min-width:0;display:grid;gap:10px;grid-template-columns:minmax(0,1fr)}
.hdStudio .dsBindFilter,.hdStudio .dsBindTarget>div{display:flex;align-items:center;gap:7px}
.hdStudio .dsBindFilter{background:var(--hs);padding:3px;gap:3px;border-radius:10px;margin-bottom:6px}
.hdStudio .dsBindFilter button{flex:1;min-height:32px;font-size:13px;color:var(--muted)}
.hdStudio .dsBindFilter button[aria-pressed=true]{background:var(--paper);color:var(--ink);box-shadow:0 1px 3px #10233f18}
.hdStudio .dsBindRow{display:flex;align-items:stretch;min-width:0;gap:1px}
.hdStudio .dsBindRow+.dsBindRow{border-top:var(--border)}
.hdStudio .dsBindGrab{flex:none;display:grid;place-items:center;width:36px;color:var(--muted);touch-action:none;user-select:none;cursor:grab;-webkit-touch-callout:none}
.hdStudio .dsBindGrab:hover{color:var(--blue)}
.hdStudio .dsBindGrab svg{height:22px;width:16px;pointer-events:none}
.hdStudio button.dsBindPick{flex:1;min-width:0;padding:8px 4px;gap:6px;text-align:left;justify-content:space-between;min-height:56px;touch-action:pan-y pinch-zoom}
.hdStudio .dsBindPick>span{min-width:0;display:grid;gap:2px}
.hdStudio .dsBindPick b,.hdStudio .dsBindPick small,.hdStudio .dsBindTarget b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hdStudio .dsBindPick b,.hdStudio .dsBindTarget b{font-weight:560}
.hdStudio .dsBindPick small{font-size:12px}
.hdStudio .dsBindState{max-width:42%;flex:none;font-variant-numeric:tabular-nums}
.hdStudio .dsBindEmpty{display:block;padding:16px 4px;text-align:center}
.hdStudio .dsBindTarget b{flex:1}
.hdStudio .dsBindTarget .dsLink{flex:none}
.hdStudio .dsBindGhost{position:fixed;left:-7px;top:-7px;z-index:4;pointer-events:none;width:14px;height:14px;border-radius:50%;border:2px solid var(--paper);background:var(--ink);color:var(--paper);box-shadow:0 1px 4px #13233438}
.hdStudio .dsBindGhost span{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);background:inherit;color:inherit;font-size:13px;max-width:150px;padding:6px 9px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-radius:8px}
.hdStudio .dsBindOver{background:#135fd0;color:white}
.hdStudio [data-bind-auto]{width:100%;margin:2px 0 5px;min-height:38px}
.hdStudio .dsBindPlan{min-width:0;overflow-wrap:anywhere}
.hdStudio .dsBindActions{display:flex;align-items:center;justify-content:space-between;gap:6px;background:var(--paper);position:sticky;z-index:1;top:-16px;padding:8px 0 6px;margin-top:-8px}
.hdStudio .dsBindPlan h3{font-size:14px;padding:11px 0 5px;border-bottom:var(--border)}
.hdStudio .dsProps .dsBindPlan label{display:flex;flex-direction:row;align-items:center;gap:10px;padding:7px 0;cursor:pointer;min-height:48px}
.hdStudio .dsBindPlan input[type=checkbox]{width:18px;height:18px;min-height:0;flex:none;accent-color:var(--blue);margin:0;padding:0}
.hdStudio .dsBindPlan b{color:var(--ink);font-weight:560;font-size:14px}
.hdStudio .dsBindPlan small{display:block;font-size:12px}
.hdStudio .dsBindPlan summary{cursor:pointer;color:var(--muted);padding:12px 0;font-weight:550}
.hdStudio .dsBindPlan details small{margin-bottom:8px}
@media(max-width:800px){.hdStudio .dsBindActions{top:-12px}}
@media(pointer:coarse){.hdStudio .dsBindGrab{width:44px}.hdStudio .dsBindFilter button{min-height:38px}}
`;
