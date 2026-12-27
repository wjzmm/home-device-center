// SPDX-License-Identifier: Apache-2.0
export const ruleStyle=`
.rwHeading,.rwHeading button,.rwHead>div,.rwBottom>div,.rwField,.rwToggle,.rwLamp,.rwPick{display:flex;align-items:center;justify-content:space-between;gap:10px}
.rwHeading h2{font-size:19px;letter-spacing:-.4px}
.rwHeading button,#rwEditor button{min-height:42px;color:var(--blue);font-weight:540}
.rwHeading button{gap:4px;font-size:14px}
.rwHeading button svg{width:18px}
.rwCards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:8px 0 30px}
.rwCards button{display:grid;grid-template-columns:auto 1fr;grid-template-rows:auto auto;align-content:center;column-gap:12px;min-height:84px;border-radius:16px;background:var(--soft);text-align:left;padding:10px clamp(10px,1.6vw,20px)}
.rwCards span{grid-row:span 2;border-radius:13px;background:var(--paper);display:grid;place-items:center;width:43px;height:43px;box-shadow:0 1px 3px #2931450c}
.rwCards button:nth-child(1) span{color:#188066}
.rwCards button:nth-child(2) span{color:#2363ca}
.rwCards button:nth-child(3) span{color:#735bb9}
.rwCards button:nth-child(4) span{color:#b06c12}
:host([dark]) .rwCards span{background:#f9f9fc}
.rwCards b{font-size:16px;font-weight:590}
.rwCards small{font-size:13px}
.rwCards button:hover,.rwCards button:focus-visible{background:var(--tint)}
#rwEditor{width:min(545px,calc(100vw - 28px));max-height:min(91dvh,800px);border-radius:22px}
.rwHead,.rwBottom{padding:12px 24px;flex:none}
.rwHead h2{font-size:19px;outline:0}
.rwHead ol{display:flex;align-items:center;gap:6px;justify-content:space-between;margin:12px 0 6px;padding:0}
.rwHead li{color:var(--muted);display:flex;align-items:center;gap:7px;font-size:14px;white-space:nowrap}
.rwHead li span{width:23px;height:23px;display:grid;place-items:center;background:var(--tile);border-radius:50%;font-size:13px}
.rwHead li[aria-current]{font-weight:600;color:var(--blue)}
.rwHead li[aria-current] span,#rwEditor button.rwPrimary{background:#1660cc;color:#fff}
.rwBody{overflow:auto;overscroll-behavior:contain;padding:6px 24px 16px;border-block:1px solid var(--line);min-height:0}
.rwHint,#rwError,.rwSuccess{font-size:14px;line-height:1.6;padding:10px 0;color:var(--muted)}
#rwError{color:var(--hot);padding-top:0}
.rwSuccess{font-weight:560;color:#14735f}
:host([dark]) .rwSuccess{color:#82d6bb}
.rwBottom{padding-block:14px max(16px,env(safe-area-inset-bottom))}
#rwEditor button.rwPrimary{padding-inline:24px;border-radius:12px;font-weight:560}
.rwField,.rwToggle{min-height:58px;font-size:15px}
.rwField input,.rwField select,.rwSearch{border:1px solid var(--line);border-radius:10px;background:var(--soft);font-size:16px;width:66%;height:42px;padding:0 10px;text-overflow:ellipsis}
.rwField span{flex:none}
.rwToggle,.rwLamp{cursor:pointer;justify-content:start}
.rwToggle+.rwToggle,.rwField+.rwToggle,.rwLamp+.rwLamp{border-top:1px solid var(--line)}
.rwTimes{display:flex;gap:16px}
.rwTimes .rwField{flex:1;min-width:0}
.rwTimes input{width:100%}
#rwEditor input[type=checkbox]{accent-color:var(--blue);width:19px;height:19px;margin:0 2px;flex:none}
.rwPick{margin:15px 0 12px}
.rwPick b{font-size:15px;font-weight:550}
.rwSearch{width:100%;margin-bottom:6px}
.rwLamps{max-height:clamp(165px,28dvh,280px);overflow:auto;border-bottom:1px solid var(--line);margin-bottom:6px}
.rwLamp{min-height:60px;padding:8px 0}
.rwLamp span{min-width:0;flex:1;overflow-wrap:anywhere}
.rwLamp b{font-weight:510}
.rwLamp span small:not([hidden]){display:block;overflow-wrap:anywhere;font-size:12px}
.rwLamp:has(:checked) b{color:var(--blue)}
#rwEditor dl{display:grid;grid-template-columns:auto 1fr;gap:14px 22px;margin:8px 0}
#rwEditor dd{margin:0;overflow-wrap:anywhere}
#rwEditor dt{color:var(--muted)}
#rwEditor summary{font-size:14px;cursor:pointer;color:var(--blue);min-height:38px;line-height:38px}
#rwEditor textarea{width:100%;height:160px;font:13px/1.45 ui-monospace,monospace;background:var(--soft);color:var(--ink);border-radius:10px;border:0;padding:10px}
#rwEditor details small{margin-left:10px}
:host([compact]) .rwCards{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:4px 0 22px}
:host([compact]) .rwCards button{min-height:70px;column-gap:10px;padding:9px 12px}
:host([compact]) .rwCards span{width:36px;height:36px}
:host([compact]) .rwCards b{font-size:15px}
:host([compact]) .rwCards small{font-size:12px}
:host([compact]) .rwHeading h2{font-size:18px}
:host([compact]) #rwEditor{width:min(510px,100vw);max-width:100vw;max-height:94dvh;margin:auto auto 0;border-radius:22px 22px 0 0}
:host([compact]) .rwHead,:host([compact]) .rwBottom,:host([compact]) .rwBody{padding-inline:16px}
:host([compact]) .rwHead li{font-size:13px;gap:5px}
:host([compact]) .rwHead li span{width:20px;height:20px}
@media(max-width:359px){.rwHead li span{display:none}.rwTimes{display:block}.rwHead li{font-size:12px}.rwCards span{width:29px!important}}
`;
