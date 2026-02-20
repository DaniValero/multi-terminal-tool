const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('terminal', {
    create: (options) => ipcRenderer.invoke('terminal:create', options),
    write: (termId, data) => ipcRenderer.send('terminal:write', { termId, data }),
    resize: (termId, cols, rows) => ipcRenderer.send('terminal:resize', { termId, cols, rows }),
    kill: (termId) => ipcRenderer.send('terminal:kill', { termId }),
    getShell: () => ipcRenderer.invoke('shell:get'),
    onData: (callback) => {
        ipcRenderer.on('terminal:data', (event, data) => callback(data));
    },
    onExit: (callback) => {
        ipcRenderer.on('terminal:exit', (event, data) => callback(data));
    }
});
