'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'../renderer',f),'utf8');
const light=hex=>hex.match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
 .reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],.05);
test('five client palettes keep contrast for label and bubble text and outline',()=>{
 const css=read('palette.css'),colors=new Set(),papers=new Set();
 for(const name of ['codex','claude','agy','antigravity','dsh']){
  const rule=css.match(new RegExp('\\.agent-'+name+'\\s*\\{([^}]+)'))[1];
  const [badge,paper,ink]=['badge','paper','ink'].map(k=>rule.match(new RegExp('--'+k+':\\s*#([0-9a-f]{6})'))[1]);
  colors.add(badge);papers.add(paper);
  assert(1.05/light(badge)>=4.5,name);
  assert(light(paper)/light(ink)>=4.5,name);
  assert(light(paper)/light(badge)>=3,name);
 }
 assert.equal(colors.size,5);assert.equal(papers.size,5);
 for(const html of ['pet.html','settings.html'])assert(read(html).includes('href="palette.css"'));
 const pet=read('pet.html');
 assert.match(pet,/#nametag\s*\{[^}]*color:\s*white;[^}]*background:\s*var\(--badge[^}]*-webkit-app-region:\s*drag;/);
 assert.match(pet,/#nametag\[hidden\]\s*\{[^}]*display:none[^}]*pointer-events:none/);
 assert.match(pet,/#bubble::after\s*\{[^}]*border-top: 8px solid var\(--badge\)/);
});
