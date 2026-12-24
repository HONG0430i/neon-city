/* =========================================================================
 * NEON CITY · 移动端触屏  (ROADMAP #6)
 * -------------------------------------------------------------------------
 * 虚拟摇杆 + 油门/刹车/手刹 + 动作按钮，检测到触屏自动切换。
 *   - Pointer Events 统一鼠标/触摸，多点触控（摇杆与各按钮独立 pointerId）
 *   - 直接写入 game.js 的共享全局 `keys`，驾驶/行走物理一行不改
 *   - 动作键派发 KeyboardEvent，复用 game.js 原生 E/M/Q/H/P 处理
 *   - 样式与 DOM 全部由本文件动态注入，index.html 仅需追加一个 script 标签
 *   - ?touch=1 可强制开启（桌面 QA / 混合设备）
 * 独立系统文件，零侵入：不改动 js/game.js 任何一行，不引入任何外部依赖。
 * ========================================================================= */
(function () {
  'use strict';

  const NEON = window.NEON = window.NEON || {};
  const force = location.search.indexOf('touch') >= 0;
  const detected = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
  let enabled = detected || force;

  const T = { ax: 0, ay: 0, gas: false, brake: false, hand: false, stickId: null, prev: {} };

  /* ---------------- 样式 ---------------- */
  const css =
    '#touch-ui{position:fixed;inset:0;z-index:30;pointer-events:none;display:none;' +
    'font-family:"Segoe UI","Microsoft YaHei",sans-serif;-webkit-user-select:none;user-select:none;' +
    '-webkit-touch-callout:none;touch-action:none}' +
    'body.touch-mode #touch-ui{display:block}' +
    'body.touch-mode #controls-hint{display:none}' +
    '#tc-stick{position:absolute;left:24px;bottom:26px;width:118px;height:118px;border-radius:50%;' +
    'background:rgba(10,18,32,.5);border:2px solid rgba(130,205,255,.5);pointer-events:auto;' +
    'box-shadow:0 0 20px rgba(0,140,255,.22) inset;touch-action:none}' +
    '#tc-knob{position:absolute;left:50%;top:50%;width:48px;height:48px;border-radius:50%;' +
    'background:radial-gradient(circle at 38% 35%,#bfe8ff,#3a8fd0);border:2px solid rgba(220,245,255,.85);' +
    'box-shadow:0 0 14px rgba(80,190,255,.7);transform:translate(-50%,-50%);pointer-events:none}' +
    '.tc-btn{position:absolute;display:flex;align-items:center;justify-content:center;text-align:center;' +
    'border-radius:50%;color:#eaf4ff;font-weight:700;letter-spacing:1px;pointer-events:auto;touch-action:none;' +
    'background:rgba(12,22,38,.62);border:2px solid rgba(130,205,255,.45);' +
    'box-shadow:0 0 14px rgba(0,120,220,.2);transition:background .08s,transform .08s}' +
    '.tc-btn.on{background:rgba(60,160,240,.62);border-color:#bfe8ff;transform:scale(.94)}' +
    '#tc-gas{right:26px;bottom:26px;width:86px;height:86px;font-size:15px;color:#7dffa0;' +
    'border-color:rgba(125,255,160,.6)}' +
    '#tc-brake{right:34px;bottom:124px;width:64px;height:64px;font-size:12px}' +
    '#tc-hand{right:122px;bottom:34px;width:62px;height:62px;font-size:12px;color:#ffd95a}' +
    '.tc-act{right:26px;width:48px;height:48px;font-size:12px;opacity:.9}' +
    '#tc-e{right:26px;top:38%}#tc-m{right:26px;top:calc(38% + 58px)}' +
    '#tc-q{right:26px;top:calc(38% + 116px)}#tc-p{right:26px;top:calc(38% + 174px)}' +
    '#tc-h{right:82px;top:38%}' +
    '#tc-r{right:82px;top:calc(38% + 58px)}' +
    '#tc-tip{position:absolute;left:24px;bottom:152px;font-size:11px;color:#8fa2bd;letter-spacing:1px;' +
    'background:rgba(8,12,20,.5);padding:5px 9px;border-radius:6px}';

  function inject() {
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
    const ui = document.createElement('div');
    ui.id = 'touch-ui';
    ui.innerHTML =
      '<div id="tc-stick"><div id="tc-knob"></div></div>' +
      '<div class="tc-btn" id="tc-gas">油门</div>' +
      '<div class="tc-btn" id="tc-brake">刹车<br>倒车</div>' +
      '<div class="tc-btn" id="tc-hand">手刹</div>' +
      '<div class="tc-btn tc-act" id="tc-e">上下车</div>' +
      '<div class="tc-btn tc-act" id="tc-m">任务</div>' +
      '<div class="tc-btn tc-act" id="tc-q">喇叭</div>' +
      '<div class="tc-btn tc-act" id="tc-p">暂停</div>' +
      '<div class="tc-btn tc-act" id="tc-h">帮助</div>' +
      '<div class="tc-btn tc-act" id="tc-r">天气</div>' +
      '<div id="tc-tip">摇杆移动/转向 · 油门加速</div>';
    document.body.appendChild(ui);
    return ui;
  }

  /* ---------------- 输入写入 ---------------- */
  function apply(k, v) {
    if (T.prev[k] !== v) { T.prev[k] = v; keys[k] = v; }
  }

  function tapKey(k) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true }));
  }

  function update() {
    if (!enabled) return;
    const up = T.ay < -0.34, down = T.ay > 0.34;
    apply('w', up || T.gas);
    apply('s', down || T.brake);
    apply('a', T.ax < -0.34);
    apply('d', T.ax > 0.34);
    apply(' ', T.hand);
  }

  /* ---------------- 控件绑定 ---------------- */
  function bindStick(el, knob) {
    const R = 40;
    function move(e) {
      const r = el.getBoundingClientRect();
      let dx = e.clientX - (r.left + r.width / 2);
      let dy = e.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy);
      if (d > R) { dx = dx / d * R; dy = dy / d * R; }
      T.ax = dx / R;
      T.ay = dy / R;
      knob.style.transform = 'translate(-50%,-50%) translate(' + dx + 'px,' + dy + 'px)';
    }
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      T.stickId = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* 某些浏览器不支持 */ }
      move(e);
    });
    el.addEventListener('pointermove', e => { if (T.stickId === e.pointerId) { e.preventDefault(); move(e); } });
    function end(e) {
      if (T.stickId !== e.pointerId) return;
      T.stickId = null; T.ax = 0; T.ay = 0;
      knob.style.transform = 'translate(-50%,-50%)';
      update();                    // 松手即时生效，不必等下一帧
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }

  function bindHold(el, name) {
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      el._pid = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      T[name] = true;
      el.classList.add('on');
    });
    function end(e) {
      if (el._pid !== e.pointerId) return;
      el._pid = null;
      T[name] = false;
      el.classList.remove('on');
      update();                    // 松手即时生效
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }

  function bindTap(el, key) {
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      el.classList.add('on');
      tapKey(key);
    });
    el.addEventListener('pointerup', () => el.classList.remove('on'));
    el.addEventListener('pointercancel', () => el.classList.remove('on'));
  }

  function enable() {
    enabled = true;
    document.body.classList.add('touch-mode');
    const ui = document.getElementById('touch-ui') || inject();
    bindStick(ui.querySelector('#tc-stick'), ui.querySelector('#tc-knob'));
    bindHold(ui.querySelector('#tc-gas'), 'gas');
    bindHold(ui.querySelector('#tc-brake'), 'brake');
    bindHold(ui.querySelector('#tc-hand'), 'hand');
    bindTap(ui.querySelector('#tc-e'), 'e');
    bindTap(ui.querySelector('#tc-m'), 'm');
    bindTap(ui.querySelector('#tc-q'), 'q');
    bindTap(ui.querySelector('#tc-p'), 'p');
    bindTap(ui.querySelector('#tc-h'), 'h');
    bindTap(ui.querySelector('#tc-r'), 'r');
    // 帮助面板补充说明（不改动原有条目）
    const table = document.querySelector('#help-panel table');
    if (table && !document.getElementById('tc-help-row')) {
      const tr = document.createElement('tr');
      tr.id = 'tc-help-row';
      tr.innerHTML = '<td class="k">触屏</td><td>左侧摇杆移动/转向，右侧油门·刹车·手刹；动作键可上下车、接任务、喇叭、暂停、帮助、切换天气</td>';
      table.appendChild(tr);
    }
  }

  /* ---------------- 零侵入挂接 ---------------- */
  const origHUD = window.updateHUD;
  if (typeof origHUD === 'function') {
    window.updateHUD = function (dt) { origHUD(dt); update(); };
  }

  if (enabled) enable();

  NEON.touch = {
    setEnabled: v => { if (v && !enabled) enable(); else if (!v) { enabled = false; document.body.classList.remove('touch-mode'); } },
    state: T,
    debug: () => ({
      enabled, detected, forced: force,
      dom: !!document.getElementById('touch-ui'),
      bodyClass: document.body.classList.contains('touch-mode'),
      ax: Math.round(T.ax * 100) / 100, ay: Math.round(T.ay * 100) / 100,
      gas: T.gas, brake: T.brake, hand: T.hand,
      keys: { w: !!keys['w'], a: !!keys['a'], s: !!keys['s'], d: !!keys['d'], hand: !!keys[' '] }
    })
  };
})();
