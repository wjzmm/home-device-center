// SPDX-License-Identifier: Apache-2.0
// A single set of fixed paths for both the accessible DOM buttons and draft
// canvas. Registry strings are hints for selecting an icon, never SVG input.
const paths = {
  lamp: "M9 16c0-3-4-3.5-4-7a7 7 0 1 1 14 0c0 3.5-4 4-4 7ZM9 19h6m-5 3h4",
  spot: "M5 3h14M7 3v4l-2 4q7 3 14 0l-2-4V3M7 16l-2 4m7-3v5m5-6 2 4",
  strip: "M4 5h13a4 4 0 0 1 0 8H7a3 3 0 0 0 0 6h13M6 9h.2m5 0h.2m5 0h.2M9 16h.2m5 0h.2m5 0h.2",
  floor: "M8 3h8l3 9H5zM12 12v9m-5 0h10m-1-9v4",
  fan: "M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM10 10C7-1 20 0 15 6l-2 4M14 11c11-3 10 10 3 6l-4-3M11 14c-3 11-14 4-7 0l6-2",
  curtain: "M2 4h20M4 4v16h5l-2-6c3-3 3-7 3-10m10 0v16h-5l2-6c-3-3-3-7-3-10M4 14h3m10 0h3",
  air: "M4 4h16q2 0 2 2v6q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM6 14v-4h12v4m-2-7h2M7 17q0 2-2 3m7-3v4m5-4q0 2 2 3",
  heat: "M3 20h18M7 4C1 9 12 10 6 16M13 4c-6 5 5 6-1 12M19 4c-6 5 5 6-1 12",
  fridge: "M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2ZM5 10h14M9 6v1m0 6v3",
  washer: "M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM4 7h16M8 4.5h1m8 9.5a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM8 14q2-2 4 0t4 0",
  vacuum: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM14.5 9a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM6 15q6 6 12 0",
  camera: "M19 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM12 17v4m-6 0h12",
  switch: "M7 3h10q4 0 4 4v10q0 4-4 4H7q-4 0-4-4V7q0-4 4-4ZM12 6v5M8 10a5 5 0 1 0 8 0",
  sensor: "M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM8 8a6 6 0 0 0 0 8m8-8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14",
  gas: "M12 2c1 5-7 6-7 13a7 7 0 1 0 14 0c0-2-1-4-2-5l-2 2c1-5-1-8-3-10ZM12 13c0 2-3 3-3 6a3 3 0 0 0 6 0q0-3-3-6Z",
  water: "M12 2C9 7 5 10 5 15a7 7 0 0 0 14 0c0-5-4-8-7-13ZM9 15q0 3 3 3",
  socket: "M7 3h10q4 0 4 4v10q0 4-4 4H7q-4 0-4-4V7q0-4 4-4ZM12 7v3M7 15l2-2m8 2-2-2",
  oven: "M5 4h14q3 0 3 3v10q0 3-3 3H5q-3 0-3-3V7q0-3 3-3ZM16 4v16M19 9h.1M19 14h.1M5 11q2-2 4 0t4 0M5 15q2-2 4 0t4 0",
  lock: "M7 10V7a5 5 0 0 1 10 0v3M7 10h10q3 0 3 3v5q0 3-3 3H7q-3 0-3-3v-5q0-3 3-3ZM12 14v3",
  door: "M3 21h18M5 21V5q0-2 2-2h10q2 0 2 2v16m-4-9v2",
  speaker: "M8 2h8q3 0 3 3v14q0 3-3 3H8q-3 0-3-3V5q0-3 3-3ZM12 6h.1M16 14a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z",
  tv: "M5 4h14q3 0 3 3v8q0 3-3 3H5q-3 0-3-3V7q0-3 3-3ZM12 18v3m-5 0h10",
  heater: "M6 3h12q2 0 2 2v11q0 2-2 2H6q-2 0-2-2V5q0-2 2-2ZM8 7v7m4-7v7m4-7v7M8 18v3m8-3v3",
  purifier: "M8 2h8q3 0 3 3v14q0 3-3 3H8q-3 0-3-3V5q0-3 3-3ZM9 7h6M9 13h.1m5.9 0h.1M12 16h.1M9 19h.1m5.9 0h.1",
  router: "M4 12h16q2 0 2 2v4q0 2-2 2H4q-2 0-2-2v-4q0-2 2-2ZM7 16h.1m4 0h.1M6 6q6-6 12 0m-9 3q3-3 6 0",
  printer: "M6 8V3h12v5M6 17H4q-2 0-2-2v-5q0-2 2-2h16q2 0 2 2v5q0 2-2 2h-2M6 14h12v7H6ZM17 11h1",
  device: "M7 3h10q4 0 4 4v10q0 4-4 4H7q-4 0-4-4V7q0-4 4-4ZM8 8h8M10 16h4"
};

// Labels, including HA's English entity slugs, only refine generic types.
// They never advertise a switch's live state, capabilities or permissions.
const details = [
  ["vacuum",/扫地|扫拖|吸尘|vacuum|roborock/],
  ["camera",/摄像|监控|看护|camera|webcam/],
  ["fridge",/冰箱|冰柜|冷柜|fridge|refrigerator|freezer/],
  ["washer",/洗衣|洗烘|干衣|烘干机|\bwasher\b|laundry|washing machine|tumble dryer/],
  ["oven",/烤箱|蒸箱|蒸烤|微波|烤炉|洗碗机|厨电|microwave|oven|dishwasher/],
  ["gas",/燃气|煤气|天然气|\bgas\b/],
  ["water",/净水|漏水|水浸|饮水|water (purifier|filter|leak|dispenser)/],
  ["heater",/热水器|小厨宝|电热毯|取暖|电暖|暖风|heater|radiator/],
  ["purifier",/空气净化|加湿|除湿|新风|air purifier|humidifier|ventilator/],
  ["lock",/门锁|智能锁|door lock|smart lock/],
  ["door",/门铃|门磁|门窗|doorbell|door sensor/],
  ["strip",/灯带|灯条|light strip|lightstrip|led strip/],
  ["spot",/射灯|筒灯|spotlight|spot light|downlight/],
  ["floor",/落地灯|floor lamp/],
  ["curtain",/窗帘|窗纱|百叶|curtain|blind|shade/],
  ["speaker",/音箱|音响|扬声器|speaker|soundbar/],
  ["tv",/电视|\btv\b|television/],
  ["printer",/打印|printer/],
  ["router",/路由|网关|router|gateway/],
  ["socket",/插座|排插|插排|插头|\bplug\b|socket|power strip|outlet/],
  ["sensor",/传感|探测|检测仪|报警|感应器|温湿度|sensor|detector/],
  ["switch",/开关|按钮|遥控|button|remote/],
  ["lamp",/照明|灯|\b(lamp|bulb)\b/],
  ["fan",/风扇|循环扇|\bfan\b/],
  ["air",/空调|air conditioner/]
];
const defaults = {
  binary_sensor:"sensor",sensor:"sensor",switch:"switch",button:"switch",
  cover:"curtain",media_player:"speaker",humidifier:"purifier",
  water_heater:"heater",light:"lamp",fan:"fan",climate:"air"
};
const text = s => typeof s==="string" ? s.slice(0,240) : "";

export function markerKind(point) {
  const type=point?.type;
  if(typeof type==="string" && !["device","switch","sensor"].includes(type) && Object.hasOwn(paths,type))return type;
  const id=text(point?.entity).toLowerCase(),dot=id.indexOf(".");
  const domain=dot<0?"":id.slice(0,dot);
  const description=[text(point?.name),text(point?.label),dot<0?"":id.slice(dot+1)]
    .join(" ").normalize("NFKC").toLowerCase().replace(/[._-]+/g," ");
  if(["camera","lock","vacuum"].includes(domain))return domain;
  if(domain==="climate" && /地暖|地热|underfloor|floor heat/.test(description))return "heat";
  for(const [kind,pattern] of details) if(pattern.test(description))return kind;
  if(Object.hasOwn(defaults,domain))return defaults[domain];
  return type==="switch"||type==="sensor"?type:"device";
}

const svgByKind=new Map();
export function markerIcon(point) {
  const kind=markerKind(point);
  if(!svgByKind.has(kind))
    svgByKind.set(kind,'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[kind]+'"/></svg>');
  return svgByKind.get(kind);
}

// Cache by the finite glyph catalogue, never by entity, household or canvas.
const shapes=new Map();
let disc;
export function drawMarker(ctx,point,x,y,r,active=false) {
  if(!ctx||![x,y,r].every(Number.isFinite)||r<=0)return;
  const kind=markerKind(point);
  if(!shapes.has(kind)) shapes.set(kind,new Path2D(paths[kind]));
  if(!disc) disc=new Path2D("M12 0A12 12 0 1 1 12 24A12 12 0 1 1 12 0Z");
  const lit=point?.lit===true;
  const down=point?.active===false||["待核对","暂无状态","待上报","不可用"].includes(point?.status);
  ctx.save();
  try {
    ctx.translate(x,y);
    ctx.scale(r/12,r/12);
    ctx.translate(-12,-12);
    ctx.fillStyle=down?"#edeeec":lit?"#ffdf93":"#fffdf7";
    ctx.lineWidth=(active?2:1)*12/r;
    ctx.strokeStyle=active?"#087c70":down?"#a0a5a3":lit?"#d88b1f":"#34403c4a";
    ctx.fill(disc);
    ctx.stroke(disc);
    ctx.translate(12,12);
    ctx.scale(.73,.73);
    ctx.translate(-12,-12);
    ctx.lineCap=ctx.lineJoin="round";
    ctx.lineWidth=r<10?2.2:1.9;
    ctx.strokeStyle=down?"#7c817e":lit?"#844300":"#34403c";
    ctx.stroke(shapes.get(kind));
  } finally {ctx.restore()}
}
