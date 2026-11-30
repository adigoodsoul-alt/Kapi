// The only bridge between the windows and the main process.
const { contextBridge, ipcRenderer } = require('electron');

const on = channel => cb => ipcRenderer.on(channel, (_e, value) => cb(value));

contextBridge.exposeInMainWorld('kapi', {
  onInit: on('init'),
  onSense: on('sense'),
  onSprites: on('sprites'),
  onLayout: on('layout'),
  onDebug: on('debug'),
  onCancelCapture: on('cancel-capture'),
  onNativePress: on('native-press'),
  onNativeRelease: on('native-release'),
  hit: box => ipcRenderer.send('hit', box),      // where the pet is, for hit testing
  capture: on_ => ipcRenderer.send('capture', on_), // hold the mouse while dragging
  rate: rate => ipcRenderer.send('rate', rate),  // 'active' | 'sleep'
  log: msg => ipcRenderer.send('log', msg),      // so failures reach the console
  ready: () => ipcRenderer.send('ready'),
  memory: snapshot => ipcRenderer.send('brain-memory', snapshot),
  animationStats: delta => ipcRenderer.send('animation-stats', delta),
});
