const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('folio', {
  open: () => ipcRenderer.invoke('folio:open'),
  save: (token, text) => ipcRenderer.invoke('folio:save', token, text),
  prepareSave: (token, name, sources, as) => ipcRenderer.invoke('folio:prepare-save', token, name, sources, as),
  image: (token, src) => ipcRenderer.invoke('folio:image', token, src),
  confirm: () => ipcRenderer.invoke('folio:confirm'),
  print: (options) => ipcRenderer.invoke('folio:print', options || {}),
  onClose: (callback) => ipcRenderer.on('folio:close-request', () => callback()),
  close: () => ipcRenderer.send('folio:close-approved'),
});
