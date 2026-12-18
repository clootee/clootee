// Rendered from Nyzuvi Anime. Only the selected theme loads media.
(function () {
  const base = 'https://fwh.bcebos.com/wl100/clootee/stella63/';
  const lines = [
    '嗨，你来啦！今天也让我陪你吧。',
    '见到你真好。今天过得怎么样呀？',
    '回来啦？我刚好想跟你说说话。',
    '你好呀，我是星遥。以后多多关照啦！',
    '嗯？我在听。你慢慢说呀。',
    '被你发现啦！我刚才在偷偷数星星。',
    '要不要猜猜我在想什么？是下班后的第一顿饭！',
    '今天有什么好消息吗？小小的也算哦。',
    '我刚学了个舞步。跳给你看看吧！',
    '坐久啦。一起伸个懒腰吧！',
    '有点累了吧？来，陪我深呼吸一下。',
    '你一叫我，我就来啦。是不是很默契？',
    '今天想听什么歌呀？我来陪你打拍子。',
    '想出去走走吗？晚风一定很舒服。',
    '刚才那一步挺不容易的吧？辛苦你啦。',
    '给你留了个位置。来这儿歇一会儿吧。',
    '哎呀，干嘛呀？哎呀，不要这样嘛。',
    '哈哈，好痒呀！先让我缓一缓。',
    '好啦好啦，我看到你啦。轻一点嘛。',
    '嘿，记得喝口水呀。我也休息一会儿。',
    '窗外是什么颜色呀？我最喜欢日落时的橘子色。',
    '要是卡住了，就先放一放吧。说不定等会儿就有灵感了。',
    '忙你的吧。不用特意回我哦。',
    '偶尔发会儿呆也挺好的。你觉得呢？',
  ];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const images = new Map();
  const bags = new Map();
  const rand = (low, high) => low + Math.random() * (high - low);
  const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
  let layer, touch, sound, bubble, ctx, voice;
  let active = false, muted = localStorage.getItem('stellaMuted') === '1';
  let x, foot, size, drag, suppress, lastTap = 0, lastLine = -1;
  let frameTimer, actionTimer, chatTimer, captionTimer, revision = 0;
  const running = () => active && !document.hidden;

  function pick(start, end) {
    let bag = bags.get(start);
    if (!bag || !bag.length) {
      bag = Array.from({length:end-start}, (_, i) => start+i);
      bags.set(start, bag);
    }
    let index = Math.floor(Math.random() * bag.length);
    if (bag[index] === lastLine) index = (index+1) % bag.length;
    return bag.splice(index, 1)[0];
  }
  const hairStyles={straight:['长直发','Straight'],waves:['大波浪','Waves'],pony:['高马尾','Ponytail'],twin:['双马尾','Twin tails'],braid:['双麻花辫','Braids']};
  const prefs={hairStyle:localStorage.getItem('stellaHairStyle'),hair:'#452942',ink:'#301b32',iris:'#fff1ee',outline:0};
  if(!Object.hasOwn(hairStyles,prefs.hairStyle)) prefs.hairStyle='straight';
  let hairPicker;
  // Crown centres in the original 448px atlas cells, before horizontal mirroring.
  const crowns={
    "idle": [[224, 121], [225, 121], [226, 121], [225, 121], [224, 121], [222, 121], [221, 121], [222, 121]],
    "walk": [[220, 121], [219, 122], [217, 123], [217, 125], [216, 128], [216, 126], [216, 123], [216, 121], [216, 121], [216, 122], [216, 123], [216, 125], [217, 128], [220, 125], [221, 123], [221, 121]],
    "dance": [[224, 121], [221, 121], [218, 121], [216, 121], [214, 122], [212, 122], [211, 122], [210, 122], [210, 122], [210, 122], [211, 122], [212, 122], [214, 121], [216, 121], [219, 121], [221, 121], [224, 121], [227, 121], [230, 121], [232, 121], [234, 122], [236, 122], [237, 122], [237, 123], [238, 122], [237, 122], [236, 122], [235, 122], [233, 122], [230, 121], [228, 121], [225, 121]],
    "stretch": [[224, 121], [221, 121], [218, 121], [216, 121], [214, 122], [212, 122], [210, 122], [210, 123], [209, 123], [210, 123], [210, 123], [212, 123], [214, 122], [216, 122], [218, 122], [221, 122], [224, 122], [227, 122], [230, 122], [232, 122], [234, 122], [236, 123], [237, 123], [238, 123], [238, 123], [237, 123], [236, 123], [235, 122], [233, 122], [230, 121], [228, 121], [225, 121]],
    "rest": [[131, 179], [132, 179], [132, 179], [132, 179], [132, 179], [131, 179], [130, 179], [130, 179]]};
  const hairTracks=new Map();
  function hairTrack(pose) {
    if(hairTracks.has(pose)) return hairTracks.get(pose);
    const roots=crowns[pose], resting=pose==='rest';
    const total=resting?36:roots.length;
    const dt={idle:.78,walk:1.13,stretch:3.6,dance:2.2,rest:4.5}[pose]/total;
    const sample=i=>roots[resting?0:i];
    // Pre-roll damped links so scrubbing and looping reproduce the same swing.
    const linkCount=22,angles=new Float64Array(linkCount),speed=new Float64Array(linkCount);
    const track=[],walk=pose==='walk';
    for(let k=0;k<total*3;k++) {
      const i=k%total, [cx,cy]=sample(i), prev=sample((i+total-1)%total);
      const phase=2*Math.PI*i/total;
      const wind=walk ? .29 : 0;
      const sway=resting ? .08 : walk ? .18 : pose==='dance' ? .22 : .11;
      const drive=wind+sway*Math.sin(phase*(wind?2:1))-
        clamp((cx-prev[0])/(dt*290),-.42,.42);
      const steps=Math.ceil(dt*120),step=dt/steps;
      for(let sub=0;sub<steps;sub++) {
        for(let j=0;j<linkCount;j++) {
          const target=.82*(j?angles[j-1]:drive)+.18*drive;
          speed[j]+=step*(950*(target-angles[j])-46*speed[j]);
          angles[j]+=step*speed[j];
        }
      }
      if(k>=total*2) track.push({cx,cy,angles:angles.slice()});
    }
    hairTracks.set(pose,track);
    return track;
  }

  function drawHair(c,root,pose) {
    if(!root) return;
    const {cx,cy,angles}=root,style=prefs.hairStyle;
    const resting=pose==='rest',profile=pose==='walk';
    const pony=style==='pony',twin=style==='twin',braid=style==='braid';
    const tied=pony||twin||braid, waves=style==='waves';
    const length=resting?94:134;
    c.save();
    c.translate(cx,cy);
    c.scale(1.09,1.09);
    if(resting) c.rotate(-.29);
    c.lineJoin=c.lineCap='round';
    function path(points,close=false) {
      c.beginPath();
      for(const [x,y] of points) c.lineTo(x,y);
      if(close) c.closePath();
    }
    for(const side of pony?[1]:[-1,1]) {
      const far=profile && side!==1;
      const dy=pony?-15:twin?-9:braid?12:1;
      const dx=side*(pony?13:tied?19:15);
      const originX=far?6:dx;
      const originY=dy;
      const points=[],left=[],right=[],shine=[];
      let x=originX,y=originY;
      const count=angles.length;
      for(let j=0;j<=count;j++) {
        const t=j/count;
        const lift=pony?2.12:twin?1.85:braid ? .77:.28;
        const curve=lift*Math.exp(-t*(pony||twin?5:4));
        const wave=waves ? .59*Math.sin(14*t+.2):.09*Math.sin(7*t);
        let angle=angles[Math.min(j,count-1)]*(1+side*.13)*(braid ? .74:1)
          +side*(curve+wave+.035);
        if(far) angle=(curve*.53+.28+wave)+angles[Math.min(j,count-1)]*.75;
        const vx=Math.sin(angle),vy=Math.cos(angle);
        const radius=(pony?12:twin?9:braid?7:waves?12:9)*(far ? .76:1)*
          (tied ? .36+.72*Math.min(1,t*6):1)*(1-t**3)*
          (braid ? .85+.15*Math.cos(t*Math.PI*20):1);
        const normalX=vy*radius,normalY=-vx*radius;
        points.push([x,y]);
        left.push([x-normalX,y-normalY]);
        right.push([x+normalX,y+normalY]);
        shine.push([x-normalX*.58,y-normalY*.58]);
        const step=length*(far ? .85:1)/count;
        x+=step*vx;
        y+=step*vy;
      }
      path(left.concat(right.slice().reverse()),true);
      c.strokeStyle=prefs.ink;
      c.lineWidth=1.6+prefs.outline*1.7;
      c.stroke();
      c.fillStyle=prefs.hair;
      c.fill();
      path(shine.slice(2,-2));
      c.lineWidth=1.5;
      c.strokeStyle='rgba(255,255,255,.42)';
      c.stroke();
      c.strokeStyle=prefs.ink;
      c.lineWidth=.8;
      c.globalAlpha=.65;
      if(braid) {
        for(let j=2;j<count-2;j+=2) {
          path([left[j],points[j+2],right[j+1]]);
          c.stroke();
        }
      } else {
        path(points.slice(6,-1));
        c.stroke();
      }
      c.globalAlpha=1;
      if(tied && !far) {
        c.beginPath();
        c.arc(originX,originY,6,0,Math.PI*2);
        c.fillStyle=prefs.iris;
        c.fill();
        c.stroke();
      }
    }
    c.restore();
  }

  function place(left, floor) {
    const rest = layer.dataset.pose === 'rest';
    x = clamp(left, 0, innerWidth-size);
    foot = clamp(floor, (rest ? .36 : .98)*size, innerHeight-8);
    const top = foot - size*(rest ? .64 : .975);
    layer.style.transform = 'translate3d('+x+'px,'+top+'px,0)';
    bubble.style.transform = '';
    if (!bubble.hidden) {
      const y = bubble.getBoundingClientRect().top;
      if (y < 5) bubble.style.transform = 'translateY('+(5-y)+'px)';
    }
  }
  function resize() {
    if (!running()) return;
    size = layer.getBoundingClientRect().width;
    place(x ?? innerWidth-size-22, foot ?? innerHeight-105);
  }
  function updateLabels() {
    const zh=T('themeStella').includes('星遥');
    hairPicker.setAttribute('aria-label',zh?'发型':'Hairstyle');
    for(const option of hairPicker.options) option.textContent=hairStyles[option.value][zh?0:1];
    touch.title = T('stellaPet');
    touch.setAttribute('aria-label', touch.title);
    sound.title = T(muted ? 'stellaVoice' : 'stellaMute');
    sound.setAttribute('aria-label', sound.title);
    sound.textContent = muted ? '🔇' : '🔊';
  }
  function say(id) {
    voice.pause();
    lastLine = id;
    bubble.textContent = lines[id];
    bubble.hidden = false;
    place(x, foot);
    clearTimeout(captionTimer);
    captionTimer = setTimeout(() => { bubble.hidden = true; }, 6500);
    if (!muted) {
      voice.src = base+id+'.mp3';
      // A restored tab may require a user gesture. Keep the caption visible.
      voice.play().catch(() => {});
    }
  }
  function chatLater() {
    clearTimeout(chatTimer);
    if (!running() || muted) return;
    chatTimer = setTimeout(() => {
      if (running() && !drag && document.hasFocus() && bubble.hidden &&
          !document.activeElement.matches('input,textarea,[contenteditable=true]')) say(pick(19,24));
      chatLater();
    }, rand(240000, 480000));
  }
  function freeze() {
    revision++;
    clearTimeout(frameTimer);
    clearTimeout(actionTimer);
  }
  let standNext = true;
  function rest() { play('rest', perform, performance.now() + rand(10000,30000)); }
  function perform() {
    if (!running() || drag || reduced.matches) return;
    const trick = ['walk','dance','stretch'][pick(30,33)-30];
    // Count the trick and both transitions toward the next start time.
    const due = performance.now() + rand(10000,30000);
    play('idle', () => play(trick, () => {
      const pose = standNext ? 'idle' : 'rest';
      standNext = !standNext;
      if (pose === 'idle') play(pose, perform, due);
      else play('idle', () => play(pose, perform, due));
    }));
  }
  function play(name, next, due) {
    freeze();
    if (!running() || drag) return;
    const token = revision;
    let img = images.get(name);
    if (!img) {
      img = new Image();
      img.src = base+name+'.webp';
      images.set(name, img);
    }
    img.decode().then(() => {
      if (revision !== token) return;
      const resting = name === 'rest', walking = name === 'walk';
      const start = x, dir = start > (innerWidth-size)/2 ? -1 : 1;
      const distance = Math.min(size*1.35, dir < 0 ? x : innerWidth-size-x);
      const count = img.height / 448 * 4;
      const duration = {walk:3390, idle:780, dance:4400, stretch:3600}[name];
      const before = layer.dataset.pose;
      layer.dataset.pose = name;
      place(x, foot);
      if (before !== name && !reduced.matches) {
        ctx.canvas.animate([{opacity:0},{opacity:1}], {duration:190});
      }
      const began = performance.now();
      function draw() {
        const t = performance.now()-began;
        const phase = due && !resting ? (t % duration)/duration : Math.min(1, t/duration);
        if (walking) place(start+dir*distance*phase, foot);
        let f = Math.floor(phase*count*(walking ? 3 : name === 'dance' ? 2 : 1)) % count;
        if (resting) {
          const speaking = !voice.paused && !voice.ended;
          f = t%4200 < 145 && t>200 ? 4 : speaking && t%340<170 ? 2 : 0;
        }
        ctx.setTransform(walking && dir>0 ? -1 : 1,0,0,1,walking && dir>0 ? 448 : 0,0);
        ctx.clearRect(0,0,448,448);
        const track=hairTrack(name);
        const index=resting?Math.floor(t/125)%track.length:f;
        drawHair(ctx,track[index],name);
        ctx.drawImage(img, f%4*448, Math.floor(f/4)*448,448,448,0,0,448,448);
        if (!reduced.matches) frameTimer = setTimeout(draw, resting ? 125 : 60);
      }
      draw();
      if (!reduced.matches) actionTimer = setTimeout(next, due ? Math.max(0, due - began) : duration);
    }).catch(() => {
      images.delete(name);
      if (revision === token) actionTimer = setTimeout(rest, 4000);
    });
  }
  function stop() {
    freeze();
    clearTimeout(chatTimer);
    clearTimeout(captionTimer);
    voice.pause();
    bubble.hidden = true;
    drag = null;
    lastTap = 0;
  }
  function build() {
    layer = document.createElement('div');
    layer.id = 'stellaFx';
    layer.dataset.pose = 'rest';
    layer.innerHTML = '<canvas width="448" height="448" aria-hidden="true"></canvas>'+
      '<button type="button" class="stella-touch"></button>'+
      '<output hidden aria-live="polite"></output><button type="button" class="stella-sound"></button>';
    document.body.append(layer);
    ctx = layer.querySelector('canvas').getContext('2d');
    touch = layer.querySelector('.stella-touch');
    sound = layer.querySelector('.stella-sound');
    bubble = layer.querySelector('output');
    hairPicker=document.createElement('select');
    hairPicker.className='stella-hair';
    for(const key of Object.keys(hairStyles)) hairPicker.add(new Option('',key));
    hairPicker.value=prefs.hairStyle;
    hairPicker.onchange=()=>{
      prefs.hairStyle=hairPicker.value;
      localStorage.setItem('stellaHairStyle',prefs.hairStyle);
      if(reduced.matches) rest();
    };
    layer.append(hairPicker);
    voice = new Audio();
    voice.volume = .74;
    sound.onclick = () => {
      muted = !muted;
      localStorage.setItem('stellaMuted', muted ? '1' : '0');
      updateLabels();
      if (muted) voice.pause();
      else say(pick(0,4));
      chatLater();
    };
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
      rest();
    };
    touch.onclick = e => {
      if (e.detail && suppress) return;
      const now = Date.now();
      const poke = now-lastTap < 2100 && Math.random()<.65;
      lastTap = now;
      const id = poke ? pick(16,19) : pick(4,16);
      say(id);
      chatLater();
      if (!reduced.matches && (id === 8 || id === 9)) play(id === 8 ? 'dance' : 'stretch', rest);
      else rest();
    };
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => {
      if (!active) return;
      if (document.hidden) stop();
      else { resize(); rest(); chatLater(); }
    });
    reduced.addEventListener('change', rest);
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
    rest();
    say(pick(0,4));
    chatLater();
  }};
})();
