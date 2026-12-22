'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
const actions=['Idle','Think','Read','Write','Wait','Done','Error','Sleep','Happy','Shy','Sad'];
const notices=['earcut','eventemitter3','object-assign','pixi-live2d-display','pixi.js','promise-polyfill','punycode','querystring','url'];
const prefix='assets/live2d/Remi/';
function full(root,input,copy){
 const source=fs.realpathSync(input);
 const relative=path.relative(fs.realpathSync(root),source);
 if(!relative||(!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative)))throw Error('Use a private directory outside the checkout');
 function get(key){
  let file=source;
  for(const name of key.split('/')){
   if(!/^[\w.-]+$/.test(name)||name==='.'||name==='..')throw Error('Invalid path');
   file=path.join(file,name);
   if(fs.lstatSync(file).isSymbolicLink())throw Error('Link rejected');
  }
  if(!fs.statSync(file).isFile())throw Error('Regular files only');
  return fs.readFileSync(file);
 }
 const hashes=JSON.parse(get('integrity.json'));
 function checked(key){
  const data=get(key);
  if(!data.length||hashes[key]!==sha(data))throw Error('Missing or mismatched SHA-256 for '+key);
  copy(key,data);
  return data;
 }
 for(const file of ['live2dcubismcore.min.js','cubism4.min.js','pixi.min.js'])checked('vendor/'+file);
 for(const name of notices){
  const key='notices/'+name+'.txt';
  const text=get(key);
  if(!text.length)throw Error(key);
  copy(key,text);
 }
 const model=JSON.parse(checked(prefix+'model.model3.json'));
 const refs=model.FileReferences;
 if(model.Version!==3||refs.Moc!=='model.moc3'||refs.DisplayInfo!=='model.cdi3.json'||Object.keys(refs).some(k=>!['Moc','DisplayInfo','Textures','Motions'].includes(k)))throw Error('Unexpected model manifest');
 if(checked(prefix+refs.Moc).toString('ascii',0,4)!=='MOC3')throw Error('Invalid moc3');
 JSON.parse(checked(prefix+refs.DisplayInfo));
 if(!Array.isArray(refs.Textures)||!refs.Textures.length||refs.Textures.length>128)throw Error('Texture count');
 for(const [index,tex] of refs.Textures.entries()){
  if(tex!=='textures/'+index+'.png'||checked(prefix+tex).readUInt32BE(0)!==0x89504e47)throw Error('Texture path or format');
 }
 const pet=JSON.parse(checked(prefix+'pet.json'));
 if(pet.driver!=='remi-sitting-1'||Object.keys(pet.actions).length!==actions.length)throw Error('Unexpected driver');
 for(const name of actions){
  const a=pet.actions[name.toLowerCase()];
  if(a.motion[0]!==name||a.motion[1]!==0||a.loop!==!['Done','Error'].includes(name))throw Error('Action mismatch '+name);
 }
 const motions=[...actions,'Blink','Breathe','Combined'];
 if(Object.keys(refs.Motions).length!==motions.length)throw Error('Unexpected motions');
 for(const name of motions){
  const file='motions/'+name+'.motion3.json',list=refs.Motions[name];
  if(list.length!==1||list[0].File!==file||list[0].Sound)throw Error('Unexpected motion '+name);
  if(JSON.parse(checked(prefix+file)).Version!==3)throw Error('Invalid motion');
 }
}
module.exports={full,sha};
