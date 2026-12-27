// SPDX-License-Identifier: Apache-2.0
// Encode only canonical links. Never relay the invite or interpolate it in SVG.
import qrcode from "./vendor-qr.js";

export function qrSvg(url){
  if(typeof url!=="string"||url.length>512||!/^[\x21-\x7e]+$/.test(url))throw Error("invalid_link");
  const link=new URL(url);
  if(!/^https?:$/.test(link.protocol)||link.username||link.password||link.search||
     !link.pathname.endsWith("/index.html")||!/^#(?:invite|apply)=[A-Za-z0-9_-]{43}$/.test(link.hash)||
     link.href!==url)throw Error("invalid_link");
  const code=qrcode(0,"M");
  code.addData(url,"Byte");
  code.make();
  return code.createSvgTag({scalable:true,cellSize:4,margin:16,title:"扫码加入家庭"})
    .replace("<svg ", '<svg shape-rendering="crispEdges" ');
}
