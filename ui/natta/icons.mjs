// Drawn for this interface: one line weight, round ends.
const line = (body, width = 1.8) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
export const ICONS = {
  logo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.2c-5.4 0-9.5 3.5-9.8 8.2 1-.8 2.2-1.2 3.3-1 1.1.1 2 .6 2.7 1.5.9-1.1 2.2-1.7 3.8-1.7s2.9.6 3.8 1.7c.7-.9 1.6-1.4 2.7-1.5 1.1-.2 2.3.2 3.3 1-.3-4.7-4.4-8.2-9.8-8.2Z"/><path fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" d="m4 11.4 6.9 7.6M20 11.4 13.100 19M8.500 12.200l2.700 6.600M15.500 12.200l-2.700 6.600"/><rect fill="currentColor" x="9.700" y="18.400" width="4.600" height="3.600" rx="1.500"/></svg>',
  mic: line('<rect x="9" y="3" width="6" height="11.500" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>'),
  micOff: line('<path d="M9 9.500v2a3 3 0 0 0 4.800 2.400M15 11V6a3 3 0 0 0-5.700-1.300M5.500 11.500a6.500 6.500 0 0 0 10.700 5M18.200 13.200c.2-.6.300-1.100.3-1.700M12 18v3M4 4l16 16"/>'),
  stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2.800" fill="currentColor"/></svg>',
  close: line('<path d="m7 7 10 10M17 7 7 17"/>', 2),
  minimize: line('<path d="M6 12.500h12"/>', 2),
  send: line('<path d="M12 19V5.500M6 11.500l6-6 6 6"/>', 2.1),
  done: line('<path d="m5.500 12.600 4.300 4.300 8.700-9.400"/>', 2.6),
  warn: line('<path d="M12 7.500v5.500M12 16.600v.1"/>', 2.6),
  home: line('<path d="M4.500 11 12 4.500l7.500 6.500M6.500 9.600V18a1.500 1.500 0 0 0 1.500 1.500h8A1.500 1.500 0 0 0 17.500 18V9.600"/>'),
  key: line('<circle cx="8.500" cy="15.500" r="4"/><path d="m11.500 12.500 7.500-7.500M16 8l2.500 2.500M13.500 10.500l1.600 1.600"/>'),
  star: line('<path d="M12 4.200 14 9.600l5.600.3-4.400 3.500 1.500 5.500L12 15.800l-4.700 3.100 1.500-5.500L4.400 9.900l5.600-.3Z"/>'),
  gear: line('<circle cx="12" cy="12" r="3"/><path d="M12 3.500v2.200M12 18.300v2.200M3.500 12h2.200M18.300 12h2.200M6 6l1.600 1.600M16.400 16.400 18 18M18 6l-1.600 1.600M7.600 16.400 6 18"/>'),
  eye: line('<path d="M3 12s3.300-6 9-6 9 6 9 6-3.300 6-9 6-9-6-9-6Z"/><circle cx="12" cy="12" r="2.600"/>'),
  trash: line('<path d="M5 7h14M10 7V5h4v2M7 7l.8 11.500a1 1 0 0 0 1 1h6.400a1 1 0 0 0 1-1L17 7"/>'),
  out: line('<path d="M13 5h6v6M19 5l-8.500 8.500M17 14v4a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 5 18V9a1.500 1.500 0 0 1 1.500-1.500h4"/>'),
  again: line('<path d="M19 12a7 7 0 1 1-2-4.900M19 4v4h-4"/>'),
  paste: line('<rect x="6" y="5" width="12" height="15" rx="2.500"/><path d="M9.500 5V4h5v1M9.500 11h5M9.500 15h3"/>'),
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8.500 6.200v11.600c0 .8.900 1.300 1.600.9l9-5.800c.6-.4.6-1.300 0-1.700l-9-5.800c-.7-.5-1.600 0-1.600.8Z"/></svg>',
}
