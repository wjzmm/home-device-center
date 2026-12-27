// SPDX-License-Identifier: Apache-2.0
// Canvas plan symbols in metres. The caller supplies centre, rotation and scale.
// The head of a bed, the back of a seat and the wall side of cabinetry are at -Y.
export function drawFurnishing(ctx, item) {
  "use strict";
  const W = item?.w, H = item?.h;
  if (!Number.isFinite(W) || !Number.isFinite(H) || W <= 0 || H <= 0) return;
  const unit = Math.max(.28, Math.min(W, H, 1.1));
  const hair = .011 + .004 * unit, tau = Math.PI * 2;
  const seam = "#76604a68", fine = "#66563d42", ivory = "#fffef6d9";
  const pale = ["#fffdf5", "#f7f2e7", "#e4dacb"];
  const linen = ["#ede6d9", "#faf6eb", "#f5efe4", "#d8cdbd"];
  const oak = ["#e8d7bb", "#d9c2a1", "#ddc9ab", "#c9b08e"];
  const olive = ["#b4bb9d", "#9ca687", "#818f6d"];
  const porcelain = ["#fffefa", "#f0f0e9", "#d9ddd8"];
  const cool = ["#d2d8d5", "#f2f4ec", "#c3c9c6"];

  // Construct independent paths so that even the caller's in-progress path survives.
  function box(x, y, w, h, radius = .04) {
    const p = new Path2D();
    p.roundRect(W*x, H*y, W*w, H*h, Math.min(unit*radius, w*W/2, h*H/2));
    return p;
  }
  function oval(x, y, a, b) {
    const p = new Path2D();
    p.ellipse(x*W, y*H, a*W, b*H, 0, 0, tau);
    return p;
  }
  function disc(x, y, r) {
    return oval(x, y, r*unit/W, r*unit/H);
  }
  function curve(...parts) {
    const p = new Path2D();
    p.moveTo(parts[0][0]*W, parts[0][1]*H);
    for (const a of parts.slice(1)) {
      const v = a.map((n, i) => n*(i%2 ? H : W));
      if (a.length === 2) p.lineTo(...v);
      else if (a.length === 4) p.quadraticCurveTo(...v);
      else p.bezierCurveTo(...v);
    }
    return p;
  }
  function gradient(stops, x=0, y=0, endX=.35, endY=1) {
    if (!Array.isArray(stops)) return stops;
    const g = ctx.createLinearGradient(x*W, y*H, endX*W, endY*H);
    stops.forEach((stop, i) => g.addColorStop(i/(stops.length-1), stop));
    return g;
  }
  function paint(p, fill, edge, width=hair) {
    if (fill) { ctx.fillStyle = gradient(fill); ctx.fill(p); }
    if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = width; ctx.stroke(p); }
  }
  function line(path, edge=fine, width=hair) { paint(path, null, edge, width); }
  function shadow(path, height=1) {
    // Offset in scene units, so that shadows scale with both zoom and Retina density.
    for (const [distance, tone] of [[.076,"#453b2910"], [.047,"#46382116"], [.021,"#44352320"]]) {
      ctx.save();
      ctx.translate(distance*height*.68, distance*height);
      paint(path, tone);
      ctx.restore();
    }
  }
  function cushion(x, y, w, h, fill=linen, radius=.08) {
    const path = box(x, y, w, h, radius);
    shadow(path, .42);
    paint(path, gradient(fill, x,y, x+.17*w,y+h), seam);
    line(curve([x+w*.1,y+h*.11], [x+w*.45,y+h*.05,x+w*.9,y+h*.11]), ivory);
    return path;
  }
  function wood(top, height=1) {
    shadow(top, height);
    paint(top, oak, seam);
    ctx.save();
    ctx.clip(top);
    for (let i=0; i<12; i++) {
      const y = .04 + i*.08;
      const bend = Math.sin(i*4)*.05;
      line(curve([0,y],[.34,y+bend,.58,y-bend,1,y]), i%3 ? "#926a3919" : "#fff6df55", hair*.75);
    }
    ctx.restore();
  }
  function pillow(x, y, w, h, angle, fill) {
    ctx.save();
    ctx.translate((x+w/2)*W, (y+h/2)*H);
    ctx.rotate(angle);
    ctx.translate(-(x+w/2)*W, -(y+h/2)*H);
    cushion(x,y,w,h,fill,.095);
    for (const [u,v] of [[0,0],[1,1],[1,0],[0,1]]) {
      const sx = u ? -1 : 1, sy = v ? -1 : 1;
      line(curve([x+w*(u+sx*.045),y+h*(v+sy*.2)],
        [x+w*(u+sx*.17),y+h*(v+sy*.34)]), "#6b573828", hair*.78);
    }
    ctx.restore();
  }
  function bed() {
    const mattress = box(.022, .025, .956, .975, .085);
    shadow(mattress, 1.35);
    paint(mattress, ["#cfc1b1","#b6a490"], seam);
    paint(box(0,0,1,.07,.042), oak, seam);
    paint(box(.043,.066,.914,.895,.065), linen, fine);
    pillow(.09,.093,.39,.2,-.035,pale);
    pillow(.52,.09,.39,.2,.024,pale);
    // A draped cover, turned-down linen and a woven runner.
    const duvet = curve([.039,.327], [.3,.301,.58,.341,.958,.32],
      [.996,.57,.971,.75,.975,.927], [.972,.97,.911,.97],
      [.55,.954,.33,.992,.068,.967], [.012,.96,.021,.9], [.03,.57,.039,.327]);
    paint(duvet, gradient(["#d9cfbd","#f3eee4","#fcf7ee","#f0e9dc","#cec2af"],0,.44,1,.51), fine);
    for (const [x,dx,y] of [[.12,.055,.63],[.21,-.03,.51],[.76,.045,.59],[.88,-.04,.66]]) {
      line(curve([x,.391],[x+dx,.48,x+dx*.65,y]),"#87745f2b",hair*1.6);
      line(curve([x-.01,.39],[x+dx-.012,.49,x+dx*.65,y]),ivory,hair*1.15);
    }
    const fold = curve([.033,.286],[.27,.251,.58,.318,.96,.28],[.978,.345,.966,.382],
      [.69,.432,.28,.357,.034,.394],[.019,.34,.033,.286]);
    shadow(fold,.52);
    paint(fold, gradient(pale,0,.27,0,.4), fine);
    line(curve([.051,.372],[.35,.339,.69,.41,.946,.36]),ivory);
    const runner = curve([.016,.691],[.33,.722,.66,.669,.981,.694],
      [.993,.785,.974,.889],[.72,.853,.23,.91,.016,.878],[.004,.786,.016,.691]);
    shadow(runner,.4);
    paint(runner, gradient(olive,.22,.684,.25,.9), fine);
    for (const y of [.719,.832,.85]) {
      line(curve([.023,y],[.35,y+.024,.68,y-.027,.974,y+.002]),"#e1e3cba8",hair);
    }
  }
  function sofa() {
    const shell = box(0,0,1,.987,.115);
    shadow(shell,1.24);
    paint(shell, ["#d2c1ac","#c0af99"], seam);
    const count = item.type === "armchair" ? 1 : Math.max(2,Math.min(4,Math.round(W/.83)));
    const arm = Math.max(.02,Math.min(.15, .16*unit/W)), step = (1-2*arm)/count;
    for (let i=0; i<count; i++) {
      const x = arm+i*step;
      cushion(x,.237,step-.006,.724,linen,.075);
      cushion(x,.022,step-.006,.293,pale,.092);
    }
    for (const x of [.008,1-arm]) cushion(x,.077,arm-.008,.887,linen,.068);
    const side = .285*unit;
    pillow(arm+.015,.25,side/W,side/H,.19,olive);
    if (count > 1) pillow(1-arm-side/W-.015,.285,side/W,side/H,-.22,["#d8b79d","#bd9275"]);
  }
  function chair() {
    const seat = box(.063,.075,.874,.903,.245);
    shadow(seat,.87);
    paint(seat,oak,seam);
    paint(box(.12,.19,.76,.724,.215),linen,fine);
    const back = curve([.008,.352],[-.01,.093,.143,.013,.5,.013],
      [.86,.013,1.01,.093,.992,.352],[.913,.363],
      [.893,.223,.812,.16,.5,.16],[.188,.16,.107,.223,.087,.363],[.008,.352]);
    shadow(back,.44);
    paint(back,oak,seam);
  }
  function cabinet() {
    const frame = box(0,0,1,1,.022);
    wood(frame,1.44);
    const n = Math.max(1,Math.min(8,Math.round(W/.52)));
    for(let i=0;i<n;i++) {
      const x=i/n, width=1/n;
      if(i) line(curve([x,.01],[x,.99]),seam);
      line(curve([x+width*.035,.044],[x+width*.035,.89],[x+width*.966,.89]),"#fff2d683");
      if(item.type!=="shelf") {
        const handle = x+width*(i%2===0 ? .812 : .188);
        line(curve([handle-width*.085,.932],[handle+width*.085,.932]),"#896f518c",hair*1.8);
      }
    }
  }
  function screen() {
    const frame = box(0,.07,1,.85,.018);
    shadow(frame,.4);
    paint(frame,["#3d4b50","#202c32"],seam);
    line(curve([.08,.19],[.56,.19]),"#d9e4e655",hair*1.6);
  }
  function bench() {
    wood(box(0,0,1,1,.075));
    cushion(.04,.07,.92,.85,olive,.075);
    for (const x of [.333,.667]) line(curve([x,.09],[x,.92]));
  }
  function kitchen() {
    const counter=box(0,0,1,1,.022);
    shadow(counter,.88);
    paint(counter,["#efece1","#fbf8f1","#d8d4c8"],seam);
    paint(box(.006,.01,.988,.066,.006),"#dbd8cc",fine);
    const slots=Math.max(1,Math.min(9,Math.round(W/.58)));
    for(let j=1;j<slots;j++) line(curve([j/slots,.078],[j/slots,.98]),"#89796833");
    line(curve([0,.931],[1,.931]),"#fff",hair*1.55);
    if(item.counterOnly)return;
    const width=Math.min(.79,1.12*unit/W);
    paint(box(.5-width/2,.168,width,.62,.053),["#777874","#4f5351"],seam);
    for (const sign of [-1,1]) {
      const x=.5+sign*width*.237;
      paint(disc(x,.475,.178),"#424643","#b8b7aa");
      line(disc(x,.475,.107),"#94988d");
      paint(disc(x,.475,.046),"#272e2d");
    }
  }
  function sink() {
    const rim=box(.01,.01,.98,.98,.127);
    shadow(rim,.52);
    paint(rim,porcelain,seam);
    paint(box(.083,.167,.834,.745,.169),["#9da9a6","#d2d8d4","#eff0eb"],fine);
    paint(disc(.5,.57,.071),"#8c9897","#fcfcf9",hair*1.15);
    const tap=box(.452,.045,.096,.317,.07);
    shadow(tap,.46);
    paint(tap,gradient(cool,.45,0,.55,0),seam);
  }
  function toilet() {
    const bowl=curve([.092,.215],[.003,.682,.058,.983,.5,.983],
      [.942,.983,.997,.682,.908,.215],[.092,.215]);
    shadow(bowl,.96);
    paint(bowl,porcelain,seam);
    paint(oval(.5,.59,.38,.314),"#fcfcf8",fine);
    paint(oval(.5,.593,.26,.218),["#a4b4b1","#e0e9e6"],fine);
    const tank=box(.018,.005,.964,.239,.085);
    shadow(tank,.45);
    paint(tank,porcelain,seam);
    paint(disc(.5,.125,.073),cool,fine);
  }
  function shower() {
    paint(box(0,0,1,1,.025),["#cfdad6","#e9ebe4"],fine);
    for (let i=1;i<4;i++) {
      line(curve([i/4,0],[i/4,1]),"#fffcf7aa");
      line(curve([0,i/4],[1,i/4]),"#fffcf7aa");
    }
    line(box(.032,.032,.936,.936,.012),"#9dacaa",hair*1.5);
    line(curve([.5,.016],[.5,.213]),"#909996",hair*2.8);
    const head = disc(.5,.256,.105);
    shadow(head,.56);
    paint(head,cool,seam);
    paint(disc(.82,.82,.045),"#969f9b","#fafaf1");
    line(curve([.018,.978],[.591,.978]),"#7d9f9e",hair*3);
    line(curve([.018,.972],[.591,.972]),ivory,hair);
  }
  function appliance() {
    const shell = box(.008,.008,.984,.984,.065);
    shadow(shell,item.type==="fridge"?1.45:.88);
    paint(shell,cool,seam);
    if (item.type === "fridge") {
      line(curve([.025,.815],[.975,.815]),seam);
      line(curve([.5,.817],[.5,.98]),seam);
      for(const x of [.456,.544]) line(curve([x,.863],[x,.953]),"#6c706a",hair*2);
    } else {
      paint(box(.047,.042,.906,.921,.059),porcelain,fine);
      paint(disc(.5,.57,.333),"#c0c7c4",seam);
      paint(disc(.5,.57,.254),["#536363","#91a2a1","#485755"],"#fefef4");
      line(curve([.34,.568],[.365,.429,.488,.429]),"#ffffff91",hair*1.55);
      paint(box(.1,.097,.375,.098,.025),"#7b8582");
      paint(disc(.824,.152,.059),cool,fine);
    }
  }
  function rug() {
    paint(box(.016,.014,.968,.972,.054),["#d9d2bd","#e8e0ce","#dcd2bc"],fine);
    line(box(.059,.052,.882,.896,.03),"#fbf5e3aa",hair*1.6);
    line(box(.079,.068,.842,.864,.022),"#b4aa9191",hair*.88);
    const threads = Math.max(8,Math.min(45,Math.round(W/.07)));
    for (let i=0;i<threads;i++) {
      const x=.043+i*.914/(threads-1);
      line(curve([x,0],[x,.027]),"#b1a28568",hair*1.22);
      line(curve([x,.973],[x,1]),"#b1a28568",hair*1.22);
    }
  }
  function table() {
    const side=item.type==="side_table", night=item.type==="nightstand";
    const round=side || (!night && Math.abs(W-H)<.06);
    const top=round?oval(.5,.5,.493,.493):box(.005,.005,.99,.99,night ? .056 : .177);
    wood(top,.91);
    if (night || side) {
      const x=night ? .68 : .5, y=night ? .339 : .5;
      const lamp=disc(x,y,.232);
      shadow(lamp,.64);
      paint(lamp,pale,seam);
      paint(disc(x,y,.106),"#dfcaa8",fine);
      if(night) line(curve([.03,.92],[.97,.92]),seam);
    } else if (item.type==="coffee_table") {
      ctx.save();
      ctx.translate(.36*W,.51*H);
      ctx.rotate(-.15);
      const book=box(-.116,-.194,.232,.388,.012);
      shadow(book,.3);
      paint(book,porcelain,fine);
      paint(box(-.084,-.162,.17,.195,.005),olive);
      ctx.restore();
      const cup=disc(.68,.468,.103);
      shadow(cup,.32);
      paint(cup,pale,fine);
      paint(disc(.68,.468,.063),"#966d4a");
    } else {
      const tray=disc(.5,.5,.182);
      shadow(tray,.25);
      paint(tray,olive,seam);
      for(const [x,y,tone] of [[-.055,.026,"#ffedc7"],[.064,.033,"#e2b272"],[.008,-.067,"#f6d79b"]]) {
        paint(disc(.5+x*unit/W,.5+y*unit/H,.063),tone,fine);
      }
    }
  }
  function plant() {
    const pot=disc(.5,.5,.315);
    shadow(pot,.92);
    paint(pot,"#ede6d1",seam);
    paint(disc(.5,.5,.258),"#786446");
    ctx.translate(.5*W,.5*H);
    ctx.scale(W,H);
    for(let i=0;i<14;i++) {
      ctx.save();
      ctx.rotate(2.4*i);
      const r=(i<8 ? .47 : .302)*(1-.145*Math.sin(i*2.1)**2);
      const p=new Path2D();
      p.moveTo(0,0);
      p.bezierCurveTo(.06,-r*.62,.16,-r*.79,.014,-r);
      p.bezierCurveTo(-.16,-r*.76,-.08,-r*.45,0,0);
      ctx.translate(.019,.019);
      ctx.fillStyle="#25331d42";
      ctx.fill(p);
      ctx.translate(-.019,-.019);
      ctx.fillStyle=["#53704a","#778d52","#657f49","#90a867","#749056","#98ad70","#85a162"][i%7];
      ctx.fill(p);
      const sheen=new Path2D();
      sheen.moveTo(0,0);
      sheen.bezierCurveTo(.06,-r*.62,.16,-r*.79,.014,-r);
      sheen.quadraticCurveTo(.018,-r*.55,0,0);
      ctx.fillStyle="#f4ffd636";
      ctx.fill(sheen);
      ctx.restore();
    }
  }

  ctx.save();
  try {
    ctx.translate(-W/2,-H/2);
    ctx.lineJoin="round";
    ctx.lineCap="round";
    ctx.setLineDash([]);
    switch (item.type) {
      case "bed": bed(); break;
      case "tv": screen(); break;
      case "bench": bench(); break;
      case "sofa": case "armchair": sofa(); break;
      case "chair": chair(); break;
      case "kitchen": kitchen(); break;
      case "fridge": case "washer": appliance(); break;
      case "sink": sink(); break;
      case "toilet": toilet(); break;
      case "shower": shower(); break;
      case "wardrobe": case "shelf": cabinet(); break;
      case "plant": plant(); break;
      case "table": case "coffee_table": case "side_table": case "nightstand": table(); break;
      case "rug": rug(); break;
    }
  } finally { ctx.restore(); }
}

// The cutaway uses the same footprint as the plan. Model coordinates run
// from (0,0) to (1,1) across that footprint, with vertical offsets in metres.
// The two edge colours describe a material's shaded side. Remaining colours
// are diffuse and highlight stops for its upper face.
const finishes = {
  ash:   ["#ae8b64","#775633","#ecd3ad","#deb98b","#d5ab7a"],
  oak:   ["#865e41","#584231","#d8b78d","#bd8f65","#a77c50"],
  linen: ["#cfbfa7","#998572","#dbccb5","#fbf5e6","#ebe1d2","#c6b9a5"],
  chalk: ["#e2d9c9","#b1a28d","#e7dccb","#fffdf5","#f6f0e4","#d3c4b3"],
  flax:  ["#b29777","#927659","#dac7ae","#ebd9be","#d5bea0"],
  sage:  ["#899176","#535d42","#8e9d78","#b1bb94","#9ca781","#79895f"],
  clay:  ["#b47758","#814832","#d99d75","#e9b08c","#bf7651"],
  slate: ["#364145","#1d2728","#536064","#475354","#2a3536"],
  stone: ["#c6bdae","#887e72","#f4f0e6","#e1d9cd","#d2c8b8"],
};
const solids = new Set(["bed","sofa","armchair","bench","table","chair","coffee_table",
  "side_table","nightstand","plant","wardrobe","shelf","tv"]);

export function drawSolidFurniture(ctx,cam,f,pos,angle,z) {
  if (!cam?.model || !solids.has(f?.type) || ![f.w,f.h,z].every(n=>Number.isFinite(n)&&n>0) ||
    !Array.isArray(pos) || ![pos[0],pos[1],angle].every(Number.isFinite)) return false;
  const {w,h,type}=f, unit=Math.min(w,h);
  const c=Math.cos(angle),s=Math.sin(angle);
  const point=(x,y,t)=>{
    const u=(x-.5)*w,v=(y-.5)*h;
    return cam.at([pos[0]+u*c-v*s,pos[1]+u*s+v*c],t);
  };
  const hair=Math.min(1.3,Math.max(.28,cam.scale*.009));
  function path(vertices,closed=true){
    const shape=new Path2D();
    shape.moveTo(...vertices[0]);
    for(let i=1;i<vertices.length;i++)shape.lineTo(...vertices[i]);
    if(closed)shape.closePath();
    return shape;
  }
  function coat(shape,colour) {ctx.fillStyle=colour;ctx.fill(shape)}
  function line(vertices,tone,width=hair) {
    ctx.strokeStyle=tone;ctx.lineWidth=width;ctx.stroke(path(vertices,false));
  }
  function ramp(a,b,colours) {
    const g=ctx.createLinearGradient(...a,...b);
    colours.forEach((shade,i)=>g.addColorStop(i/(colours.length-1),shade));
    return g;
  }

  // Extrude one continuous visible contour. This avoids seams between the
  // small facets around a radius, including when a chair faces the camera.
  function form(x,y,a,b,base,top,radius,key) {
    const [side,dark,...above]=finishes[key];
    const r=Math.min(radius,a*w/2,b*h/2), rx=r/w, ry=r/h;
    const steps=r*cam.scale>4?5:2;
    const rim=[];
    for(let corner=0;corner<4;corner++) {
      const cx=x+(corner<2?a-rx:rx),cy=y+(corner===0||corner===3?ry:b-ry);
      for(let i=0;i<=steps;i++) {
        const phase=(corner-1+i/steps)*Math.PI/2;
        rim.push(point(cx+rx*Math.cos(phase),cy+ry*Math.sin(phase),top));
      }
    }
    let lo=0,hi=0;
    for(let i=1;i<rim.length;i++) {
      if(rim[i][0]<rim[lo][0])lo=i;
      if(rim[i][0]>rim[hi][0])hi=i;
    }
    const arc=hi<=lo?rim.slice(hi,lo+1):rim.slice(hi).concat(rim.slice(0,lo+1));
    const depth=point(x,y,base)[1]-point(x,y,top)[1];
    const face=path([...arc,...arc.slice().reverse().map(([u,v])=>[u,v+depth])]);
    coat(face,ramp(rim[lo],rim[hi],[side,side,dark]));
    const lid=path(rim);
    coat(lid,ramp(point(x,y,top),point(x+a*.17,y+b,top),above));
    line(arc,"#fff7e46b",hair*.82);
    return lid;
  }
  function disc(x,y,size,base,top,key) {
    return form(x-size/(2*w),y-size/(2*h),size/w,size/h,base,top,size/2,key);
  }
  function grain(shape,top) {
    if(cam.scale*unit<23)return;
    ctx.save();
    ctx.clip(shape);
    for(let i=1;i<10;i++) {
      const y=i/10;
      line([point(0,y,top),point(.45,y+.034*Math.sin(i*12),top),point(1,y,top)],
        i%2?"#7c4e2521":"#fff9d14c",hair*.66);
    }
    ctx.restore();
  }
  // A shared floor contact shadow is drawn by the scene renderer. Sort local
  // components separately so tall backs can occlude seats from either side.
  const parts=[];
  function queue(x,y,draw){parts.push({depth:point(x,y,0)[1],draw})}
  function flush(){
    parts.sort((a,b)=>a.depth-b.depth);
    for(const part of parts)part.draw();
    parts.length=0;
  }
  function legs(top) {
    const d=Math.min(.055,unit*.12);
    for(const x of [.15,.85])for(const y of [.16,.84])
      queue(x,y,()=>disc(x,y,d,0,top,"oak"));
    flush();
  }
  function bed(){
    form(.035,.055,.93,.9,.018,z*.43,.06,"oak");
    form(0,.02,1,.97,z*.28,z*.76,.08,"flax");
    form(.018,.06,.964,.91,z*.71,z,.083,"chalk");
    queue(.5,.045,()=>{
      form(.005,0,.99,.07,z*.55,z+.29,.046,"oak");
      form(.027,.04,.946,.06,z*.8,z+.255,.052,"flax");
    });
    queue(.5,.22,()=>{
      const n=w<1.25?1:2;
      for(let i=0;i<n;i++){
        const a=.84/n,x=.08+i*a;
        form(x,.12,a-.022,.205,z,z+.118,.1,"chalk");
        line([point(x+.04,.145,z+.118),point(x+a-.065,.145,z+.118)],"#fffef5ae");
      }
    });
    queue(.5,.62,()=>{
      const top=z+.078;
      form(.018,.316,.964,.671,z*.81,top,.078,"linen");
      form(.012,.304,.976,.116,top-.006,top+.044,.053,"chalk");
      line([point(.046,.397,top+.044),point(.954,.397,top+.044)],"#b5a89298");
      // A runner drops over the sides, slightly proud of the folded duvet.
      form(.008,.715,.984,.18,z*.79,top+.018,.024,"sage");
      for(const y of [.738,.758,.874])
        line([point(.014,y,top+.018),point(.986,y,top+.018)],"#eae8cfaa");
    });
    flush();
  }
  function seating(){
    const bench=type==="bench",single=type==="armchair";
    const arm=bench?0:Math.min(.155,.14*unit/w);
    const n=single||bench?1:Math.min(4,Math.max(2,Math.round(w/.78)));
    const span=(1-2*arm)/n;
    form(.048,.08,.904,.844,.014,z*.43,.055,"oak");
    form(.008,.018,.984,.958,z*.29,z*.74,.08,bench?"ash":"flax");
    for(let i=0;i<n;i++){
      const x=arm+span*i;
      queue(x+span/2,.62,()=>{
        form(x+.006,bench ? .04 : .23,span-.012,bench ? .92 : .76,z*.69,z,.084,bench?"sage":"linen");
      });
      if(!bench)queue(x+span/2,.13,()=>{
        form(x+.004,.008,span-.008,.292,z*.67,z+.296,.108,"linen");
      });
    }
    if(!bench)for(const x of [0,1-arm])queue(x+arm/2,.51,()=>{
      form(x,.031,arm,.91,z*.49,z+.147,.069,"flax");
    });
    flush();
    if(!bench){
      const a=Math.min(.205,.296*unit/w);
      form(arm+.009,.247,a,.238,z+.012,z+.213,.089,"sage");
      if(n>1)form(1-arm-a-.009,.267,a,.239,z+.012,z+.193,.085,"clay");
    }
  }
  function chair(){
    legs(z*.83);
    form(.03,.026,.94,.952,z*.78,z,.13,"ash");
    form(.075,.17,.85,.757,z,z+.038,.116,"linen");
    for(const x of [.103,.897])disc(x,.128,.074*unit,z,z+.32,"oak");
    form(.028,.019,.944,.173,z+.199,z+.379,.065,"ash");
  }
  function table(){
    const night=type==="nightstand",side=type==="side_table";
    const round=side||(!night&&Math.abs(w-h)<.06);
    if(night)form(.04,.04,.92,.92,.03,z-.022,.03,"oak");
    else if(round)disc(.5,.5,.31*unit,.01,z-.02,"oak");
    else legs(z-.029);
    const lid=form(.004,.004,.992,.992,z-.054,z,round ? unit : night ? .032 : .11,"ash");
    grain(lid,z);
    if(night||side) {
      disc(.5,.5,.26*unit,z,z+.072,"oak");
      disc(.5,.5,.456*unit,z+.071,z+.21,"chalk");
    }else if(type==="coffee_table") {
      form(.228,.32,.263,.38,z,z+.03,.012,"chalk");
      form(.252,.335,.216,.319,z+.03,z+.042,.009,"sage");
      disc(.668,.49,.19*unit,z,z+.079,"chalk");
      disc(.668,.49,.136*unit,z+.079,z+.084,"oak");
    }else{
      disc(.5,.5,.39*unit,z,z+.055,"sage");
      for(const [x,y,tone] of [[-.075,0,"clay"],[.056,.056,"chalk"],[.051,-.077,"flax"]])
        disc(.5+x*unit/w,.5+y*unit/h,.123*unit,z+.051,z+.109,tone);
    }
  }
  function plant(){
    const d=unit*.54;
    disc(.5,.5,d*.85,.008,z*.88,"clay");
    disc(.5,.5,d,z*.76,z,"flax");
    disc(.5,.5,d*.78,z,z+.004,"oak");
    const rise=Math.min(unit*.51,.28);
    for(let i=0;i<12;i++){
      const phase=i*2.4,sx=Math.cos(phase),sy=Math.sin(phase);
      const radius=i<7 ? .464 : .303;
      const tip=z+rise*(i<7 ? .55 : .91);
      const start=point(.5,.5,z+.025),end=point(.5+sx*radius,.5+sy*radius,tip);
      const lobe=sign=>point(.5+sx*radius*.46+sign*sy*.183,
        .5+sy*radius*.46-sign*sx*.183,tip+rise*.41);
      queue(.5+sx*radius,.5+sy*radius,()=>{
        const leaf=new Path2D();
        leaf.moveTo(...start);
        leaf.quadraticCurveTo(...lobe(1),...end);
        leaf.quadraticCurveTo(...lobe(-1),...start);
        coat(leaf,ramp(start,end,["#38593c",["#859963","#adc181","#698950"][i%3]]));
        line([start,end],"#e6ebad66",hair*.73);
      });
    }
    flush();
  }
  function cabinet(){
    const shelf=type==="shelf";
    form(.025,.04,.95,.92,0,.07,.014,"oak");
    const top=form(0,0,1,1,.06,z,.018,shelf?"oak":"ash");
    grain(top,z);
    if(point(.5,1,0)[1]>point(.5,0,0)[1]){
      const count=Math.min(7,Math.max(1,Math.round(w/.48)));
      for(let i=0;i<count;i++) {
        const a=(i+.037)/count,b=(i+.963)/count;
        const door=path([point(a,1,.081),point(b,1,.081),point(b,1,z-.027),point(a,1,z-.027)]);
        coat(door,ramp(point(a,1,.08),point(b,1,z),shelf?
          ["#42362a","#73583f"]:["#b5936b","#d7b893"]));
        if(!shelf){
          const x=a+(b-a)*(i%2 ? .12 : .88);
          line([point(x,1,z*.32),point(x,1,z*.65)],"#694626",hair*1.65);
        }
      }
    }
  }
  function television(){
    form(.309,.16,.382,.713,.014,.05,.018,"slate");
    form(.452,.4,.096,.23,.046,z*.25,.014,"slate");
    form(.005,.33,.99,.34,z*.18,z+.052,.022,"slate");
    const y=point(.5,1,0)[1]>point(.5,0,0)[1] ? .67 : .33;
    coat(path([point(.018,y,z*.22),point(.982,y,z*.22),point(.982,y,z+.037),point(.018,y,z+.037)]),
      ramp(point(.04,y,z),point(.86,y,z*.2),["#68777c","#233134","#38484e"]));
  }

  ctx.save();
  try {
    ctx.lineCap="round";
    ctx.lineJoin="round";
    ctx.setLineDash([]);
    switch(type) {
      case "bed": bed();break;
      case "bench": case "sofa": case "armchair": seating();break;
      case "chair": chair();break;
      case "plant": plant();break;
      case "wardrobe": case "shelf": cabinet();break;
      case "tv": television();break;
      default: table();
    }
  } finally { ctx.restore(); }
  return true;
}
