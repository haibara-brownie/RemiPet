'use strict';
// Zipzi exports linear motion3 segments. Sample just once per render, with
// a continuous independent idle clock so state changes don't reset breathing.
class Sitting {
  constructor(actions) {
    this.actions = actions;
    this.last = null;
    this.time = this.frames = this.gx = this.gy = this.hair = this.v = 0;
    this.x = this.y = this.drag = this.tail = 0;
    this.touch = this.moved = this.mouse = -9;
    this.started = new Map();
    this.runs = {};
  }
  register(group, clip) {
    if (!clip.Curves.every(c => c.Target === 'Parameter' &&
        c.Segments.every((v,i) => i%3 !== 2 || v === 0))) throw Error('需要线性参数轨道');
    this[group] = clip;
  }
  select(name, serial, since) {
    const now = performance.now()/1000;
    this.name = name;
    this.from = this.pose;
    this.change = this.time;
    this.begin = now;
    if (!this.actions[name].loop) {
      const key = serial != null ? name+'-'+serial : Symbol();
      if (!this.started.has(key)) {
        this.started.set(key, now-(since?Math.max(0,Date.now()-since)/1000:0));
        this.runs[name] = (this.runs[name]||0)+1;
        if (this.started.size>128) this.started.delete(this.started.keys().next().value);
      }
      this.begin = this.started.get(key);
    }
  }
  point(dx,dy) {
    const r = Math.hypot(dx,dy), scale = Math.max(1,r);
    this.x=dx/scale; this.y=dy/scale;
    this.mouse=this.time;
  }
  move(dx,dy) {
    this.drag=Math.max(-1,Math.min(1,dx/24));
    this.tail=Math.max(-1,Math.min(1,dy/24));
    this.moved=this.time;
  }
  sample(name, time) {
    const clip=this[this.actions[name].motion[0]];
    const t=time%clip.Meta.Duration;
    const pose={};
    for(const {Id,Segments:s} of clip.Curves) {
      let lo=0,hi=(s.length-2)/3;
      while(hi-lo>1) {
        const mid=(hi+lo)>>1;
        if(s[mid*3]<=t) lo=mid; else hi=mid;
      }
      const a=3*lo,b=3*hi;
      pose[Id]=s[a+1]+(s[b+1]-s[a+1])*(t-s[a])/(s[b]-s[a]);
    }
    return pose;
  }
  render(core) {
    const now=performance.now()/1000;
    const dt=this.last==null ? 0 : Math.min(.12,now-this.last);
    this.last=now; this.time+=dt; this.frames++;
    const action=this.actions[this.name], age=now-this.begin;
    const ended=!action.loop && age>=this[action.motion[0]].Meta.Duration;
    const state=this.effective=ended?'idle':this.name;
    const sleeping=state==='sleep';
    const idle=this.sample('idle',this.time);
    const p=state==='idle'?idle:this.sample(state,age);
    if(!sleeping) p.ParamBreath=idle.ParamBreath;
    const blend=Math.min(1,(this.time-this.change)/.24);
    // Select the entire prop stack atomically. Interpolating phase numbers across
    // groups would scrub through unrelated poses and briefly show two books.
    const phaseIds=['InkD','NoteB','PonderE','HugC','Thanks'];
    const active=phaseIds.find(id=>p[id]>=0);
    for(const id of phaseIds)p[id]=id===active?p[id]:-1;
    p.BasePose=active?0:1;
    p.Accent ??= 0;
    p.Regret ??= 0;
    if(this.from && blend<1 && !ended) {
      for(const k of ['Wing','Fringe','LookX','LookY','Tilt','Nod'])
        if(Number.isFinite(this.from[k])) p[k]=this.from[k]+(p[k]-this.from[k])*blend*blend*(3-2*blend);
    }
    const focus=({idle:1,wait:.94,think:.35,read:.14,write:.25,shy:.14,sad:.12})[state]||0;
    const tracking=this.time-this.mouse<1.8 ? focus : 0;
    const follow=1-Math.exp(-dt*8);
    this.gx+=(tracking*this.x-this.gx)*follow;
    this.gy+=(tracking*this.y-this.gy)*follow;
    p.LookX+=this.gx; p.LookY+=this.gy;
    const tap=this.time-this.touch;
    const pat=tap<1.15&&!sleeping ? Math.sin(Math.PI*tap/1.15)**2 : 0;
    const elapsed=this.time-this.moved;
    const spring=elapsed<.1 ? 1 : Math.exp(-6*(elapsed-.1))*Math.cos(16*(elapsed-.1));
    const pull=this.drag*spring;
    p.Tilt+=-.42*pull+.23*pat;
    p.Nod+=.4*pat-.32*this.tail*spring;
    p.Wing+=.35*pat+.24*Math.abs(pull);
    p.Smile+=(1-p.Smile)*pat;
    p.Flush+=.7*pat;
    for(const k of ['ParamEyeLOpen','ParamEyeROpen']) p[k]=sleeping?0:p[k]*(1-Math.min(1,pat*1.6));
    if(sleeping) p.LookX=p.LookY=this.gx=this.gy=0;
    // Damp the tips with substeps, independently of 12/30 Hz draw rate.
    const goal=-.69*pull-.35*p.Tilt+.37*this.gx+.28*pat;
    for(let left=dt;left>0;left-=.012) {
      const h=Math.min(.012,left);
      this.v+=h*(112*(goal-this.hair)-11*this.v);
      this.hair+=this.v*h;
    }
    p.Fringe+=this.hair;
    if(active)p.Accent+=.32*pull-.34*pat+.2*this.tail*spring;
    for(const k in p) {
      if(!phaseIds.includes(k))p[k]=Math.max(-1,Math.min(1,p[k]));
      core.setParameterValueById(k,p[k]);
    }
    this.pose=p;
  }
}
