/* =========================================================================
 * NEON CITY · 警察追捕系统  (ROADMAP #1)
 * -------------------------------------------------------------------------
 * 通缉星 / 警车 AI 追击 / 拦停罚金 / 躲藏脱警
 * 独立系统文件，零侵入：不改动 js/game.js，不引入任何外部依赖。
 * 订阅 window.NEON 事件总线（由 damage.js 提供），并包装少量顶层函数。
 * ========================================================================= */
(function () {
  'use strict';

  const NEON = window.NEON = window.NEON || {};
  const MAX_STARS = 5;

  const S = {
    stars: 0, cool: 0, bustT: 0, sirenT: 0, sirenHi: false,
    police: [], lastCarCrime: 0, lastCopHit: 0, bustCount: 0
  };

  function tone(f, d, vol) {
    try { beep(f, d, 'sine', vol); } catch (e) { /* 音频未初始化 */ }
  }
  NEON.wanted = S;

  /* ---------------- 警车工厂 ---------------- */
  function makePoliceCar() {
    const g = makeCar(0xeef2f8);
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(4.52, 0.3, 2.04),
      new THREE.MeshLambertMaterial({ color: 0x1b3a8c })
    );
    stripe.position.y = 0.78;
    g.add(stripe);
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(1.25, 0.12, 0.5),
      new THREE.MeshLambertMaterial({ color: 0x10131a })
    );
    base.position.set(-0.25, 2.24, 0);
    const red = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.24, 0.44),
      new THREE.MeshBasicMaterial({ color: 0xff2a3a })
    );
    red.position.set(-0.55, 2.4, 0);
    const blue = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.24, 0.44),
      new THREE.MeshBasicMaterial({ color: 0x2a6bff })
    );
    blue.position.set(0.05, 2.4, 0);
    g.add(base, red, blue);
    g.userData.redLight = red;
    g.userData.blueLight = blue;
    scene.add(g);
    return g;
  }

  function nearestRoad(v) {
    let best = lineCoord(0), bd = 1e9;
    for (let i = 0; i <= GRID; i++) {
      const lc = lineCoord(i);
      if (Math.abs(v - lc) < bd) { bd = Math.abs(v - lc); best = lc; }
    }
    return best;
  }

  function playerPos() {
    return player.mode === 'car' ? player.car.group.position : player.pos;
  }
  function playerSpeed() {
    return player.mode === 'car' ? Math.abs(player.car.speed) : 0;
  }

  function spawnPolice() {
    const p = playerPos();
    const a = rand(0, Math.PI * 2), d = rand(48, 72);
    let x = clamp(p.x + Math.cos(a) * d, -HALF + 12, HALF - 12);
    let z = clamp(p.z + Math.sin(a) * d, -HALF + 12, HALF - 12);
    if (Math.random() < 0.5) x = nearestRoad(x); else z = nearestRoad(z);
    const safe = collideCircle(x, z, 1.8);
    const g = makePoliceCar();
    g.position.set(safe.x, 0, safe.z);
    const heading = Math.atan2(p.x - safe.x, p.z - safe.z);
    g.rotation.y = heading - Math.PI / 2;
    const c = { group: g, x: safe.x, z: safe.z, heading, speed: 8, lightT: 0 };
    g.userData.policeRef = c;
    c.police = true;
    S.police.push(c);
    return c;
  }

  function removePolice(c) {
    scene.remove(c.group);
    const i = S.police.indexOf(c);
    if (i >= 0) S.police.splice(i, 1);
  }
  function clearPolice() { while (S.police.length) removePolice(S.police[0]); }

  function syncPolice() {
    const want = Math.min(S.stars, 4);
    while (S.police.length < want) spawnPolice();
    while (S.police.length > want) removePolice(S.police[S.police.length - 1]);
  }

  /* ---------------- 通缉星与犯罪 ---------------- */
  function addStars(n, why) {
    const before = S.stars;
    S.stars = clamp(S.stars + n, 0, MAX_STARS);
    if (S.stars === before) return;
    S.cool = 12 + S.stars * 4;
    S.bustT = 0;
    syncPolice();
    showMsg('通缉 ' + '★'.repeat(S.stars), why || '警方已注意到你');
    tone(S.stars >= 3 ? 880 : 620, 0.16, 0.16);
    setTimeout(() => tone(S.stars >= 3 ? 1180 : 840, 0.2, 0.13), 150);
  }
  NEON.addStars = addStars;

  NEON.onCrime(function (type, data) {
    const t = performance.now();
    if (type === 'ped') {
      addStars(1, '撞倒行人 · 目击报警');
    } else if (type === 'theft') {
      addStars(1, '当街劫车');
    } else if (type === 'explosion') {
      addStars(1, '车辆爆炸');
    } else if (type === 'car') {
      if (t - S.lastCarCrime > 4500 && data.speed > 13 && !data.police) {
        S.lastCarCrime = t;
        addStars(1, '危险驾驶 · 连环碰撞');
      }
    }
  });

  /* ---------------- 拦停 / 脱警 ---------------- */
  function bust() {
    const fine = Math.min(player.money, 80 + S.stars * 120);
    player.money -= fine;
    localStorage.setItem('neon-money', player.money);
    S.bustCount++;
    const msg = fine > 0 ? '罚金 $' + fine.toLocaleString() + ' · 通缉解除' : '身无分文 · 通缉解除';
    showMsg('被警方拦停', msg);
    try { dingFail(); } catch (e) { /* 音频未初始化 */ }
    if (player.mode === 'car') NEON.ejectPlayer(player.car, false);
    S.stars = 0; S.cool = 0; S.bustT = 0;
    clearPolice();
  }

  /* ---------------- 每帧更新 ---------------- */
  function update(dt) {
    if (S.stars <= 0) {
      const el = document.getElementById('wanted');
      if (el) { el.textContent = '☆☆☆☆☆'; el.className = ''; }
      return;
    }
    const p = playerPos(), spd = playerSpeed();
    let minDist = 1e9;

    for (const c of S.police) {
      const dx = p.x - c.x, dz = p.z - c.z;
      const dist = Math.hypot(dx, dz);
      minDist = Math.min(minDist, dist);
      let diff = Math.atan2(dx, dz) - c.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      c.heading += clamp(diff, -2.5 * dt, 2.5 * dt);

      const goal = dist < 7 ? 3.5 : Math.min(33, 13 + dist * 0.34 + S.stars * 1.6);
      c.speed = lerp(c.speed, goal, dt * 1.7);
      const rx = c.x + Math.sin(c.heading) * c.speed * dt;
      const rz = c.z + Math.cos(c.heading) * c.speed * dt;
      const safe = collideCircle(rx, rz, 1.7);
      if (safe.x !== rx || safe.z !== rz) c.speed *= 0.55;
      c.x = safe.x; c.z = safe.z;
      c.group.position.set(c.x, 0, c.z);
      c.group.rotation.y = c.heading - Math.PI / 2;

      // 车顶红蓝交替闪
      c.lightT += dt;
      const on = c.lightT % 0.42 < 0.21;
      c.group.userData.redLight.material.color.setHex(on ? 0xff2a3a : 0x40101a);
      c.group.userData.blueLight.material.color.setHex(on ? 0x1a2450 : 0x2a6bff);

      // 警车撞击玩家车
      if (player.mode === 'car' && dist < 3.7) {
        const t = performance.now();
        if (t - S.lastCopHit > 900) {
          S.lastCopHit = t;
          NEON.applyDamage(player.car, 3.5, 'car');
          addStars(1, '撞击警车');
        }
      }
    }

    // 拦停判定
    if (minDist < 5.2 && spd < 3.6) S.bustT += dt;
    else S.bustT = Math.max(0, S.bustT - dt * 0.7);
    if (S.bustT > 1.8) { bust(); return; }

    // 脱警冷却：远离警车且不高速逃窜时快速消退
    const far = minDist > 58;
    if (far && spd < 12) S.cool -= dt * 1.9;
    else if (far) S.cool -= dt * 0.55;
    else S.cool = Math.min(S.cool + dt * 0.35, 14 + S.stars * 4);
    if (S.cool <= 0) {
      S.stars--;
      S.cool = 9 + S.stars * 3;
      syncPolice();
      if (S.stars > 0) showMsg('甩掉一条尾巴', '剩余通缉 ' + '★'.repeat(S.stars));
      else { showMsg('通缉解除', '你消失在霓虹里'); clearPolice(); }
    }

    // 警笛（近距离低音量，避免刺耳）
    if (minDist < 46) {
      S.sirenT -= dt;
      if (S.sirenT <= 0) { S.sirenT = 1.1; S.sirenHi = !S.sirenHi; tone(S.sirenHi ? 740 : 560, 0.17, 0.045); }
    }

    const el = document.getElementById('wanted');
    if (el) {
      el.textContent = '★'.repeat(S.stars) + '☆'.repeat(MAX_STARS - S.stars);
      el.className = S.stars >= 3 ? 'hot' : 'on';
    }
  }

  /* ---------------- 零侵入挂接 ---------------- */
  const origHUD = window.updateHUD;
  if (typeof origHUD === 'function') {
    window.updateHUD = function (dt) { origHUD(dt); update(dt); };
  }

  const origToggle = window.tryToggleVehicle;
  if (typeof origToggle === 'function') {
    window.tryToggleVehicle = function () {
      const before = player.mode;
      const aiCars = new Set(cars.filter(c => c.ai));
      origToggle();
      if (before === 'foot' && player.mode === 'car' && player.car && aiCars.has(player.car)) {
        NEON.reportCrime('theft', { x: player.pos.x, z: player.pos.z });
      }
    };
  }

  const origMinimap = window.drawMinimap;
  if (typeof origMinimap === 'function') {
    window.drawMinimap = function () {
      origMinimap();
      if (!S.police.length) return;
      const size = 190, W = HALF * 2 + 20;
      for (const c of S.police) {
        const mx = (c.x + W / 2) * size / W;
        const my = size - (c.z + W / 2) * size / W;
        mmCtx.fillStyle = 'rgba(42,107,255,.35)';
        mmCtx.beginPath(); mmCtx.arc(mx, my, 6, 0, Math.PI * 2); mmCtx.fill();
        mmCtx.fillStyle = '#4d8bff';
        mmCtx.beginPath(); mmCtx.arc(mx, my, 2.8, 0, Math.PI * 2); mmCtx.fill();
        mmCtx.strokeStyle = '#dce9ff'; mmCtx.lineWidth = 1; mmCtx.stroke();
      }
    };
  }

  NEON.wantedSystem = {
    update, addStars, bust, syncPolice,
    debug: () => ({
      stars: S.stars, cool: Math.round(S.cool * 10) / 10,
      police: S.police.length, bustT: Math.round(S.bustT * 10) / 10,
      bustCount: S.bustCount,
      nearest: S.police.length ? Math.round(Math.min.apply(null,
        S.police.map(c => Math.hypot(c.x - playerPos().x, c.z - playerPos().z)))) : null
    })
  };
})();
