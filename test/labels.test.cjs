'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
test('all five client labels remain distinct, draggable and legible against white text',()=>{
 const css=fs.readFileSync(path.join(__dirname,'../renderer/pet.html'),'utf8');
 const colors=new Set();
 for(const name of ['codex','claude','agy','antigravity','dsh']){
  const hex=css.match(new RegExp('\\.agent-'+name+'\\s*\\{\\s*--badge:\\s*#([0-9a-f]{6})'))[1];
  colors.add(hex);
  const levels=hex.match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  assert(1.05/(.05+levels[0]*.2126+levels[1]*.7152+levels[2]*.0722)>=4.5,name);
 }
 assert.equal(colors.size,5);
 assert.match(css,/#nametag\s*\{[^}]*color:\s*white;[^}]*background:\s*var\(--badge[^}]*-webkit-app-region:\s*drag;/);
});
