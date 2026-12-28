'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('remiAPI', {
  onNametag: cb=>ipcRenderer.on('pet:nametag',(_,show)=>cb(show)),
  onFeel: cb=>ipcRenderer.on('pet:feel',(_,f)=>cb(f)),
  onPointer: cb => ipcRenderer.on('remi:point', (_, p) => cb(p)),
  onDisplay: cb => ipcRenderer.on('remi:display', () => cb()),
  onMotion: cb => ipcRenderer.on('remi:move', (_, p) => cb(p)),
  petMenu:()=>ipcRenderer.send('remi:petMenu'),
  passPointer: on=>ipcRenderer.send('remi:passPointer',on),
  dragBy: (x,y)=>ipcRenderer.send('remi:dragBy',x,y),
  rendererReady: () => ipcRenderer.send('remi:ready'),
  onUpdate: (cb) => ipcRenderer.on('remi:update', (_e, u) => cb(u)),
  onVisible: (cb) => ipcRenderer.on('remi:visible', (_e, visible) => cb(visible)),
  decide: (id, behavior) => ipcRenderer.send('remi:decide', { id, behavior }),
  focus: target => ipcRenderer.send('remi:focus',target),
  reportSize: (s) => ipcRenderer.send('remi:size', s),
});
