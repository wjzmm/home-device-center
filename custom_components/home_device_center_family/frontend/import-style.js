// SPDX-License-Identifier: Apache-2.0
export const importStyle=`
#space .planActions{flex-wrap:wrap;row-gap:0}
#space .planActions button[data-act=photo]{font-weight:640}
.hdStudio .dsTabs button{padding:0 3px;gap:4px}
@media(min-width:801px){.hdStudio .dsGrid{grid-template-columns:minmax(0,1fr) 312px}}
@media(max-width:360px){.hdStudio .dsTabs svg{display:none}}
.imDialog{width:min(1100px,96vw);height:min(810px,94dvh);max-height:100dvh;max-width:100vw;font-size:14px;--edge:1px solid var(--line)}
.imDialog .imHead,.imDialog .imToolbar,.imDialog .imRow,.imDialog .imOpenings label,.imDialog .imStats{display:flex;align-items:center;gap:10px}
.imDialog .imHead{border-bottom:var(--edge);padding:12px 16px;justify-content:space-between}
.imDialog h2{font-size:18px;font-weight:640;letter-spacing:0;margin:0}
.imDialog button{font-size:14px;min-height:38px;padding:0 12px;border-radius:9px;color:var(--blue);font-weight:550;white-space:nowrap}
.imDialog button:enabled:hover,.imDialog button[aria-pressed=true]{background:var(--tint)}
.imDialog .imDrop button,.imDialog button[data-im=quick]{background:#135fd0!important;color:white}
.imDialog .imDrop button{min-width:130px;margin:18px 0 10px}
.imDialog button:disabled{opacity:.48}
.imDialog .imBody,.imDialog .imWork{display:flex;min-height:0;min-width:0;flex:1}
.imDialog .imWork{flex-direction:column}
.imDialog .imStage{flex:1;position:relative;min-height:0;background:#ebeff4}
:host([dark]) .imDialog .imStage{background:#202731}
.imDialog canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
.imDialog .imDrop{position:absolute;inset:18px;display:flex;align-items:center;justify-content:center;flex-direction:column;background:var(--paper);border-radius:15px;border:1px dashed var(--line);padding:12px;text-align:center}
.imDialog .imDrop svg{width:65px;height:65px;margin-bottom:22px}
.imDialog p{margin:8px 0 0;color:var(--muted)}
.imDialog small,.imDialog .imFoot{color:var(--muted);font-size:13px;line-height:1.55}
.imDialog .imToolbar{padding:7px 12px;gap:3px;border-top:var(--edge);flex-wrap:wrap}
.imDialog .imToolbar label{margin-left:auto;font-size:13px;padding-right:4px}
.imDialog input[type=checkbox]{accent-color:var(--blue);vertical-align:middle;width:17px;height:17px;margin:0}
.imDialog .imSettings{width:306px;overflow-wrap:anywhere;overflow:auto;overscroll-behavior:contain;padding:18px;border-left:var(--edge)}
.imDialog .imStats{justify-content:space-between;padding-bottom:14px;border-bottom:var(--edge)}
.imDialog .imStats span{text-align:center;min-width:35px}
.imDialog .imStats b{font-weight:580;font-size:23px;line-height:1.4;display:block;font-variant-numeric:tabular-nums}
.imDialog .imRow{justify-content:space-between;margin:16px 0 6px}
.imDialog select,.imDialog input[type=number]{background:var(--paper);color:var(--ink);border:var(--edge);border-radius:8px;width:94px;min-height:36px;padding:5px 8px;font-size:14px}
.imDialog .imVision,.imDialog .imMatch:not(:empty),.imDialog .imMore{margin-top:14px;padding:14px 0 0;border-top:var(--edge)}
.imDialog .imVision>label,.imDialog .imMatch label{display:flex;align-items:center;gap:8px;cursor:pointer;min-height:32px}
.imDialog .imMatch small,.imDialog .imVision>small{margin-top:3px;display:block}
.imDialog button[data-im=scale]{display:block;min-height:34px;width:100%;margin-top:6px;text-align:left;padding:6px 9px;background:var(--tint);font-size:13px;white-space:normal;overflow-wrap:anywhere}
.imDialog input[aria-invalid=true]{border-color:#c85842}
.imDialog .imMore{padding:0}
.imDialog .imMore .imRow{margin:0 0 8px}
.imDialog .imMore summary{padding:14px 0;cursor:pointer;color:var(--blue)}
.imDialog .imVision summary{cursor:pointer;font-size:14px;color:var(--blue);padding:9px 0}
.imDialog .imVision details label{display:flex;align-items:center;gap:6px;min-height:34px}
.imDialog .imVision details small{margin-left:auto}
.imDialog .imOpenings{margin-top:8px}
.imDialog .imOpenings label{border-top:var(--edge);padding:8px 0}
.imDialog .imOpenings b{width:24px;text-align:center;background:var(--soft);border-radius:6px;line-height:24px}
.imDialog .imOpenings select{margin-left:auto}
.imDialog .imNav{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:10px 18px;border-top:var(--edge);background:var(--soft)}
.imDialog .imNav button{flex:none}
.imDialog .imBad{color:#b3302e}
:host([dark]) .imDialog .imBad{color:#ffa899}
@media(max-width:800px){
  .imDialog{width:100vw;height:100dvh;border-radius:0;margin:0;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
  .imDialog .imHead{padding:8px 12px;gap:4px}
  .imDialog h2{font-size:16px}
  .imDialog .imBody{flex-direction:column;overflow:auto}
  .imDialog .imWork{min-height:230px}
  .imDialog .imSettings{width:100%;height:43%;min-height:135px;border-left:0;border-top:var(--edge);padding:12px 18px}
  .imDialog .imStats{padding-bottom:8px}
  .imDialog .imStats b{font-size:20px}
  .imDialog .imToolbar{padding:4px 6px;gap:0}
  .imDialog .imToolbar button{font-size:13px;padding:0 7px}
  .imDialog .imFoot{font-size:12px}
  .imDialog .imNav{padding:8px 12px;gap:10px}
  .imDialog .imNav button{min-height:42px}
  .imDialog select,.imDialog input[type=number]{font-size:16px;width:110px}
  .imDialog .imRow{margin-top:10px}
  .imDialog .imToolbar label{padding:6px 4px}
  .imDialog .imDrop{padding:8px;inset:10px;overflow:auto}
  .imDialog .imDrop svg{width:44px;height:44px;margin-bottom:10px}
  .imDialog .imDrop button{margin:12px 0 6px}
}
@media(max-height:480px){
  .imDialog .imDrop svg{display:none}
  .imDialog .imDrop{justify-content:flex-start}
}
@media(max-width:380px){
  .imDialog .imHead{padding-inline:6px}
  .imDialog .imToolbar button{padding-inline:4px}
  .imDialog .imToolbar label{padding-inline:1px;font-size:12px}
  .imDialog .imNav button{padding-inline:8px}
}
`;
