'use strict';
const INK_PARTS='--ww----hhhh-----hh---hhh-h--hh--------------------ww----hhhh-----hhh-hhh-h--hh----------------------------------ww----h-----hhhhh---hh-h--hh---------------------ww----h---hhhhh-----hhh-h--hh-------------------------ww-----hhh---hh-h-hh-hh------------------ww----hhhh-----hh---hhh-h--hh-------------------';
// Ink-specific render adapter. Each instance belongs to one window.
const feel={tap:100,stretch:100,speed:100,ring:100};
globalThis.remiAPI?.onFeel?.(v=>Object.assign(feel,v));
const rate=()=>feel.speed/100;
const damp=()=>feel.ring<30 ? 1-.34*feel.ring/30 : .198*(100/feel.ring);
class Spring {
  constructor(){this.x=this.v=0;}
  step(dt,goal,w,z,symmetric=false,press=false){
    if(dt<=0)return;
    if(z===1){
      const x=this.x-goal;
      const v=x*this.v<0?Math.sign(this.v)*Math.min(Math.abs(this.v),Math.abs(x)*w):this.v;
      const q=v+w*x,e=Math.exp(-w*dt);
      this.x=goal+(x+dt*q)*e;this.v=(v-dt*w*q)*e;
      return;
    }
    const b=w*Math.sqrt(1-z*z), a=z*w, e=Math.exp(-a*dt);
    const c=Math.cos(b*dt),s=Math.sin(b*dt)/b,x=this.x-goal,v=this.v;
    this.x=goal+e*((c+a*s)*x+s*v);
    this.v=e*((c-a*s)*v-w*w*s*x);
    const high=press?1.62:1.12;
    if(this.x>high){this.x=high;this.v=Math.min(0,this.v)}
    const lo=press?-1.30:symmetric?-1.12:-(.76+Math.max(0,feel.ring-135)*.001);
    if(this.x<lo){this.x=lo;this.v=Math.max(0,this.v)}
  }
}
// Model-space lag. The window always follows the unsmoothed pointer.
class DragTrail {
  constructor(){this.clear()}
  clear(){
    this.x=new Spring();this.y=new Spring();
    this.hx=new Spring();this.hy=new Spring();
    this.vx=this.vy=this.tx=this.ty=0;
    this.time=this.last=this.until=-Infinity;
    this.limitX??=3.96;this.limitY??=4.43;
    this.active=false;this.cx=0;this.cy=0;
  }
  start(t,cx,cy){
    this.tick(t);
    this.time=this.last=t;
    this.cx=cx;this.cy=cy;
    this.tx=this.ty=this.vx=this.vy=0;
    this.until=t;
  }
  move(t,dx,dy){
    if(!Number.isFinite(t+dx+dy)||!Number.isFinite(this.last))return;
    const span=t-this.last;
    this.tick(t);
    if(span>.18){this.vx=this.vy=this.tx=this.ty=0;this.last=t;return}
    const dt=Math.max(.002,span), blend=-Math.expm1(-dt/.020);
    this.vx+=blend*(dx/dt-this.vx); this.vy+=blend*(-dy/dt-this.vy);
    const v=Math.hypot(this.vx,this.vy);
    const k=Math.tanh(Math.max(0,v-100)/575)/Math.max(1,v);
    this.tx=this.vx*k; this.ty=this.vy*k;
    this.last=this.time=t;this.until=t+.039;
    this.active=this.active||v>100;
  }
  release(t){
    this.tick(t);
    this.vx=this.vy=0;
    // A down-move-up sequence may land inside one display frame.
    this.until=Math.min(this.until,t+.023);
  }
  tick(t){
    if(!this.active||t<=this.time)return;
    const step=(end,on)=>{
      const dt=end-this.time;
      if(dt<=0)return;
      this.x.step(dt,on?this.tx:0,on?24:13.25*rate(),on?.555:damp(),true);
      this.y.step(dt,on?this.ty:0,on?24:13.25*rate(),on?.555:damp(),true);
      this.hx.step(dt,on?this.tx:0,on?18:12.2*rate(),on?.56:damp(),true);
      this.hy.step(dt,on?this.ty:0,on?18:12.2*rate(),on?.56:damp(),true);
      this.time=end;
    };
    step(Math.min(this.until,t),true);step(t,false);
    if(t-this.until>1.86/rate()*Math.max(1,feel.ring/100)){
      const {cx,cy}=this;this.clear();this.last=this.time=t;
      this.cx=cx;this.cy=cy;
    }
  }
  // Pin the grip. All contacting surfaces use one smooth displacement field,
  // including mask vertices. Only the distal wing and fringe get extra lag.
  warp(out,kind){
    const vx=this.x.x,vy=this.y.x,n=Math.hypot(vx,vy),scale=Math.max(1,n/1.16);
    const ux=vx/Math.max(.001,n),uy=vy/Math.max(.001,n);
    const sideX=this.hx.x-vx,sideY=this.hy.x-vy;
    for(let i=0;i<out.length;i+=2){
      const x=out[i],y=out[i+1],a=x-this.cx,b=y-this.cy;
      const r2=a*a+b*b,reach=r2/(15+r2);
      const along=a*ux+b*uy,across=b*ux-a*uy;
      const load=(2.19+.096*Math.min(8,Math.sqrt(r2)))*reach/scale;
      const stretch=.20*along*reach*Math.min(1,n);
      const narrow=.146*across*reach*Math.min(1,n);
      const tip=kind==='w'?.45*Math.min(1,Math.max(0,(Math.abs(x)-1.45)/1.9)):
                kind==='h'?.25*Math.min(1,Math.max(0,(3.15-y)/3.5)):0;
      const dx=feel.stretch/100*(-load*vx+ux*stretch+uy*narrow-tip*reach*sideX);
      const dy=feel.stretch/100*(-load*vy+uy*stretch-ux*narrow-tip*reach*sideY);
      // Approach the viewport asymptotically instead of cutting off the tail.
      const mx=Math.max(.01,this.limitX-(dx<0?-x:x));
      const my=Math.max(.01,this.limitY-(dy<0?-y:y));
      out[i]=x+dx*mx/Math.sqrt(mx*mx+dx*dx);
      out[i+1]=y+dy*my/Math.sqrt(my*my+dy*dy);
    }
  }
}
// The original eyelid masks contain long, very thin triangles. A continuous
// deformation can reverse the signed area of their straight-line interpolation.
// Project only at-risk vertices back to a small positive area in the draw copy.
function preserveOrientation(src,p,indices){
 for(let sweep=0;sweep<12;sweep++){
  let changed=false;
  for(let j=0;j<indices.length;j+=3){
   const a=indices[j]*2,b=indices[j+1]*2,c=indices[j+2]*2;
   const s=(src[b]-src[a])*(src[c+1]-src[a+1])-(src[b+1]-src[a+1])*(src[c]-src[a]);
   if(Math.abs(s)<1e-7)continue;
   const v=(p[b]-p[a])*(p[c+1]-p[a+1])-(p[b+1]-p[a+1])*(p[c]-p[a]);
   if(s>0?v>=.025*s:v<=.025*s)continue;
   const ax=p[b+1]-p[c+1],ay=p[c]-p[b],bx=p[c+1]-p[a+1],by=p[a]-p[c],cx=p[a+1]-p[b+1],cy=p[b]-p[a];
   const lambda=(.09*s-v)/(ax*ax+ay*ay+bx*bx+by*by+cx*cx+cy*cy+1e-12);
   p[a]+=lambda*ax;p[a+1]+=lambda*ay;p[b]+=lambda*bx;p[b+1]+=lambda*by;p[c]+=lambda*cx;p[c+1]+=lambda*cy;
   changed=true;
  }
  if(!changed)return;
 }
}
class Jelly {
  constructor(){
    this.trail=new DragTrail();
    this.reset();
  }
  reset(){
    this.mass=new Spring();this.follow=new Spring();this.fringe=new Spring();
    this.time=0;this.start=this.lift=-Infinity;this.down=this.active=false;
    this.x=this.y=0;
  }
  // A light contact starts immediately. The second, slower ramp stores
  // additional displacement without changing the user's release frequency.
  load(age){
    const u=Math.min(1,Math.max(0,(age-.30)/.72));
    return .36+.59*(1-Math.exp(-Math.max(0,age)/.125))+.57*u*u*(3-2*u);
  }
  press(t,x,y){
    if(!feel.tap){this.reset();return}
    this.tick(t);
    this.minimum=t-this.start<.19?.061:.094;
    this.start=t;this.time=t;this.down=this.active=true;this.lift=Infinity;
    this.x=x;this.y=y;this.previewPeak=false;
    this.mass.v=Math.min(14,Math.max(-4,this.mass.v*.72)+3.5);
    this.follow.v=Math.min(10,this.follow.v*.75+1.3);
  }
  release(t){
    if(!this.down)return;
    this.tick(t);this.down=false;
    this.energy=this.load(t-this.start);
    this.lift=Math.max(this.start+this.minimum,t);
    this.previewPeak=t<this.lift;
  }
  tick(t,render=false){
    if(!this.active)return;
    if(t-this.lift>1.84/rate()*Math.max(1,feel.ring/100)){this.reset();return}
    // A missed frame on a very quick tap must still show compression once.
    if(render&&this.previewPeak&&t>=this.lift&&this.time<this.lift){
      this.previewPeak=false;
      const delay=t-this.lift;
      this.lift=t;
      this.time+=delay;
    }
    const end=Math.min(t,this.lift);
    while(this.time<end){
      const next=this.time-this.start>1.2?end:Math.min(end,this.time+1/180);
      const dt=next-this.time;
      const goal=this.load(this.time+dt/2-this.start);
      const hold=this.down?goal:Math.min(this.energy,goal);
      this.mass.step(dt,hold,27,.78,false,true);
      this.follow.step(dt,hold,23,.81,false,true);
      this.fringe.step(dt,hold,20,.78,false,true);
      this.time=next;
    }
    if(t<=this.lift)return;
    if(this.time<=this.lift){
      const strength=this.energy/.90;
      this.mass.v=Math.min(-1.5*strength,this.mass.v*.34-3.65*strength);
      this.follow.v=Math.min(-.9*strength,this.follow.v*.35-1.85*strength);
    }
    const dt=t-this.time;
    this.mass.step(dt,0,13.8*rate(),damp(),false,true);
    this.follow.step(dt,0,13*rate(),damp(),false,true);
    this.fringe.step(dt,0,12.4*rate(),damp(),false,true);
    this.time=t;
  }
  static supports(im){
    const raw=im?.coreModel?.getModel?.(),ids=raw?.drawables?.ids;
    if(!ids || ids.length!==305 || raw.canvasinfo?.PixelsPerUnit!==100)return false;
    let sig=2166136261;
    for(const c of ids.join('|'))sig=Math.imul(sig^c.charCodeAt(0),16777619)>>>0;
    return sig===3726653871;
  }
  install(im){
    const core=im.coreModel,original=core.getDrawableVertices,flag=core.getDrawableDynamicFlagVertexPositionsDidChange;
    const indices=core.getModel().drawables.indices;
    const draw=im.draw, buffers=[],stamp=[],jelly=this;
    let generation=0,drawing=false;
    // No writes into Core memory: the same buffers supply the mask pass and colour pass.
    core.getDrawableVertices=function(i){
      const vertices=original.call(this,i);
      if(!drawing)return vertices;
      if(stamp[i]!==generation){
        const out=buffers[i]??=new Float32Array(vertices.length);
        if(jelly.active)jelly.warp(vertices,out,INK_PARTS[i]);else out.set(vertices);
        if(jelly.trail.active)jelly.trail.warp(out,INK_PARTS[i]);
        preserveOrientation(vertices,out,indices[i]);
        stamp[i]=generation;
      }
      return buffers[i];
    };
    core.getDrawableDynamicFlagVertexPositionsDidChange=function(i){
      return drawing||flag.call(this,i);
    };
    im.draw=function(gl){
      jelly.tick(performance.now()/1000,true);
      jelly.trail.tick(performance.now()/1000);
      drawing=jelly.active||jelly.trail.active;generation++;
      try{return draw.call(this,gl)}finally{drawing=false}
    };
    this.detach=()=>{
      im.draw=draw;core.getDrawableVertices=original;
      core.getDrawableDynamicFlagVertexPositionsDidChange=flag;
      this.reset();
    };
  }
  warp(src,out,kind){
    // Soft knee keeps the highest slider values distinct within canvas margins.
    const safe=x=>x>1.45?1.45+.96*Math.tanh((x-1.45)/.96):x<-.93?-.93-.83*Math.tanh((-x-.93)/.83):x;
    const gain=feel.tap/100,head=safe(this.mass.x*gain),body=safe(this.follow.x*gain),fringe=safe(this.fringe.x*gain),lag=fringe-head;
    const contact=this.x,localY=this.y;
    for(let i=0;i<src.length;i+=2){
      const x=src[i], y=src[i+1],lift=Math.max(0,y+3.87);
      // Pin the flat contact patch of the feet. Rigid props and both hands
      // share one continuous deformation field with the sleeves.
      const h=Math.min(1.09,lift/7.76);
      const top=Math.max(0,Math.min(1,(y+.85)/2.5));
      const mix=top*top*(3-2*top);
      const m=body+(head-body)*mix;
      const ground=Math.min(1,lift/1.2);
      const side=Math.max(0,1-Math.max(0,Math.abs(x)-3.15)*.94);
      const q=(x-contact)*.43,r=(y-localY)*.44;
      const dent=1/(1+q*q+r*r);
      const extra=kind==='w'?Math.max(0,Math.min(1,(Math.abs(x)-1.28)/2))*.19*(fringe-body)
                 :kind==='h'?Math.max(0,Math.min(1,(3.38-y)/3.5))*.08*lag:0;
      const bulge=(.05+.056*mix)*ground*side;
      out[i]=x+(x-.1)*bulge*m-.032*contact*h*m+extra*x*.21;
      out[i+1]=y-ground*(.72*h*m+.19*h*h*head+.25*dent*m+extra);
    }
  }
}
