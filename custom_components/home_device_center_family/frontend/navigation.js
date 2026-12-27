// SPDX-License-Identifier: Apache-2.0
// Local camera only. The editor has its own coordinates and owns all gestures
// while a point is being moved. No persistence, model mutations or HA calls.
const bound=(n,a,b)=>Math.max(a,Math.min(b,n));
const defaults=()=>({turn:0,pitch:47,zoom:1,x:0,y:0,focus:-1});
const distance=(a,b)=>Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
export class Navigation{
  constructor(view){
    this.view=view;
    this.pose=defaults();
    this.touches=new Map();
    const el=view.canvas;
    el.addEventListener("pointerdown",e=>this.start(e));
    el.addEventListener("pointermove",e=>this.move(e));
    for(const t of ["pointerup","pointercancel","lostpointercapture"])
      el.addEventListener(t,e=>this.finish(e));
    el.addEventListener("wheel",e=>{
      if(!this.enabled||e.ctrlKey||e.metaKey||!e.deltaY||view.host.compact)return;
      e.preventDefault();
      this.zoom(e.deltaY>0?1/1.16:1.16,e);
    },{passive:false});
    el.addEventListener("keydown",e=>{
      if(!this.enabled||e.altKey||e.ctrlKey||e.metaKey)return;
      const key=e.key;
      if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","=","+","-","0","Home"].includes(key))return;
      e.preventDefault();
      if(key==="Home"||key==="0")view.click(view.q('[data-act="allRooms"]'));
      else if(key==="="||key==="+"||key==="-")this.zoom(key==="-"?.8:1.25);
      else{
        const x=key==="ArrowLeft"?-1:key==="ArrowRight"?1:0;
        const y=key==="ArrowUp"?1:key==="ArrowDown"?-1:0;
        if(e.shiftKey||view.mode==="plan")this.pan(this.pose.x+x*30,this.pose.y-y*30);
        else this.turn(x*15,y*7);
      }
    });
  }
  get enabled(){const v=this.view;return v.visible&&v.camera&&!v.draft&&!v.writing&&!v.studio.open}
  reset(focus=-1,keepAngle=false){
    this.stop();
    const {turn,pitch}=this.pose;
    this.pose={...defaults(),focus};
    if(keepAngle)Object.assign(this.pose,{turn,pitch});
  }
  stop(){
    if(this.frame)cancelAnimationFrame(this.frame);
    this.frame=null;
    this.touches.clear();
    this.view.canvas.classList.remove("orbiting");
  }
  schedule(){
    if(this.frame)return;
    this.frame=requestAnimationFrame(()=>{
      this.frame=null;
      if(this.enabled)this.view.paint();
    });
  }
  turn(dx,dy=0){
    this.pose.turn=(this.pose.turn+dx)%360;
    this.pose.pitch=bound(this.pose.pitch+dy,29,76);
    this.schedule();
  }
  pan(x,y){
    const c=this.view.canvas,s=Math.max(1,this.pose.zoom);
    this.pose.x=bound(x,-c.clientWidth*s,c.clientWidth*s);
    this.pose.y=bound(y,-c.clientHeight*s,c.clientHeight*s);
    this.schedule();
  }
  zoom(factor,e=null){
    const before=this.pose.zoom,box=this.view.canvas.getBoundingClientRect();
    const z=this.pose.zoom=bound(before*factor,.75,this.pose.focus<0?3.8:1.5);
    const u=e?e.clientX-box.left-box.width/2:0,v=e?e.clientY-box.top-box.height/2:0;
    this.pan(u+(this.pose.x-u)*z/before,v+(this.pose.y-v)*z/before);
  }
  start(e){
    if(!this.enabled||e.button!==0||this.touches.size>=2)return;
    const {canvas}=this.view;
    canvas.setPointerCapture?.(e.pointerId);
    this.touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
    this.travel=this.touches.size>1;
    this.base={...this.pose};
    this.origin=[...this.touches.values()];
    this.panning=this.view.mode==="plan"||e.shiftKey||this.pose.zoom>1.04;
  }
  move(e){
    if(!this.enabled||!this.touches.has(e.pointerId))return;
    this.touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
    const [a,b]=this.touches.values(),[c,d]=this.origin,base=this.base;
    const dx=a.x-c.x,dy=a.y-c.y;
    if(!this.travel&&Math.hypot(dx,dy)<5)return;
    this.travel=true;
    this.view.canvas.classList.add("orbiting");
    if(b&&d){
      const z=this.pose.zoom=bound(base.zoom*distance(a,b)/distance(c,d),.75,base.focus<0?3.8:1.5);
      const box=this.view.canvas.getBoundingClientRect();
      const u=(c.x+d.x-box.width)/2-box.left,v=(c.y+d.y-box.height)/2-box.top;
      this.pan(u+(base.x-u)*z/base.zoom+(dx+b.x-d.x)/2,v+(base.y-v)*z/base.zoom+(dy+b.y-d.y)/2);
    }else if(this.panning)this.pan(base.x+dx,base.y+dy);
    else{
      this.pose.turn=(base.turn+dx*.42)%360;
      this.pose.pitch=bound(base.pitch+dy*.24,29,76);
      this.schedule();
    }
  }
  finish(e){
    if(!this.touches.delete(e.pointerId))return;
    if(this.touches.size){
      this.travel=true;
      this.origin=[...this.touches.values()];this.base={...this.pose};
      return;
    }
    this.view.canvas.classList.remove("orbiting");
    if(!this.travel&&this.enabled&&e.type==="pointerup"&&
        Math.hypot(e.clientX-this.origin[0].x,e.clientY-this.origin[0].y)<6)this.view.pointAt(e);
  }
}

