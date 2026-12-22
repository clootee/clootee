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
    layer.style.width = Math.min(280,innerWidth-10,innerHeight-20)+'px';
    size = layer.getBoundingClientRect().width;
    place(center==null ? innerWidth-size-22 : center-size/2, foot ?? innerHeight-105);
  }
  function updateLabels() {
    touch.title = T('stellaPet');
    touch.setAttribute('aria-label', touch.title);
  }
  const media = 'https://fwh.bcebos.com/wl100/clootee/stella-belle/v1/';
  const poses = {
    floor:['侧坐',4800], rear:['背向侧坐',6200], idle:['站立',4437], walk:['漫步',1370], read:['坐读',7167],
    side:['侧伸展',7200], stretch:['上伸展',5900], dance:['轻舞',4000], run:['小跑',960],
    rest:['侧卧',5200], away:['背向侧卧',5200], back:['仰卧',5200]
  };
  // Per look and pose: [x,y,w,h,cols,frames] of the cropped cells in a 576px square.
  // Face, hair colour and outfit are baked in; the page only plays the frames.
  const CELL = 576;
  const layouts = /*LAYOUTS*/{
    ink:{floor:[79,334,357,229,8,85], rear:[134,334,370,229,8,85], idle:[222,124,127,439,21,120], walk:[159,124,238,444,12,72], read:[232,211,174,355,14,91], side:[124,100,330,463,14,121], stretch:[126,91,326,472,16,160], dance:[137,127,302,436,14,120], run:[186,130,248,433,10,56], rest:[81,261,460,95,5,85], away:[35,261,460,95,5,85], back:[101,260,442,94,5,85]},
    sailor:{floor:[79,334,357,229,8,85], rear:[134,334,370,229,8,85], idle:[222,124,128,439,21,120], walk:[159,124,238,444,12,72], read:[232,211,178,355,14,91], side:[124,100,330,463,14,121], stretch:[126,91,326,472,16,160], dance:[137,127,302,436,14,120], run:[186,130,248,433,10,56], rest:[81,260,460,96,5,85], away:[35,260,460,96,5,85], back:[101,260,442,94,5,85]},
    yoga:{floor:[79,329,357,234,8,85], rear:[134,329,370,234,8,85], idle:[237,122,104,441,23,120], walk:[159,124,238,444,12,72], read:[232,198,164,368,15,91], side:[124,100,330,463,14,121], stretch:[126,91,326,472,16,160], dance:[137,127,302,436,14,120], run:[186,129,248,434,10,56], rest:[81,265,460,89,5,85], away:[35,266,460,88,5,85], back:[99,258,444,96,5,85]},
  }/*END*/;
  const sitting = name => name==='floor' || name==='rear';
  const reclining = name => name==='rest' || name==='away' || name==='back';
  const mirrored = name => sitting(name) || reclining(name) || ['side','read'].includes(name);
  const framesFor = img => mirrored(img.pose) ? (img.layout.count-1)*2 : img.layout.count;

  // Three fixed looks; every parameter is part of the released design.
  const presets = [
    {id:'ink', name:'墨发长裙'},
    {id:'sailor', name:'栗发水手服'},
    {id:'yoga', name:'金发运动装'}
  ];
  let choice = 2;
  try {
    const saved = presets.findIndex(p=>p.id===localStorage.getItem('stellaPreset'));
    if (saved>=0) choice = saved;
  } catch {}
  let panel, settings, home, awayTimer;
  const breathStart = performance.now();
  function paint(img,f,flip) {
    const {x,y,w,h,cols} = img.layout;
    const frame = mirrored(img.pose) ? Math.min(f,framesFor(img)-f) : f;
    ctx.setTransform(flip ? -1 : 1,0,0,1,flip ? CELL : 0,0);
    ctx.clearRect(0,0,CELL,CELL);
    ctx.drawImage(img,frame%cols*w,Math.floor(frame/cols)*h,w,h,x,y,w,h);
  }
  function loadImage(url) {
    return new Promise((resolve,reject)=>{
      const img = new Image();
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
        const src = attempt ? url+'?retry='+Date.now()+'-'+attempt : url;
        const img = await loadImage(src);
        if (img.naturalWidth!==layout.cols*layout.w ||
            img.naturalHeight!==Math.ceil(layout.count/layout.cols)*layout.h) {
          throw new Error('Unexpected atlas dimensions');
        }
        img.pose = name;
        img.layout = layout;
        return img;
      } catch (error) {
        if (attempt===2 || !running() || !images.has(key)) throw error;
        await new Promise(resolve=>setTimeout(resolve,300*(attempt+1)));
      }
    }
  }
  async function sheet(name) {
    const look = presets[choice].id, key = look+'-'+name;
    let pending = images.get(key);
    if (!pending) {
      const [x,y,w,h,cols,count] = layouts[look][name];
      pending = loadSheet(key,name,{x,y,w,h,cols,count});
      images.set(key,pending);
      if (images.size>2) images.delete(images.keys().next().value);
    }
    try { return await pending; }
    catch (error) {
      if (images.get(key)===pending) images.delete(key);
      throw error;
    }
  }
  function freeze() {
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
    const cycle = poses[name][1], count = framesFor(img);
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
      if (previous!==f) paint(img,f,(walk||run) && (back ? dir<0 : dir>0));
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
        '<button type="button" role="radio" data-pick="'+i+'"><img src="'+media+'pick-'+p.id+'.webp" alt="" loading="lazy"><span>'+p.name+'</span></button>').join('')+'</div>';
    document.body.append(panel);
    const picks = panel.querySelectorAll('[data-pick]');
    picks.forEach(b=>b.onclick=()=>{
      choice = +b.dataset.pick;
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
    layer.innerHTML = '<canvas width="576" height="576" aria-hidden="true"></canvas>'+
      '<button type="button" class="stella-touch"></button>';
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
