'use strict';
// Without --tagged, use the local Markdown for offline review.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),version=require('../package.json').version;
assert(/^\d+\.\d+\.\d+$/.test(version));
function check(file,required){
 const md=fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
 const links=new Set([...md.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map(m=>m[1]));
 for(const name of required){
  const ref='docs/media/'+name;
  assert(links.has(ref),file+' missing '+ref);
  const bytes=fs.readFileSync(path.join(root,ref));
  assert(bytes.length>5000&&bytes.length<3*1024*1024,ref);
  assert(name.endsWith('.gif')?bytes.subarray(0,6).toString()==='GIF89a'&&bytes.includes('NETSCAPE2.0'):bytes.readUInt32BE()===0x89504e47,ref);
 }
 return md;
}
const main=['clients.png','bubbles.png','activity.gif'];
check('README.md',[...main,'appearance.png']);
const notes=check('RELEASE.md',[...main,'appearance.png']);
assert(notes.startsWith('# RemiPet '+version+'\n'));
const tagged='https://raw.githubusercontent.com/haibara-brownie/RemiPet/v'+version+'/docs/media/';
if(require.main===module)process.stdout.write(process.argv.includes('--tagged')?notes.replaceAll('](docs/media/',']('+tagged):notes);
