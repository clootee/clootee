// Rendered from Nyzuvi Anime. Only the selected theme loads media.
(function () {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const images = new Map();
  let remaining = [];
  const rand = (low, high) => low + Math.random() * (high - low);
  const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
  let layer, touch, ctx, active = false;
  let x, foot, size, drag, suppress;
  let frameTimer, actionTimer, revision = 0;
  const running = () => active && !document.hidden;

  function place(left, floor) {
    const seated = sitting(layer.dataset.pose), lying = reclining(layer.dataset.pose);
    x = clamp(left,0,innerWidth-size);
    foot = clamp(floor, (lying ? .22 : seated ? .46 : .98)*size, innerHeight-8);
    const top = foot - size*(lying ? .61 : .975);
    layer.style.transform = 'translate3d('+x+'px,'+top+'px,0)';
  }
  function resize() {
    if (!running()) return;
    const center = x==null ? null : x+size/2;
    layer.style.width = Math.min(280*prefs.scale/100,innerWidth-10,innerHeight-20)+'px';
    size = layer.getBoundingClientRect().width;
    place(center==null ? innerWidth-size-22 : center-size/2, foot ?? innerHeight-105);
  }
  function updateLabels() {
    touch.title = T('stellaPet');
    touch.setAttribute('aria-label', touch.title);
  }
  const media = 'https://fwh.bcebos.com/wl100/clootee/stella-closet/';
  const poses = {
    floor:['侧坐',4800], rear:['背向侧坐',6200], idle:['站立',4437], walk:['漫步',1370], read:['坐读',7167],
    side:['侧伸展',7200], stretch:['上伸展',5900], dance:['轻舞',4000], run:['小跑',960],
    rest:['侧卧',5200], away:['背向侧卧',5200], back:['仰卧',5200]
  };
  // Cropped frame bounds in a 384px square. Mirrored time includes each endpoint once.
  const layouts = {
    floor: {x:51, y:221, w:242, h:157, cols:8, count:85},
    rear: {x:87, y:221, w:251, h:157, cols:8, count:85},
    idle: {x:149, y:81, w:83, h:297, cols:24, count:160},
    walk: {x:104, y:81, w:163, h:300, cols:12, count:72},
    read: {x:153, y:139, w:120, h:241, cols:16, count:121},
    side: {x:81, y:65, w:223, h:313, cols:16, count:181},
    stretch: {x:82, y:59, w:222, h:319, cols:19, count:240},
    dance: {x:89, y:83, w:206, h:295, cols:16, count:160},
    run: {x:122, y:85, w:170, h:293, cols:10, count:56},
    rest: {x:53, y:172, w:310, h:68, cols:5, count:85},
    away: {x:22, y:172, w:310, h:68, cols:5, count:85},
    back: {x:65, y:172, w:299, h:66, cols:5, count:85}
  };
  const outfitLayouts = {
    // Fitted skirts (sailor pleats, cream dress): snug waist, carried out by the
    // hips, seat and thighs, then falling straight. Atlases tagged *drape.
    sailor: {
      idle: {x:147, y:81, w:89, h:297, cols:24, count:160},
      dance: {x:89, y:83, w:206, h:295, cols:16, count:160},
      side: {x:81, y:65, w:223, h:313, cols:16, count:181},
      stretch: {x:82, y:59, w:222, h:319, cols:19, count:240},
      walk: {x:104, y:81, w:163, h:300, cols:12, count:72},
      run: {x:122, y:85, w:170, h:293, cols:10, count:56},
      back: {x:65, y:172, w:299, h:66, cols:5, count:85},
      rest: {x:53, y:171, w:310, h:69, cols:5, count:85},
      away: {x:22, y:171, w:310, h:69, cols:5, count:85}
    },
    cream: {
      idle: {x:146, y:81, w:89, h:297, cols:24, count:160},
      dance: {x:89, y:83, w:206, h:295, cols:16, count:160},
      side: {x:81, y:65, w:223, h:313, cols:16, count:181},
      stretch: {x:82, y:59, w:222, h:319, cols:19, count:240},
      walk: {x:104, y:81, w:163, h:300, cols:12, count:72},
      run: {x:122, y:85, w:170, h:293, cols:10, count:56},
      back: {x:65, y:172, w:299, h:66, cols:5, count:85},
      rest: {x:53, y:172, w:310, h:68, cols:5, count:85},
      away: {x:22, y:172, w:310, h:68, cols:5, count:85}
    },
    yoga: {
      idle: {x:156, y:81, w:74, h:297, cols:26, count:160},
      rest: {x:53, y:172, w:310, h:66, cols:5, count:85},
      away: {x:22, y:172, w:310, h:66, cols:5, count:85},
      back: {x:65, y:170, w:299, h:68, cols:5, count:85}
    }
  };
  const sitting = name => name==='floor' || name==='rear';
  const reclining = name => name==='rest' || name==='away' || name==='back';
  const mirrored = name => sitting(name) || reclining(name) || ['side','read'].includes(name);
  function framesFor(name) {
    const n = layouts[name].count;
    return mirrored(name) ? (n-1)*2 : n;
  }
  const eyeStyles={natural:['自然',1,1,0], slim:['细长',1.04,.72,.12]};

  // [x,y,w,h,cols,count] per outfit-pose for each re-rendered hairstyle.
  const hairLayouts = /*HAIR_LAYOUTS*/{
    waves:{'cream-away':[22,172,310,68,5,85],'cream-back':[65,172,299,66,5,85],'cream-dance':[89,83,206,295,16,160],'cream-floor':[51,221,242,157,8,85],'cream-idle':[146,81,106,297,22,160],'cream-read':[153,139,135,241,15,121],'cream-rear':[87,221,251,157,8,85],'cream-rest':[53,172,310,68,5,85],'cream-run':[122,85,170,293,10,56],'cream-side':[81,65,223,313,16,181],'cream-stretch':[82,59,222,319,19,240],'cream-walk':[104,81,164,300,12,72],'sailor-away':[22,171,310,69,5,85],'sailor-back':[65,172,299,66,5,85],'sailor-dance':[89,83,206,295,16,160],'sailor-floor':[51,221,242,157,8,85],'sailor-idle':[147,81,105,297,22,160],'sailor-read':[153,139,135,241,15,121],'sailor-rear':[87,221,251,157,8,85],'sailor-rest':[53,171,310,69,5,85],'sailor-run':[122,85,170,293,10,56],'sailor-side':[81,65,223,313,16,181],'sailor-stretch':[82,59,222,319,19,240],'sailor-walk':[104,81,164,300,12,72],'yoga-away':[22,172,310,66,5,85],'yoga-back':[65,170,299,68,5,85],'yoga-dance':[89,83,206,295,16,160],'yoga-floor':[51,221,242,157,8,85],'yoga-idle':[148,81,104,297,22,160],'yoga-read':[153,139,135,241,15,121],'yoga-rear':[87,221,251,157,8,85],'yoga-rest':[53,172,310,66,5,85],'yoga-run':[122,85,170,293,10,56],'yoga-side':[81,65,223,313,16,181],'yoga-stretch':[82,59,222,319,19,240],'yoga-walk':[104,81,164,300,12,72]},
    pony:{'cream-away':[22,172,310,68,5,85],'cream-back':[65,172,299,66,5,85],'cream-dance':[89,83,206,295,16,160],'cream-floor':[51,217,242,161,8,85],'cream-idle':[146,79,89,299,24,160],'cream-read':[153,130,113,250,17,121],'cream-rear':[87,217,251,161,8,85],'cream-rest':[53,172,310,68,5,85],'cream-run':[122,84,170,294,10,56],'cream-side':[81,65,223,313,16,181],'cream-stretch':[82,59,222,319,19,240],'cream-walk':[104,81,163,300,12,72],'sailor-away':[22,171,310,69,5,85],'sailor-back':[65,172,299,66,5,85],'sailor-dance':[89,83,206,295,16,160],'sailor-floor':[51,217,242,161,8,85],'sailor-idle':[147,79,89,299,24,160],'sailor-read':[153,130,113,250,17,121],'sailor-rear':[87,217,251,161,8,85],'sailor-rest':[53,171,310,69,5,85],'sailor-run':[122,84,170,294,10,56],'sailor-side':[81,65,223,313,16,181],'sailor-stretch':[82,59,222,319,19,240],'sailor-walk':[104,81,163,300,12,72],'yoga-away':[22,172,310,66,5,85],'yoga-back':[65,170,299,68,5,85],'yoga-dance':[89,83,206,295,16,160],'yoga-floor':[51,217,242,161,8,85],'yoga-idle':[156,79,74,299,26,160],'yoga-read':[153,130,113,250,17,121],'yoga-rear':[87,217,251,161,8,85],'yoga-rest':[53,172,310,66,5,85],'yoga-run':[122,84,170,294,10,56],'yoga-side':[81,65,223,313,16,181],'yoga-stretch':[82,59,222,319,19,240],'yoga-walk':[104,81,163,300,12,72]},
    twin:{'cream-away':[22,167,310,73,5,85],'cream-back':[65,172,299,66,5,85],'cream-dance':[89,83,206,295,16,160],'cream-floor':[51,220,242,158,8,85],'cream-idle':[146,81,94,297,23,160],'cream-read':[153,139,110,241,17,121],'cream-rear':[87,220,251,158,8,85],'cream-rest':[53,167,310,73,5,85],'cream-run':[122,85,170,293,10,56],'cream-side':[81,65,223,313,16,181],'cream-stretch':[82,59,222,319,19,240],'cream-walk':[104,81,163,300,12,72],'sailor-away':[22,167,310,73,5,85],'sailor-back':[65,172,299,66,5,85],'sailor-dance':[89,83,206,295,16,160],'sailor-floor':[51,220,242,158,8,85],'sailor-idle':[147,81,93,297,23,160],'sailor-read':[153,139,110,241,17,121],'sailor-rear':[87,220,251,158,8,85],'sailor-rest':[53,167,310,73,5,85],'sailor-run':[122,85,170,293,10,56],'sailor-side':[81,65,223,313,16,181],'sailor-stretch':[82,59,222,319,19,240],'sailor-walk':[104,81,163,300,12,72],'yoga-away':[22,167,310,71,5,85],'yoga-back':[65,170,299,68,5,85],'yoga-dance':[89,83,206,295,16,160],'yoga-floor':[51,220,242,158,8,85],'yoga-idle':[151,81,89,297,24,160],'yoga-read':[153,139,110,241,17,121],'yoga-rear':[87,220,251,158,8,85],'yoga-rest':[53,167,310,71,5,85],'yoga-run':[122,85,170,293,10,56],'yoga-side':[81,65,223,313,16,181],'yoga-stretch':[82,59,222,319,19,240],'yoga-walk':[104,81,163,300,12,72]},
    braid:{'cream-away':[22,171,310,69,5,85],'cream-back':[65,172,299,66,5,85],'cream-dance':[89,83,206,295,16,160],'cream-floor':[51,221,242,157,8,85],'cream-idle':[145,81,90,297,23,160],'cream-read':[153,139,110,241,17,121],'cream-rear':[87,221,251,157,8,85],'cream-rest':[53,171,310,69,5,85],'cream-run':[122,85,170,293,10,56],'cream-side':[81,65,223,313,16,181],'cream-stretch':[82,59,222,319,19,240],'cream-walk':[104,81,163,300,12,72],'sailor-away':[22,171,310,69,5,85],'sailor-back':[65,172,299,66,5,85],'sailor-dance':[89,83,206,295,16,160],'sailor-floor':[51,221,242,157,8,85],'sailor-idle':[145,81,91,297,23,160],'sailor-read':[153,139,110,241,17,121],'sailor-rear':[87,221,251,157,8,85],'sailor-rest':[53,171,310,69,5,85],'sailor-run':[122,85,170,293,10,56],'sailor-side':[81,65,223,313,16,181],'sailor-stretch':[82,59,222,319,19,240],'sailor-walk':[104,81,163,300,12,72],'yoga-away':[22,171,310,67,5,85],'yoga-back':[65,170,299,68,5,85],'yoga-dance':[89,83,206,295,16,160],'yoga-floor':[51,221,242,157,8,85],'yoga-idle':[145,81,83,297,24,160],'yoga-read':[153,139,110,241,17,121],'yoga-rear':[87,221,251,157,8,85],'yoga-rest':[53,171,310,67,5,85],'yoga-run':[122,85,170,293,10,56],'yoga-side':[81,65,223,313,16,181],'yoga-stretch':[82,59,222,319,19,240],'yoga-walk':[104,81,163,300,12,72]}
  }/*END*/;
  // Three fixed looks; every other parameter is part of the released design.
  const presets = [
    {id:'ink', name:'墨发长裙', thumb:'ink', outfit:'cream', hairStyle:'straight', hair:'#3a3440'},
    {id:'sailor', name:'褐发水手服', thumb:'sailor-brown', outfit:'sailor', hairStyle:'twin', hair:'#8a5a3c'},
    {id:'yoga', name:'金发瑜伽装', thumb:'yoga2', outfit:'yoga', hairStyle:'pony', hair:'#ffdf73'}
  ];
  // Colours baked into the atlases; tinting only runs where a look differs.
  const defaults = {eyeStyle:'natural', iris:'#1d5847', hair:'#ffdf73'};
  function lookOf(i) {
    const {outfit,hairStyle,hair}=presets[i];
    return {outfit, hairStyle, hair, eyeStyle:'slim', iris:defaults.iris, ink:'#ba8266',
      scale:100, outline:0, cel:true, walkHip:82, runHip:82};
  }
  let choice = 2;
  try {
    const saved = presets.findIndex(p=>p.id===localStorage.getItem('stellaPreset'));
    if (saved>=0) choice = saved;
  } catch {}
  let prefs = lookOf(choice);

  let panel, settings, home, awayTimer;
  const breathStart = performance.now();
  const mask = document.createElement('canvas');
  mask.width = mask.height = 1536;
  const ink = mask.getContext('2d');
  // The renderer bakes brown linework into both atlas styles.
  const tint = document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  // The original iris has a teal gradient in both atlas styles. Locate it
  // before tinting hair, so even teal hair cannot become an eye landmark.
  function locateEyes(frame,pose,s) {
    if (pose==='rear'||pose==='away') return;
    const {width:w,height:h,data:p}=frame;
    const lying=pose==='rest'||pose==='back';
    const endX=lying?Math.min(w,78*s):w, endY=Math.min(h,86*s);
    const spots=[];
    for(let y=0;y<endY;y++) for(let x=0,i=y*w*4;x<endX;x++,i+=4) {
      const r=p[i],g=p[i+1],b=p[i+2];
      if(p[i+3]<250 || r>96 || g>142 || g-r<(s===4?28:s===2?16:9) ||
          b<g-32 || b>g+9 || b<r+4) continue;
      let spot=spots.find(a=>Math.abs(x-a.x)<5*s && Math.abs(y-a.y)<5*s);
      if(!spot) spots.push(spot={x,y,n:0});
      spot.n++;
      spot.x+=(x-spot.x)/spot.n;
      spot.y+=(y-spot.y)/spot.n;
    }
    const eyes=spots.filter(a=>a.n>=s*s && a.n<=24*s*s)
      .sort((a,b)=>b.n-a.n).slice(0,2).sort((a,b)=>lying?a.y-b.y:a.x-b.x);
    if(!eyes.length) return;
    return function applyEyes() {
      const [left,right]=eyes;
      const angle=right?Math.atan2(right.y-left.y,right.x-left.x):lying?Math.PI/2:0;
      const cos=Math.cos(angle),sin=Math.sin(angle);
      const [,width,height,tilt]=eyeStyles[prefs.eyeStyle];
      const rgb=parseInt(prefs.iris.slice(1),16);
      const color=[rgb>>16,rgb>>8&255,rgb&255];
      for(const eye of eyes) {
        const direction=right?(eye===left?-1:1):1;
        const cx=eye.x+sin*.45*s,cy=eye.y-cos*.45*s;
        const x0=Math.max(1,Math.floor(cx-7*s)),x1=Math.min(w-2,Math.ceil(cx+7*s));
        const y0=Math.max(1,Math.floor(cy-7*s)),y1=Math.min(h-2,Math.ceil(cy+7*s));
        if(prefs.iris!==defaults.iris) {
          for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) {
            if((x-eye.x)**2+(y-eye.y)**2>11*s*s) continue;
            const i=(y*w+x)*4,r=p[i],g=p[i+1],b=p[i+2];
            if(g<=r+3 || b<r || b>g+18 || g>164) continue;
            const mix=Math.min(1,(g-r)/(s===1?14:28));
            // Preserve dark pupils, specular highlights and the lighter lower rim.
            for(let c=0;c<3;c++) {
              const shade=color[c]*Math.min(1,g/100)+Math.max(0,g-100)*1.45;
              p[i+c]+=(shade-p[i+c])*mix;
            }
          }
        }
        if(prefs.eyeStyle==='natural') continue;
        // Blend an inverse local transform into the surrounding skin. Sample
        // a small immutable tile so the result is independent of scan order.
        const stride=(x1-x0+1)*4;
        const tile=new Uint8ClampedArray(stride*(y1-y0+1));
        for(let y=y0;y<=y1;y++) {
          const i=(y*w+x0)*4;
          tile.set(p.subarray(i,i+stride),(y-y0)*stride);
        }
        for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) {
          const dx=x-cx,dy=y-cy;
          const t=clamp((7-Math.sqrt(dx*dx+dy*dy)/s)/3.8,0,1);
          if(!t) continue;
          const u=(dx*cos+dy*sin),v=dy*cos-dx*sin;
          const du=u*(1/width-1),dv=v*(1/height-1)+direction*tilt*u;
          const a=x-x0+t*(du*cos-dv*sin),b=y-y0+t*(du*sin+dv*cos);
          if(a<0 || a>=x1-x0 || b<0 || b>=y1-y0) continue;
          const j=Math.floor(b)*stride+Math.floor(a)*4,fx=a%1,fy=b%1;
          for(let c=0;c<4;c++) {
            const k=j+c;
            p[(y*w+x)*4+c]=(1-fy)*((1-fx)*tile[k]+fx*tile[k+4])+
              fy*((1-fx)*tile[k+stride]+fx*tile[k+stride+4]);
          }
        }
      }
      return right?[(left.x+right.x)/2,(left.y+right.y)/2]:[left.x,left.y];
    };
  }
  // Follow the hip in crop coordinates before tinting, outlining and mirroring.
  // Smooth falloff keeps the waist and lower legs fixed across the stride.
  function shapeHip(frame,pose,s,index) {
    const walk=pose==='walk';
    // The running atlas has a narrower, flatter rear profile at the same slider value.
    const amount=walk ? (100-prefs.walkHip)/100 : (71-prefs.runHip)/100;
    if(!amount) return;
    const {data:p,width:w}=frame;
    const phase=2*Math.PI*index/(walk?72:56);
    const cy=walk?141-2*Math.cos(2*phase):142+4*Math.cos(2*phase)+(frame.height/s-293);
    const cx=walk?113+3*Math.cos(phase):96-2*Math.cos(phase);
    const start=Math.floor((cx-39)*s), end=Math.ceil((cx+38)*s);
    const maxShift=amount*(walk?27:40)*s;
    const step=amount>0?1:-1;
    const above=walk?35:24, below=walk?46:32;
    for(let y=Math.floor((cy-35)*s);y<(cy+46)*s;y++) {
      const dy=(y+.5)/s-cy;
      const shift=maxShift*Math.cos(Math.PI*.5*clamp(dy/(dy<0?above:below),-1,1))**1.45;
      if(Math.abs(shift)<.02) continue;
      const row=y*w*4;
      // Read ahead of the write position for both expansion and contraction.
      for(let x=step>0?start:end-1;x>=start && x<end;x+=step) {
        const dx=(x+.5+shift)/s-cx;
        const u=clamp(dx/(dx<0 ? 38-shift/s : 38+Math.min(0,shift/s)),-1,1);
        const src=x+shift*(1-u*u)**2;
        const dst=row+x*4;
        const a=Math.floor(src), j=row+a*4, t=src-a;
        const l=(1-t)*p[j+3], r=t*p[j+7], alpha=l+r;
        if(alpha>0) for(let c=0;c<3;c++) p[dst+c]=(l*p[j+c]+r*p[j+4+c])/alpha;
        p[dst+3]=alpha;
      }
    }
  }
  // The two side views share the same leg silhouette in opposite directions.
  // Move the upper leg onto the grounded one, retaining its antialiased edge.
  function settleLegs(frame,pose,s) {
    const {width:w,height:h,data:p}=frame, stride=w*4;
    const rear=pose==='away', supine=pose==='back';
    const top=h-(supine?68:66)*s; // hair crops can add space above the head
    const ease=t=>{t=clamp(t,0,1); return t*t*(3-2*t);};
    for(let col=(supine?162:128)*s;col<(supine?225:300)*s;col++) {
      const x=(col+.5)/s, base=4*(rear?w-1-col:col);
      const shift=s*(supine ? 6*ease((x-162)/28)*ease((213-x)/14)
        : (5*ease((x-136)/23)+5.5*ease((x-204)/64)-5.7*ease((x-277)/8))*ease((300-x)/3));
      // Split inside the original transparent gap, even at reduced resolution.
      const mid=supine?22: x<210 ? 37+(x-155)*.145 : 45+(x-210)*.11+3*ease((x-276)/6);
      let split=top+Math.floor(mid*s), min=255;
      for(let y=split-4*s,end=split+4*s;y<=end;y++) {
        const a=p[base+y*stride+3];
        if(a<min) { min=a; split=y; }
      }
      if(shift>0) {
        // Sample bottom up so the unread upper pixels stay intact. Keep the
        // knee silhouette and taper the displacement at the sole.
        const start=top+(supine?6:0)*s, heel=.48*ease((x-278)/6);
        for(let y=Math.min(top+62*s-1,split+Math.ceil(shift));y>=start;y--) {
          const delta=supine?shift*ease((y-start)/(18*s)):shift*(1-heel*ease(((y-top)/s-53)/9));
          const whole=Math.floor(delta), f=delta-whole;
          const dst=base+y*stride, j=dst-whole*stride;
          const a=y-whole<top || y-whole>split ? 0 : p[j+3]*(1-f);
          const b=y-whole<=top || y-whole>split+1 ? 0 : p[j-stride+3]*f;
          const under=y>split || (supine && y>top+17*s) ? p[dst+3]*(1-(a+b)/255) : 0;
          const alpha=a+b+under;
          if(alpha) for(let c=0;c<3;c++) p[dst+c]=((a?a*p[j+c]:0)+(b?b*p[j-stride+c]:0)+under*p[dst+c])/alpha;
          p[dst+3]=alpha;
        }
      }
      if(rear && x<160) {
        // Taper the fold from the waistband into the thigh contact shadow.
        const t=(x-128)/32, depth=Math.sin(Math.PI*t);
        const center=top+s*(34+6*t+1.4*Math.sin(2*Math.PI*t));
        for(let y=Math.floor(center-6*s);y<center+6*s;y++) {
          const d=(y+.5-center)/s, k=base+y*stride;
          const light=1+depth*(.075*Math.exp(-((d-2)**2)/4)-.28*Math.exp(-d*d/1.3)-.09*Math.exp(-d*d/10));
          for(let c=0;c<3;c++) p[k+c]*=light;
        }
      }
    }
  }
  function colorFrame(img,sx,sy,w,h,full,pose,s,index) {
    // Keep scaling filters from sampling pixels left by a wider or taller pose.
    if (tint.canvas.width!==w) tint.canvas.width=w;
    if (tint.canvas.height!==h) tint.canvas.height=h;
    tint.clearRect(0,0,w,h);
    tint.drawImage(img,sx,sy,w,h,0,0,w,h);
    const frame=tint.getImageData(0,0,w,h), pixels=frame.data;
    if(prefs.outfit==='yoga' && (pose==='walk'||pose==='run')) shapeHip(frame,pose,s,index);
    const applyEyes=(prefs.eyeStyle!==defaults.eyeStyle || prefs.iris!==defaults.iris)
      && locateEyes(frame,pose,s);
    const rgb=parseInt(prefs.hair.slice(1),16);
    const r=rgb>>16, g=rgb>>8&255, b=rgb&255;
    const line=parseInt(prefs.ink.slice(1),16);
    const lr=line>>16, lg=line>>8&255, lb=line&255;
    const hair=prefs.hair!==defaults.hair, yoga=prefs.outfit==='yoga';
    const stride=w*4;
    for (let i=0;i<pixels.length;i+=4) {
      if (!pixels[i+3]) continue;
      const red=pixels[i], green=pixels[i+1], blue=pixels[i+2];
      // Native 4x pages are lossless. Smaller sheets blend line pixels
      // with the adjacent material, particularly near transparent edges.
      let coverage=red===174 && green===119 && blue===89 ? 1 : 0;
      if (!full && !coverage) {
        const distance=Math.max(Math.abs(red-174),Math.abs(green-119),Math.abs(blue-89));
        const edge=pixels[i-1]<90 || pixels[i+7]<90 ||
          pixels[i-stride+3]<90 || pixels[i+stride+3]<90;
        if (edge) coverage=1;
        else if (distance<50 && red>green+20 && red>blue+28)
          coverage=Math.min(1,(50-distance)/30);
      }
      if (coverage) {
        pixels[i]+=(lr-red)*coverage;
        pixels[i+1]+=(lg-green)*coverage;
        pixels[i+2]+=(lb-blue)*coverage;
      } else if (hair && green-blue>32 && red-green<=63) {
        // Scale the target by the baked shading so dark hair keeps its depth.
        const mix=Math.min(1,(green-blue-32)/56), shade=Math.min(1.3,(red+green+blue)/593)**1.6;
        pixels[i]+=(r*shade-red)*mix;
        pixels[i+1]+=(g*shade-green)*mix;
        pixels[i+2]+=(b*shade-blue)*mix;
      } else if (yoga && blue>green && red>green) {
        // Apply the fabric filter before compositing user-selected colours.
        const gap=blue-green;
        const mix=Math.min(1,gap/25.5)*Math.min(1,(red-green)/12.75);
        pixels[i]-=.85*gap*mix;
        pixels[i+1]+=.76*gap*mix;
        pixels[i+2]+=.55*gap*mix;
      }
    }
    if(yoga && reclining(pose)) settleLegs(frame,pose,s);
    if (applyEyes) applyEyes();
    tint.putImageData(frame,0,0);
    return tint.canvas;
  }
  // Only exact atlas versions in this index have matching 4x renders.
  // Each entry gives the number of columns and frames per WebP page.
  const hdIndex = {
    'cream-floor-curve': [3,9],
    'cream-rear-curve': [3,9],
    'cream-idle-touchdrape': [7,14],
    'cream-walk-drape': [4,4],
    'cream-read-curve': [6,12],
    'cream-side-drape': [3,3],
    'cream-stretch-drape': [3,3],
    'cream-dance-drape': [3,6],
    'cream-run-drape': [4,4],
    'cream-rest-armdrape': [2,16],
    'cream-away-armdrape': [2,16],
    'cream-back-drape': [3,18],
    'yoga-floor-round144': [3,9],
    'yoga-rear-round144': [3,9],
    'yoga-idle-taper': [9,9],
    'yoga-walk-stroll144': [4,4],
    'yoga-read-round144': [6,12],
    'yoga-side-taper': [3,3],
    'yoga-stretch-taper': [3,3],
    'yoga-dance-taper': [3,6],
    'yoga-run-trip': [4,4],
    'yoga-rest-round144': [2,18],
    'yoga-away-round144': [2,18],
    'yoga-back-round144': [3,18],
    'sailor-floor-curve': [3,9],
    'sailor-rear-curve': [3,9],
    'sailor-idle-touchdrape': [7,14],
    'sailor-walk-drape': [4,4],
    'sailor-read-curve': [6,12],
    'sailor-side-drape': [3,3],
    'sailor-stretch-still': [3,3],
    'sailor-dance-drape': [3,6],
    'sailor-run-drape': [4,4],
    'sailor-rest-armdrape': [2,16],
    'sailor-away-armdrape': [2,16],
    'sailor-back-drape': [3,18]
  };
  const hdPages = new Map();
  const hdFailed = new Map();
  let hdFrame, hdEdge;
  function clearHD() {
    hdFrame=null;
    for (const page of hdPages.values()) {
      page.controller.abort();
      page.bitmap?.close();
    }
    hdPages.clear();
  }
  async function fetchHD(page, url, width, height, retry=false) {
    const timer=setTimeout(()=>page.controller.abort(),25000);
    try {
      const response=await fetch(media+'hd145/'+url+'.webp'+(retry?'?retry=1':''),{cache:'force-cache',signal:page.controller.signal});
      if (!response.ok) throw Error('HD page unavailable');
      const blob=await response.blob();
      if (hdPages.get(url)!==page) return;
      const bitmap=await createImageBitmap(blob, page.half ? {
        resizeWidth:width/2, resizeHeight:height/2, resizeQuality:'medium'
      } : {});
      if (hdPages.get(url)!==page) return bitmap.close();
      if (bitmap.width!==width/(page.half?2:1) || bitmap.height!==height/(page.half?2:1)) {
        bitmap.close();
        throw Error('Invalid HD page');
      }
      page.bitmap=bitmap;
    } catch {
      if (hdPages.get(url)===page) {
        if (!retry && hdFrame?.url===url && !hdFrame.playing) {
          page.controller=new AbortController();
          return fetchHD(page,url,width,height,true);
        }
        hdPages.delete(url);
        hdFailed.set(url,Date.now()+30000);
      }
      return;
    } finally {
      clearTimeout(timer);
    }
    // A paused preview or reduced-motion desktop has no next animation tick.
    if (hdFrame?.url===url && running()) hdFrame.repaint();
  }
  function highRes(img, frame, reverse, repaint, playing) {
    const spec=hdIndex[img.key.replace(/^soft-/,'')];
    hdFrame=null;
    if (!spec || typeof createImageBitmap!=='function' || navigator.connection?.saveData) return;
    const [cols,length]=spec, {w,h,count}=img.layout;
    const index=Math.floor(frame/length), total=Math.ceil(count/length);
    const fileKey=img.key.replace(/-armdrape$/,'-armrest');
    const url=fileKey+'-'+index;
    if (!playing && !hdPages.has(url)) clearHD();
    hdFrame={url,repaint,playing};
    function request(i) {
      const id=fileKey+'-'+i;
      if (hdPages.has(id) || hdFailed.get(id)>Date.now()) return;
      // Keep in-flight downloads alive on slow connections and limit decoded memory.
      const half=hdEdge===768;
      if ([...hdPages.values()].filter(p=>!p.bitmap).length>=3) return;
      if (hdPages.size>=(half?10:3)) {
        const oldest=[...hdPages].find(([key,p])=>key!==url && p.bitmap);
        if (!oldest) return;
        oldest[1].bitmap.close();
        hdPages.delete(oldest[0]);
      }
      const page={half,controller:new AbortController()};
      hdPages.set(id,page);
      const rows=Math.ceil(Math.min(length,count-i*length)/cols);
      fetchHD(page,id,cols*w*4,rows*h*4);
    }
    request(index);
    if (playing) {
      const next=index+(reverse?-1:1);
      if (next>=0 && next<total) request(next);
      else if (!mirrored(img.pose)) request(0);
      else request(index+(reverse?1:-1));
      if (hdEdge===768 && next>=0 && next<total) {
        const ahead=next+(reverse?-1:1);
        if (ahead>=0 && ahead<total) request(ahead);
      }
    }
    const bitmap=hdPages.get(url)?.bitmap;
    if (bitmap) return {bitmap, cols, frame:frame%length};
  }
  function paint(target,img,f,flip=false,playing=!reduced.matches) {
    const {x,y,w,h,cols}=img.layout;
    const frame=mirrored(img.pose)?Math.min(f,framesFor(img.pose)-f):f;
    // Keep 4x for enlarged views, stills and high pixel densities.
    // A running desktop pet can cache a complete seated loop at 2x.
    const edge=target===ctx && playing && size*(window.devicePixelRatio||1)<=768 ? 768 : 1536;
    if (hdEdge!==edge) {
      clearHD();
      hdEdge=edge;
    }
    if (target.canvas.width!==edge) target.canvas.width=target.canvas.height=edge;
    const source=img;
    const hd=highRes(img,frame,frame!==f,()=>paint(target,source,f,flip,playing),playing);
    const columnCount=hd?.cols||cols, offset=hd?.frame??frame;
    const ratio=edge/384;
    const sw=hd?w*ratio:w, sh=hd?h*ratio:h;
    const rect=[offset%columnCount*sw,Math.floor(offset/columnCount)*sh,sw,sh,x*ratio,y*ratio,w*ratio,h*ratio];
    if (target.canvas.dataset.outfit!==prefs.outfit) target.canvas.dataset.outfit=prefs.outfit;
    target.canvas.dataset.quality=hd?'4x':'1x';
    img=hd?.bitmap||img;
    if (hd || img.crossOrigin==='anonymous') {
      img=colorFrame(img,rect[0],rect[1],sw,sh,hd && edge===1536,source.pose,sw/w,frame);
      rect[0]=rect[1]=0;
    }
    target.setTransform(flip ? -1 : 1,0,0,1,flip ? edge : 0,0);
    target.clearRect(0,0,edge,edge);
    if (prefs.outline) {
      const left=Math.floor(x*ratio), top=Math.floor(y*ratio);
      const width=Math.ceil(w*ratio)+1, height=Math.ceil(h*ratio)+1;
      ink.clearRect(left,top,width,height);
      ink.drawImage(img,...rect);
      ink.globalCompositeOperation = 'source-in';
      ink.fillStyle = prefs.ink;
      ink.fillRect(left,top,width,height);
      ink.globalCompositeOperation = 'source-over';
      const radius=prefs.outline*edge/448;
      for (let i=0; i<12; i++) {
        const a = i*Math.PI/6;
        target.drawImage(mask,left,top,width,height,left+radius*Math.cos(a),top+radius*Math.sin(a),width,height);
      }
    }
    target.drawImage(img,...rect);
  }
  function loadImage(url, readable) {
    return new Promise((resolve,reject)=>{
      const img = new Image();
      if (readable) img.crossOrigin = 'anonymous';
      const timer = setTimeout(()=>{
        img.removeAttribute('src');
        finish(new Error('Atlas request timed out'));
      }, 18000);
      function finish(error) {
        clearTimeout(timer);
        img.onload = img.onerror = null;
        if (error) reject(error);
        else resolve(img);
      }
      img.onload = ()=>finish();
      img.onerror = ()=>finish(new Error('Atlas unavailable or invalid'));
      img.src = url;
    });
  }
  async function loadSheet(key,name,layout) {
    const url = media+key+'.webp';
    for (let attempt=0; attempt<3; attempt++) {
      try {
        // Hair and line tinting need pixel access. A display-only image can still animate.
        const src = attempt ? url+'?retry='+Date.now()+'-'+attempt : url;
        const img = await loadImage(src,attempt<2);
        if (img.naturalWidth!==layout.cols*layout.w ||
            img.naturalHeight!==Math.ceil(layout.count/layout.cols)*layout.h) {
          throw new Error('Unexpected atlas dimensions');
        }
        img.pose = name;
        img.layout = layout;
        img.key = key;
        return img;
      } catch (error) {
        if (attempt===2 || !running() || !images.has(key)) throw error;
        await new Promise(resolve=>setTimeout(resolve,300*(attempt+1)));
      }
    }
  }
  async function sheet(name) {
    const yoga = prefs.outfit==='yoga';
    const tapered = yoga && ['idle','dance','side','stretch'].includes(name);
    const draped = prefs.outfit==='sailor' && Object.hasOwn(outfitLayouts.sailor,name);
    let atlas = yoga && name==='run' ? 'stride' : 'curve';
    if (draped) atlas = 'drape';
    if (name==='idle') atlas = 'touch';
    // Tripo biped run clip legs (bent knees, back-kick) for every outfit.
    if (name==='run') atlas = 'trip';
    if (yoga && name==='walk') atlas = 'stroll144';
    if (name==='rest' || name==='away') atlas = 'armrest';
    if (yoga && ['floor','rear','read','back','rest','away'].includes(name)) atlas = 'round144';
    if (tapered) atlas = 'taper';
    if (outfitLayouts[prefs.outfit]?.[name] && (prefs.outfit==='sailor' || prefs.outfit==='cream')) {
      atlas = name==='idle' ? 'touchdrape' : (name==='rest' || name==='away') ? 'armdrape' : 'drape';
    }
    // Standing: right hand wraps the left wrist; grip2 keeps both elbows clear of the torso.
    if (name==='idle') atlas = 'grip2';
    // Every hairstyle is its own 3D render; the long straight cut keeps the
    // original atlases (and their 4x pages), the others live under hair/<style>/.
    const styled = hairLayouts[prefs.hairStyle];
    if (prefs.outfit==='sailor' && name==='stretch' && !styled) atlas='still';
    const key = (styled ? 'hair/'+prefs.hairStyle+'/' : '') + (prefs.cel ? '' : 'soft-') + prefs.outfit+'-'+name+'-'+atlas;
    let pending = images.get(key);
    if (!pending) {
      const cell = styled?.[prefs.outfit+'-'+name];
      const layout = cell ? {x:cell[0],y:cell[1],w:cell[2],h:cell[3],cols:cell[4],count:cell[5]}
        : outfitLayouts[prefs.outfit]?.[name] || layouts[name];
      pending = loadSheet(key,name,layout);
      images.set(key,pending);
      if (images.size>2) images.delete(images.keys().next().value);
    }
    try {
      const img = await pending;
      // Retry full color access next time, without discarding the user's chosen tint.
      if (!img.crossOrigin && images.get(key)===pending) images.delete(key);
      return img;
    } catch (error) {
      if (images.get(key)===pending) images.delete(key);
      throw error;
    }
  }
  function freeze() {
    clearHD();
    revision++;
    cancelAnimationFrame(frameTimer);
    clearTimeout(awayTimer);
    clearTimeout(actionTimer);
    if (home != null) {
      delete layer.dataset.away;
      place(home,foot);
      home = null;
    }
  }
  // About every ten seconds the next action starts, drawn without repeats
  // from every pose. Moves return to standing; holds last until the slot ends.
  const moves = ['walk','run','side','stretch','dance'];
  const slot = () => performance.now()+rand(8500,11500);
  function settle() { play('idle', perform, slot()); }
  function perform() {
    if (!remaining.length) remaining = Object.keys(poses).filter(n=>n!==layer.dataset.pose);
    const name = remaining.splice(Math.floor(Math.random()*remaining.length),1)[0];
    const due = slot();
    if (moves.includes(name)) play(name,()=>play('idle',perform,due));
    else play(name,perform,due);
  }
  async function play(name,next,due) {
    if (!running() || drag || panel.open) return;
    freeze();
    const token = revision;
    let img;
    try { img = await sheet(name); }
    catch {
      if (revision===token) actionTimer = setTimeout(settle,4000);
      return;
    }
    if (token!==revision) return;
    const start = x, dir = start > (innerWidth-size)/2 ? -1 : 1;
    const walk = name==='walk', run = name==='run';
    const cycle = poses[name][1], count = framesFor(name);
    const distance = run ? (dir<0 ? start+size : innerWidth-start)
      : Math.min(size*1.42,dir<0 ? start : innerWidth-size-start);
    const legTime = cycle*distance/(size*.48);
    const trip = distance/size*cycle/.72;
    const delay = rand(2100,3900);
    const duration = due ? Math.max(0,due-performance.now())
      : run ? 2*trip+delay : walk ? legTime : name==='read' ? cycle*3 : cycle;
    if (run) {
      home = start;
      layer.dataset.away = 'true';
    }
    if (layer.dataset.pose!==name && !reduced.matches) {
      ctx.canvas.animate([{opacity:0},{opacity:1}],{duration:210});
    }
    layer.dataset.pose = name;
    place(start,foot);
    const began = performance.now();
    let previous = -1;
    function draw() {
      const t = Math.min(duration,performance.now()-began);
      const back = run && t>=trip+delay;
      const elapsed = name==='floor' ? performance.now()-breathStart : back ? t-trip-delay : t;
      if (walk) place(start+dir*distance*t/legTime,foot);
      if (run) {
        const progress = back ? 1-elapsed/trip : Math.min(1,t/trip);
        layer.style.transform = 'translate3d('+(start+dir*distance*progress)+'px,'+(foot-size*.975)+'px,0)';
        if (!back && t>=trip) {
          awayTimer = setTimeout(draw,trip+delay-t);
          return;
        }
      }
      const f = Math.floor(elapsed/cycle*count)%count;
      if (previous!==f) paint(ctx,img,f,(walk||run) && (back ? dir<0 : dir>0));
      previous=f;
      if (!reduced.matches && t<duration) frameTimer=requestAnimationFrame(draw);
    }
    draw();
    if (!reduced.matches) actionTimer=setTimeout(next||perform,duration);
  }
  function buildSettings() {
    settings = document.createElement('button');
    settings.type = 'button';
    settings.className = 'stella-gear';
    settings.textContent = '⚙';
    settings.title = '切换形象';
    settings.setAttribute('aria-label',settings.title);
    layer.append(settings);
    panel = document.createElement('dialog');
    panel.id = 'stellaLook';
    panel.setAttribute('aria-label',settings.title);
    panel.innerHTML = '<header><strong>选择形象</strong><button data-close aria-label="关闭">×</button></header>'+
      '<div class="stella-picks" role="radiogroup" aria-label="形象">'+presets.map((p,i)=>
        '<button type="button" role="radio" data-pick="'+i+'"><img src="'+media+'pick/'+p.thumb+'.webp" alt="" loading="lazy"><span>'+p.name+'</span></button>').join('')+'</div>';
    document.body.append(panel);
    const picks = panel.querySelectorAll('[data-pick]');
    picks.forEach(b=>b.onclick=()=>{
      choice = +b.dataset.pick;
      prefs = lookOf(choice);
      try { localStorage.setItem('stellaPreset',presets[choice].id); } catch {}
      panel.close();
    });
    panel.querySelector('[data-close]').onclick=()=>panel.close();
    panel.onclose=()=>{ if (running()) settle(); };
    settings.onclick=()=>{
      freeze();
      picks.forEach(b=>b.setAttribute('aria-checked',+b.dataset.pick===choice));
      panel.showModal();
    };
  }
  function stop() {
    panel.close();
    images.clear();
    freeze();
    drag = null;
  }
  function build() {
    layer = document.createElement('div');
    layer.id = 'stellaFx';
    layer.dataset.pose = 'floor';
    layer.innerHTML = '<canvas width="1536" height="1536" aria-hidden="true"></canvas>'+
      '<button type="button" class="stella-touch"></button>';
    // Shift the lavender fabric toward sky blue in sRGB. Keep warm skin,
    // hair and the original alpha untouched.
    layer.insertAdjacentHTML('beforeend', `
      <svg width="0" height="0" aria-hidden="true" style="position:absolute">
        <defs><filter id="stellaSky" color-interpolation-filters="sRGB">
          <feColorMatrix in="SourceGraphic" values="
            1  .85 -.85 0 0
            0  .24  .76 0 0
            0 -.55 1.55 0 0
            0  -10   10 0 0" result="sky"/>
          <feColorMatrix in="SourceGraphic" values="
            0 0 0 0 0
            0 0 0 0 0
            0 0 0 0 0
            20 -20 0 0 0" result="warmRed"/>
          <feComposite in="sky" in2="warmRed" operator="in"/>
          <feComposite in2="SourceGraphic" operator="atop"/>
        </filter></defs>
      </svg>`);
    document.body.append(layer);
    ctx = layer.querySelector('canvas').getContext('2d');
    touch = layer.querySelector('.stella-touch');
    buildSettings();
    touch.onpointerdown = e => {
      if (drag || e.button !== 0) return;
      freeze();
      suppress = false;
      drag = {id:e.pointerId, left:x, floor:foot, cx:e.clientX, cy:e.clientY};
      touch.setPointerCapture(e.pointerId);
    };
    touch.onpointermove = e => {
      if (drag?.id !== e.pointerId) return;
      const dx = e.clientX-drag.cx, dy = e.clientY-drag.cy;
      if (Math.hypot(dx,dy)>5) suppress = true;
      if (suppress) place(drag.left+dx, drag.floor+dy);
    };
    touch.onpointerup = touch.onpointercancel = touch.onlostpointercapture = e => {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      settle();
    };
    touch.onclick = e => {
      if (e.detail && suppress) return;
      if (!reduced.matches) play(Math.random()<.5?'dance':'stretch',settle);
    };
    window.addEventListener('resize', () => {
      const moving = ['run','walk'].includes(layer.dataset.pose);
      if (moving && running() && !panel.open) settle();
      resize();
    });
    document.addEventListener('visibilitychange', () => {
      if (!active) return;
      if (document.hidden) stop();
      else { resize(); settle(); }
    });
    reduced.addEventListener('change', settle);
  }
  window.Stella = { setActive(on) {
    if (on && !layer) build();
    if (!layer) return;
    updateLabels();
    if (active === on) return;
    active = on;
    layer.hidden = !on;
    if (!running()) return stop();
    resize();
    settle();
  }};
})();
