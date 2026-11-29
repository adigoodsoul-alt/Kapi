// Where the user is writing right now.
//
// Windows tells us the text caret of the foreground thread through
// GetGUIThreadInfo: no keyboard state is read, only the rectangle of the
// blinking cursor. Classic Win32 apps (Notepad, Explorer, Office, CorelDRAW,
// dialogs) report it; Chromium-based apps (Chrome, VS Code, Telegram) draw
// their own caret and report none - for those we fall back to the rectangle
// of the focused control, which is enough to know which window to pester.

import koffi from 'koffi';
import { GetGUIThreadInfo, GetClientRect, GetWindowRect, ClientToScreen } from './win32.js';

const box = rc => ({ x: rc.left, y: rc.top, w: rc.right - rc.left, h: rc.bottom - rc.top });

function clientArea(hwnd) {
  const rc = {};
  if (!GetClientRect(hwnd, rc)) return null;
  const origin = { x: rc.left, y: rc.top };
  if (!ClientToScreen(hwnd, origin)) return null;
  return { x: origin.x, y: origin.y, w: rc.right - rc.left, h: rc.bottom - rc.top };
}

// { kind: 'caret', x, y, h, area } | { kind: 'window', area } | null
export function readTyping(skip = new Set()) {
  const info = { cbSize: koffi.sizeof('GUITHREADINFO'), flags: 0, rcCaret: {} };
  if (!GetGUIThreadInfo(0, info)) return null;
  if (skip.has(info.hwndActive) || skip.has(info.hwndFocus)) return null; // our own windows

  const rc = info.rcCaret;
  const h = rc.bottom - rc.top;
  if (info.hwndCaret && h > 2 && h < 200) {
    const p = { x: rc.left, y: rc.top };
    if (ClientToScreen(info.hwndCaret, p)) {
      return { kind: 'caret', x: p.x, y: p.y, h, area: clientArea(info.hwndCaret) };
    }
  }

  if (info.hwndFocus) {
    const rect = {};
    const area = clientArea(info.hwndFocus) || (GetWindowRect(info.hwndFocus, rect) ? box(rect) : null);
    if (area && area.w > 80 && area.h > 40) return { kind: 'window', area };
  }
  return null;
}
