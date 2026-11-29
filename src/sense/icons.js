// Desktop icon rectangles, in physical screen pixels.
//
// Preferred: the documented shell COM path (ShellWindows -> desktop
// IShellBrowser -> IShellView -> IFolderView::GetItemPosition).
// Fallback: LVM_GETITEMRECT sent to the desktop SysListView32, which lives in
// explorer.exe and therefore needs a buffer inside that process.
// If both fail, the caller gets null and uses window shelves only.

import {
  koffi, guid, comCall, release, ComQueryInterface, POINT,
  CoInitializeEx, CoUninitialize, CoCreateInstance, CoTaskMemFree,
  FindWindowW, FindWindowExW, ClientToScreen, IsWindowVisible, enumWindows, className,
  GetWindowThreadProcessId, OpenProcess, CloseHandle, VirtualAllocEx, VirtualFreeEx,
  ReadProcessMemory, WriteProcessMemory, SendMessageTimeoutW,
} from './win32.js';
import {ComLifetime} from './com-lifetime.js';

const CLSID_ShellWindows = guid('9BA05972-F6A8-11CF-A442-00A0C90A8F39');
const IID_IShellWindows = guid('85CB6900-4D95-11CF-960C-0080C7F4EE85');
const IID_IServiceProvider = guid('6D5140C1-7436-11CE-8034-00AA006009FA');
const SID_STopLevelBrowser = guid('4C96BE40-915C-11CF-99D3-00AA004AE837');
const IID_IShellBrowser = guid('000214E2-0000-0000-C000-000000000046');
const IID_IFolderView = guid('CDE725B0-CCC9-4519-917E-325D72FAB4CE');
const IID_IFolderView2 = guid('1AF3A467-214F-4298-908E-06B03E0B39F9');

const P = {
  FindWindowSW: koffi.proto('int32 __stdcall FindWindowSW(void *self, void *loc, void *root, int cls, _Out_ int32 *hwnd, int opts, _Out_ void **disp)'),
  QueryService: koffi.proto('int32 __stdcall QueryService(void *self, void *sid, void *iid, _Out_ void **ppv)'),
  QueryActiveShellView: koffi.proto('int32 __stdcall QueryActiveShellView(void *self, _Out_ void **ppv)'),
  GetWindow: koffi.proto('int32 __stdcall OleGetWindow(void *self, _Out_ intptr *hwnd)'),
  ItemCount: koffi.proto('int32 __stdcall ItemCount(void *self, uint32 flags, _Out_ int32 *count)'),
  Item: koffi.proto('int32 __stdcall Item(void *self, int32 index, _Out_ void **pidl)'),
  GetItemPosition: koffi.proto('int32 __stdcall GetItemPosition(void *self, void *pidl, _Out_ POINT *pt)'),
  GetSpacing: koffi.proto('int32 __stdcall GetSpacing(void *self, _Out_ POINT *pt)'),
  GetViewModeAndIconSize: koffi.proto('int32 __stdcall GetViewModeAndIconSize(void *self, _Out_ int32 *mode, _Out_ int32 *size)'),
};

// vtable slots
const SW_FindWindowSW = 15;
const SP_QueryService = 3;
const SB_QueryActiveShellView = 15;
const OW_GetWindow = 3;
const FV_Item = 6, FV_ItemCount = 7, FV_GetItemPosition = 11, FV_GetSpacing = 12;
const FV2_GetViewModeAndIconSize = 36;

const SVGIO_ALLVIEW = 2;
const failed = hr => hr < 0;

function check(hr, what) {
  if (failed(hr)) throw new Error(`${what}: HRESULT 0x${(hr >>> 0).toString(16)}`);
}

class ComIcons {
  constructor() { this.view = null; this.fv = null; this.fv2 = null; this.listView = 0;
    this.apartment=new ComLifetime(()=>CoInitializeEx(null,2),CoUninitialize); }

  open() {
    this.apartment.open();
    const sw = [null], disp = [null], sp = [null], browser = [null], view = [null], fv = [null];
    try {
      check(CoCreateInstance(CLSID_ShellWindows, null, 0x17, IID_IShellWindows, sw), 'CoCreateInstance(ShellWindows)');
      const loc = Buffer.alloc(24), root = Buffer.alloc(24);
      loc.writeUInt16LE(3, 0);   // VT_I4
      loc.writeInt32LE(0, 8);    // CSIDL_DESKTOP
      const hwnd = [0];
      const hr = comCall(sw[0], SW_FindWindowSW, P.FindWindowSW, loc, root, 8 /* SWC_DESKTOP */, hwnd, 1 /* SWFO_NEEDDISPATCH */, disp);
      if (hr !== 0 || !disp[0]) throw new Error('ShellWindows не нашёл окно рабочего стола');
      check(comCall(disp[0], 0, ComQueryInterface, IID_IServiceProvider, sp), 'IServiceProvider');
      check(comCall(sp[0], SP_QueryService, P.QueryService, SID_STopLevelBrowser, IID_IShellBrowser, browser), 'IShellBrowser');
      check(comCall(browser[0], SB_QueryActiveShellView, P.QueryActiveShellView, view), 'IShellView');
      check(comCall(view[0], 0, ComQueryInterface, IID_IFolderView, fv), 'IFolderView');
      const defView = [0];
      check(comCall(view[0], OW_GetWindow, P.GetWindow, defView), 'IShellView::GetWindow');
      this.listView = FindWindowExW(defView[0], 0, 'SysListView32', null);
      if (!this.listView) throw new Error('нет SysListView32 внутри SHELLDLL_DefView');
      const fv2 = [null];
      if (!failed(comCall(fv[0], 0, ComQueryInterface, IID_IFolderView2, fv2))) this.fv2 = fv2[0];
      this.view = view[0]; view[0] = null;
      this.fv = fv[0]; fv[0] = null;
    } finally {
      [sw[0], disp[0], sp[0], browser[0], view[0], fv[0]].forEach(release);
    }
  }

  close() {
    [this.fv2, this.fv, this.view].forEach(p => { try { release(p); } catch { /* explorer gone */ } });
    this.view = this.fv = this.fv2 = null;
    this.listView=0;
    this.apartment.close();
  }

  read() {
    if (!this.fv) this.open();
    // ItemCount first: it fails loudly if explorer restarted under us, while
    // a stale window handle would just look like "icons are hidden".
    const count = [0];
    check(comCall(this.fv, FV_ItemCount, P.ItemCount, SVGIO_ALLVIEW, count), 'ItemCount');
    if (!IsWindowVisible(this.listView)) return []; // "show desktop icons" is off
    let icon = 48;
    if (this.fv2) {
      const mode = [0], size = [0];
      if (!failed(comCall(this.fv2, FV2_GetViewModeAndIconSize, P.GetViewModeAndIconSize, mode, size)) && size[0] >= 16 && size[0] <= 256) icon = size[0];
    }
    const origin = { x: 0, y: 0 };
    ClientToScreen(this.listView, origin);
    const out = [];
    for (let i = 0; i < count[0]; i++) {
      const pidl = [null];
      if (failed(comCall(this.fv, FV_Item, P.Item, i, pidl)) || !pidl[0]) continue;
      const pt = {};
      let hr;
      try{hr=comCall(this.fv, FV_GetItemPosition, P.GetItemPosition, pidl[0], pt);}
      finally{CoTaskMemFree(pidl[0]);}
      if (failed(hr)) continue;
      // GetItemPosition gives the icon image itself, not the whole cell
      // (checked against LVM_GETITEMRECT: cell 76x100, icon 48 at +14).
      out.push({ x: origin.x + pt.x, y: origin.y + pt.y, w: icon, h: icon });
    }
    return out;
  }
}

function findDesktopListView() {
  const inside = parent => {
    const def = FindWindowExW(parent, 0, 'SHELLDLL_DefView', null);
    return def ? FindWindowExW(def, 0, 'SysListView32', null) : 0;
  };
  let lv = inside(FindWindowW('Progman', null));
  if (lv) return lv;
  for (const h of enumWindows()) if (className(h) === 'WorkerW' && (lv = inside(h))) return lv;
  return 0;
}

class LvmIcons {
  read() {
    const lv = findDesktopListView();
    if (!lv) throw new Error('не найден SysListView32 рабочего стола');
    if (!IsWindowVisible(lv)) return [];
    const pid = [0];
    GetWindowThreadProcessId(lv, pid);
    const proc = OpenProcess(0x8 | 0x10 | 0x20, false, pid[0]); // VM_OPERATION | VM_READ | VM_WRITE
    if (!proc) throw new Error('OpenProcess(explorer) отказал');
    const mem = VirtualAllocEx(proc, 0, 4096, 0x3000, 0x04);
    try {
      if (!mem) throw new Error('VirtualAllocEx отказал');
      const res = [0];
      const send = (msg, wp, lp) => {
        if (!SendMessageTimeoutW(lv, msg, wp, lp, 0x2 /* ABORTIFHUNG */, 300, res)) throw new Error('рабочий стол не отвечает');
        return Number(res[0]);
      };
      const count = send(0x1004 /* LVM_GETITEMCOUNT */, 0, 0);
      const origin = { x: 0, y: 0 };
      ClientToScreen(lv, origin);
      const buf = Buffer.alloc(16), n = [0];
      const out = [];
      for (let i = 0; i < count; i++) {
        buf.fill(0);
        buf.writeInt32LE(1, 0); // LVIR_ICON
        WriteProcessMemory(proc, mem, buf, 16, n);
        if (!send(0x100e /* LVM_GETITEMRECT */, i, Number(mem))) continue;
        ReadProcessMemory(proc, mem, buf, 16, n);
        const l = buf.readInt32LE(0), t = buf.readInt32LE(4), r = buf.readInt32LE(8), b = buf.readInt32LE(12);
        // LVIR_ICON gives the whole icon cell; the image sits centred in it.
        const size = Math.max(16, Math.min(r - l, b - t - 4));
        out.push({ x: origin.x + l + Math.round((r - l - size) / 2), y: origin.y + t, w: size, h: size });
      }
      return out;
    } finally {
      if (mem) VirtualFreeEx(proc, mem, 0, 0x8000);
      CloseHandle(proc);
    }
  }
  close() {}
}

// Tries COM, then LVM, and sticks to the first that works. If the working
// one breaks (explorer restarted) or none works, tries again a minute later.
// `force` ('com' | 'lvm') checks one path by hand.
export class DesktopIcons {
  constructor(log = console.log, force = null) {
    this.log = (msg) => { if (msg !== this.lastLog) log((this.lastLog = msg)); };
    this.force = force;
    this.impl = null;
    this.source = 'none';
    this.retryAt = 0;
  }

  choose() {
    const all = { com: ComIcons, lvm: LvmIcons };
    const names = this.force ? [this.force] : ['com', 'lvm'];
    const reasons = [];
    for (const name of names) {
      const impl = new all[name]();
      try {
        const icons = impl.read();
        this.impl = impl;
        this.source = name;
        this.log(`ярлыки: ${name === 'com' ? 'COM (IFolderView)' : 'LVM_GETITEMRECT (буфер в explorer.exe)'}, найдено ${icons.length}`);
        return icons;
      } catch (e) {
        impl.close();
        reasons.push(`${name}: ${e.message}`);
      }
    }
    this.source = 'none';
    this.retryAt = Date.now() + 60_000;
    this.log(`ярлыки недоступны (${reasons.join('; ')}) — полки только из окон`);
    return null;
  }

  // Icon rects, or null when unavailable.
  read() {
    if (!this.impl) return Date.now() < this.retryAt ? null : this.choose();
    try {
      return this.impl.read();
    } catch (e) {
      this.impl.close();
      this.impl = null;
      this.source = 'none';
      this.log(`ярлыки: ${e.message}, переподключаюсь`);
      return null;
    }
  }
  close(){
    this.impl?.close();
    this.impl=null;this.source='none';this.retryAt=0;
  }
}
