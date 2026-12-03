const { contextBridge, ipcRenderer } = require('electron')

// What the "choose what to share" window can do: receive the list, pick one, or cancel.
contextBridge.exposeInMainWorld('picker', {
  onSources: cb => ipcRenderer.on('picker:sources', (_e, list) => cb(list)),
  choose: id => ipcRenderer.send('picker:choose', String(id)),
  cancel: () => ipcRenderer.send('picker:cancel')
})
