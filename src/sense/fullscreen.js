// Geometry-only heuristic: an ordinary maximized window that leaves the
// taskbar visible is not fullscreen. No application identity or text needed.
export function coversMonitor(rect, monitors, tolerance = 2) {
  if (!rect || ![rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) || rect.w <= 0 || rect.h <= 0) return false;
  return monitors.some(m => rect.x <= m.x + tolerance && rect.y <= m.y + tolerance &&
    rect.x + rect.w >= m.x + m.w - tolerance &&
    rect.y + rect.h >= m.y + m.h - tolerance);
}

export class FullscreenGate {
  constructor() { this.active = false; this.clearSamples = 0; }
  sample(covered) {
    if (covered) {
      this.active = true;
      this.clearSamples = 0;
    } else if (this.active && ++this.clearSamples >= 2) {
      this.active = false;
      this.clearSamples = 0;
    }
    return this.active;
  }
}
