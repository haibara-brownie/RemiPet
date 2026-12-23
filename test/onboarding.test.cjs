'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {needsWelcome,markShown,interactive,present}=require('../backend/onboarding');

function profile(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'remipet-welcome-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return dir;
}

test('closing a first visit without choices leaves a marker, never a legacy configuration',t=>{
 const data=profile(t);
 assert(needsWelcome(data));
 markShown(data);
 assert(!needsWelcome(data));
 assert.deepEqual(fs.readdirSync(data),['welcome.json']);
 fs.writeFileSync(path.join(data,'welcome.json'),'{');
 assert(needsWelcome(data));
 markShown(data);assert(!needsWelcome(data));
});

test('upgrades preserve previous layouts, explicit all-off and unreadable configuration',t=>{
 const data=profile(t),file=path.join(data,'config.json');
 for(const value of ['{}','{"connections":{"agy":false},"agents":{"agy":false}}','{"scale":0.65}','{"allHidden":true}','{']){
  fs.writeFileSync(file,value);
  assert(!needsWelcome(data));
  assert.equal(fs.readFileSync(file,'utf8'),value);
 }
});

test('login, restore and explicit background launches do not consume a first visit',()=>{
 const normal=['RemiPet'],mac=flags=>({getLoginItemSettings:()=>flags});
 assert(interactive(mac({}),normal,'darwin'));
 for(const key of ['wasOpenedAtLogin','wasOpenedAsHidden','restoreState'])
  assert(!interactive(mac({[key]:true}),normal,'darwin'));
 assert(interactive({},normal,'win32'));
 for(const flag of ['--login','--hidden','--background','/autostart','--start-minimized','--squirrel-install=0.3.2','--smoke'])
  for(const platform of ['darwin','win32'])assert(!interactive(mac({}),[...normal,flag],platform));
});

test('only a prepared, visible, non-minimized window completes the first visit once',()=>{
 for(const renderFirst of [false,true]){
  const p=new EventEmitter();let shown=0,complete=0,visible=false,min=false;
  Object.assign(p,{isVisible:()=>visible,isMinimized:()=>min,isDestroyed:()=>false,show(){shown++}});
  const ready=present(p,true,()=>complete++,assert.fail);
  const paint=()=>p.emit('ready-to-show');
  const steps=renderFirst?[ready,paint]:[paint,ready];
  steps[0]();assert.equal(shown,0);
  steps[1]();ready();assert.equal(shown,1);assert.equal(complete,0);
  visible=true;min=true;p.emit('show');assert.equal(complete,0);
  min=false;p.emit('show');p.emit('show');assert.equal(complete,1);
 }
});

test('cancelled loads and failed shows allow a retry; manual visits do not mark',()=>{
 for(const scenario of ['cancel','error','manual']){
  let failed=0,marked=0;
  const p=Object.assign(new EventEmitter(),{isDestroyed:()=>scenario==='cancel',isMinimized:()=>false,isVisible:()=>true,
   show(){if(scenario==='error')throw Error('show failed');this.emit('show')}});
  const ready=present(p,scenario!=='manual',()=>marked++,()=>failed++);
  p.emit('ready-to-show');ready();assert.equal(marked,0);assert.equal(failed,scenario==='error'?1:0);
 }
});
