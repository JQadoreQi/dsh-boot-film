const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('bootFilm', {
  ready: () => ipcRenderer.send('film-ready'),
  started: () => ipcRenderer.send('film-started'),
  prep: () => ipcRenderer.send('film-prep'),
  done: () => ipcRenderer.send('film-done')
})
