// Main process: the overlay window, the tray, the sensors, and reloading
// sprites when they change on disk.

// In an ESM main process `import ... from 'electron'` resolves to the npm
// package (which is just a path string), not to the built-in module.
// require() inside Electron gives the real thing.
import { createRequire } from 'node:module';
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, shell } = createRequire(import.meta.url)('electron');
import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';

import { loadSprites, formatProblems } from './render/manifest.js';
import { STATES } from './behavior/states.js';
import { repairPersonality } from './behavior/personality.js';
import { MemoryStore } from './behavior/memory-store.js';
import { normalizeMemory } from './behavior/brain.js';
import { Sensors, readMonitorList } from './sense/sensors.js';
import { CaretWatchdog } from './sense/caret-watchdog.js';
import { MouseCapture } from './sense/mouse-capture.js';
import { GetWindowRect, GetAsyncKeyState } from './sense/win32.js';
import {RecoveryBudget} from './render/recovery-budget.js';
import {resolveProfileSprites} from './render/profile-sprites.js';
import {StatsStore} from './render/stats-store.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let spritesDir = process.env.KAPI_SPRITES ? path.resolve(process.env.KAPI_SPRITES) : path.join(root, 'sprites');
// Switches for tests and for looking at things by hand; the tray is the
// interface for everything else.
const selfTest = Number(process.env.KAPI_SELFTEST || 0);
// Profile-migration smoke tests must not learn from the operator's mouse.
// Only an explicitly isolated selftest may opt into this mode.
const testNoContact=!!selfTest&&process.env.KAPI_TEST_NO_CONTACT==='1'&&
  process.argv.some(a=>a.startsWith('--user-data-dir='));
function sensorPayload(snap){
  if(!testNoContact)return snap;
  const {cursor,click,hover,...rest}=snap;
  return rest;
}
const packageInfo=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const releaseCandidate=packageInfo.kapiReleaseCandidate===true||packageInfo.kapiManagedProfile===true;
// RC must never pick up the installed 1.0 profile by default.
if(releaseCandidate&&!process.argv.some(a=>a==='--user-data-dir'||a.startsWith('--user-data-dir='))){
  const profile=path.join(app.getPath('appData'),'kapi-rc1');
  fs.mkdirSync(profile,{recursive:true});
  app.setPath('userData',profile);
}

let overlay = null, preview = null, tray = null, sensors = null, spriteWatcher = null;
const ownWindows = new Set(); // our own windows are not shelves
let sprites = null, version = 0, personality = null;
let memoryStore = null, memory = null;
let debug = !!process.env.KAPI_DEBUG, hitBox = null, lastCursor = null, ignoring = true;
const capture = new MouseCapture();
let watcher = null, watcherTimer = null, watchTyping = !process.env.KAPI_NO_UIA, hovering = false;
let overlayReady = false, previewReady = false;
let quiet = false;
let quitting=false;
let statsStore=null;

// --- installed copy ----------------------------------------------------------

// Installed into Program Files, the sprite folder there is read-only for the
// user. Keep a copy in the profile instead: it can be redrawn without
// administrator rights, it survives updates, and hot reload still works.
function resolveSpritesDir() {
  if (process.env.KAPI_SPRITES || !app.isPackaged) return spritesDir;
  return resolveProfileSprites(spritesDir,app.getPath('userData'),console.log,
    releaseCandidate?packageInfo.kapiPreviousSpriteFingerprint:null,
    releaseCandidate?packageInfo.kapiPriorRC3Fingerprint:null);
}

// Start with Windows, once, on the first run after installation. If the user
// turns it off in the tray afterwards, we never turn it back on.
function setupAutostart() {
  if (!app.isPackaged||selfTest||releaseCandidate) return;
  const flag = path.join(app.getPath('userData'), 'autostart.json');
  if (fs.existsSync(flag)) return;
  try {
    app.setLoginItemSettings({ openAtLogin: true });
    fs.writeFileSync(flag, JSON.stringify({ enabledOnFirstRun: new Date().toISOString() }, null, 2));
    console.log('автозапуск при входе в Windows включён');
  } catch (e) {
    console.log(`автозапуск включить не удалось: ${e.message}`);
  }
}

// --- personality ------------------------------------------------------------

function loadPersonality() {
  const file = path.join(app.getPath('userData'), 'personality.json');
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { /* first run */ }
  const { personality: fresh, repaired } = repairPersonality(saved);
  if (!repaired) return fresh;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(fresh, null, 2));
  } catch (e) {
    console.log(`личность не сохранилась (${e.message}) — в следующий раз будет другая`);
  }
  return fresh;
}

// --- sprites ----------------------------------------------------------------

function reloadSprites(quiet = false) {
  sprites = loadSprites(spritesDir, STATES);
  version++;
  if (!quiet) console.log(formatProblems(sprites.problems));
  const payload = spritePayload();
  for (const w of [overlay, preview]) w?.webContents.send('sprites', payload);
}

function spritePayload() {
  return { set: sprites, baseUrl: pathToFileURL(spritesDir).href.replace(/\/$/,''), version };
}

function protectLocalWindow(win){
  const contents=win.webContents;
  contents.setWindowOpenHandler(()=>({action:'deny'}));
  for(const name of ['will-navigate','will-redirect','will-attach-webview'])
    contents.on(name,event=>event.preventDefault());
  contents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  contents.session.setPermissionCheckHandler(()=>false);
}

function watchSprites() {
  spriteWatcher?.close();
  try {
    let timer = null;
    spriteWatcher = fs.watch(spritesDir, () => {
      clearTimeout(timer);
      timer = setTimeout(() => reloadSprites(), 200);
    });
  } catch {
    console.log(`папка ${spritesDir} не отслеживается — перезапустите после правки спрайтов`);
  }
}

// --- overlay ----------------------------------------------------------------

function virtualBounds() {
  const mons = readMonitorList();
  const x = Math.min(...mons.map(m => m.x)), y = Math.min(...mons.map(m => m.y));
  return { x, y, w: Math.max(...mons.map(m => m.x + m.w)) - x, h: Math.max(...mons.map(m => m.y + m.h)) - y };
}

function hwndOf(win) {
  return Number(win.getNativeWindowHandle().readBigUInt64LE(0));
}

// What the window really got: Windows may refuse the size we asked for.
function realBounds(win) {
  const rc = {};
  if (GetWindowRect(hwndOf(win), rc)) return { x: rc.left, y: rc.top, w: rc.right - rc.left, h: rc.bottom - rc.top };
  const b = win.getBounds();
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

function placeOverlay() {
  const v = virtualBounds();
  const dip = screen.screenToDipRect(null, { x: v.x, y: v.y, width: v.w, height: v.h });
  overlay.setBounds(dip);
  const real = realBounds(overlay);
  if (real.w < v.w || real.h < v.h) {
    console.log(`оверлей меньше рабочего стола: ${real.w}x${real.h} вместо ${v.w}x${v.h} — сцена берёт реальные границы`);
  }
  return { monitors: readMonitorList(), overlay: real };
}

function createOverlay() {
  overlay = new BrowserWindow({
    transparent: true,
    frame: false,
    resizable: true,      // a fixed-size window gets squeezed onto one monitor
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(root, 'src', 'preload.cjs'),
      backgroundThrottling: false,
      nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false,
    },
  });
  protectLocalWindow(overlay);
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setIgnoreMouseEvents(true);
  const win=overlay,budget=new RecoveryBudget();
  let visible=false,loaded=false,initialized=false,retryTimer=null;
  overlay.webContents.on('render-process-gone', () => {
    capture.set(false);
    hitBox = null;
    overlayReady = false;
    ignoring = true;
    hovering=false;
    initialized=loaded=false;
    if (win.isDestroyed()||quitting) return;
    win.setIgnoreMouseEvents(true);
    win.hide();
    if(retryTimer!==null)return;
    if(!budget.take()){
      console.error('оверлей: предел перезапусков, требуется перезапуск приложения');
      return;
    }
    console.log('оверлей: восстановление после завершения renderer');
    retryTimer=setTimeout(()=>{
      retryTimer=null;
      if(!quitting&&!win.isDestroyed())win.loadFile(path.join(root,'src','overlay','index.html')).catch(e=>console.error('оверлей: '+e.message));
    },500);
  });
  // ready-to-show can arrive before module scripts finish loading.
  // Send init only after both the native window and renderer are ready.
  const initialize = () => {
    if (!visible || !loaded || initialized || overlay.isDestroyed()) return;
    initialized = true;
    if(!quiet||selfTest)overlay.showInactive();
    const layout = placeOverlay();
    overlay.webContents.send('init', {
      personality, memory, seed: selfTest ? 1 : Math.floor(Math.random() * 2 ** 32), debug,
      sprites: spritePayload(), ...layout,
    });
    ownWindows.add(hwndOf(overlay));
    sensors.start();
    overlay.webContents.send('sense',sensorPayload(sensors.snapshot()));
    startCaretWatcher();
  };
  overlay.once('ready-to-show', () => {
    visible = true;
    initialize();
  });
  overlay.webContents.on('did-finish-load', () => {
    loaded = true;
    initialize();
  });
  overlay.loadFile(path.join(root, 'src', 'overlay', 'index.html'));

  const relayout = () => {
    if (!overlay || overlay.isDestroyed()) return;
    overlay.webContents.send('layout', placeOverlay());
  };
  for (const e of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(e, relayout);
  win.once('closed',()=>{
    clearTimeout(retryTimer);
    for(const e of ['display-added','display-removed','display-metrics-changed'])screen.removeListener(e,relayout);
  });
}

// Let the mouse through everywhere except the pet herself. Checked both when
// the cursor moves and when she moves, so a still cursor she walked away
// from stops holding the mouse.
function updateMousePass(cursor = lastCursor) {
  if(testNoContact)return;
  if (quiet) {
    if (cursor) lastCursor = cursor;
    return;
  }
  if (!cursor) return;
  lastCursor = cursor;
  // Her box breathes with the animation by a pixel or two. Without some
  // stickiness the capture flickers on and off at the edge every frame, and
  // a click lands in the window underneath instead of on her.
  const slack = ignoring ? 0 : 10;
  const over = hitBox && cursor.x >= hitBox.x - slack && cursor.x <= hitBox.x + hitBox.w + slack
    && cursor.y >= hitBox.y - slack && cursor.y <= hitBox.y + hitBox.h + slack;
  if (!overlay || overlay.isDestroyed()) return;
  if (over !== hovering) {
    hovering = over;
    overlay.webContents.send('sense', { hover: over }); // she notices the hand
  }
  const ignore = !(over || capture.active);
  if (ignore === ignoring) return;
  ignoring = ignore;
  overlay.setIgnoreMouseEvents(ignore);
  if (debug) console.log(`мышь: ${ignore ? 'сквозь' : 'ловим'} (курсор ${cursor.x},${cursor.y}, рамка ${hitBox ? `${hitBox.x},${hitBox.y} ${hitBox.w}x${hitBox.h}` : 'нет'})`);
}

function setQuiet(next) {
  if (quiet === next || !overlay || overlay.isDestroyed()) return;
  quiet = next;
  capture.set(false);
  hitBox = null;
  hovering = false;
  ignoring = true;
  overlay.setIgnoreMouseEvents(true);
  overlay.webContents.send('cancel-capture');
  overlay.webContents.send('sense', { quiet, hover: false });
  if (quiet) {
    // Keep the simulation alive, but do not paint over a game or film.
    // Smoke tests use an isolated profile and must render a frame even
    // if the host happens to have a fullscreen foreground application.
    if (!selfTest) overlay.hide();
  } else if (!selfTest && !overlay.webContents.isCrashed()) overlay.showInactive();
}

// --- where the user is typing ------------------------------------------------

// Chromium and Qt applications keep their caret to themselves and only show
// the text box through UI Automation. Those calls reach into the other
// application and can be slow, so they live in their own process: if it
// wedges, the pet does not notice.
function startCaretWatcher() {
  if (!watchTyping) return;
  watcher ??= new CaretWatchdog({
    spawn: () => fork(path.join(root, 'src', 'sense', 'uia-caret.js'), [], {
      execPath: process.execPath,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    }),
    onSpot: spot => sensors?.setUiaSpot(spot),
  });
  watcher.setEnabled(true);
  watcherTimer ??= setInterval(() => watcher.tick(), 1000);
}

function stopCaretWatcher() {
  clearInterval(watcherTimer);
  watcherTimer = null;
  watcher?.setEnabled(false);
}

// --- preview ----------------------------------------------------------------

function openPreview() {
  if (preview && !preview.isDestroyed()) { preview.focus(); return; }
  previewReady = false;
  preview = new BrowserWindow({
    width: 1100, height: 760, title: 'Kapi — анимации',
    backgroundColor: '#14171c',
    webPreferences: { preload: path.join(root, 'src', 'preload.cjs'), backgroundThrottling: !selfTest,
      nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false },
  });
  protectLocalWindow(preview);
  preview.setMenuBarVisibility(false);
  preview.webContents.on('render-process-gone', () => { previewReady = false; });
  preview.webContents.once('did-finish-load', () => {
    ownWindows.add(hwndOf(preview));
    preview.webContents.send('sprites', spritePayload());
  });
  preview.loadFile(path.join(root, 'src', 'preview', 'index.html'));
  const handle=hwndOf(preview);
  preview.on('closed', () => { ownWindows.delete(handle);preview = null; });
}

// --- tray -------------------------------------------------------------------

// Nearest-neighbour scale of the first frame of an animation, so the tray
// icon is the pet herself and not a blurry smudge.
function trayIcon() {
  const anim = sprites?.animations?.idle_calm || Object.values(sprites?.animations || {}).find(a => a.file);
  const size = 32;
  const out = Buffer.alloc(size * size * 4);
  let src = null, sw = 0, sh = 0;
  if (anim) {
    try {
      const img = nativeImage.createFromPath(path.join(spritesDir, anim.file));
      const s = img.getSize();
      if (s.width) {
        const frame = img.crop({ x: 0, y: 0, width: anim.frameW, height: anim.frameH });
        src = frame.toBitmap();
        sw = anim.frameW; sh = anim.frameH;
      }
    } catch { /* fall through to the drawn blob */ }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      if (src) {
        const k = Math.max(sw, sh) / size;
        const sx = Math.floor((x - size / 2) * k + sw / 2), sy = Math.floor((y - size) * k + sh);
        if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) continue;
        src.copy(out, i, (sy * sw + sx) * 4, (sy * sw + sx) * 4 + 4);
      } else {
        // No sprites yet: a plain brown lump, still recognisable in the tray.
        const dx = (x - 16) / 14, dy = (y - 18) / 10;
        if (dx * dx + dy * dy > 1) continue;
        out[i] = 90; out[i + 1] = 130; out[i + 2] = 190; out[i + 3] = 255; // BGRA
      }
    }
  }
  return nativeImage.createFromBitmap(out, { width: size, height: size });
}

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Предпросмотр анимаций', click: openPreview },
    {
      label: 'Показывать полки', type: 'checkbox', checked: debug,
      click: item => { debug = item.checked; overlay?.webContents.send('debug', debug); },
    },
    {
      // Reading the caret out of Chromium and Qt apps switches on their
      // accessibility interface; turn this off if they feel heavier.
      label: 'Следить за набором текста', type: 'checkbox', checked: watchTyping,
      click: item => { watchTyping = item.checked; watchTyping ? startCaretWatcher() : stopCaretWatcher(); },
    },
    {
      label: 'Запускать при входе в Windows', type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: item => app.setLoginItemSettings({ openAtLogin: item.checked }),
    },
    { label: 'Открыть папку спрайтов', click: () => shell.openPath(spritesDir) },
    { type: 'separator' },
    { label: 'Выход', click: () => app.quit() },
  ]);
}

// The menu opens only while B is held down, so a stray click on the tray icon
// does nothing. One key state is read, at the moment of the click and only
// then - no hook, no polling, nothing else is ever looked at.
const VK_B = 0x42;
const holdingB = () => (GetAsyncKeyState(VK_B) & 0x8000) !== 0;

function buildTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip('Kapi — капибара на рабочем столе\nМеню: зажмите B и щёлкните по значку');
  const open = () => {
    const b = holdingB();
    if (debug) console.log(`значок в трее: щелчок, B ${b ? 'зажата — открываю меню' : 'не зажата — не реагирую'}`);
    if (b) tray.popUpContextMenu(trayMenu());
  };
  tray.on('click', open);
  tray.on('right-click', open);
  tray.on('double-click', open);
}

// --- start ------------------------------------------------------------------

// One capybara per computer: the shortcut and the autostart entry must not
// pile up copies of her.
if (!app.requestSingleInstanceLock()) {
  console.log('капибара уже запущена');
  app.quit();
}

app.whenReady().then(() => {
  if(selfTest)console.log('selftest packaged='+app.isPackaged+' version='+app.getVersion());
  if(testNoContact)console.log('selftest contact disabled');
  spritesDir = resolveSpritesDir();
  setupAutostart();
  personality = loadPersonality();
  memoryStore = new MemoryStore(path.join(app.getPath('userData'), 'brain-memory.json'));
  memory = memoryStore.load();
  console.log(`личность: ${Object.entries(personality).filter(([k]) => k !== 'seed').map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log(`спрайты: ${spritesDir}`);
  reloadSprites();
  watchSprites();
  createOverlay();
  buildTray();
  if (process.env.KAPI_PREVIEW) openPreview();

  sensors = new Sensors({
    skipWindows: ownWindows,
    iconMode: process.env.KAPI_ICONS || null,
    onButtons: (leftDown, now, point) => {
      if(testNoContact)return false;
      const live=overlayReady&&!quiet&&overlay&&!overlay.isDestroyed()&&!overlay.webContents.isCrashed();
      const inside=hitBox&&point.x>=hitBox.x+12&&point.x<=hitBox.x+hitBox.w-12&&
        point.y>=hitBox.y+12&&point.y<=hitBox.y+hitBox.h-12;
      const released=capture.leftDown===true&&!leftDown;
      if(capture.pressEdge(leftDown,!!(live&&!ignoring&&hovering&&inside))){
        overlay.webContents.send('native-press',point);
        updateMousePass(point);
      }
      const consumed=capture.active;
      if(released&&capture.active){
        capture.set(false);
        if(live)overlay.webContents.send('native-release',point);
        updateMousePass(point);
      }else if(capture.sample(leftDown,now)){
        if(live)overlay.webContents.send('native-release',point);
        updateMousePass(point);
      }
      return consumed;
    },
    onUpdate: snap => {
      if (typeof snap.quiet === 'boolean') setQuiet(snap.quiet);
      if (snap.cursor) updateMousePass(snap.cursor);
      if (overlay && !overlay.isDestroyed()&&!overlay.webContents.isCrashed()) overlay.webContents.send('sense', sensorPayload(snap));
    },
  });
  ipcMain.on('hit', (e, box) => {
    if (quiet || e.sender !== overlay?.webContents || !box ||
        ![box.x, box.y, box.w, box.h].every(Number.isFinite) || box.w < 0 || box.h < 0) return;
    if (debug && (!hitBox || Math.abs(box.x - hitBox.x) > 40)) console.log(`рамка капибары: ${box.x},${box.y} ${box.w}x${box.h}`);
    hitBox = box;
    updateMousePass();
  });
  ipcMain.on('capture', (e, on) => {
    if (testNoContact || quiet || e.sender !== overlay?.webContents || typeof on !== 'boolean') return;
    capture.set(on);
    updateMousePass();
  });
  ipcMain.on('brain-memory', (e, snapshot) => {
    if (e.sender !== overlay?.webContents) return;
    if(memoryStore.save(snapshot))memory=normalizeMemory(snapshot);
  });
  ipcMain.on('animation-stats',(e,delta)=>{
    if(e.sender!==overlay?.webContents)return;
    statsStore??=new StatsStore(app.getPath('userData'));
    statsStore.save(delta,Object.keys(sprites?.animations??{}));
  });
  ipcMain.on('rate', (e, rate) => {if(e.sender===overlay?.webContents)sensors?.setRate(rate);});
  ipcMain.on('log', (_e, msg) => console.log(String(msg).slice(0, 2000)));
  ipcMain.on('ready', e => {
    if (e.sender === overlay?.webContents) overlayReady = true;
    if (e.sender === preview?.webContents) previewReady = true;
  });

  if (selfTest) {
    // Benchmark only in a bounded selftest. Electron samples CPU itself;
    // no process-table inspection or external performance service.
    let perfTimer=null;
    const deadline = Date.now() + 20000;
    const ready = setInterval(() => {
      if (overlayReady && (!process.env.KAPI_PREVIEW || previewReady)) {
        clearInterval(ready);
        if(process.env.KAPI_PERF==='1'){
          const sample=()=>{
            const m=app.getAppMetrics();
            const sum=f=>m.reduce((n,p)=>n+f(p),0);
            console.log('PERF '+JSON.stringify({
              logicalCPU:os.cpus().length,processes:m.length,pids:m.map(p=>p.pid),
              cpuPercentSum:sum(p=>p.cpu.percentCPUUsage),
              workingMiB:sum(p=>p.memory.workingSetSize)/1024,
              privateMiB:sum(p=>p.memory.privateBytes??0)/1024,
              gpuProcessCPU:sum(p=>p.type==='GPU'?p.cpu.percentCPUUsage:0),
              uia:{alive:!!watcher?.child?.pid&&!watcher.stopping,
                included:m.some(p=>p.pid===watcher?.child?.pid),
                heartbeats:watcher?.heartbeats??0,perf:watcher?.perf??null}
            }));
          };
          app.getAppMetrics(); // prime the delta-based CPU sampler
          perfTimer=setInterval(sample,2000);
        }
        // Isolated test only: force a real renderer loss, then require a
        // fresh first-frame acknowledgement before declaring success.
        if(process.env.KAPI_TEST_RENDERER_CRASH==='1'){
          setTimeout(()=>{
            console.log('selftest: forced renderer loss');
            overlayReady=false;
            overlay.webContents.forcefullyCrashRenderer();
          },500);
        }
        setTimeout(() => {
          clearInterval(perfTimer);
          if (overlayReady && (!process.env.KAPI_PREVIEW || previewReady)) console.log('selftest ok');
          else console.error('selftest failed: renderer lost after readiness');
          app.quit();
        }, selfTest * 1000);
      } else if (Date.now() >= deadline) {
        clearInterval(ready);
        console.error(`selftest failed: overlay=${overlayReady}, preview=${previewReady}`);
        app.quit();
      }
    }, 100);
  }
});

app.on('window-all-closed', () => { /* the tray keeps her alive */ });
app.on('before-quit', () => {
  quitting=true;
  sensors?.stop();
  spriteWatcher?.close();
  stopCaretWatcher();
});
