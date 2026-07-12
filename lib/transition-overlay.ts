// Masks the moment between "click" and "new chat is ready" with a plain
// solid overlay, so a real navigation (page reload) reads as a quick black
// screen instead of a flash of the old page cutting to a blank one. Plain
// DOM, no React, no animation - appended straight to <html> (not <body>) so
// it can't be clipped by any transform/filter the page itself sets on body.
const OVERLAY_ID = 'betterchat-transition-overlay';

export function showTransitionOverlay(): void {
  if (document.getElementById(OVERLAY_ID)) return;
  const overlay = document.createElement('div');
  overlay.id = OVERLAY_ID;
  overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000;';
  document.documentElement.appendChild(overlay);
}

export function hideTransitionOverlay(): void {
  document.getElementById(OVERLAY_ID)?.remove();
}
