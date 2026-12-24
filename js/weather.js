/**
 * NEON CITY · 天气系统（v1.2）
 * ---------------------------------------------------------------------------
 * 独立文件、零新增依赖、零侵入挂载：
 *   - 不修改 js/game.js；启动后包装全局 loop / updateDayNight
 *   - 雨天：GPU 线段雨幕 + 湿滑路面霓虹反光 + 程序化雨声/雷声
 *   - 雾天：雾参数插值、能见度下降、灯晕增大、星空压暗
 *   - 晴天：恢复原始昼夜表现
 *   - 自动天气循环 + R 键手动切换
 * 测试参数：
 *   ?rain=1   立即进入雨天（可叠加 ?night=1）
 *   ?fog=1    立即进入雾天
 *   ?storm=1  雷雨（雨 + 高频闪电）
 *   ?clear=1  强制晴天，关闭自动循环
 * 控制台：window.Weather.info() / set('rain') / cycle()
 * ---------------------------------------------------------------------------
 */
(function () {
  'use strict';

  const TYPE = { CLEAR: 'clear', RAIN: 'rain', FOG: 'fog' };
  const LABEL = { clear: '晴', rain: '雨', fog: '雾' };
  const COLOR = { clear: '#7dffa0', rain: '#6fb8ff', fog: '#c8d4e0' };
  const MSG = {
    clear: ['雨过天晴', '霓虹重新亮起'],
    rain: ['降雨来袭', '路面湿滑 · 注意车速'],
    fog: ['雾气弥漫', '能见度下降 · 减速慢行'],
  };
  const DURATION = { clear: [95, 150], rain: [70, 110], fog: [55, 85] };

  const rnd = (a, b) => a + Math.random() * (b - a);
  const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));
  const on = v => v !== null && v !== undefined && v !== '' && v !== '0' && v !== 'false';

  const qs = new URLSearchParams(location.search);
  const forceRain = on(qs.get('rain')) || qs.get('weather') === 'rain';
  const forceFog = on(qs.get('fog')) || qs.get('weather') === 'fog';
  const forceClear = on(qs.get('clear')) || qs.get('weather') === 'clear';
  const forceStorm = on(qs.get('storm')) || qs.get('weather') === 'storm';
  const forced = forceRain || forceFog || forceClear || forceStorm;

  const state = {
    type: TYPE.CLEAR,
    rain: 0,
    fog: 0,
    storm: false,
    timer: 60,
    flash: 0,
    lightningTimer: 10,
    thunderDelay: -1,
    manual: false,
  };

  let rainMesh = null;
  let rainMat = null;
  let rainDrops = [];
  let rainPositions = null;
  const RAIN_COUNT = 2600;

  let wetMesh = null;
  let wetMat = null;
  let wetTex = null;

  let asphalt = null;
  let asphaltMat = null;
  let asphaltBase = null;

  let chip = null;
  let chipKey = '';
  let audioNodes = null;

  let baseFogNear = 160;
  let baseFogFar = 780;
  const baseFogColor = new THREE.Color(0x87b5e5);

  const WET_ASPHALT = new THREE.Color(0x171c23);
  const SPEC_DRY = new THREE.Color(0x141a20);
  const SPEC_WET = new THREE.Color(0x35586e);
  const FOG_COLOR = new THREE.Color(0x93a4b8);
  const FOG_NIGHT = new THREE.Color(0x070b12);
  const RAIN_DAY = new THREE.Color(0x68798b);
  const RAIN_NIGHT = new THREE.Color(0x0a0f16);
  const FLASH_COLOR = new THREE.Color(0xe8f0ff);

  let lastTick = performance.now();

  /* ------------------------------------------------------------------ *
   * 雨幕：一次 draw call 的线段粒子
   * ------------------------------------------------------------------ */
  function buildRain() {
    const positions = new Float32Array(RAIN_COUNT * 6);
    rainPositions = positions;
    const p = getActivePos();
    for (let i = 0; i < RAIN_COUNT; i++) {
      const d = {
        x: p.x + rnd(-55, 55),
        y: rnd(0, 42),
        z: p.z + rnd(-55, 55),
        speed: rnd(26, 40),
        len: rnd(0.6, 1.6),
      };
      rainDrops.push(d);
      writeDrop(i, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    rainMat = new THREE.LineBasicMaterial({
      color: 0x9fc6ef,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: true,
    });
    rainMesh = new THREE.LineSegments(geo, rainMat);
    rainMesh.frustumCulled = false;
    rainMesh.visible = false;
    rainMesh.renderOrder = 3;
    scene.add(rainMesh);
  }

  function writeDrop(i, d) {
    const o = i * 6;
    const windX = -7;
    const windZ = 2;
    rainPositions[o] = d.x;
    rainPositions[o + 1] = d.y;
    rainPositions[o + 2] = d.z;
    rainPositions[o + 3] = d.x + windX * 0.035;
    rainPositions[o + 4] = d.y - d.len;
    rainPositions[o + 5] = d.z + windZ * 0.035;
  }

  function updateRain(dt) {
    if (!rainMesh) return;
    const visible = state.rain > 0.02;
    rainMesh.visible = visible;
    if (!visible) return;

    const p = getActivePos();
    const R = 58;
    const windX = -7 - state.rain * 5;
    const windZ = 2;
    for (let i = 0; i < RAIN_COUNT; i++) {
      const d = rainDrops[i];
      d.y -= d.speed * dt;
      d.x += windX * dt;
      d.z += windZ * dt;
      if (d.y < 0 || Math.abs(d.x - p.x) > R || Math.abs(d.z - p.z) > R) {
        d.x = p.x + rnd(-R, R);
        d.z = p.z + rnd(-R, R);
        d.y = rnd(20, 45);
        d.speed = rnd(26, 40);
        d.len = rnd(0.6, 1.6);
      }
      writeDrop(i, d);
    }
    rainMesh.geometry.attributes.position.needsUpdate = true;
    const night = window.__night || 0;
    rainMat.opacity = state.rain * (0.30 + night * 0.28);
  }

  /* ------------------------------------------------------------------ *
   * 湿滑路面：道路条带叠加霓虹倒影纹理
   * ------------------------------------------------------------------ */
  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function makeWetTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d');
    x.clearRect(0, 0, 256, 256);
    const colors = ['#ff2e7e', '#2ee6ff', '#ffd94a', '#7dff5a', '#b46bff', '#ff8a3d'];
    for (let i = 0; i < 30; i++) {
      const px = rnd(0, 256);
      const w = rnd(1.2, 4.5);
      const h = rnd(36, 170);
      const top = rnd(0, 120);
      const color = colors[Math.floor(rnd(0, colors.length))];
      const g = x.createLinearGradient(px, top, px, top + h);
      g.addColorStop(0, hexA(color, 0));
      g.addColorStop(0.35, hexA(color, rnd(0.12, 0.28)));
      g.addColorStop(0.75, hexA(color, rnd(0.05, 0.14)));
      g.addColorStop(1, hexA(color, 0));
      x.fillStyle = g;
      x.fillRect(px, top, w, h);
    }
    for (let i = 0; i < 10; i++) {
      const px = rnd(0, 256), py = rnd(0, 256), r = rnd(10, 30);
      const g = x.createRadialGradient(px, py, 2, px, py, r);
      g.addColorStop(0, 'rgba(160,210,255,0.05)');
      g.addColorStop(1, 'rgba(160,210,255,0)');
      x.fillStyle = g;
      x.beginPath();
      x.arc(px, py, r, 0, Math.PI * 2);
      x.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 6);
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  function buildWetRoad() {
    const span = GRID * CELL + ROAD;
    const geoms = [];
    for (let i = 0; i <= GRID; i++) {
      const c = lineCoord(i);
      const h = new THREE.PlaneGeometry(span, ROAD);
      h.rotateX(-Math.PI / 2);
      h.translate(0, 0.045, c);
      geoms.push(h);
      const v = new THREE.PlaneGeometry(ROAD, span);
      v.rotateX(-Math.PI / 2);
      v.translate(c, 0.045, 0);
      geoms.push(v);
    }
    wetTex = makeWetTexture();
    wetMat = new THREE.MeshBasicMaterial({
      map: wetTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: true,
    });
    wetMesh = new THREE.Mesh(THREE.BufferGeometryUtils.mergeBufferGeometries(geoms), wetMat);
    wetMesh.renderOrder = 2;
    wetMesh.visible = false;
    scene.add(wetMesh);
  }

  function findAsphalt() {
    let found = null;
    const target = GRID * CELL + ROAD + 6;
    scene.traverse(o => {
      if (found || !o.isMesh || !o.geometry || o.geometry.type !== 'PlaneGeometry') return;
      const p = o.geometry.parameters;
      if (p && Math.abs(p.width - target) < 0.1 && Math.abs(p.height - target) < 0.1) found = o;
    });
    return found;
  }

  function initAsphalt() {
    asphalt = findAsphalt();
    if (!asphalt || !asphalt.material || !asphalt.material.color) return;
    asphaltBase = asphalt.material.color.clone();
    asphaltMat = new THREE.MeshPhongMaterial({
      color: asphaltBase.clone(),
      shininess: 24,
      specular: SPEC_DRY.clone(),
    });
    asphalt.material = asphaltMat;
  }

  function updateWet(dt) {
    const wet = Math.max(state.rain, state.fog * 0.2);
    if (wetMat) {
      wetMesh.visible = wet > 0.015;
      const night = window.__night || 0;
      wetMat.opacity = state.rain * (0.08 + night * 0.26) + state.fog * 0.018;
      if (wetTex) {
        wetTex.offset.y -= dt * 0.02;
        wetTex.offset.x += dt * 0.004;
      }
    }
    if (asphaltMat) {
      asphaltMat.color.copy(asphaltBase).lerp(WET_ASPHALT, wet * 0.55);
      asphaltMat.shininess = 20 + wet * 55;
      asphaltMat.specular.copy(SPEC_DRY).lerp(SPEC_WET, wet);
    }
  }

  /* ------------------------------------------------------------------ *
   * 大气：雾、星空、灯晕、闪电
   * ------------------------------------------------------------------ */
  function captureBaseFog() {
    if (!scene.fog) return;
    baseFogNear = scene.fog.near;
    baseFogFar = scene.fog.far;
    baseFogColor.copy(scene.fog.color);
  }

  function applyAtmosphere() {
    if (!scene.fog) return;
    const night = window.__night || 0;
    const rain = state.rain;
    const fog = state.fog;

    const fogTarget = FOG_COLOR.clone().lerp(FOG_NIGHT, night * 0.9);
    const rainTarget = RAIN_DAY.clone().lerp(RAIN_NIGHT, night);
    /* 雨天的阴云色调压过雾色；雾天则保留灰白雾 */
    const weatherTarget = fogTarget.lerp(rainTarget, Math.max(0, rain - fog * 0.4) * 0.85);
    const fogColor = baseFogColor.clone().lerp(weatherTarget, Math.min(1, fog * 0.95 + rain * 0.62));
    scene.fog.color.copy(fogColor);
    scene.fog.near = lerp(baseFogNear, 10, fog * 0.95 + rain * 0.15);
    scene.fog.far = lerp(baseFogFar, 150, fog * 0.95 + rain * 0.30);

    if (scene.background && scene.background.isColor) {
      scene.background.lerp(fogColor, Math.min(0.9, fog * 0.85 + rain * 0.62));
    }
    if (window.__stars) {
      window.__stars.material.opacity *= 1 - Math.min(0.85, fog * 0.8 + rain * 0.25);
    }
    if (window.__lampGlows) {
      window.__lampGlows.material.size = 7 * (1 + fog * 0.8 + rain * 0.25);
    }
    if (window.__cloudMat) {
      window.__cloudMat.opacity = Math.min(0.85, window.__cloudMat.opacity * (1 + rain * 0.35 + fog * 0.2));
      window.__cloudMat.color.multiplyScalar(1 - Math.min(0.35, rain * 0.25 + fog * 0.15));
    }

    if (rain > 0.02) {
      sunLight.intensity *= 1 - rain * 0.55;
      hemiLight.intensity *= 1 - rain * 0.22;
    }
    if (fog > 0.02) {
      sunLight.intensity *= 1 - fog * 0.16;
      hemiLight.intensity *= 1 - fog * 0.10;
    }
    if (state.flash > 0.01) {
      hemiLight.intensity += state.flash * 1.9;
      sunLight.intensity *= 1 - state.flash * 0.3;
      if (scene.background && scene.background.isColor) {
        scene.background.lerp(FLASH_COLOR, state.flash * 0.45);
      }
    }

    updateWet(0);
  }

  /* ------------------------------------------------------------------ *
   * 声音：程序化雨声 + 雷声
   * ------------------------------------------------------------------ */
  function ensureAudio() {
    if (audioNodes || !audio.ctx || !audio.master) return;
    /* 自动播放策略：上下文未运行时不 resume（避免控制台告警），
       等玩家第一次点击/按键后由 resumeOnGesture 恢复，再建音频节点。 */
    if (audio.ctx.state !== 'running') return;
    try {
      const ctx = audio.ctx;
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 260;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1500;
      lp.Q.value = 0.4;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(hp);
      hp.connect(lp);
      lp.connect(gain);
      gain.connect(audio.master);
      src.start();
      audioNodes = { src, gain, lp };
    } catch (e) {
      audioNodes = null;
    }
  }

  function updateAudio() {
    if (!audioNodes) return;
    const t = audio.ctx.currentTime;
    const target = state.rain * (state.storm ? 0.20 : 0.14);
    audioNodes.gain.gain.setTargetAtTime(target, t, 0.6);
    audioNodes.lp.frequency.setTargetAtTime(1200 + state.rain * 700, t, 0.6);
  }

  function thunder() {
    if (!audio.ctx || !audio.master || audio.ctx.state !== 'running') return;
    try {
      const ctx = audio.ctx;
      const t = ctx.currentTime;
      const dur = 1.9;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const k = 1 - i / data.length;
        data[i] = (Math.random() * 2 - 1) * Math.pow(k, 2.4);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 220;
      const g = ctx.createGain();
      g.gain.value = 0.55;
      src.connect(lp);
      lp.connect(g);
      g.connect(audio.master);
      src.start(t);
      src.stop(t + dur);

      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(55, t);
      o.frequency.exponentialRampToValueAtTime(30, t + dur * 0.7);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.16, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.8);
      o.connect(og);
      og.connect(audio.master);
      o.start(t);
      o.stop(t + dur * 0.8);
    } catch (e) {
      /* 静默降级 */
    }
  }

  /* ------------------------------------------------------------------ *
   * 天气状态机
   * ------------------------------------------------------------------ */
  function targetRain() {
    if (state.type !== TYPE.RAIN) return 0;
    return state.storm ? 1 : 0.9;
  }

  function targetFog() {
    if (state.type === TYPE.FOG) return 0.95;
    if (state.type === TYPE.RAIN) return state.storm ? 0.32 : 0.16;
    return 0;
  }

  function durationFor(type) {
    const d = DURATION[type] || DURATION.clear;
    return rnd(d[0], d[1]);
  }

  function set(type, opts) {
    if (type !== TYPE.CLEAR && type !== TYPE.RAIN && type !== TYPE.FOG) return;
    const o = opts || {};
    const changed = state.type !== type;
    state.type = type;
    state.storm = !!o.storm && type === TYPE.RAIN;
    state.timer = o.duration || durationFor(type);
    state.manual = !!o.manual;
    if (o.immediate) {
      state.rain = targetRain();
      state.fog = targetFog();
      updateWet(0);
      applyAtmosphere();
    }
    document.body.dataset.weather = type;
    updateChip();
    if (changed && o.announce !== false && started) {
      const m = MSG[type];
      showMsg(m[0], m[1]);
    }
  }

  function cycle(manual) {
    const order = [TYPE.CLEAR, TYPE.RAIN, TYPE.FOG];
    const idx = order.indexOf(state.type);
    const next = order[(idx + 1) % order.length];
    set(next, { manual: !!manual, announce: true });
  }

  function updateLightning(dt) {
    state.flash = Math.max(0, state.flash - dt * 5.5);
    if (state.rain > 0.45) {
      state.lightningTimer -= dt;
      if (state.lightningTimer <= 0) {
        state.flash = 1;
        state.lightningTimer = state.storm ? rnd(4, 9) : rnd(16, 32);
        if (state.thunderDelay < 0) state.thunderDelay = rnd(0.25, 1.2);
      }
    } else {
      state.lightningTimer = Math.max(state.lightningTimer, 5);
    }
    if (state.thunderDelay >= 0) {
      state.thunderDelay -= dt;
      if (state.thunderDelay < 0) thunder();
    }
  }

  /* ------------------------------------------------------------------ *
   * HUD / 帮助
   * ------------------------------------------------------------------ */
  function createChip() {
    const stats = document.getElementById('stats');
    if (!stats) return;
    chip = document.createElement('div');
    chip.id = 'weather-hud';
    chip.style.cssText = 'font-size:12px;color:#9fd4ff;margin-top:4px;letter-spacing:1px;text-shadow:0 1px 3px rgba(0,0,0,.8);';
    stats.appendChild(chip);
    document.body.dataset.weather = state.type;
    updateChip();
  }

  function updateChip() {
    if (!chip) return;
    const key = state.type + ':' + (state.storm ? 1 : 0);
    if (key === chipKey) return;
    chipKey = key;
    const label = state.type === TYPE.RAIN && state.storm ? '雷雨' : LABEL[state.type];
    const color = state.type === TYPE.RAIN && state.storm ? '#ffd95a' : COLOR[state.type];
    chip.innerHTML = `<span style="color:${color}">◆</span> 天气 · ${label}`;
  }

  function addHelpRow() {
    const table = document.querySelector('#help-panel table');
    if (!table) return;
    const tr = document.createElement('tr');
    tr.innerHTML = '<td class="k">R</td><td>切换天气（晴 / 雨 / 雾）</td>';
    table.appendChild(tr);
    const hint = document.getElementById('controls-hint');
    if (hint) hint.innerHTML += ' · <b>R</b> 天气';
  }

  /* ------------------------------------------------------------------ *
   * 挂载：包装全局函数，不触碰 game.js
   * ------------------------------------------------------------------ */
  function hook() {
    const dayNight = window.updateDayNight;
    if (typeof dayNight === 'function') {
      window.updateDayNight = function (dt) {
        dayNight(dt);
        captureBaseFog();
        applyAtmosphere();
      };
    }
    const loop = window.loop;
    if (typeof loop === 'function') {
      window.loop = function () {
        const now = performance.now();
        let dt = (now - lastTick) / 1000;
        lastTick = now;
        if (dt > 0.05) dt = 0.05;
        tick(dt);
        loop();
      };
    }
    window.addEventListener('keydown', e => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyR' || e.key.toLowerCase() === 'r') cycle(true);
    });
    /* 首次交互时恢复音频上下文（自动播放策略），此后雨声才会接入 */
    const resumeOnGesture = () => {
      if (audio.ctx && audio.ctx.state === 'suspended') {
        try { const p = audio.ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
      }
    };
    window.addEventListener('pointerdown', resumeOnGesture);
    window.addEventListener('keydown', resumeOnGesture);
  }

  function tick(dt) {
    if (typeof paused !== 'undefined' && paused) return;

    state.rain = damp(state.rain, targetRain(), 1.1, dt);
    state.fog = damp(state.fog, targetFog(), 0.8, dt);

    if (started && !forced) {
      state.timer -= dt;
      if (state.timer <= 0) cycle(false);
    }

    updateRain(dt);
    updateLightning(dt);
    ensureAudio();
    updateAudio();
    updateChip();
    updateWet(dt);
  }

  /* ------------------------------------------------------------------ *
   * 对外接口 / 初始化
   * ------------------------------------------------------------------ */
  window.Weather = {
    version: '1.2.0',
    types: TYPE,
    state,
    set,
    cycle,
    info: () => ({
      type: state.type,
      storm: state.storm,
      rain: +state.rain.toFixed(3),
      fog: +state.fog.toFixed(3),
      fogNear: +scene.fog.near.toFixed(1),
      fogFar: +scene.fog.far.toFixed(1),
      rainVisible: !!(rainMesh && rainMesh.visible),
      rainDrops: RAIN_COUNT,
      wetOpacity: +(wetMat ? wetMat.opacity : 0).toFixed(3),
      chip: chip ? chip.textContent : null,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    }),
  };

  buildRain();
  buildWetRoad();
  initAsphalt();
  createChip();
  addHelpRow();
  captureBaseFog();

  if (forceStorm) {
    set(TYPE.RAIN, { immediate: true, storm: true, announce: false });
  } else if (forceRain) {
    set(TYPE.RAIN, { immediate: true, announce: false });
  } else if (forceFog) {
    set(TYPE.FOG, { immediate: true, announce: false });
  } else {
    set(TYPE.CLEAR, { immediate: true, announce: false });
    state.timer = rnd(45, 75);
  }

  hook();
  applyAtmosphere();

  console.log('[weather] v1.2 ready · type=' + state.type + ' · forced=' + forced);
})();
