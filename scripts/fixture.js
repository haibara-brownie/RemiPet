'use strict';
// Non-character UI probe. No Cubism code or model is needed in public CI.
const box=document.querySelector('#stage');
box.style.cssText='display:grid;place-items:center;width:100%;height:100%;background:transparent';
const mark=document.createElement('div');
mark.style.cssText='color:white;background:#5e4c98;border-radius:20px;padding:18px;text-align:center;-webkit-app-region:drag';
mark.textContent='RemiPet · 验证包（无模型）';
box.replaceChildren(mark);
if(window.parent!==window)window.parent.postMessage({remiSample:'ready'},'*');
else window.remiAPI.rendererReady();
