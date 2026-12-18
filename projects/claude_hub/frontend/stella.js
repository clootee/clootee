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
  // Each hairstyle is a separate 3D render of every pose (hair/<style>/ on BOS).
  const prefs={hairStyle:localStorage.getItem('stellaHairStyle')};
  if(!Object.hasOwn(hairStyles,prefs.hairStyle)) prefs.hairStyle='straight';
  let hairPicker;
  const atlas=name=>(prefs.hairStyle==='straight'?'':'hair/'+prefs.hairStyle+'/')+name;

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
    const key = atlas(name);
    let img = images.get(key);
    if (!img) {
      img = new Image();
      img.src = base+key+'.webp';
      images.set(key, img);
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
        ctx.drawImage(img, f%4*448, Math.floor(f/4)*448,448,448,0,0,448,448);
        if (!reduced.matches) frameTimer = setTimeout(draw, resting ? 125 : 60);
      }
      draw();
      if (!reduced.matches) actionTimer = setTimeout(next, due ? Math.max(0, due - began) : duration);
    }).catch(() => {
      images.delete(key);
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
      // Swap to the new render right away, keeping the current pose.
      const pose=layer.dataset.pose;
      if(pose==='rest' || reduced.matches) rest();
      else play('idle', perform, performance.now()+rand(10000,30000));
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
