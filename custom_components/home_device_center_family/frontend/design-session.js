// SPDX-License-Identifier: Apache-2.0
import { copyBlueprint, applyBlueprint } from "./blueprint.js?rev=040";
import { containsPoint } from "./geometry.js?rev=030";

export function newId(prefix="p"){
  const bytes=crypto.getRandomValues(new Uint8Array(12));
  return prefix+"_"+Array.from(bytes,n=>n.toString(16).padStart(2,"0")).join("");
}

const dimension=(room,k)=>room.extent[k]-room.origin[k];
const round=n=>Math.round(n*10000)/10000;
function remap(before,after,positions){
  const map=new Map(after.rooms.map(r=>[r.id,r]));
  const initial=new Map(before.rooms.map(r=>[r.id,r]));
  const result=Object.create(null);
  for(const [ref,p] of Object.entries(positions)){
    const a=initial.get(p.room),b=map.get(p.room);
    if(!a||!b||!containsPoint(a,[p.x,p.y]))continue;
    const [x,y]=[p.x,p.y].map((n,i)=>round(n*dimension(b,i)/dimension(a,i)));
    if(!containsPoint(b,[x,y]))throw new Error("调整后有点位超出房间边界，请换一个尺寸。");
    result[ref]={room:p.room,x,y};
  }
  return result;
}

export class DesignSession {
  constructor(source,positions={},rev=null){
    const id=rev?source.id:newId();
    const name=!source?"新户型":rev?source.name:source.name.slice(0,42)+" · 副本";
    const scene=source?copyBlueprint(source,id,name):{id,name,rooms:[],openings:[],joins:[]};
    this.data={scene,positions:remap(scene,scene,positions),selection:scene.rooms.length?{room:0}:null};
    this.rev=rev;
    this.original=this.data;
    this.undoStack=[];this.redoStack=[];
  }
  get scene(){return this.data.scene}
  get positions(){return this.data.positions}
  get selection(){return this.data.selection}
  set selection(selection){this.data={...this.data,selection}}
  get dirty(){return this.original.scene!==this.scene||this.original.positions!==this.positions}
  preview(action,selection=this.selection){
    const scene=applyBlueprint(this.scene,action);
    const positions=action.type.startsWith("room.")?remap(this.scene,scene,this.positions):this.positions;
    return {scene,positions,selection};
  }
  commit(next){
    this.undoStack.push(this.data);
    if(this.undoStack.length>40)this.undoStack.shift();
    this.data=next;this.redoStack=[];
  }
  undo(){if(this.undoStack.length){this.redoStack.push(this.data);this.data=this.undoStack.pop()}}
  redo(){if(this.redoStack.length){this.undoStack.push(this.data);this.data=this.redoStack.pop()}}
  payload(name,duplicate=false){
    name=name.trim();
    if(!name||name.length>48)throw new Error("请输入 1 至 48 字的户型名称。");
    if(!this.scene.rooms.length)throw new Error("请先在画布上添加一个房间。");
    const id=duplicate?newId():this.scene.id;
    return {id,name,scene:copyBlueprint(this.scene,id,name),positions:structuredClone(this.positions)};
  }
}
