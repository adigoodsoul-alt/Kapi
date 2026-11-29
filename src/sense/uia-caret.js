// Where the text cursor is in applications that do not give Windows a caret:
// Chrome, VS Code, Telegram and everything else built on Chromium or Qt.
// They expose it through UI Automation instead.
//
// This runs in its own process on purpose. UIA calls cross into the other
// application, and a busy or wedged app can make them take a long time; the
// pet's own process must never wait on that. The parent gets a message when
// there is something to report and can kill this one at any moment.
//
// Run it by hand to see what it finds:  node src/sense/uia-caret.js

import {
  koffi, guid, comCall, release, ComQueryInterface,
  CoInitializeEx, CoUninitialize, CoCreateInstance, GetLastInputInfo, GetTickCount,
} from './win32.js';
import {ComLifetime} from './com-lifetime.js';
import {UiaHeartbeat} from './uia-heartbeat.js';

const oleaut32 = koffi.load('oleaut32.dll');

const CLSID_CUIAutomation = guid('FF48DBA4-60EF-4201-AA87-54103EEF594E');
const IID_IUIAutomation = guid('30CBE57D-D9D0-452A-AB13-7AC5AC4825EE');
const IID_TextPattern2 = guid('506A921A-FCC9-409F-B23B-37EB74106872');

const UIA_TextPattern2Id = 10024;
const UIA_BoundingRectanglePropertyId = 30001;
const TextUnit_Character = 0;

// vtable slots
const AUTO_GetFocusedElement = 8;
const EL_GetCurrentPropertyValue = 10;
const EL_GetCurrentPattern = 16;
const TP2_GetCaretRange = 10;
const RANGE_ExpandToEnclosingUnit = 6;
const RANGE_GetBoundingRectangles = 10;

const P = {
  GetFocusedElement: koffi.proto('int32 __stdcall GetFocusedElement(void *self, _Out_ void **el)'),
  GetCurrentPattern: koffi.proto('int32 __stdcall GetCurrentPattern(void *self, int32 id, _Out_ void **pattern)'),
  GetCurrentPropertyValue: koffi.proto('int32 __stdcall GetCurrentPropertyValue(void *self, int32 id, _Out_ void *value)'),
  GetCaretRange: koffi.proto('int32 __stdcall GetCaretRange(void *self, _Out_ int32 *active, _Out_ void **range)'),
  ExpandToEnclosingUnit: koffi.proto('int32 __stdcall ExpandToEnclosingUnit(void *self, int32 unit)'),
  GetBoundingRectangles: koffi.proto('int32 __stdcall GetBoundingRectangles(void *self, _Out_ void **rects)'),
};

const SafeArrayAccessData = oleaut32.func('int32 __stdcall SafeArrayAccessData(void *psa, _Out_ void **data)');
const SafeArrayUnaccessData = oleaut32.func('int32 __stdcall SafeArrayUnaccessData(void *psa)');
const SafeArrayGetLBound = oleaut32.func('int32 __stdcall SafeArrayGetLBound(void *psa, uint32 dim, _Out_ int32 *bound)');
const SafeArrayGetUBound = oleaut32.func('int32 __stdcall SafeArrayGetUBound(void *psa, uint32 dim, _Out_ int32 *bound)');
const SafeArrayDestroy = oleaut32.func('int32 __stdcall SafeArrayDestroy(void *psa)');
const VariantClear = oleaut32.func('int32 __stdcall VariantClear(void *v)');

const failed = hr => hr < 0;

// A UIA rectangle list is a SAFEARRAY of doubles: left, top, width, height.
function readRects(psa) {
  const lo = [0], hi = [0], data = [null];
  if (failed(SafeArrayGetLBound(psa, 1, lo)) || failed(SafeArrayGetUBound(psa, 1, hi))) return [];
  if (failed(SafeArrayAccessData(psa, data)) || !data[0]) return [];
  const out = [];
  try {
    for (let i = lo[0]; i + 3 <= hi[0]; i += 4) {
      out.push([0, 1, 2, 3].map(k => koffi.decode(data[0], (i - lo[0] + k) * 8, 'double')));
    }
  } finally {
    SafeArrayUnaccessData(psa);
  }
  return out;
}

function idleSeconds() {
  const lii = { cbSize: 8, dwTime: 0 };
  if (!GetLastInputInfo(lii)) return 0;
  return ((GetTickCount() - lii.dwTime) >>> 0) / 1000;
}

let automation = null;
const apartment=new ComLifetime(()=>CoInitializeEx(null,0),CoUninitialize);

function connect() {
  apartment.open(); // multi-threaded; one initialization across reconnects
  const out = [null];
  const hr = CoCreateInstance(CLSID_CUIAutomation, null, 1 /* inproc */, IID_IUIAutomation, out);
  if (failed(hr) || !out[0]) throw new Error(`CoCreateInstance(UIAutomation): 0x${(hr >>> 0).toString(16)}`);
  automation = out[0];
}

// The caret of the focused element, or the box it sits in.
function read() {
  if (!automation) connect();
  const el = [null];
  if (failed(comCall(automation, AUTO_GetFocusedElement, P.GetFocusedElement, el)) || !el[0]) return null;
  try {
    const caret = caretOf(el[0]);
    if (caret) return caret;
    const box = boxOf(el[0]);
    // A field the size of the whole window tells us nothing useful.
    return box && box.w > 40 && box.h > 12 ? { kind: 'field', area: box } : null;
  } finally {
    release(el[0]);
  }
}

function caretOf(el) {
  const pattern = [null];
  if (failed(comCall(el, EL_GetCurrentPattern, P.GetCurrentPattern, UIA_TextPattern2Id, pattern)) || !pattern[0]) return null;
  const tp2 = [null], range = [null];
  try {
    if (failed(comCall(pattern[0], 0, ComQueryInterface, IID_TextPattern2, tp2)) || !tp2[0]) return null;
    const active = [0];
    if (failed(comCall(tp2[0], TP2_GetCaretRange, P.GetCaretRange, active, range)) || !range[0]) return null;
    // A caret is an empty range and has no rectangle of its own; widen it to
    // the character it sits on.
    comCall(range[0], RANGE_ExpandToEnclosingUnit, P.ExpandToEnclosingUnit, TextUnit_Character);
    const psa = [null];
    if (failed(comCall(range[0], RANGE_GetBoundingRectangles, P.GetBoundingRectangles, psa)) || !psa[0]) return null;
    let rects;
    try{rects=readRects(psa[0]);}
    finally{SafeArrayDestroy(psa[0]);}
    if (!rects.length) return null;
    const [x, y, w, h] = rects[0];
    if (!(h > 2 && h < 200)) return null;
    return { kind: 'caret', x: Math.round(x + w), y: Math.round(y), h: Math.round(h), area: boxOf(el) };
  } finally {
    release(range[0]);
    release(tp2[0]);
    release(pattern[0]);
  }
}

function boxOf(el) {
  const variant = Buffer.alloc(24);
  if (failed(comCall(el, EL_GetCurrentPropertyValue, P.GetCurrentPropertyValue, UIA_BoundingRectanglePropertyId, variant))) return null;
  try {
    const vt = variant.readUInt16LE(0);
    if (vt !== 0x2005) return null; // VT_ARRAY | VT_R8
    const psa = variant.readBigUInt64LE(8);
    if (!psa) return null;
    const rects = readRects(psa);
    if (!rects.length) return null;
    const [x, y, w, h] = rects[0];
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  } finally {
    VariantClear(variant);
  }
}

// --- loop -------------------------------------------------------------------

const send = msg => { if (process.send) process.send(msg); else console.log(JSON.stringify(msg)); };
const debug = process.argv.includes('--debug');
let failures = 0;
const heartbeat=new UiaHeartbeat();

function tick() {
  let spot = null;
  let active=true;
  try {
    // Nobody is typing: do not poke other applications for nothing.
    active=debug||idleSeconds()<20;
    spot = active ? read() : null;
    failures = 0;
    if (debug) {
      if (!automation) connect();
      const el = [null];
      const hr = comCall(automation, AUTO_GetFocusedElement, P.GetFocusedElement, el);
      send({ debug: { focusedHr: hr, hasElement: !!el[0], box: el[0] ? boxOf(el[0]) : null, idle: idleSeconds().toFixed(1) } });
      release(el[0]);
    }
  } catch (e) {
    spot = null;
    if (++failures <= 3) send({ error: String(e.message || e) });
    try { release(automation); } catch { /* already gone */ }
    automation = null;
  }
  if(heartbeat.shouldSend(active,performance.now())){
    const perf=process.env.KAPI_SELFTEST&&process.env.KAPI_PERF==='1'
      ?{ms:performance.now(),cpuUs:Object.values(process.cpuUsage()).reduce((a,b)=>a+b,0),
        rssMiB:process.memoryUsage.rss()/1048576}:undefined;
    send(perf?{spot,perf}:{spot});
  }
}

const timer=setInterval(tick, 250);
function cleanup(){
  clearInterval(timer);
  try{release(automation);}catch{}
  automation=null;
  apartment.close();
}
process.once('exit',cleanup);
if(process.send)process.once('disconnect',()=>process.exit(0));
tick();
