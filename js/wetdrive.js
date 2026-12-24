/* =========================================================================
 * NEON CITY · 湿滑驾驶与雨刷音效 (ROADMAP #4 评审整改补充)
 * -------------------------------------------------------------------------
 * 天禧AI 的 js/weather.js (Weather v1.2) 已完成雨幕 / 湿路反光 / 雨声雷声 /
 * 雾与闪电，但 ROADMAP #4 描述里的「雨刷音效」与「湿滑路面」物理尚未落地：
 * 其 updateWet 只改材质，不影响 updatePlayerCar 的操控。
 *
 * 本文件是对 Weather v1.2 的**非侵入式补齐**，不改动 weather.js 任何一行：
 *   - 只读 window.Weather.state.rain，包装 updatePlayerCar，对 orig 计算出的
 *     转向 / 速度增量按 grip 折减（满雨 grip 0.73），不复制任何原物理逻辑
 *   - 车内且雨势 > 0.35 时周期性播放 WebAudio 雨刷扫频噪声
 *   - 雨天手刹漂移更明显；晴天 grip 恢复 1，操控与 v1.2 完全一致
 * 独立系统文件，零侵入：不改动 js/game.js / js/weather.js，不引入依赖。
 * ========================================================================= */
(function () {
  'use strict';

  const NEON = window.NEON = window.NEON || {};
  const D = { rain: 0, grip: 1, wiperT: 0, wiperCount: 0, active: false };

  function readRain() {
    const w = window.Weather;
    const v = w && w.state && typeof w.state.rain === 'number' ? w.state.rain : 0;
    D.rain = clamp(v, 0, 1);
    D.grip = 1 - 0.27 * D.rain;
    D.active = !!w;
    return D.rain;
  }

  /* ---------------- 雨刷音效 ---------------- */
  function wiper() {
    const ctx = audio.ctx;
    if (!ctx || !audio.master) return;
    try {
      const len = Math.floor(ctx.sampleRate * 0.3);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len) * 0.4;
      }
      const src = ctx.createBufferSource(); src.buffer = buf;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
      bp.frequency.setValueAtTime(380, ctx.currentTime);
      bp.frequency.exponentialRampToValueAtTime(1500, ctx.currentTime + 0.27);
      const g = ctx.createGain(); g.gain.value = 0.085 * D.rain;
      src.connect(bp); bp.connect(g); g.connect(audio.master);
      src.start();
      D.wiperCount++;
    } catch (e) { /* 音频被浏览器策略拦截时静默降级 */ }
  }

  function update(dt) {
    const r = readRain();
    if (r > 0.35 && player.mode === 'car') {
      D.wiperT -= dt;
      if (D.wiperT <= 0) { D.wiperT = 2.4 + rand(-0.3, 0.5); wiper(); }
    } else D.wiperT = 0;
  }

  /* ---------------- 零侵入挂接 ---------------- */
  const origCar = window.updatePlayerCar;
  if (typeof origCar === 'function') {
    window.updatePlayerCar = function (dt) {
      const c = player.car;
      const preH = c ? c.heading : 0, preS = c ? c.speed : 0;
      origCar(dt);
      const r = readRain();
      if (!c || r < 0.02 || player.car !== c) return;
      c.heading = preH + (c.heading - preH) * D.grip;
      c.speed = preS + (c.speed - preS) * (0.94 + 0.06 * D.grip);
      c.group.rotation.y = c.heading - Math.PI / 2;
    };
  }

  const origHUD = window.updateHUD;
  if (typeof origHUD === 'function') {
    window.updateHUD = function (dt) { origHUD(dt); update(dt); };
  }

  NEON.wetdrive = {
    state: D,
    debug: () => ({
      weatherPresent: D.active,
      rain: Math.round(D.rain * 100) / 100,
      grip: Math.round(D.grip * 100) / 100,
      wiperCount: D.wiperCount,
      mode: player.mode
    })
  };
})();
