// Win32 bindings through koffi. Read-only calls only: cursor, idle time,
// window geometry, monitors, desktop icon positions.

import koffi from 'koffi';

const user32 = koffi.load('user32.dll');
const kernel32 = koffi.load('kernel32.dll');
const dwmapi = koffi.load('dwmapi.dll');
const ole32 = koffi.load('ole32.dll');

export const POINT = koffi.struct('POINT', { x: 'int32', y: 'int32' });
export const RECT = koffi.struct('RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
koffi.struct('LASTINPUTINFO', { cbSize: 'uint32', dwTime: 'uint32' });
koffi.struct('GUITHREADINFO', {
  cbSize: 'uint32', flags: 'uint32',
  hwndActive: 'intptr', hwndFocus: 'intptr', hwndCapture: 'intptr',
  hwndMenuOwner: 'intptr', hwndMoveSize: 'intptr', hwndCaret: 'intptr',
  rcCaret: 'RECT',
});
koffi.struct('MONITORINFO', { cbSize: 'uint32', rcMonitor: 'RECT', rcWork: 'RECT', dwFlags: 'uint32' });

const EnumWindowsProc = koffi.proto('bool __stdcall EnumWindowsProc(intptr hwnd, intptr lParam)');
const MonitorEnumProc = koffi.proto('bool __stdcall MonitorEnumProc(intptr hmon, intptr hdc, RECT *rc, intptr lParam)');

export const GetCursorPos = user32.func('bool __stdcall GetCursorPos(_Out_ POINT *p)');
// Mouse buttons only (VK_LBUTTON, VK_RBUTTON) - never keyboard keys.
export const GetAsyncKeyState = user32.func('int16 __stdcall GetAsyncKeyState(int vk)');
export const GetLastInputInfo = user32.func('bool __stdcall GetLastInputInfo(_Inout_ LASTINPUTINFO *lii)');
export const GetTickCount = kernel32.func('uint32 __stdcall GetTickCount()');

const EnumWindows = user32.func('bool __stdcall EnumWindows(EnumWindowsProc *cb, intptr lParam)');
export const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(intptr hwnd)');
export const IsIconic = user32.func('bool __stdcall IsIconic(intptr hwnd)');
export const GetWindowLongPtrW = user32.func('intptr __stdcall GetWindowLongPtrW(intptr hwnd, int index)');
export const GetClassNameW = user32.func('int __stdcall GetClassNameW(intptr hwnd, _Out_ uint16 *buf, int max)');
export const GetWindowRect = user32.func('bool __stdcall GetWindowRect(intptr hwnd, _Out_ RECT *rc)');
export const GetForegroundWindow = user32.func('intptr __stdcall GetForegroundWindow()');
export const GetClientRect = user32.func('bool __stdcall GetClientRect(intptr hwnd, _Out_ RECT *rc)');
// Caret position of the foreground thread - no keyboard state, just where
// the text cursor sits.
export const GetGUIThreadInfo = user32.func('bool __stdcall GetGUIThreadInfo(uint32 tid, _Inout_ GUITHREADINFO *info)');
export const FindWindowW = user32.func('intptr __stdcall FindWindowW(str16 cls, str16 title)');
export const FindWindowExW = user32.func('intptr __stdcall FindWindowExW(intptr parent, intptr after, str16 cls, str16 title)');
export const ClientToScreen = user32.func('bool __stdcall ClientToScreen(intptr hwnd, _Inout_ POINT *p)');
export const GetWindowThreadProcessId = user32.func('uint32 __stdcall GetWindowThreadProcessId(intptr hwnd, _Out_ uint32 *pid)');
export const SendMessageTimeoutW = user32.func('intptr __stdcall SendMessageTimeoutW(intptr hwnd, uint32 msg, uintptr wp, intptr lp, uint32 flags, uint32 timeout, _Out_ uintptr *result)');
const EnumDisplayMonitors = user32.func('bool __stdcall EnumDisplayMonitors(intptr hdc, RECT *clip, MonitorEnumProc *cb, intptr lParam)');
const GetMonitorInfoW = user32.func('bool __stdcall GetMonitorInfoW(intptr hmon, _Inout_ MONITORINFO *mi)');

export const DwmGetWindowAttribute = dwmapi.func('int32 __stdcall DwmGetWindowAttribute(intptr hwnd, uint32 attr, _Out_ void *value, uint32 size)');

export const OpenProcess = kernel32.func('intptr __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)');
export const CloseHandle = kernel32.func('bool __stdcall CloseHandle(intptr h)');
export const VirtualAllocEx = kernel32.func('uintptr __stdcall VirtualAllocEx(intptr proc, uintptr addr, size_t size, uint32 type, uint32 protect)');
export const VirtualFreeEx = kernel32.func('bool __stdcall VirtualFreeEx(intptr proc, uintptr addr, size_t size, uint32 type)');
export const ReadProcessMemory = kernel32.func('bool __stdcall ReadProcessMemory(intptr proc, uintptr addr, _Out_ void *buf, size_t size, _Out_ size_t *read)');
export const WriteProcessMemory = kernel32.func('bool __stdcall WriteProcessMemory(intptr proc, uintptr addr, void *buf, size_t size, _Out_ size_t *written)');

export const CoInitializeEx = ole32.func('int32 __stdcall CoInitializeEx(void *reserved, uint32 flags)');
export const CoUninitialize = ole32.func('void __stdcall CoUninitialize()');
export const CoCreateInstance = ole32.func('int32 __stdcall CoCreateInstance(void *clsid, void *outer, uint32 ctx, void *iid, _Out_ void **ppv)');
export const CoTaskMemFree = ole32.func('void __stdcall CoTaskMemFree(void *p)');

export const GWL_EXSTYLE = -20;
export const WS_EX_TOOLWINDOW = 0x80;
export const WS_EX_TRANSPARENT = 0x20;
export const WS_EX_APPWINDOW = 0x40000;
export const DWMWA_EXTENDED_FRAME_BOUNDS = 9;
export const DWMWA_CLOAKED = 14;

export function className(hwnd) {
  const buf = new Uint16Array(64);
  const n = GetClassNameW(hwnd, buf, buf.length);
  return String.fromCharCode(...buf.subarray(0, n));
}

// Top-level windows, top-most first.
export function enumWindows() {
  const list = [];
  EnumWindows(hwnd => { list.push(hwnd); return true; }, 0);
  return list;
}

// Physical-pixel monitor and work-area rectangles.
export function monitors() {
  const list = [];
  EnumDisplayMonitors(0, null, hmon => {
    const mi = { cbSize: koffi.sizeof('MONITORINFO'), rcMonitor: {}, rcWork: {}, dwFlags: 0 };
    if (GetMonitorInfoW(hmon, mi)) list.push({ monitor: mi.rcMonitor, work: mi.rcWork, primary: !!(mi.dwFlags & 1) });
    return true;
  }, 0);
  return list;
}

export function guid(str) {
  const h = str.replace(/[{}-]/g, '');
  const b = Buffer.alloc(16);
  b.writeUInt32LE(parseInt(h.slice(0, 8), 16), 0);
  b.writeUInt16LE(parseInt(h.slice(8, 12), 16), 4);
  b.writeUInt16LE(parseInt(h.slice(12, 16), 16), 6);
  for (let i = 0; i < 8; i++) b[8 + i] = parseInt(h.slice(16 + i * 2, 18 + i * 2), 16);
  return b;
}

// Call method #index of a COM interface pointer through its vtable.
export function comCall(obj, index, proto, ...args) {
  const vtbl = koffi.decode(obj, 'void *');
  const fn = koffi.decode(vtbl, index * koffi.sizeof('void *'), 'void *');
  return koffi.call(fn, proto, obj, ...args);
}

export const ComRelease = koffi.proto('uint32 __stdcall ComRelease(void *self)');
export const ComQueryInterface = koffi.proto('int32 __stdcall ComQueryInterface(void *self, void *iid, _Out_ void **ppv)');

export function release(obj) {
  if (obj) comCall(obj, 2, ComRelease);
}

export { koffi };
