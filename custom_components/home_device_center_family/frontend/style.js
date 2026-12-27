// SPDX-License-Identifier: Apache-2.0
export const style = `
:host {
  display:block; width:100%; height:100%; min-width:0; color-scheme:light;
  --ink:#1b1c20; --muted:#656b75; --line:#e4e6eb; --paper:#fff;
  --soft:#f4f5f7; --tint:#e9f1ff; --blue:#125dc9; --hot:#9e4b17; --lamp:#af6500;
  --tile:#edf0f4; --glyph:#525e70; --lit:#fff1ce;
  font:15px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Noto Sans SC",Roboto,sans-serif;
  text-align:start; color:var(--ink); background:var(--paper);
}
:host([dark]) {
  color-scheme:dark; --ink:#f1f2f5; --muted:#a2a9b6; --line:#34363d; --paper:#191a1e;
  --soft:#24252c; --tint:#233959; --blue:#92c1ff; --hot:#ffb072; --lamp:#f7c368;
  --tile:#30343c; --glyph:#b5bfce; --lit:#49371f;
}
*{box-sizing:border-box}
[hidden]{display:none!important}
button,select,input{color:inherit;font:inherit;min-width:0}
button,select,a{cursor:pointer;touch-action:manipulation}
button{border:0;background:none;padding:0;display:inline-flex;align-items:center;justify-content:center}
:focus-visible{outline:2px solid var(--blue);outline-offset:-3px}
button[disabled]{opacity:.45;cursor:default}
a{color:var(--blue);text-decoration:none;display:inline-flex;gap:5px;align-items:center;min-height:44px}
a:hover{text-decoration:underline}
svg{width:21px;height:21px;display:block;flex:none}
h1,h2,h3,p{margin:0}
h1{font-size:21px;font-weight:630;letter-spacing:-.04em}
h2{font-size:22px;font-weight:610;line-height:1.25;letter-spacing:-.025em}
h3{font-weight:600;font-size:15px}
small,.muted{color:var(--muted);font-size:13px;line-height:1.5}
.frame{height:100%;min-height:260px;display:flex;flex-direction:column}
header,.heading,nav,.tools,.line,.info,.section,.bar,.stats,.icon,.search,.topline{display:flex;align-items:center}
header{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:16px;min-height:62px;padding:0 18px 0 24px;border-bottom:1px solid var(--line)}
header .tools{justify-self:end}
.heading{gap:12px;flex-shrink:0}
nav{align-self:stretch;gap:34px}
nav button{min-height:44px;position:relative;font-size:15px;color:var(--muted);font-weight:520;gap:6px;white-space:nowrap}
nav button[aria-pressed=true]{color:var(--blue);font-weight:620}
nav button[aria-pressed=true]::after{content:"";height:3px;background:var(--blue);border-radius:3px 3px 0 0;position:absolute;inset:auto 0 0}
.counter:not(:empty){font-variant-numeric:tabular-nums;font-size:12px;min-width:18px;padding:1px 5px;border-radius:12px;color:var(--blue);background:var(--tint)}
#management{display:flex;flex-wrap:wrap;flex:none;justify-content:space-between;align-items:center;padding:12px 21px;border-bottom:1px solid var(--line);gap:8px}
.hcCategories{display:flex;background:var(--tile);border-radius:11px;padding:3px;gap:2px}
.hcCategories button{font-weight:520;font-size:14px;padding:0 21px;min-height:34px;border-radius:8px;color:var(--muted)}
.hcCategories button[aria-pressed=true]{background:var(--paper);color:var(--ink);box-shadow:0 1px 4px #2638481c}
#management .link{white-space:nowrap;font-size:14px;min-height:38px}
#management .hcAdd{min-height:38px;gap:6px;font-weight:540;color:var(--blue);font-size:14px;border-radius:10px;padding-inline:12px}
#management .hcAdd svg{width:18px;height:18px}
#management .hcAdd:hover,#management .hcAdd[aria-pressed=true]{background:var(--tint)}
#space .spQuick.spConnect{margin-top:12px;margin-bottom:0}
#space .spMenu{margin-top:0}
#alert button{font-size:14px;padding:0 8px;min-height:34px;color:var(--blue);font-weight:540}
#alert{flex:none;max-height:24%;overflow-y:auto;line-height:1.5}
#alert #endCheck{color:var(--muted)}
:host([compact]) #management{padding:9px 12px}
:host([compact]) .hcCategories button{padding-inline:clamp(7px,2.6vw,14px)}
:host([compact]) #management .hcAdd{padding-inline:4px;white-space:nowrap}
@media(max-width:356px){:host([compact]) .hcCategories button{padding-inline:6px}:host([compact]) #management{gap:3px;padding:7px}:host([compact]) #management .hcAdd svg{display:none}}
:host([compact]) .frame #alert{font-size:13px;padding:6px 14px}
.tools{gap:8px}
.action{width:44px;height:44px;border-radius:50%;color:var(--muted);flex:none}
@media(hover:hover){.action:hover,.item:hover{background:var(--soft)}nav button:hover{color:var(--blue)}}
.panes{display:grid;grid-template-columns:clamp(320px,39%,470px) minmax(0,1fr);flex:1;min-height:0}
.left{min-width:0;min-height:0;display:flex;flex-direction:column;border-right:1px solid var(--line)}
.bar{padding:14px 12px 6px 18px;gap:6px}
.search{border:1px solid transparent;gap:8px;background:var(--soft);height:39px;border-radius:11px;min-width:0;padding:0 0 0 11px;flex:1;color:var(--muted)}
.search:focus-within{border-color:var(--blue);background:var(--paper)}
.search svg{width:18px}
.search input{appearance:none;outline:none;flex:1;background:none;border:0;font-size:15px;color:var(--ink);padding:0;width:100%}
.search input::-webkit-search-cancel-button{appearance:none}
.search button{width:39px;height:39px}
#filter[aria-expanded=true],#filter.active{color:var(--blue);background:var(--tint)}
.selects{display:flex;flex-wrap:wrap;padding:4px 18px 8px;gap:8px}
.selects select{font-size:14px;flex:1;border-radius:8px;padding:6px;background:var(--paper);border:1px solid var(--line);min-height:40px}
.stats{gap:6px;justify-content:space-between;padding:8px 21px 9px;min-height:36px;font-variant-numeric:tabular-nums}
.stats button{color:var(--blue);font-size:13px}
.scroll{min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;flex:1;overflow-anchor:none;padding-bottom:max(30px,env(safe-area-inset-bottom))}
#list{padding-inline:10px}
.item{display:flex;text-align:start;width:100%;justify-content:flex-start;gap:13px;border-radius:12px;padding:0 12px;min-height:70px}
.item+.item .info{border-top:1px solid var(--line)}
.item[aria-pressed=true]{color:var(--ink);background:var(--tint)}
.item[aria-pressed=true] .info,.item[aria-pressed=true]+.item .info{border-top-color:transparent}
.item[aria-pressed=true] .icon{color:var(--blue);background:var(--paper)}
.item .info{padding:11px 0;min-height:70px}
.info{flex:1;min-width:0;gap:8px;justify-content:space-between}
.copy{min-width:0;flex:1}
.copy b,.copy small{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;display:block}
.copy b{font-size:15px;font-weight:540}
.copy small{margin-top:3px}
.icon{width:40px;height:40px;background:var(--tile);color:var(--glyph);justify-content:center;border-radius:12px;flex-shrink:0}
.icon.lit,.item[aria-pressed=true] .icon.lit{background:var(--lit);color:var(--lamp)}
.icon.lit svg{fill:color-mix(in srgb,var(--lamp) 18%,transparent)}
.icon.big{width:58px;height:58px;border-radius:17px}
.big svg{height:32px;width:32px}
.flag{font-size:13px;color:var(--muted);flex:none;max-width:40%;overflow-wrap:anywhere;text-align:right}
.warn{color:var(--hot)}
.end{font-size:14px;color:var(--blue);font-weight:510}
.end svg,.link svg{width:16px;height:16px}
.detail{background:var(--soft);position:relative}
.detailInner{max-width:790px;margin:auto;padding:32px clamp(20px,4vw,55px)}
.title{display:flex;gap:16px;align-items:center;margin:0 2px 24px;overflow-wrap:anywhere}
.title p{color:var(--muted);margin-top:6px;font-size:14px}
.section{justify-content:space-between;gap:8px;margin:24px 2px 10px}
.sheet{background:var(--paper);border-radius:14px;padding:0 18px;overflow:hidden}
.line{min-height:53px;gap:16px;justify-content:space-between;overflow-wrap:anywhere;padding:12px 0}
.line+.line{border-top:1px solid var(--line)}
.line>span:first-child{min-width:0}
.line small{display:block}
.value{text-align:end;flex-shrink:0;max-width:56%;font-variant-numeric:tabular-nums;font-weight:500}
.plain .value{font-weight:400;color:var(--muted)}
.note{font-size:13px;line-height:1.7;color:var(--muted);margin:11px 3px}
.text{line-height:1.7;overflow-wrap:anywhere;padding:16px 0}
.link{font-weight:530;font-size:14px}
.empty{padding:34px 14px;text-align:center;color:var(--muted);line-height:1.65}
.empty b{color:var(--ink);font-weight:570;display:block;margin-bottom:6px}
.empty p{font-size:14px}
#seeChanges{padding:0 10px;min-height:34px;color:var(--blue);font-weight:550}
.alert{background:var(--soft);padding:9px 20px;color:var(--hot);font-size:14px;border-bottom:1px solid var(--line)}
details{margin-top:18px}
summary{cursor:pointer;min-height:44px;color:var(--muted);font-size:14px;padding:12px 2px}
.back{min-height:46px;gap:4px;color:var(--blue);padding-right:16px}
.back svg{width:18px}
.live{position:absolute;clip-path:inset(50%);width:1px;height:1px}
:host([compact]) header{display:flex;flex-wrap:wrap;justify-content:space-between;padding:0 10px 0 16px;gap:0}
:host([compact]) .heading{height:54px;gap:6px}
:host([compact]) nav{order:3;width:100%;justify-content:space-around;gap:12px}
:host([compact]) nav button{min-height:45px}
:host([compact]) .panes{display:flex}
:host([compact]) .left{border:0;width:100%}
:host([compact]) .detailInner{padding:14px 16px 32px}
:host([compact]) .search input{font-size:16px}
:host([compact]) .item{gap:10px;padding-inline:8px}
:host([compact]) .title{margin-top:10px}
:host([compact]) #back{margin-bottom:8px}
:host([compact]) .tools small{display:none}
:host([compact]) .selects select{min-height:44px}
:host([compact]) .item[aria-pressed=true]{background:transparent}
:host([compact]) .item[aria-pressed=true] .icon:not(.lit){background:var(--tile);color:var(--glyph)}
:host([compact]) .item+.item .info{border-top-color:var(--line)}

:host{position:relative}
.wide{width:100%;text-align:start}
button.wide:hover{color:var(--blue)}
.subAction,.editFoot button,.batchActions button,.snack button{
  font-weight:550;min-height:44px;color:var(--blue);font-size:14px;flex:none
}
.buttonRow,.matchFoot,.batchActions,.editFoot>div,.snack{display:flex;gap:12px;align-items:center}
.matchFoot{border-top:1px solid var(--line);justify-content:space-between;padding:5px 0}
.matchFoot small{line-height:1.45}
.match+.match{margin-top:16px}
.buttonRow{margin:0 2px 8px;flex-wrap:wrap}
.title+.buttonRow{margin-top:-13px}
.buttonRow+.section{margin-top:10px}
.listHead{margin:18px 11px 6px;font-size:13px;color:var(--muted)}
.guideTitle{margin:24px 2px 10px}
.steps{padding:0 0 0 22px;line-height:1.65}
.steps li{padding:6px 4px}
.steps li::marker{color:var(--blue);font-weight:550}
dialog{color:var(--ink);background:var(--paper);padding:0;border:0;border-radius:19px;
  width:min(510px,calc(100vw - 34px));max-height:min(80dvh,760px);
  box-shadow:0 18px 68px #0a172631;overflow:hidden;overscroll-behavior:contain}
dialog::backdrop{background:rgba(19,27,43,.34)}
dialog[open]{display:flex;flex-direction:column}
.editHead{padding:22px 24px 18px;border-bottom:1px solid var(--line)}
.editHead h2{font-size:20px}
.editHead p{font-size:14px;line-height:1.5;margin-top:6px;color:var(--muted);overflow-wrap:anywhere}
.editBody{padding:0 24px;overflow:auto;overscroll-behavior:contain}
#review{padding-top:16px}
.editFoot{padding:12px 24px 17px;border-top:1px solid var(--line)}
.editFoot>div{justify-content:end;margin-top:10px;gap:17px}
.editFoot button:first-child{margin-right:auto;color:var(--muted)}
.editFoot button.solid{background:var(--blue);color:var(--paper);border-radius:10px;padding:0 17px}
#editError{font-size:14px}
.field,.choice{display:flex;align-items:center;justify-content:space-between;gap:15px;min-height:62px;padding:11px 0;overflow-wrap:anywhere}
.field+.field,.choice+.choice,.field+.choice,.diff+.diff{border-top:1px solid var(--line)}
.field span{flex:1;min-width:0}
.choice{cursor:pointer;justify-content:start}
.choice small,.field small,.diff small{display:block;margin-top:3px}
.choice input{accent-color:var(--blue);width:19px;height:19px;flex:none}
.field input,.field select,.batchActions input,.batchActions select{
  border:1px solid var(--line);width:56%;border-radius:9px;min-height:42px;
  background:var(--soft);padding:6px 10px;min-width:0;text-overflow:ellipsis
}
.field.two select{width:45%}
.batchActions{margin-top:13px;justify-content:space-between}
.batchActions input,.batchActions select{flex:1}
.batchActions span{font-size:13px;color:var(--muted)}
.diff{padding:13px 0;overflow-wrap:anywhere;line-height:1.6}
.diff span{color:var(--muted);padding:0 5px}
.diff b{color:var(--blue);font-weight:540}
.snack{position:absolute;z-index:3;bottom:25px;left:50%;transform:translateX(-50%);
  padding:0 18px;gap:24px;width:max-content;max-width:92%;min-height:48px;
  background:var(--ink);color:var(--paper);font-size:14px;border-radius:13px;box-shadow:0 6px 22px #101a2d18}
.snack button{color:inherit;text-decoration:underline}
:host([compact]) .editBody{padding-inline:17px}
:host([compact]) .editFoot,:host([compact]) .editHead{padding-inline:17px}
:host([compact]) dialog select,:host([compact]) dialog input{font-size:16px}
:host([compact]) .editFoot>div{gap:12px}
:host([compact]) .matchFoot{gap:6px}
:host([compact]) nav button{flex:1}
:host([compact]) nav{gap:5px}
@media(max-width:340px){.editFoot button.solid{padding-inline:8px}}
@media(prefers-reduced-motion:no-preference){button{transition:background-color .12s,color .12s}}
`;
