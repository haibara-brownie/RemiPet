'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {PNG}=require('pngjs');

const file=name=>fs.readFileSync(path.join(__dirname,'..',name));
const source=name=>file(name).toString('utf8');
function physics(){
 return vm.runInNewContext(source('renderer/jelly.js')+'\n;({Jelly,feel})');
}
function measure(Jelly,ms,hz){
 const j=new Jelly(),end=ms/1000;
 let peak=0,reverse=0;
 j.press(0,0,2);
 for(let i=0;i/hz<end;i++){
  j.tick(i/hz,true);
  peak=Math.max(peak,j.mass.x);
 }
 j.release(end);
 const release=j.mass.x;
 for(let i=0;i<=2*hz;i++){
  j.tick(end+i/hz,true);
  peak=Math.max(peak,j.mass.x);
  reverse=Math.max(reverse,-j.mass.x);
 }
 assert(!j.active);
 return {peak,release,reverse};
}
test('holds progressively deepen compression and rebound across frame rates',()=>{
 const {Jelly}=physics();
 for(const hz of [30,60,120,240]){
  const [light,mid,deep]=[50,300,1050].map(ms=>measure(Jelly,ms,hz));
  for(const k of ['peak','reverse']){
   assert(light[k]>0 && light[k]<mid[k] && mid[k]<deep[k]);
  }
  // 300 ms release and overshoot on the previous curve were 0.886 and 0.493.
  assert(Math.abs(mid.release-.886)<.05);
  assert(Math.abs(mid.reverse-.493)<.05);
 }
});
test('brief taps survive a missed frame and long holds release cleanly',()=>{
 const {Jelly,feel}=physics();
 const j=new Jelly();
 j.press(0,0,2);j.release(.001);j.tick(1/6,true);
 assert(j.mass.x>.2);
 j.press(.2,0,2);j.tick(7,true);assert(j.down&&j.mass.x>1.4);
 j.release(7);j.tick(10,true);assert(!j.active);
 feel.tap=0;j.press(11,0,2);assert(!j.active);
});
test('menu gestures respect pixel hits, platform, drag and settings isolation',()=>{
 const src=source('renderer/pet.js');
 const start=src.indexOf('const auxiliary='),end=src.indexOf("pat.addEventListener('pointerdown'",start);
 assert(start>0&&end>start);
 const listeners={};
 let opens=0;
 const env={
  document:{hidden:false,addEventListener:(k,f)=>{listeners[k]=f}},
  window:{remiAPI:{petMenu:()=>opens++}},navigator:{platform:'MacIntel'},
  sample:false,gesture:null,windowVisible:true,pat:{},jelly:{},hit:()=>true,pass:()=>{}
 };
 vm.runInNewContext(src.slice(start,end),env);
 const fire=(type,fields={})=>{
  let prevented=false;
  listeners[type]({target:env.pat,button:2,preventDefault(){prevented=true},stopImmediatePropagation(){},...fields});
  return prevented;
 };
 assert(fire('pointerdown'));assert(fire('contextmenu'));assert.equal(opens,1);
 assert(fire('pointerdown',{button:0,ctrlKey:true}));assert.equal(opens,2);
 env.navigator.platform='Win32';
 assert(!fire('pointerdown',{button:0,ctrlKey:true}));
 assert(fire('pointerdown'));assert.equal(opens,3);
 fire('pointerdown',{target:{}});
 env.gesture={};fire('pointerdown');env.gesture=null;
 env.sample=true;fire('pointerdown');env.sample=false;
 env.hit=()=>false;fire('pointerdown');fire('contextmenu');
 assert.equal(opens,3);
});
test('tray assets have transparent margins, visible pads and the intended sizes',()=>{
 for(const [name,size] of [['PawTemplate',18],['PawTemplate@2x',36],['PawWin',32],['PawWin16',16]]){
  const {width,height,data}=PNG.sync.read(file('renderer/'+name+'.png'));
  assert.equal(width,size);assert.equal(height,size);
  assert.equal(data[3],0);
  const opaque=data.filter((x,i)=>i%4===3&&x>127).length;
  assert(opaque>size*size*.2&&opaque<size*size*.8);
 }
});
