const shapes = {
  star:'<path d="m12 3 2.7 5.7 6.3.8-4.6 4.5 1.1 6.3-5.5-3-5.5 3 1.1-6.3L3 9.5l6.3-.8z"/>',
  plan:'<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M9 5V3h6v2M8 11h8m-8 5h6"/>',
  hammer:'<path d="m3 20 9-9 2 2-9 9zM8 5l5-3 7 6-4 4-3-3-2 2-3-3 2-2z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  pot: '<path d="M3 11h18M5 11c0 6 2 9 7 9s7-3 7-9M4 13H2m18 0h2M4 9c2-3 5-4 8-4s6 1 8 4M10 4h4m-2-2v2"/>',
  book: '<path d="M3 4.5c3-.8 6-.4 9 1.5 3-1.9 6-2.3 9-1.5v14c-3-.8-6-.4-9 1.5-3-1.9-6-2.3-9-1.5zM12 6v14"/>',
  bookmark:'<path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  upload:'<path d="M12 15V3m-4.5 4.5L12 3l4.5 4.5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  coins:'<ellipse cx="9" cy="7" rx="6.8" ry="3"/><path d="M2.2 7v4c0 1.7 3 3 6.8 3 1 0 2-.1 3-.3M2.2 11v4c0 1.7 3 3 6.8 3h1m5.8-11.2V9"/><ellipse cx="16.5" cy="12" rx="5.2" ry="2.5"/><path d="M11.3 12v5.5c0 1.4 2.4 2.5 5.2 2.5s5.2-1.1 5.2-2.5V12"/>',
  trend:'<path d="m3 17 6-6 4 3 8-9m-6 0h6v6"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  sliders:'<path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.3"/>',
  list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1"/>',
  down:'<path d="m7 10 5 5 5-5"/>',
  tick:'<path d="m4 12 5 5L20 6"/>',
  scale:'<path d="M12 4v15m-4 1h8M3 7h18M6 7l-4 8h8zM18 7l-4 8h8z"/>'
};
export function icon(name, size=18) {
  return '<svg aria-hidden="true" focusable="false" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+(shapes[name]||'')+'</svg>';
}
