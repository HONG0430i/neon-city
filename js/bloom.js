/**
 * NEON CITY · 后处理泛光（v0.1 实验）
 * ---------------------------------------------------------------------------
 * 独立文件、零侵入挂载：不修改 js/game.js，与其它系统文件同一约定。
 *   - UnrealBloomPass：霓虹招牌 / 窗灯 / 车灯 / 路灯光晕泛光，夜景质感提升
 *   - GammaCorrectionShader：补偿 EffectComposer 管线，避免画面变暗
 *   - 自适应降级：连续低帧自动回退原生渲染，不影响玩法
 * 测试参数：?bloom=0 关闭；?bloom=1 强制开启
 * 控制台：window.Bloom.info() / toggle() / tune(strength, radius, threshold)
 * ---------------------------------------------------------------------------
 */
(function () {
  'use strict';

  const qs = new URLSearchParams(location.search);
  const param = qs.get('bloom');
  if (param === '0' || param === 'false') {
    window.Bloom = { info: () => ({ enabled: false, reason: 'disabled-by-param' }) };
    return;
  }
  if (typeof THREE === 'undefined' || !THREE.EffectComposer || !THREE.UnrealBloomPass) {
    console.warn('[bloom] postprocessing not loaded, skip');
    return;
  }

  const enabledByDefault = true;
  const state = { enabled: enabledByDefault, fps: 240, lowSeconds: 0, autoDisabled: false, autoTune: true };

  const size = new THREE.Vector2(window.innerWidth, window.innerHeight);
  const composer = new THREE.EffectComposer(renderer);
  composer.addPass(new THREE.RenderPass(scene, camera));

  const bloom = new THREE.UnrealBloomPass(size, 0.55, 0.65, 0.72);
  composer.addPass(bloom);
  composer.addPass(new THREE.ShaderPass(THREE.GammaCorrectionShader));

  // 昼夜自适应：白天低强度 + 高阈值，避免亮天空过曝；夜晚增强霓虹光晕
  function applyDayNight() {
    if (!state.autoTune || typeof dayTime !== 'number') return;
    const elev = Math.sin((dayTime - 0.25) * Math.PI * 2);
    const night = 1 - Math.min(Math.max((elev + 0.12) / 0.35, 0), 1);
    bloom.strength = 0.15 + 0.4 * night;
    bloom.threshold = 0.9 - 0.2 * night;
  }
  applyDayNight();

  const nativeRender = renderer.render.bind(renderer);
  let insideComposer = false;
  function hookedRender(s, c) {
    if (!state.enabled || insideComposer) return nativeRender(s, c);
    insideComposer = true;
    try { composer.render(); } finally { insideComposer = false; }
  }
  renderer.render = hookedRender;

  const nativeSetSize = renderer.setSize.bind(renderer);
  renderer.setSize = function (w, h, updateStyle) {
    nativeSetSize(w, h, updateStyle);
    composer.setSize(w, h);
  };
  composer.setSize(window.innerWidth, window.innerHeight);

  // 自适应降级：真机性能不足时回退，避免为了特效牺牲可玩性
  let frames = 0;
  let windowStart = performance.now();
  (function sample(now) {
    frames++;
    const elapsed = now - windowStart;
    if (elapsed >= 1000) {
      state.fps = Math.round((frames * 1000) / elapsed);
      frames = 0;
      windowStart = now;
      applyDayNight();
      if (state.enabled) {
        state.lowSeconds = state.fps < 45 ? state.lowSeconds + 1 : 0;
        if (state.lowSeconds >= 3) {
          state.enabled = false;
          state.autoDisabled = true;
          console.warn('[bloom] low fps (' + state.fps + '), fallback to native render');
        }
      }
    }
    requestAnimationFrame(sample);
  })(performance.now());

  window.Bloom = {
    info: () => ({
      enabled: state.enabled,
      fps: state.fps,
      autoDisabled: state.autoDisabled,
      strength: bloom.strength,
      radius: bloom.radius,
      threshold: bloom.threshold,
      drawCalls: renderer.info.render.calls,
    }),
    toggle: (force) => {
      state.enabled = typeof force === 'boolean' ? force : !state.enabled;
      state.lowSeconds = 0;
      state.autoDisabled = false;
      return state.enabled;
    },
    tune: (strength, radius, threshold) => {
      state.autoTune = false;
      if (typeof strength === 'number') bloom.strength = strength;
      if (typeof radius === 'number') bloom.radius = radius;
      if (typeof threshold === 'number') bloom.threshold = threshold;
      return window.Bloom.info();
    },
  };

  console.log('[bloom] v0.1 ready · enabled=' + state.enabled);
})();
