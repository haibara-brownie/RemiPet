'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('prefs',{
 send:(op,value)=>ipcRenderer.invoke('prefs:command',op,value),
 watch:handler=>ipcRenderer.on('prefs:update',(_,data)=>handler(data))
});
