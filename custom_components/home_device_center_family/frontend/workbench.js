// SPDX-License-Identifier: Apache-2.0
import {escapeText as esc} from "./inventory.js?rev=020";

const row=(name,extra,value,attribute="")=>{
  const tag=attribute?"button":"div";
  return "<"+tag+' class="line wide" '+attribute+'><span>'+esc(name)+(extra?'<small>'+esc(extra)+'</small>':"")+
    '</span><span class="flag">'+esc(value)+'</span></'+tag+'>';
};
const list=content=>'<div class="sheet">'+content+'</div>';
const note=message=>'<p class="note">'+esc(message)+'</p>';
const action=(label,op,enabled=true)=>'<button class="subAction" data-edit="'+op+'"'+(enabled?"":" disabled")+'>'+esc(label)+'</button>';
export function tidyRows(m,store){
  const n=m.matches.filter(g=>!g.ignored&&!g.selected).length;
  const count=(n,unit)=>m.complete?(n?n+unit:""):"待同步";
  return [
    {id:"lights",name:"双控与重复入口",subtitle:"查看疑似双控的灯",icon:"light",hint:count(n," 组待核对")},
    {id:"placement",name:"分配房间",subtitle:"批量分配未归类的设备",icon:"room",hint:count(m.loose.length," 台")},
    {id:"aliases",name:"房间别名",subtitle:"仅本机可见",icon:"label",hint:count(m.areas.length," 个房间")},
    {id:"problems",name:"设备问题",subtitle:"不可用和已标记的设备",icon:"info",hint:count(m.problems.length," 台")},
    {id:"local",name:"本机设置",subtitle:store.persistent?"当前浏览器":"临时会话",icon:"local",hint:m.notes+" 条记录"},
  ];
}
export function tidyDetail(item,m,store){
  const jump=(d,label)=>row(d.name,[d.area==="未分配"?"":d.area,d.source].filter(Boolean).join(" · "),label,'data-jump="'+m.devices.indexOf(d)+'"');
  const ready=m.complete&&store.problem!=="invalid";
  const undo=store.canUndo?action("撤销上次修改","undo"):"";
  if(item.id==="local"){
    const value=store.value;
    const issue=store.problem==="invalid"?"读不到本机记录，暂时无法保存。清除前请确认不再需要这些记录。":
      store.persistent?"整理结果只保存在当前浏览器。清除网站数据后会丢失。":
      "关闭面板后，本次整理会丢失。";
    return list(row("设备","别名、房间和问题标记",Object.keys(value.devices).length+" 台")+
      row("房间别名","",Object.keys(value.areas).length+" 个")+
      row("灯光入口","包括已设为独立的灯",Object.keys(value.picks).length+" 组"))+
      note(issue)+(m.stale?note("部分设备暂时找不到，设置已保留。"):"")+
      (m.changed.length?list(m.changed.map(d=>jump(d,"查看")).join("")):"")+
      '<div class="buttonRow">'+undo+action("清除本机记录","reset",!!m.notes||store.problem==="invalid")+'</div>';
  }
  if(!m.complete)return note("设备或房间列表不完整，请刷新。");
  if(item.id==="lights"){
    const lines=m.matches.map((g,i)=>{
      const state=g.selected?"":g.ignored?"保持独立":"待核对";
      return '<div class="match">'+list('<div class="line"><strong>'+esc(g.name.startsWith(g.room)?g.name:g.room+" · "+g.name)+'</strong><small>'+esc(state)+'</small></div>'+
        g.items.map(it=>row(it.name,it.source+(it.ref&&it.ref===g.selected?.ref?" · 常用入口":""),it.state,
          'data-jump="'+m.devices.findIndex(d=>d.id===it.deviceId)+'"')).join("")+
        '<div class="matchFoot"><small>'+esc(g.reason)+'</small>'+action(g.selected||g.ignored?"重新选择":"核对入口","match:"+i,ready&&g.editable)+'</div>')+'</div>';
    });
    return (lines.join("")||list(row("暂未发现重复入口","","")))+
      note("仅按 HA 房间和灯名匹配，不会移除其他开关。")+undo;
  }
  if(item.id==="placement")return (m.loose.length?
    '<div class="buttonRow">'+action("批量分配","batch",ready)+undo+'</div>'+
    list(m.loose.map(d=>jump(d,d.suggestion?"建议归入"+d.suggestion:"未分配")).join("")):
    list(row("暂无待分配的设备","",""))+undo)+note("已分配的设备可在设备详情中换房间。");
  if(item.id==="aliases")return '<div class="buttonRow">'+action("编辑别名","aliases",ready&&!!m.areas.length)+undo+'</div>'+
    list(m.areas.map(a=>row(a.original,"",a.original===a.name?"跟随 HA":a.name)).join(""))+
    note("HA 中的房间名称保持不变。");
  const full=m.problems.filter(d=>d.type==="offline").length, partial=m.problems.filter(d=>d.type==="partial").length;
  const summary=[full&&full+" 台无法读取主要状态",partial&&partial+" 台部分状态不可用"].filter(Boolean);
  return (summary.length?note(summary.join("，")):"")+
    list(m.problems.map(d=>jump(d,(d.known?"已知 · ":"")+(d.type==="ready"?"有读数":d.label))).join("")||row("暂无设备问题","",""))+undo;
}

export function guideDetail(g,link,devices){
  const n=devices.filter(d=>d.domains.includes(g.id)).length;
  return list(row("集成状态","",g.status)+(n?row("已有记录","",n+" 台"):""))+
    '<h3 class="guideTitle">接入步骤</h3>'+list('<ol class="steps">'+g.steps.map(step=>'<li>'+esc(step)+'</li>').join("")+'</ol>')+
    note("插件是否安装需在 HA 中确认。登录或配对也在 HA 完成。")+link;
}
