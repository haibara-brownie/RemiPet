'use strict';
const $=id=>document.getElementById(id);
const create=(tag,parent,text='')=>{const el=document.createElement(tag);el.textContent=text;parent.append(el);return el};
const groups=[
 ['motion','弹性手感','M2 13h4l3-9 5 16 3-9h5'],
 ['layout','外观与布局','M3 4h18v16H3zM3 10h18M10 10v10'],
 ['session','接入与用量','M4 19v-6m7 6V5m7 14V9'],
 ['demo','动作演示','M7 4l13 8-13 8z'],
];
const feel={tap:100,stretch:100,speed:100,ring:100};
const sliders=Object.entries(FEEL_LIMITS).map(([k,v])=>[k,({tap:'点击弹力',stretch:'快拖拉伸',speed:'回弹速度',ring:'余振强度'})[k],...v]);
let state,editing=null,seq=0;
const nav=document.querySelector('nav');
for(const [id,label,path]of groups){
 const button=create('button',nav);button.dataset.tab=id;
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');
 const line=document.createElementNS(svg.namespaceURI,'path');
 for(const [k,v]of Object.entries({d:path,stroke:'currentColor',fill:'none','stroke-width':'2','stroke-linejoin':'round','stroke-linecap':'round'}))line.setAttribute(k,v);
 svg.append(line);button.append(svg,label);
 button.onclick=()=>{
  for(const b of nav.children)b.setAttribute('aria-pressed',String(b===button));
  for(const [k]of groups)$(k).hidden=k!==id;
  document.querySelector('h2').textContent=label;
  document.querySelector('main').scrollTop=0;
  if(id==='motion')mountSample();else unloadSample();
  if(id==='session')refreshHooks();
 };
}
async function send(op,arg){
 const id=++seq;
 try{
  const r=await window.prefs.send(op,arg);if(id!==seq)return;
  sync(r.state);if(!r.ok)throw Error();
  $('message').textContent=['nametag','agyReplySummary','feel','defaults','size','agent'].includes(op)?'已保存':'';
  $('message').className='';
 }catch{$('message').className='error';$('message').textContent='设置未生效，请检查权限或当前模式'}
}
for(const [key,name,min,max]of sliders){
 const row=create('label',$('sliders'));row.className='line slider';
 create('span',row,name);const input=create('input',row),output=create('output',row);
 Object.assign(input,{type:'range',min,max,step:5,id:'f-'+key});
 input.oninput=()=>{editing=key;output.textContent=input.value+'%';feel[key]=+input.value;updateSample();send('feel',{key,value:+input.value})};
 input.onchange=()=>{editing=null;sendSample(key==='tap'?'tap':'sling')};
 input.onblur=()=>{editing=null};
}
const show=$('showAll');show.onclick=()=>send('show');
const textStatus={off:'未接入',starting:'接入中',waiting:'等待事件',live:'正常',failed:'接入失败'};
const number=n=>n.toLocaleString('zh-CN');
function usageText(c){
 if(!c.on)return '—';
 if(c.usage===null)return '暂无用量';
 const n=c.usage;
 return n>=1e9?(n/1e9).toFixed(2)+'B':n>=1e6?(n/1e6).toFixed(2)+'M':number(n);
}
function details(c){
 const result=[];
 if(c.error)result.push(c.error);
 if(c.on){
  result.push((c.manual?(c.selectedInactive?'手选已失活':'手选锁定'):'自动跟随')+' · 近一小时 '+c.count+' 个会话');
  if(c.usage>=1e6)result.push('今日 '+number(c.usage)+' tokens');
  if(c.output!==null)result.push('输出 '+number(c.output)+' tokens');
  if(c.cost!==null)result.push('费用估算 $'+c.cost.toFixed(4));
  if(c.context!==null)result.push('当前上下文 '+number(c.context)+' tokens'+(c.percent===null?'':' · '+c.percent+'%'));
  if(c.port)result.push('本机审批端口 '+c.port+'。隐藏时请在原客户端处理');
 }
 result.push(({codex:'本地 Codex 会话累计增量，不含接入前未知基线。',claude:'需要 Claude Code Hook。用量含缓存读写，价格为本机估算。',agy:'本机 agy 日志和 Orca 活动。Google Hook 可补充即时信号。',antigravity:'读取本机桌面日志。与 agy 完全相同的计量记录只计一次。',dsh:'读取本机 v4 会话日志。压缩记录需要 zstd。'})[c.key]);
 return result;
}
function syncClients(v){
 const list=$('clientRows');
 for(const c of v.clients){
  const key=c.key;
  if(!$('row-'+key)){
   const wrap=create('div',list);wrap.className='source-wrap';
   const row=create('div',wrap);row.className='source';row.id='row-'+key;
   const title=create('b',row,c.name);title.title=c.name;
   const status=create('span',row);status.id='hint-'+key;
   const usage=create('span',row);usage.id='total-'+key;usage.className='tokens';
   for(const [id,label,op]of [['watch','接入','client'],['window','显示桌宠','clientVisible']]){
    const el=create('input',row);el.type='checkbox';el.role='switch';el.id=id+'-'+key;
    el.setAttribute('aria-label',c.name+' '+label);
    el.onchange=()=>send(op,{key,on:el.checked});
   }
   const button=create('button',row,'›');button.className='expand';
   button.id='expand-'+key;button.setAttribute('aria-label',c.name+' 详情');button.title='查看详情';
   const box=create('div',wrap);box.id='details-'+key;box.hidden=true;
   box.className='source-detail';button.setAttribute('aria-controls',box.id);button.setAttribute('aria-expanded','false');
   button.onclick=()=>{box.hidden=!box.hidden;button.setAttribute('aria-expanded',String(!box.hidden))};
   create('span',box).id='detail-'+key;
   const retry=create('button',box,'重试');retry.id='retry-'+key;
   retry.onclick=()=>send('client',{key,on:true});
   if(key==='agy'){
    const label=create('label',box);label.className='line reply-option';
    const text=create('div',label);
    create('b',text,'显示回复摘要');
    create('p',text,'含 Orca 中的 agy。开启后会在桌面显示新回复的首句摘录。仅本地处理，投屏时请注意隐私。');
    const toggle=create('input',label);toggle.type='checkbox';toggle.id='agyReplySummary';toggle.role='switch';
    toggle.setAttribute('aria-label','显示回复摘要');
    toggle.onchange=()=>send('agyReplySummary',toggle.checked);
   }
  }
  const watch=$('watch-'+key);
  watch.checked=c.wanted;watch.disabled=c.pending;
  $('window-'+key).checked=c.visible;
  const hint=$('hint-'+key);hint.textContent=c.error&&c.on?'读取异常':textStatus[c.status];hint.className='hint '+c.status;
  hint.title=c.error||hint.textContent;
  const total=$('total-'+key);total.textContent=usageText(c);total.title=c.usage==null?'':number(c.usage)+' tokens';
  $('detail-'+key).textContent=details(c).join('  ·  ');
  $('retry-'+key).hidden=!c.error||c.on;
  if(!c.error&&hint.dataset.error){
   $('details-'+key).hidden=true;$('expand-'+key).setAttribute('aria-expanded','false');
  }
  if(c.error&&!hint.dataset.error){
   $('details-'+key).hidden=false;$('expand-'+key).setAttribute('aria-expanded','true');
  }
  hint.dataset.error=c.error;
 }
 $('agyReplySummary').checked=v.agyReplySummary===true;
 $('stop').disabled=!v.clients.some(c=>c.wanted);
 syncHooks(v);
}
function syncHooks(v){
 const {claude,google}=v.hooks;
 $('hookSummary').textContent='Claude '+claude.label+'　·　Google '+google.label;
 for(const [id,status]of Object.entries(v.hooks)){
  const button=$(id+'Hook'),busy=id==='claude'&&v.clients.some(c=>c.key===id&&(c.on||c.pending));
  $(id+'State').textContent=status.label;
  $(id+'Tip').textContent=busy&&status.action?'先关闭 Claude 接入再更改。':status.tip||'使用 Claude Code 前需安装，安装后再开启接入。';
  button.disabled=busy||!status.action;
  button.textContent=status.action==='remove'?'卸载…':status.action==='add'?'安装…':status.code==='legacy'?'原版管理':'请核对';
  button.onclick=button.disabled?null:()=>send(id+'Hook',status.action==='add');
 }
}
async function refreshHooks(){
 if(document.hidden||$('session').hidden)return;
 const current=seq;
 try{
  const r=await window.prefs.send('read');
  if(current===seq&&r.ok)syncHooks(r.state);
 }catch{$('hookSummary').textContent='无法检测，请重新打开设置'}
}
window.addEventListener('focus',refreshHooks);
document.addEventListener('visibilitychange',refreshHooks);
$('hooks').addEventListener('toggle',refreshHooks);
setInterval(refreshHooks,1800);
function syncNametags(v){
 const all=$('tags-all');
 all.checked=v.nametags.all;
 all.onchange=()=>send('nametag',{key:'all',on:all.checked});
 for(const {key,name} of v.clients){
  let el=$('tags-'+key);
  if(!el){
   const row=create('label',$('tagList'));row.className='tag-row agent-'+key;
   create('span',row,name);
   el=create('input',row);el.type='checkbox';el.role='switch';el.id='tags-'+key;
   el.setAttribute('aria-label',name+' 名牌');
   el.onchange=()=>send('nametag',{key,on:el.checked});
  }
  el.checked=v.nametags.each[key];el.disabled=!all.checked;
 }
}
function sync(v){
 syncNametags(v);
 const initial=!state;
 syncClients(v);
 state=v;
 for(const [key]of sliders){
  if(editing===key)continue;
  const f=$('f-'+key);f.value=feel[key]=v.feel[key];f.nextElementSibling.textContent=v.feel[key]+'%';
 }

 show.textContent=v.visible?'全部隐藏':'显示桌宠';
 if(!$('sizes').children.length)for(const [name,n] of v.sizes){
  const row=create('label',$('sizes'));const radio=create('input',row);
  Object.assign(radio,{type:'radio',name:'size',value:n});radio.onchange=()=>send('size',n);row.append(name);
 }
 for(const el of document.querySelectorAll('input[name=size]'))el.checked=+el.value===v.scale;
 $('status').textContent=v.status;
 const demo=v.mode==='demo';$('import').disabled=!demo;
 for(const o of $('actor').options)o.disabled=!v.enabled[o.value];
 if(!v.enabled[$('actor').value])$('actor').value=v.enabled.codex?'codex':'claude';
 const playable=demo&&v.clients.some(c=>['claude','codex'].includes(c.key)&&c.visible);
 $('demoNote').textContent=!demo?'请先停止工作并返回预览。':!v.visible?'请先在接入与用量中显示 Codex 或 Claude Code 桌宠。':'选择窗口后可单独试播动作，演示不会接入真实会话。';
 $('tour').disabled=!playable;$('end').disabled=!demo;
 if(!$('actions').children.length)for(const name of v.scenarios)create('button',$('actions'),name).onclick=()=>send('play',{agent:$('actor').value,name});
 for(const b of $('actions').children)b.disabled=!playable;
 $('welcome').hidden=!v.welcome;
 if(initial){
  const tab=v.welcome?'session':'motion';
  nav.querySelector('[data-tab="'+tab+'"]').click();
  window.prefs.send('prepared').catch(()=>{});
 }
}
for(const k of ['stop','tour','end','position','import'])$(k).onclick=()=>send(k);

$('reset').onclick=async()=>{editing=null;await send('defaults');sendSample('sling')};
let sampleView=null,loaded=false,watchdog=0;
function sendSample(remiControl,values){
 if(loaded)sampleView?.contentWindow?.postMessage({remiControl,values},'*');
}
function updateSample(){sendSample('feel',{...feel})}
function unloadSample(){
 clearTimeout(watchdog);loaded=false;
 sampleView?.remove();sampleView=null;
}
function failed(){
 unloadSample();$('sampleNotice').textContent='内置蕾米加载失败。请检查应用完整性，或重试。';
 $('again').hidden=false;$('tap').disabled=$('sling').disabled=true;
}
function mountSample(){
 if(sampleView||document.hidden||$('motion').hidden)return;
 $('again').hidden=true;$('sampleNotice').textContent='正在加载蕾米…';
 $('tap').disabled=$('sling').disabled=true;
 sampleView=document.createElement('iframe');
 sampleView.title='内置蕾米，在框内任意位置点击或拖动试弹';
 sampleView.src='pet.html?elastic=1&sample=1';
 $('stageSample').append(sampleView);
 watchdog=setTimeout(failed,11000);
}
window.addEventListener('message',e=>{
 if(!sampleView||e.source!==sampleView.contentWindow)return;
 const msg=e.data;
 if(msg?.remiSample==='ready'){
  clearTimeout(watchdog);loaded=true;updateSample();
  $('sampleNotice').textContent='';$('tap').disabled=$('sling').disabled=false;
 }else if(msg?.remiSample==='failed')failed();
});
$('tap').onclick=()=>sendSample('tap');$('sling').onclick=()=>sendSample('sling');
$('again').onclick=mountSample;
window.addEventListener('blur',e=>{
 if(e.relatedTarget!==sampleView)sendSample('cancel');
});
window.addEventListener('pagehide',unloadSample);
document.addEventListener('visibilitychange',()=>document.hidden?unloadSample():mountSample());
window.prefs.watch(sync);send('read');
