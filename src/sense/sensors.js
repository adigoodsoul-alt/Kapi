// Sensors: read-only polling of cursor, system idle time, window geometry,
// monitors and desktop icons. Everything is in physical screen pixels.
//
// Nothing here decides anything; it just publishes snapshots.

import {
  GetCursorPos, GetAsyncKeyState, GetLastInputInfo, GetTickCount, GetWindowRect, GetForegroundWindow,
  IsWindowVisible, IsIconic, GetWindowLongPtrW, DwmGetWindowAttribute, enumWindows, className,
  monitors as readMonitors, GWL_EXSTYLE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT, WS_EX_APPWINDOW,
  DWMWA_EXTENDED_FRAME_BOUNDS, DWMWA_CLOAKED, koffi,
} from './win32.js';
import { DesktopIcons } from './icons.js';
import { readTyping } from './typing.js';
import { coversMonitor, FullscreenGate } from './fullscreen.js';
import {PollTimers,pollIntervals} from './poll-timers.js';

const VK_LBUTTON = 1, VK_RBUTTON = 2;
const SHELL_CLASSES = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow']);
const rectSize = koffi.sizeof('RECT');

const toBox = r => ({ x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top });

export function windowRect(hwnd) {
  const rc = {};
  // Extended frame bounds: what the user sees. GetWindowRect includes the
  // invisible resize border, which would leave the pet walking on air.
  if (DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, koffi.as(rc, 'RECT *'), rectSize) === 0) return toBox(rc);
  return GetWindowRect(hwnd, rc) ? toBox(rc) : null;
}

// Visible top-level windows, top-most first.
export function readWindows(skip = new Set()) {
  const out = [];
  for (const hwnd of enumWindows()) {
    if (skip.has(hwnd)) continue;
    if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) continue;
    const ex = Number(GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
    if (ex & WS_EX_TRANSPARENT) continue;                       // click-through overlays
    if ((ex & WS_EX_TOOLWINDOW) && !(ex & WS_EX_APPWINDOW)) continue;
    const cloaked = [0];
    if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, koffi.as(cloaked, 'int32 *'), 4) === 0 && cloaked[0]) continue;
    if (SHELL_CLASSES.has(className(hwnd))) continue;
    const r = windowRect(hwnd);
    if (!r || r.w < 120 || r.h < 60) continue;
    out.push({ id: hwnd, ...r });
  }
  return out;
}

export function readMonitorList() {
  return readMonitors().map(m => ({ ...toBox(m.monitor), work: toBox(m.work), primary: m.primary }));
}

export function idleSeconds() {
  const lii = { cbSize: 8, dwTime: 0 };
  if (!GetLastInputInfo(lii)) return 0;
  return (((GetTickCount() - lii.dwTime) >>> 0) / 1000);
}

export class Sensors {
  constructor({ onUpdate, onButtons = () => {}, log = console.log, skipWindows = new Set(), iconMode = null }) {
    this.onUpdate = onUpdate;
    this.onButtons = onButtons;
    this.log = log;
    this.skip = skipWindows;
    this.icons = new DesktopIcons(log, iconMode);
    this.cursor = { x: 0, y: 0, vx: 0, vy: 0 };
    this.last = null;
    this.buttons = 0;
    this.windows = [];
    this.fullscreen = new FullscreenGate();
    this.iconList = null;
    this.typing = null;
    this.uiaSpot = null;
    this.uiaAt = 0;
    this.timers = new PollTimers();
    this.running = false;
    this.rate = 'active';
    this.busy = true;
    this.movedAt = 0;
  }

  get iconSource() { return this.icons.source; }

  // A fresh renderer needs current state, not just future change events.
  // Never replay a click or persist this transient snapshot.
  snapshot(){
    return {cursor:{...this.cursor,buttons:this.buttons},idleSec:this.sentIdle??idleSeconds(),
      hour:this.sentHour??new Date().getHours(),windows:this.windows,icons:this.iconList??[],
      typing:this.typing,quiet:this.fullscreen.active};
  }

  start() {
    if(this.running)return;
    this.running=true;
    this.pollWindows();
    this.pollIcons();
    this.schedule();
  }

  stop() {
    this.running=false;
    this.timers.clear();
    this.icons.close();
  }

  // The pet asks for a slower heartbeat while she sleeps.
  setRate(rate) {
    if(rate!=='active'&&rate!=='sleep')return;
    if (rate === this.rate) return;
    this.rate = rate;
    this.schedule();
  }

  schedule() {
    if(!this.running)return;
    // A still cursor is polled lazily; the first movement speeds it back up,
    // so a lunge at the pet is still caught at full rate.
    const ms=pollIntervals(this.rate,this.busy);
    this.timers.update('cursor',ms.cursor,()=>this.pollCursor());
    this.timers.update('windows',ms.windows,()=>this.pollWindows());
    this.timers.update('icons',ms.icons,()=>this.pollIcons());
    this.timers.update('typing',ms.typing,()=>this.pollTyping());
  }

  pollCursor() {
    const p = {};
    if (!GetCursorPos(p)) return;
    const now = performance.now();
    const c = this.cursor;
    const moved = p.x !== c.x || p.y !== c.y;
    if (this.last) {
      const dt = Math.max(0.001, (now - this.last) / 1000);
      // Smoothed so a single jumpy sample does not read as a lunge.
      const vx = (p.x - c.x) / dt, vy = (p.y - c.y) / dt;
      c.vx += (vx - c.vx) * 0.5;
      c.vy += (vy - c.vy) * 0.5;
    }
    this.last = now;
    c.x = p.x; c.y = p.y;
    if (moved) this.movedAt = now;
    const busy = now - (this.movedAt || 0) < 1500;
    if (busy !== this.busy && this.rate !== 'sleep') { this.busy = busy; this.schedule(); }

    // Mouse buttons only, so a click near the pet can startle her.
    const buttons = (GetAsyncKeyState(VK_LBUTTON) & 0x8000 ? 1 : 0) | (GetAsyncKeyState(VK_RBUTTON) & 0x8000 ? 2 : 0);
    const consumed=this.onButtons(!!(buttons & 1), now, {x:p.x,y:p.y});
    const pressed = buttons & ~this.buttons;
    const changedButtons = buttons !== this.buttons;
    this.buttons = buttons;

    const idle = idleSeconds();
    const d = new Date();
    const hour = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
    // Nothing new to say: do not wake the overlay at all.
    const still = !moved && !changedButtons && Math.abs(c.vx) < 1 && Math.abs(c.vy) < 1 && this.sentIdle !== undefined
      && Math.abs(idle - this.sentIdle) < 1 && Math.abs(hour - this.sentHour) < 1 / 120;
    if (still) return;
    this.sentIdle = idle;
    this.sentHour = hour;
    this.onUpdate({ cursor: { ...c, buttons }, idleSec: idle, hour,
      click: (pressed & (consumed?2:3)) ? { x: p.x, y: p.y } : null });
  }

  pollWindows() {
    let list;
    try {
      list = readWindows(this.skip);
    } catch (e) {
      this.log(`окна: ${e.message}`);
      return;
    }
    const key = l => l.map(w => `${w.id}:${w.x},${w.y},${w.w},${w.h}`).join('|');
    const monitors = readMonitorList();
    const activeWindow = GetForegroundWindow();
    const foreground = list.find(w => w.id === activeWindow);
    const before = this.fullscreen.active;
    const quiet = this.fullscreen.sample(coversMonitor(foreground, monitors));
    const changed = key(list) !== key(this.windows);
    if (!changed && before === quiet) return;
    this.windows = list;
    this.onUpdate({ ...(changed ? { windows: list, monitors } : {}), quiet });
  }

  // Where UI Automation says the text box is, for applications that keep
  // their caret to themselves. Fed by the watcher process.
  setUiaSpot(spot) {
    this.uiaSpot = spot;
    this.uiaAt = Date.now();
  }

  // The caret moves as the user types, so a change here is also the signal
  // that writing is going on at all.
  pollTyping() {
    let spot = null;
    try {
      spot = readTyping(this.skip);
    } catch (e) {
      this.log(`каретка: ${e.message}`);
      return;
    }
    // Windows only reports a caret for classic applications. When it does
    // not, use the focused text box that UI Automation found.
    if ((!spot || spot.kind !== 'caret') && this.uiaSpot && Date.now() - this.uiaAt < 2000) {
      const area = this.uiaSpot.area;
      if (this.uiaSpot.kind === 'caret') spot = this.uiaSpot;
      else if (area && area.h <= 260) {
        // A one-line box: its top edge is the line she can walk along.
        spot = { kind: 'field', x: area.x + area.w / 2, y: area.y, h: 0, span: area.w / 2, area };
      } else if (area) {
        spot = { kind: 'window', area };
      }
    }
    const key = t => (t ? `${t.kind}:${t.x ?? ''},${t.y ?? ''},${t.area ? `${t.area.x},${t.area.y},${t.area.w},${t.area.h}` : ''}` : 'none');
    if (key(spot) === key(this.typing)) return;
    this.typing = spot;
    if (process.env.KAPI_DEBUG) {
      this.log(`набор: ${spot ? `${spot.kind} ${Math.round(spot.x ?? spot.area.x)},${Math.round(spot.y ?? spot.area.y)}` : 'нет'}`);
    }
    this.onUpdate({ typing: spot });
  }

  pollIcons() {
    const list = this.icons.read();
    if (list === null && this.iconList === null) return;
    const key = l => (l ? l.map(i => `${i.x},${i.y},${i.w}`).join('|') : 'none');
    if (key(list) === key(this.iconList)) return;
    this.iconList = list;
    this.onUpdate({ icons: list || [] });
  }
}
