// Line icons, 24×24, drawn with currentColor.
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;

export const I = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  undo: svg('<path d="M8.5 13.5L4 9l4.5-4.5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>'),
  redo: svg('<path d="M15.5 13.5L20 9l-4.5-4.5"/><path d="M20 9H9.5a5.5 5.5 0 000 11H13"/>'),
  layers: svg('<path d="M12 3.5l8.5 4.5-8.5 4.5L3.5 8z"/><path d="M3.5 12.5l8.5 4.5 8.5-4.5"/><path d="M3.5 16.5l8.5 4.5 8.5-4.5"/>'),
  share: svg('<path d="M12 3.5v11.5"/><path d="M7.5 8L12 3.5 16.5 8"/><path d="M5.5 11.5v8A1.5 1.5 0 007 21h10a1.5 1.5 0 001.5-1.5v-8"/>'),
  add: svg('<rect x="3" y="5" width="13.5" height="11.5" rx="1.5"/><path d="M3 13.5l3.8-3.8 3.2 3.2 2.2-2.2 4.3 4.3"/><path d="M19.5 13v8M15.5 17h8"/>'),
  paste: svg('<rect x="5" y="4.5" width="14" height="16.5" rx="1.5"/><path d="M9 4.5V3h6v1.5"/><path d="M8.5 10.5h7M8.5 14h7M8.5 17.5h4"/>'),
  page: svg('<path d="M6 3h8.5L19 7.5V21H6z"/><path d="M14.5 3v4.5H19"/>'),
  flipX: svg('<path d="M12 3v18" stroke-dasharray="1.5 2.5"/><path d="M9 7L3.5 17H9z"/><path d="M15 7l5.5 10H15z"/>'),
  flipY: svg('<path d="M3 12h18" stroke-dasharray="1.5 2.5"/><path d="M7 9l10-5.5V9z"/><path d="M7 15l10 5.5V15z"/>'),
  order: svg('<path d="M3.5 9L10 5.5 16.5 9 10 12.5z"/><path d="M3.5 13.5L10 17l6.5-3.5"/><path d="M20 4v7M18 6l2-2 2 2M20 20v-6.5M18 18l2 2 2-2"/>'),
  cut: svg('<circle cx="6" cy="17.5" r="2.7"/><circle cx="6" cy="6.5" r="2.7"/><path d="M8.2 8.1L20.5 18M8.2 15.9L20.5 6"/>'),
  clip: svg('<rect x="3" y="8" width="11" height="11" rx="1"/><circle cx="15" cy="10" r="6"/>'),
  duplicate: svg('<rect x="8.5" y="8.5" width="12" height="12" rx="1.5"/><path d="M15.5 8.5V5A1.5 1.5 0 0014 3.5H5A1.5 1.5 0 003.5 5v9A1.5 1.5 0 005 15.5h3.5"/>'),
  remove: svg('<path d="M4 6.5h16"/><path d="M9 6.5V4h6v2.5"/><path d="M6 6.5l1 14h10l1-14"/><path d="M10 10.5v6M14 10.5v6"/>'),
  eye: svg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>'),
  eyeOff: svg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/><path d="M4 4l16 16"/>'),
  grip: svg('<path d="M7 8h10M7 12h10M7 16h10"/>'),
  more: svg('<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>'),
  subject: svg('<rect x="3" y="3" width="18" height="18" rx="2" stroke-dasharray="2.5 2.5"/><circle cx="12" cy="9.5" r="3"/><path d="M6.5 19c.6-3.3 2.8-5.2 5.5-5.2s4.9 1.9 5.5 5.2"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
};
