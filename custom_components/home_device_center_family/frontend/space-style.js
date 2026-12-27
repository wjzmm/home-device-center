// SPDX-License-Identifier: Apache-2.0
export const spaceStyle=`
/* A custom HA panel may sit in an auto-height container. Reserve both
   header rows when lists overflow, including the bottom row of tabs. */
.frame{height:100dvh;max-height:100%;overflow:hidden}
.frame>header{flex:none}
:host([compact]) .frame>header{min-height:100px}
#space{flex:1;min-height:0;display:flex;position:relative;flex-direction:column}
#space .surface{min-height:0;display:grid;grid-template-columns:clamp(288px,29%,366px) minmax(0,1fr);height:100%}
#space .inspector{display:flex;flex-direction:column;min-height:0;min-width:0;border-right:1px solid var(--line)}
#space .switcher{display:flex;gap:3px;background:var(--tile);padding:3px;border-radius:11px}
#space .switcher button{font-size:14px;min-height:34px;flex:1;gap:6px;padding:0 11px;color:var(--muted);border-radius:8px;white-space:nowrap}
#space .switcher button[aria-pressed=true]{background:var(--paper);color:var(--ink);box-shadow:0 1px 3px #0a1e451b;font-weight:540}
#space .category{margin:15px 16px 3px}
#space .bar{padding:10px 16px 8px}
#space .list{overflow:auto;min-height:0;padding:0 9px 20px;overscroll-behavior:contain;flex:1}
#space .list .info{min-height:62px}
#space .list .icon{width:36px;height:36px;border-radius:11px}
#space .list .flag{max-width:32%}
#space .spSegment{display:flex;justify-content:space-between;align-items:center;gap:4px;padding:1px 17px 7px}
#space .spSegment button,.spLink{min-height:34px;color:var(--blue);font-weight:510;font-size:14px}
#space .spSegment select{font-size:14px;max-width:52%;border:none;background:var(--paper);color:var(--muted);min-height:36px;padding:0 4px}
#space .canvasWrap{display:flex;flex-direction:column;min-height:0;min-width:0;position:relative;background:radial-gradient(ellipse at 49% 39%,#fcfbf8,#eeeae1);--spaceText:#22262c;--spaceTone:#65707d;--spaceTile:#fff;--spaceLink:#165ec7;color:var(--spaceText)}
#space .canvasWrap.night{background:radial-gradient(ellipse at 48% 52%,#364353,#17212e);--spaceText:#eef4ff;--spaceTone:#b5c0d1;--spaceTile:#303a4b;--spaceLink:#abd0ff}
#space .topTools,#space .mapInfo{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:18px 22px 5px}
#space .topTools select,#space .topTools .label{font-weight:600;max-width:100%;min-width:0;background:transparent;border:0;color:var(--spaceText);font-size:16px;padding:6px 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#space .topTools option{color:var(--ink);background:var(--paper)}
#space .summaryText{font-size:13px;color:var(--spaceTone);padding:0 22px 4px;min-height:22px}
#space .canvasWrap .switcher{background:#00000010}
#space .canvasWrap .switcher button{color:var(--spaceTone)}
#space .canvasWrap .switcher button[aria-pressed=true]{color:var(--spaceText);background:var(--spaceTile)}
#space .mapInfo{gap:5px;flex-wrap:wrap;padding:4px 20px 10px}
#space .mapInfo button{color:var(--spaceLink);font-size:14px;min-height:36px}
#space .mapInfo small{font-size:12px;color:var(--spaceTone);padding:4px 0}
#space .mapFrame{min-height:0;min-width:0;flex:1;position:relative;overflow:hidden}
#space canvas,#space .pins,#space .leads{position:absolute;inset:0;width:100%;height:100%}
#space canvas{touch-action:none;cursor:grab}
#space canvas.orbiting{cursor:grabbing}
#space .spTitle{min-width:0;flex:1}
#space .spTitle select{padding:1px 0}
#space .spTitle #spSummary{padding:3px 0 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#space .spMenu{position:relative;flex:none}
#space .spMenu summary{cursor:pointer;display:flex;align-items:center;gap:4px;list-style:none;padding:0 10px;min-height:38px;border-radius:10px;font-size:14px;font-weight:550;color:var(--spaceText)}
#space .spMenu summary::-webkit-details-marker{display:none}
#space .spMenu summary svg{width:14px;height:14px}
#space .spMenu[open] summary,#space .spMenu summary:hover{background:var(--spaceTile)}
#space .spMenu .planActions{position:absolute;top:calc(100% + 6px);right:0;align-items:stretch;width:194px;background:var(--paper);color:var(--ink);border:1px solid var(--line);box-shadow:0 6px 25px #17283621;border-radius:14px;padding:7px;display:flex;flex-flow:column;gap:0;z-index:9}
#space .spMenu .planActions button{padding:8px 12px;min-height:42px;justify-content:start;border-radius:9px;color:var(--ink);font-weight:500}
#space .spMenu .planActions button:hover,#space .mapInfo button:hover{background:var(--tile);color:var(--ink)}
#space .spMenu #spSync{padding:8px 12px;color:var(--muted);border-bottom:1px solid var(--line);flex:auto}
#space .spQuick{margin:0 14px 8px;color:var(--blue);padding:10px 16px;border-radius:10px;background:var(--tint);font-weight:540;font-size:14px}
#space .surface.expanded .inspector{display:none}
#space .surface.expanded{grid-template-columns:1fr}
#space .spViews,#space .spNav{display:flex;align-items:center;padding:3px;gap:2px;border-radius:13px;box-shadow:0 1px 4px #26231e0d;background:var(--spaceTile)}
#space .mapInfo{padding:6px 20px 15px}
#space .mapInfo button{color:var(--spaceText);height:35px;min-width:36px;gap:4px;border-radius:10px;font-size:13px;font-weight:510}
#space .mapInfo button[aria-pressed=true]{background:var(--tint);color:var(--blue)}
#space .spViews label{display:flex;align-items:center;position:relative}
#space .spViews label svg{position:absolute;left:7px;top:9px;pointer-events:none}
#space .spViews select{background:var(--spaceTile);color:var(--spaceText);height:35px;cursor:pointer;font-size:13px;border:0;border-radius:9px;padding-left:27px}
#space .spViews select:hover{background:var(--tile);color:var(--ink)}
#space .mapInfo svg{width:18px;height:18px}
#space .spTag{position:absolute;max-width:92px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;font-weight:570;padding:6px 9px;transform:translate(-50%,-50%);border-radius:12px;pointer-events:auto;background:var(--spaceTile);box-shadow:0 1px 6px #25363b35;gap:4px}
#space .spTag i{height:7px;width:7px;border-radius:50%;background:#eea325}
#space .mapInfo{flex-wrap:nowrap}
#space .canvasWrap{container:space / inline-size}
@container space (max-width:390px){
  #space .spViews select{padding-left:2px}
  #space .spViews label svg{display:none}
  #space .mapInfo button{min-width:32px}
  #space .topTools .switcher button{padding-inline:7px}
  #space .spMenu summary{padding:0 4px}
  #space .spTitle #spSummary{font-size:11px}
}
@container space (max-width:348px){
  #space .spViews select{padding:0;font-size:12px}
  #space .mapInfo button{min-width:30px}
}
#space .pins,#space .leads{pointer-events:none}
#space .pin{position:absolute;width:31px;height:31px;border-radius:50%;color:#34403c;background:#fffdf7f7;box-shadow:0 2px 7px #0a1f3538;transform:translate(-50%,-50%);pointer-events:auto;outline-offset:1px;border:1px solid #49566422}
#space .pin svg{width:18px;height:18px}
#space .pin.isOn{color:#653b03;background:#ffdf93;box-shadow:0 0 0 3px #ffd36366,0 3px 11px #bf772a48}
#space .pin.isDown{color:#7b7d84;background:#e8e9ed;border:1px dashed #888a8f}
#space .pin.isDown::after{content:"";position:absolute;top:-1px;right:0;width:7px;height:7px;border-radius:100%;background:#c36a2b;border:1px solid white}
#space .pin.selected{outline:2px solid #087c70;box-shadow:0 0 0 4px #fffdf7,0 3px 10px #19294159;z-index:3}
#space .pin:hover,#space .pin:focus-visible{z-index:5;outline:2px solid #278b7c}
#space .isMoving .pin{pointer-events:none}
#space .isMoving canvas{cursor:crosshair;touch-action:none}
#space .pin.ghost{border:2px solid white;background:#1964d4;color:white;z-index:6;box-shadow:0 0 0 9px #216ed737}
#space .selection{flex:none;display:flex;flex-direction:column;gap:4px;border-top:1px solid var(--line);padding:15px 20px 14px;background:var(--paper);color:var(--ink);max-height:43%;overflow:auto}
#space .selection:has(.spEntry){padding-block:7px}
#space .spEntry{position:relative;display:flex;align-items:center;justify-content:flex-start;gap:10px;min-height:48px;width:100%;text-align:start;padding:5px 0}
#space .spSelectedName{flex:1;min-width:0;display:grid;gap:2px}
#space .spSelectedName small{color:var(--muted);font-size:13px}
#space .spState{font-size:15px;max-width:45%;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
#space .spMore{display:flex;flex:none;color:var(--muted)}
#space .spMore svg{width:16px;height:16px}
#space .spReadable{position:absolute;width:1px;height:1px;clip-path:inset(50%);white-space:nowrap;overflow:hidden}
#space button.spEntry:hover .spMore{color:var(--blue)}
#space .selection .spEntry+.ops{margin-top:0}
#space .selection strong{font-size:16px;font-weight:580;overflow-wrap:anywhere}
#space .selection small{overflow-wrap:anywhere}
#space .selection .barLine{display:flex;gap:8px;align-items:center;justify-content:space-between}
#space .selection select{max-width:48%;border-radius:8px;border:1px solid var(--line);background:var(--paper);padding:6px 8px;min-height:36px}
#space .selection .ops{display:flex;flex-wrap:wrap;align-items:center;gap:3px 16px;margin-top:5px}
#space .ops button{min-height:44px;font-size:14px;color:var(--blue);font-weight:530}
#space .ops button.save{border-radius:10px;background:#145dcc;color:#fff;padding:0 15px}
#space .spStatus{margin:auto;max-width:470px;text-align:center;padding:22px}
#space .spStatus p{margin:6px 0 13px;color:var(--muted);line-height:1.6}
#space .resetZone{display:flex;flex-wrap:wrap;gap:0 16px;align-items:center;font-size:13px;color:var(--muted);padding:6px 16px;border-top:1px solid var(--line)}
#space .resetZone button{color:var(--blue);min-height:33px;font-size:13px}
#space .resetZone small{font-size:12px;flex:1}
:host([compact]) #space .surface{display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain}
:host([compact]) #space .canvasWrap{order:-1;flex:none}
:host([compact]) #space .mapFrame{min-height:clamp(276px,40dvh,480px);flex:auto}
:host([compact]) #space .selection{padding:11px 16px;max-height:none;border-bottom:1px solid var(--line)}
:host([compact]) #space .inspector{min-height:300px;overflow:visible;border-right:none}
:host([compact]) #space .list{flex:none;overflow:visible}
:host([compact]) #space .pin{width:26px;height:26px}
:host([compact]) #space .pin svg{width:15px;height:15px}
:host([compact]) #space .topTools{padding:10px 14px 0}
:host([compact]) #space .topTools .switcher button{padding-inline:10px}
:host([compact]) #space .mapInfo{padding:5px 10px 10px}
:host([compact]) #space .expanded .canvasWrap{flex:1}
:host([compact]) #space .expanded .mapFrame{min-height:250px;flex:1}
:host([compact]) #space .topTools{gap:6px}
:host([compact]) #space .summaryText{padding-inline:14px;font-size:12px}
:host([compact]) #space .selection select{font-size:16px}
:host([compact]) #space .category{margin-top:9px}
:host([compact]) #space .selection .ops{gap:2px 11px}
:host([compact]) #space .selection .ops button{min-height:44px}
:host([compact]) #space .surface.moving .inspector{display:none}
:host([compact]) #space .surface.moving .mapFrame{min-height:clamp(240px,38dvh,420px)}
@container space (min-width:615px){
  #space .selection{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:16px;padding:14px 20px;align-items:center}
  #space .selection>*:not(.ops){grid-column:1}
  #space .selection .spEntry:only-child{grid-column:1/-1}
  #space .selection .ops{grid-column:2;grid-row:1/span 3;justify-content:flex-end;max-width:360px;margin-top:0}
  #space .barLine{justify-content:flex-start;flex-wrap:wrap}
}
@media(min-width:750px) and (max-height:550px){#space .mapFrame{min-height:240px}#space .canvasWrap{overflow:auto}}
`;
