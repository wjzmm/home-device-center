// SPDX-License-Identifier: Apache-2.0
// Fixed paths only. Device names and other registry content never enter icon markup.
const glyph = {
  device:'<rect x="4" y="3" width="16" height="18" rx="4"/><path d="M8 7h8M9 17h6"/>',
  switch:'<rect x="3" y="6" width="18" height="12" rx="6"/><circle cx="15" cy="12" r="3"/>',
  light:'<path d="M9 17h6M10 20h4M10 15c0-3-4-3-4-7a6 6 0 0 1 12 0c0 4-4 4-4 7Z"/>',
  laundry:'<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M5 7h14M8 4.5h1"/><circle cx="12" cy="14" r="4.4"/><path d="M8 14q2-2 4 0t4 0"/>',
  fridge:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M5 10h14m-10 3v3m0-11v2"/>',
  door:'<path d="M5 21V3h14v18M3 21h18M9 13v-2"/>',
  climate:'<path d="M9 14V5a3 3 0 1 1 6 0v9a5 5 0 1 1-6 0ZM12 9v8M18 5h2m-2 4h1"/><circle cx="12" cy="17" r="1.2"/>',
  cover:'<rect x="3" y="4" width="18" height="13" rx="1"/><path d="M3 8h18M3 12h18M12 18v3h2"/>',
  sensor:'<circle cx="12" cy="12" r="2"/><path d="M7.7 7.7a6 6 0 0 0 0 8.6M16.3 7.7a6 6 0 0 1 0 8.6M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
  fan:'<circle cx="12" cy="12" r="2"/><path d="M10 10C4-1 19-1 14 10M14 11c11-5 10 9 0 3M10 14c-5 11-13-2-1-2"/>',
  media_player:'<rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8"/>',
  vacuum:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="9" r="2"/><path d="M6 15q6 5 12 0"/>',
  room:'<path d="M3 10 12 3l9 7v10H3zM9 20v-7h6v7"/>',
  search:'<circle cx="10" cy="10" r="6.6"/><path d="m15 15 6 6"/>',
  refresh:'<path d="M20 10A8.2 8.2 0 1 0 19 16M20 4v6h-6"/>',
  menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',
  back:'<path d="m15 5-7 7 7 7"/>',
  arrow:'<path d="M6 18 18 6M7 6h11v11"/>',
  forward:'<path d="m9 5 7 7-7 7"/>',
  clear:'<path d="m6 6 12 12m0-12L6 18"/>',
  account:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 6 0 0 1 16 0v2"/>',
  discover:'<circle cx="12" cy="12" r="9"/><path d="M7 12h10m-5-5v10"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v.4"/>',
  label:'<path d="M3 4h8l10 10-7 7L3 10z"/><circle cx="8" cy="8" r="1.2"/>',
  local:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  filter:'<path d="M3 7h5m4 0h9M3 17h9m4 0h5"/><circle cx="10" cy="7" r="2"/><circle cx="14" cy="17" r="2"/>'
};
export function icon(key) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+(glyph[key]||glyph.device)+'</svg>';
}
