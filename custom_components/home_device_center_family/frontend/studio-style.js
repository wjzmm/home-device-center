// SPDX-License-Identifier: Apache-2.0
export const studioStyle=`
#space .planActions{display:flex;align-items:center;gap:14px;min-height:36px;padding:0 22px 4px;color:var(--spaceTone)}
#space .planActions small{flex:1;min-width:0;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;font-size:12px;color:inherit}
#space .planActions button{font-weight:550;color:var(--spaceLink);min-height:34px;font-size:14px}
#space .spStatus button{color:var(--blue);min-height:44px;padding:0 13px}
:host([compact]) #space .planActions{padding:0 14px;gap:11px}
.hdStudio{width:min(1280px,96vw);height:min(900px,94dvh);max-width:100vw;max-height:100dvh;--border:1px solid var(--line);--hs:var(--soft);font-size:14px}
.hdStudio svg{height:18px;width:18px}
.hdStudio button{min-height:36px;border-radius:8px;padding:0 10px;gap:6px;font-size:14px;font-weight:510;white-space:nowrap;line-height:1.2}
.hdStudio button.icOnly{min-width:38px;padding:0}
.hdStudio button:enabled:hover{background:var(--tile)}
.hdStudio button[aria-pressed=true],.hdStudio button.dsAdd{background:var(--tint);color:var(--blue)}
.hdStudio button.dsMain,.hdStudio button.dsMain:hover{background:#135fd0;color:white;padding-inline:15px;font-weight:600}
.hdStudio .dsRed{color:#b22f2a}
:host([dark]) .hdStudio .dsRed{color:#ffafa1}
.hdStudio .dsLink{color:var(--blue)}
.hdStudio .dsTop,.hdStudio .dsFoot,.hdStudio .dsToolbar,.hdStudio .dsTabs,.hdStudio .dsHistory,.hdStudio .dsZoom{display:flex;align-items:center}
.hdStudio .dsTop{padding:12px 16px 12px 10px;gap:9px;border-bottom:var(--border);position:relative;z-index:3}
.hdStudio .dsTop .dsBack{color:var(--blue)}
.hdStudio input,.hdStudio select{width:100%;min-width:0;min-height:38px;padding:6px 9px;border-radius:8px;border:var(--border);background:var(--paper);color:var(--ink);font-size:14px;line-height:1.35;outline-offset:0}
.hdStudio #dsName{background:transparent;border-color:transparent;font-size:17px;font-weight:610;max-width:440px;flex:1;margin-right:auto;text-overflow:ellipsis}
.hdStudio #dsName:hover{border-color:var(--line)}
.hdStudio .dsMenu{position:absolute;right:112px;top:54px;background:var(--paper);box-shadow:0 4px 24px #13233424;border:var(--border);display:grid;padding:6px;border-radius:12px}
.hdStudio .dsMenu button{justify-content:flex-start}
.hdStudio .dsGrid{display:grid;grid-template-columns:minmax(0,1fr) 290px;flex:1;min-height:0}
.hdStudio .dsGrid.dsFull{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)}
.hdStudio .dsFull .dsView{background:radial-gradient(ellipse at 46% 32%,#faf9f6,#e3e6e6)}
:host([dark]) .hdStudio .dsFull .dsView{background:radial-gradient(ellipse at 46% 32%,#34404c,#1b2228)}
.hdStudio .dsBoard,.hdStudio .dsAside{display:flex;flex-direction:column;min-height:0;min-width:0}
.hdStudio .dsAside{border-left:var(--border)}
.hdStudio .dsTabs,.hdStudio .dsToolbar{padding:8px 12px;border-bottom:var(--border);gap:3px;flex:none}
.hdStudio .dsTabs button{flex:1;padding:0 6px}
.hdStudio .dsToolbar button:last-child{margin-left:auto;color:var(--blue)}
.hdStudio .dsView{position:relative;flex:1;overflow:hidden;min-height:0;background:#f2f4f6}
.hdStudio .dsView canvas{width:100%;height:100%;position:absolute;inset:0;touch-action:none}
.hdStudio .dsView canvas:focus-visible{outline-offset:-3px}
.hdStudio .dsZoom{position:absolute;right:16px;bottom:12px;padding:2px;background:var(--paper);border:var(--border);border-radius:11px;box-shadow:0 2px 5px #0d263510}
.hdStudio .dsZoom button{font-size:13px;min-width:34px;padding:0 4px;font-variant-numeric:tabular-nums}
.hdStudio .dsDims:not(:empty){position:absolute;left:50%;transform:translateX(-50%);top:12px;background:#1a3656;color:white;padding:6px 12px;pointer-events:none;border-radius:8px}
.hdStudio #dsBlank{position:absolute;inset:40% 4% auto;text-align:center;color:#455567;font-weight:550;font-size:18px;pointer-events:none}
.hdStudio #dsBlank small{color:#586678;font-weight:400}
:host([dark]) .hdStudio #dsBlank,:host([dark]) .hdStudio #dsBlank small{color:#e1e8f3}
.hdStudio #dsHint{font-size:13px;color:var(--muted);padding:10px 16px;border-top:var(--border);text-align:center}
.hdStudio .dsProps{display:flex;flex-direction:column;gap:13px;padding:16px 18px 22px;overflow:auto;overscroll-behavior:contain}
.hdStudio .dsProps label{color:var(--muted);font-weight:490;font-size:13px;display:flex;flex-direction:column;gap:5px;min-width:0}
.hdStudio .dsPair{display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr));align-items:end}
.hdStudio .dsLibrary{padding:13px 0;border-top:var(--border)}
.hdStudio .dsLibrary div{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:10px}
.hdStudio .dsLibrary button{background:var(--soft);padding:0;font-size:13px;min-height:40px}
.hdStudio .dsIntro{display:grid;gap:6px}
.hdStudio .dsFoot{border-top:var(--border);background:var(--hs);padding:8px 18px;min-height:40px;gap:10px}
.hdStudio #dsText{flex:1}
.hdStudio .dsGuard{display:grid;place-items:center;position:absolute;inset:0;background:#141e304a;z-index:5}
.hdStudio .dsGuard>div{width:min(92%,365px);padding:22px;background:var(--paper);box-shadow:0 8px 44px #02152629;border-radius:16px;overflow-wrap:anywhere}
.hdStudio .dsGuard h2{font-size:18px}
.hdStudio .dsGuard p{margin:12px 0 20px;color:var(--muted)}
.hdStudio .dsGuard>div>div{display:flex;justify-content:end;gap:14px}
@media(max-width:800px){
  .hdStudio{width:100vw;height:100dvh;border-radius:0;margin:0;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
  .hdStudio .dsGrid{grid-template-columns:1fr;grid-template-rows:minmax(220px,55%) minmax(120px,1fr);overflow:auto}
  .hdStudio .dsAside{border-left:0;border-top:var(--border)}
  .hdStudio .dsTabs,.hdStudio .dsToolbar{padding:5px 9px}
  .hdStudio .dsProps{padding:12px 16px 20px;gap:10px;display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:min-content;align-items:end}
  .hdStudio .dsProps>*:not(label){grid-column:1/-1}
  .hdStudio input,.hdStudio select{font-size:16px}
  .hdStudio .dsToolbar button,.hdStudio .dsTop button{padding:0 6px;font-size:13px;gap:4px}
  .hdStudio .dsTop{gap:2px;padding:7px}
  .hdStudio .dsTop #dsName{font-size:16px;padding-inline:6px}
  .hdStudio .dsTop button.icOnly,.hdStudio .dsBack{min-width:32px}
  .hdStudio .dsTop button.dsMain{padding-inline:9px}
  .hdStudio .dsBack span{display:none}
  .hdStudio .dsZoom{bottom:7px;right:8px}
  .hdStudio #dsHint,.hdStudio .dsFoot{padding:6px 10px;font-size:12px}
  .hdStudio .dsFoot small{font-size:12px}
  .hdStudio .dsMenu{right:78px;top:45px}
}
@media(max-width:365px){.hdStudio .dsToolbar svg{display:none}}
`;
