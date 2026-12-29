// Preload script — bridge segura entre Node.js e Renderer
const { contextBridge } = require('electron');

// Expõe apenas informações de versão ao renderer (não expõe Node.js APIs)
contextBridge.exposeInMainWorld('electronAPI', {
    versions: {
        node: process.versions.node,
        chrome: process.versions.chrome,
        electron: process.versions.electron
    },
    isElectron: true
});
