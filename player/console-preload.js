const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('bf', {
  init: () => ipcRenderer.invoke('console:init'),
  setCfg: (p) => ipcRenderer.invoke('console:setCfg', p),
  list: () => ipcRenderer.invoke('console:list'),
  payload: () => ipcRenderer.invoke('console:payload'),
  importData: (num, name, b64) => ipcRenderer.invoke('console:importData', { num, name, b64 }),
  clear: (num) => ipcRenderer.invoke('console:clear', num),
  update: (num, patch) => ipcRenderer.invoke('console:update', { num, patch }),
  pickFile: (num) => ipcRenderer.invoke('console:pickFile', num),
  pickDsh: () => ipcRenderer.invoke('console:pickDsh'),
  openSfx: () => ipcRenderer.invoke('console:openSfx'),
  shortcut: (takeOver) => ipcRenderer.invoke('console:shortcut', takeOver),
  close: () => ipcRenderer.invoke('win:close')
})
