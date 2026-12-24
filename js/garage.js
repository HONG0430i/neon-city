/**
 * NEON CITY · 车库与商店（ROADMAP #3，v1.0）
 * ---------------------------------------------------------------------------
 * 独立文件、零新增依赖、零侵入挂载：不修改 js/game.js。
 *   - 商店：用任务金钱购买车型（外观/定位不同，不改动驾驶物理）
 *   - 车库：已购车辆持久化（localStorage），一键召唤到玩家身旁
 *   - 涂装：为车库车辆换色，已召唤的车辆同步生效
 *   - G 键或触屏「车库」按钮开合面板，Esc 关闭
 * 控制台：NEON.garage.info() / open() / close()
 * ---------------------------------------------------------------------------
 */
(function () {
  'use strict';

  const NEON = window.NEON = window.NEON || {};
  const SAVE_KEY = 'neon-garage-v1';
  const MONEY_KEY = 'neon-money';

  const MODELS = {
    sedan: { name: '城市轿车', desc: '均衡可靠的日常座驾', price: 600 },
    truck: { name: '重型皮卡', desc: '高大威猛，气场十足', price: 1200 },
    sport: { name: '霓虹跑车', desc: '低矮流线，霓虹图腾', price: 1800 },
  };
  const PAINTS = [
    { name: '霓虹蓝', hex: 0x2e63d9 }, { name: '烈焰红', hex: 0xd93636 },
    { name: '赛博紫', hex: 0x8a4fd9 }, { name: '电光绿', hex: 0x2f9e63 },
    { name: '落日橙', hex: 0xd96a2e }, { name: '香槟金', hex: 0xd9a52e },
    { name: '珍珠白', hex: 0xe8e8ea }, { name: '午夜黑', hex: 0x1c1e24 },
  ];
  const PAINT_PRICE = 120;

  /* ---------- 存档 ---------- */
  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (raw && Array.isArray(raw.owned)) return raw;
    } catch (e) { /* 存档损坏时重建 */ }
    return { owned: [{ model: 'sedan', paint: PAINTS[0].hex }] };   // 赠送入门座驾
  }
  const state = load();
  state.summoned = null;          // 当前已召唤的车辆（不持久化）
  let selected = 0;               // 车库中选中的车辆
  function save() {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ owned: state.owned }));
  }
  save();

  const money = () => player.money;
  function spend(amount) {
    if (player.money < amount) return false;
    player.money -= amount;
    localStorage.setItem(MONEY_KEY, String(player.money));
    return true;
  }

  /* ---------- 车辆外观 ---------- */
  function applyLook(car, model, paint) {
    const body = car.group.children[0];
    const cabin = car.group.children[1];
    if (body) body.material.color.setHex(paint);
    if (model === 'sport') {
      if (body) { body.scale.set(1.1, 0.72, 1.0); body.position.y = 0.78; }
      if (cabin) { cabin.scale.set(0.92, 0.68, 0.95); cabin.position.y = 1.42; }
    } else if (model === 'truck') {
      if (body) { body.scale.set(1.06, 1.5, 1.14); body.position.y = 1.1; }
      if (cabin) { cabin.scale.set(1.12, 1.25, 1.06); cabin.position.y = 2.05; }
    }
  }

  function summon(index) {
    const entry = state.owned[index];
    if (!entry) return false;
    if (state.summoned) {
      if (player.car === state.summoned && typeof tryToggleVehicle === 'function') tryToggleVehicle();
      scene.remove(state.summoned.group);
      const at = cars.indexOf(state.summoned);
      if (at >= 0) cars.splice(at, 1);
      state.summoned = null;
    }
    const car = spawnCar(false);
    const heading = player.mode === 'car' && player.car ? player.car.heading : player.heading;
    const px = player.mode === 'car' && player.car ? player.car.group.position.x : player.pos.x;
    const pz = player.mode === 'car' && player.car ? player.car.group.position.z : player.pos.z;
    car.group.position.set(px + Math.sin(heading) * 4.5, 0, pz + Math.cos(heading) * 4.5);
    car.heading = heading;
    car.group.rotation.y = heading - Math.PI / 2;
    car.garageOwned = true;
    applyLook(car, entry.model, entry.paint);
    state.summoned = car;
    state.summonedIndex = index;
    showMsg('座驾已送达', `${MODELS[entry.model].name} · 按 E 上车`);
    return true;
  }

  function buy(model) {
    const def = MODELS[model];
    if (!def) return false;
    if (state.owned.some((o) => o.model === model)) { showMsg('已拥有该车型', '可在车库中召唤'); return false; }
    if (!spend(def.price)) { showMsg('余额不足', `${def.name} 需要 $${def.price}`); return false; }
    state.owned.push({ model, paint: PAINTS[0].hex });
    save();
    showMsg(`购入 ${def.name}`, `-$${def.price} · 已存入车库`);
    render();
    return true;
  }

  function repaint(index, hex) {
    const entry = state.owned[index];
    if (!entry) return false;
    if (entry.paint === hex) return false;
    if (!spend(PAINT_PRICE)) { showMsg('余额不足', `涂装需要 $${PAINT_PRICE}`); return false; }
    entry.paint = hex;
    save();
    if (state.summoned && state.summonedIndex === index) applyLook(state.summoned, entry.model, hex);
    render();
    return true;
  }

  /* ---------- UI ---------- */
  const css = `
  #garage-fab { position: fixed; right: 196px; bottom: 34px; width: 54px; height: 54px; z-index: 45;
    display: none; align-items: center; justify-content: center; border-radius: 50%; font-size: 13px; font-weight: 600;
    color: #eaf4ff; background: rgba(50,40,90,.55); border: 2px solid rgba(190,160,255,.5); pointer-events: auto; touch-action: none; }
  body.touch-mode #garage-fab { display: flex; }
  #garage-panel { position: fixed; left: 50%; top: 50%; transform: translate(-50%,-50%); z-index: 60;
    width: min(560px, 92vw); max-height: 82vh; overflow-y: auto; padding: 18px 20px; border-radius: 16px;
    background: rgba(12,16,28,.92); border: 1px solid rgba(140,180,255,.35); color: #e6f0ff;
    box-shadow: 0 18px 60px rgba(0,0,0,.5); backdrop-filter: blur(10px); display: none; }
  #garage-panel.open { display: block; }
  #garage-panel h2 { margin: 0 0 4px; font-size: 20px; letter-spacing: 2px; }
  #garage-panel .gbalance { color: #7dffa0; font-size: 15px; margin-bottom: 12px; }
  #garage-panel .gtabs { display: flex; gap: 8px; margin-bottom: 14px; }
  #garage-panel .gtab { padding: 6px 14px; border-radius: 8px; cursor: pointer; font-size: 14px;
    background: rgba(60,80,120,.25); border: 1px solid transparent; }
  #garage-panel .gtab.active { background: rgba(90,150,255,.3); border-color: rgba(150,200,255,.5); }
  #garage-panel .gclose { position: absolute; right: 14px; top: 12px; cursor: pointer; color: #9fb4d8; font-size: 18px; }
  #garage-panel .gcard { display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 10px 12px; margin-bottom: 10px; border-radius: 12px; background: rgba(40,55,90,.28); }
  #garage-panel .gname { font-size: 15px; font-weight: 600; }
  #garage-panel .gdesc { font-size: 12px; color: #9fb4d8; margin-top: 3px; }
  #garage-panel .gbtn { padding: 7px 14px; border-radius: 8px; border: 1px solid rgba(140,220,180,.5);
    background: rgba(50,140,90,.35); color: #d8ffe8; cursor: pointer; font-size: 13px; white-space: nowrap; }
  #garage-panel .gbtn.secondary { border-color: rgba(150,190,255,.45); background: rgba(60,100,160,.35); color: #dceaff; }
  #garage-panel .gbtn:disabled { opacity: .45; cursor: default; }
  #garage-panel .gswatches { display: flex; gap: 7px; margin-top: 8px; flex-wrap: wrap; }
  #garage-panel .gswatch { width: 26px; height: 26px; border-radius: 50%; cursor: pointer; border: 2px solid rgba(255,255,255,.25); }
  #garage-panel .gswatch.active { border-color: #fff; box-shadow: 0 0 8px rgba(255,255,255,.5); }
  #garage-panel .ghint { font-size: 12px; color: #8fa2bd; margin-top: 10px; line-height: 1.7; }
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const fab = document.createElement('div');
  fab.id = 'garage-fab';
  fab.textContent = '车库';
  document.body.appendChild(fab);

  const panel = document.createElement('div');
  panel.id = 'garage-panel';
  document.body.appendChild(panel);

  let tab = 'shop';
  function open() { tab = 'shop'; render(); panel.classList.add('open'); }
  function close() { panel.classList.remove('open'); }
  function toggle() { panel.classList.contains('open') ? close() : open(); }

  function render() {
    const cards = tab === 'shop'
      ? Object.entries(MODELS).map(([key, def]) => {
          const owned = state.owned.some((o) => o.model === key);
          return `<div class="gcard"><div><div class="gname">${def.name}</div><div class="gdesc">${def.desc}</div></div>
            <button class="gbtn" data-buy="${key}" ${owned || money() < def.price ? 'disabled' : ''}>${owned ? '已拥有' : '$' + def.price}</button></div>`;
        }).join('')
      : state.owned.map((o, i) => {
          const def = MODELS[o.model];
          const swatches = PAINTS.map((p) => `<div class="gswatch ${o.paint === p.hex ? 'active' : ''}" data-paint="${i}:${p.hex}" style="background:#${p.hex.toString(16).padStart(6, '0')}" title="${p.name} $${PAINT_PRICE}"></div>`).join('');
          return `<div class="gcard"><div><div class="gname">${def.name}${state.summonedIndex === i && state.summoned ? ' · 已召唤' : ''}</div>
            <div class="gswatches">${swatches}</div></div>
            <button class="gbtn secondary" data-summon="${i}">召唤</button></div>`;
        }).join('');

    panel.innerHTML = `
      <div class="gclose" data-close>✕</div>
      <h2>霓虹车库</h2>
      <div class="gbalance">余额 $${money().toLocaleString()}</div>
      <div class="gtabs">
        <div class="gtab ${tab === 'shop' ? 'active' : ''}" data-tab="shop">商店</div>
        <div class="gtab ${tab === 'garage' ? 'active' : ''}" data-tab="garage">我的车库 (${state.owned.length})</div>
      </div>
      ${cards}
      <div class="ghint">${tab === 'shop' ? '完成送货任务赚取金钱，购买你的专属座驾。' : `点击「召唤」把车送到身旁；点击色块更换涂装（$${PAINT_PRICE}/次），已召唤的车同步生效。`}</div>
    `;

    panel.querySelectorAll('[data-buy]').forEach((el) => el.addEventListener('click', () => buy(el.dataset.buy)));
    panel.querySelectorAll('[data-summon]').forEach((el) => el.addEventListener('click', () => { summon(Number(el.dataset.summon)); close(); }));
    panel.querySelectorAll('[data-paint]').forEach((el) => el.addEventListener('click', () => {
      const [i, hex] = el.dataset.paint.split(':');
      repaint(Number(i), Number(hex));
    }));
    panel.querySelectorAll('[data-tab]').forEach((el) => el.addEventListener('click', () => { tab = el.dataset.tab; render(); }));
    panel.querySelector('[data-close]').addEventListener('click', close);
  }

  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'g') toggle();
    if (e.key === 'Escape') close();
  });
  fab.addEventListener('click', toggle);
  fab.addEventListener('touchstart', (e) => { e.preventDefault(); toggle(); }, { passive: false });

  // 帮助面板补充按键说明（仅 DOM 追加，不改动 game.js）
  const helpTable = document.querySelector('#help-panel table');
  if (helpTable && !document.getElementById('garage-help-row')) {
    const tr = document.createElement('tr');
    tr.id = 'garage-help-row';
    tr.innerHTML = '<td>G</td><td>车库 / 商店</td>';
    helpTable.appendChild(tr);
  }

  NEON.garage = {
    open, close, buy, summon, repaint,
    info: () => ({
      money: money(),
      owned: state.owned.map((o) => ({ model: o.model, paint: o.paint })),
      summoned: !!state.summoned,
      summonedIndex: state.summonedIndex,
      summonedColor: state.summoned ? state.summoned.group.children[0].material.color.getHex() : null,
      summonedPos: state.summoned ? { x: state.summoned.group.position.x, z: state.summoned.group.position.z } : null,
      carsTotal: cars.length,
      panelOpen: panel.classList.contains('open'),
      saved: localStorage.getItem(SAVE_KEY),
    }),
  };

  console.log('[garage] v1.0 ready · owned=' + state.owned.length);
})();
