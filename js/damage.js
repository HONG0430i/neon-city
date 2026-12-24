/* =========================================================================
 * NEON CITY · 车辆损坏与爆炸系统  (ROADMAP #2)
 * -------------------------------------------------------------------------
 * 独立系统文件，零侵入挂载：
 *   - 不修改 js/game.js 任何一行，不引入任何外部依赖
 *   - 通过包装 game.js 暴露在 window 上的顶层函数接入主循环
 *   - 与 wanted.js 通过 window.NEON 事件总线通信
 *   - 全部粒子合并为单个 THREE.Points（1 个 draw call）
 * ========================================================================= */
(function () {
  'use strict';

  const NEON = window.NEON = window.NEON || {};
  const MAX_HP = 100;
  const MAX_P = 280;

  /* ---------------- 轻量事件总线（供后续系统订阅） ---------------- */
  const crimeHandlers = [];
  NEON.onCrime = function (fn) { if (typeof fn === 'function') crimeHandlers.push(fn); };
  NEON.reportCrime = function (type, data) {
    for (const fn of crimeHandlers) { try { fn(type, data || {}); } catch (e) { /* 单个订阅者不影响主循环 */ } }
  };

  function dmgOf(car) {
    if (!car._dmg) {
      car._dmg = {
        hp: MAX_HP, boomIn: -1, exploded: false,
        lastHit: 0, smokeT: 0, fireT: 0, respawnIn: -1, warned: false
      };
    }
    return car._dmg;
  }
  NEON.damageOf = dmgOf;

  /* ---------------- 粒子系统 ---------------- */
  const pool = new Array(MAX_P);
  for (let i = 0; i < MAX_P; i++) pool[i] = { life: 0 };
  let cursor = 0;
  let pts = null, posAttr = null, colAttr = null;
  const tmpColor = new THREE.Color();

  function initParticles() {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX_P * 3);
    const col = new Float32Array(MAX_P * 3);
    for (let i = 0; i < MAX_P; i++) pos[i * 3 + 1] = -9999;
    posAttr = new THREE.BufferAttribute(pos, 3);
    colAttr = new THREE.BufferAttribute(col, 3);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('color', colAttr);
    const mat = new THREE.PointsMaterial({
      size: 2.1, vertexColors: true, transparent: true, opacity: 0.88,
      depthWrite: false, sizeAttenuation: true
    });
    pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    scene.add(pts);
  }

  function emit(x, y, z, vx, vy, vz, life, hex) {
    let p = null;
    for (let n = 0; n < MAX_P; n++) {
      const cand = pool[(cursor + n) % MAX_P];
      if (cand.life <= 0) { p = cand; cursor = (cursor + n + 1) % MAX_P; break; }
    }
    if (!p) { p = pool[cursor]; cursor = (cursor + 1) % MAX_P; }
    tmpColor.setHex(hex);
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = life; p.maxLife = life;
    p.r = tmpColor.r; p.g = tmpColor.g; p.b = tmpColor.b;
  }

  function updateParticles(dt) {
    if (!pts) return;
    const pos = posAttr.array, col = colAttr.array;
    for (let i = 0; i < MAX_P; i++) {
      const p = pool[i];
      if (p.life > 0) {
        p.life -= dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.vy += 1.4 * dt;                 // 热气上升
        p.vx *= 1 - 0.7 * dt; p.vz *= 1 - 0.7 * dt;
        const k = Math.max(0, p.life / p.maxLife);
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
        col[i * 3] = p.r * k; col[i * 3 + 1] = p.g * k; col[i * 3 + 2] = p.b * k;
      } else {
        pos[i * 3] = 0; pos[i * 3 + 1] = -9999; pos[i * 3 + 2] = 0;
        col[i * 3] = 0; col[i * 3 + 1] = 0; col[i * 3 + 2] = 0;
      }
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  function smoke(car, heavy) {
    const p = car.group.position;
    emit(p.x + rand(-1.1, 1.1), 1.7, p.z + rand(-0.8, 0.8),
      rand(-0.8, 0.8), rand(1.6, 3.2), rand(-0.8, 0.8),
      rand(1.0, 1.9), heavy ? 0x555a63 : 0x8b909c);
  }
  function fire(car) {
    const p = car.group.position;
    emit(p.x + rand(-1.6, 1.6), 1.2, p.z + rand(-0.9, 0.9),
      rand(-1, 1), rand(3.5, 6.5), rand(-1, 1),
      rand(0.35, 0.75), Math.random() < 0.5 ? 0xff7a1e : 0xffd257);
  }
  function sparks(x, z, n) {
    for (let i = 0; i < n; i++) {
      emit(x + rand(-1, 1), rand(0.6, 1.5), z + rand(-1, 1),
        rand(-7, 7), rand(2, 7), rand(-7, 7), rand(0.18, 0.42), 0xffd98a);
    }
  }

  /* ---------------- 损伤与状态机 ---------------- */
  function applyDamage(car, amount, reason) {
    const d = dmgOf(car);
    if (d.exploded || amount <= 0) return;
    d.hp = Math.max(0, d.hp - amount);
    if (d.hp <= 0 && d.boomIn < 0) {
      d.boomIn = 2.1;
      if (car === player.car) showMsg('车体濒临爆炸', '立刻离开车辆！');
      try { beep(150, 0.32, 'square', 0.22); } catch (e) { /* 音频未初始化 */ }
    } else if (d.hp < 26 && !d.warned) {
      d.warned = true;
      if (car === player.car) showMsg('引擎起火', '继续碰撞将引爆炸毁');
    }
    if (reason === 'wall' || reason === 'car') {
      const p = car.group.position;
      sparks(p.x, p.z, Math.min(9, 2 + Math.floor(amount / 3)));
    }
  }
  NEON.applyDamage = applyDamage;

  function ejectPlayer(car, boom) {
    if (player.car !== car) return;
    const p = car.group.position;
    player.mode = 'foot';
    const a = rand(0, Math.PI * 2), r = boom ? rand(3.5, 5.5) : 2.8;
    player.pos.set(p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r);
    const safe = collideCircle(player.pos.x, player.pos.z, 0.55);
    player.pos.x = safe.x; player.pos.z = safe.z;
    player.mesh.visible = true;
    player.mesh.position.copy(player.pos);
    player.car = null;
    if (audio.engineGain) audio.engineGain.gain.value = 0;
    if (boom) showMsg('车辆爆炸', '你被气浪掀出车外');
  }
  NEON.ejectPlayer = ejectPlayer;

  let boomLights = [];
  function explode(car) {
    const d = dmgOf(car);
    if (d.exploded) return;
    d.exploded = true;
    d.boomIn = -1;
    const p = car.group.position;

    for (let i = 0; i < 70; i++) {
      const a = rand(0, Math.PI * 2), s = rand(4, 19);
      emit(p.x + rand(-1, 1), rand(0.8, 2.2), p.z + rand(-1, 1),
        Math.cos(a) * s, rand(3, 13), Math.sin(a) * s,
        rand(0.6, 1.5), i % 3 === 0 ? 0xffd257 : (i % 3 === 1 ? 0xff5a1e : 0x6a6e78));
    }
    for (let i = 0; i < 18; i++) smoke(car, true);
    const light = new THREE.PointLight(0xff8a30, 3.2, 46);
    light.position.set(p.x, 2.4, p.z);
    scene.add(light);
    boomLights.push({ light, t: 0.75 });
    try { beep(88, 0.55, 'sawtooth', 0.32); } catch (e) { /* 音频未初始化 */ }

    car.group.visible = false;
    car.speed = 0;
    ejectPlayer(car, true);
    NEON.reportCrime('explosion', { x: p.x, z: p.z });
    d.respawnIn = car.ai ? 22 : -1;   // AI 车延迟重生，保持城市车流
  }
  NEON.explode = explode;

  function respawn(car) {
    scene.remove(car.group);
    const i = cars.indexOf(car);
    if (i >= 0) cars.splice(i, 1);
    try { spawnCar(true); } catch (e) { /* 城市仍需保持可用 */ }
  }

  /* ---------------- 每帧更新 ---------------- */
  const nowMs = () => performance.now();

  function update(dt) {
    if (!pts) initParticles();
    const t = nowMs();

    /* 玩家车与 AI 车 / 行人的碰撞扫描（只负责损伤与犯罪上报，不干预原物理） */
    const pc = player.mode === 'car' ? player.car : null;
    if (pc && !dmgOf(pc).exploded) {
      const p = pc.group.position, spd = Math.abs(pc.speed);
      const dpc = dmgOf(pc);
      if (t - dpc.lastHit > 240) {
        let touched = false;
        for (const o of cars) {
          if (o === pc || dmgOf(o).exploded) continue;
          const op = o.group.position;
          if (Math.hypot(op.x - p.x, op.z - p.z) < 3.5) {
            const rel = Math.abs(pc.speed - (o.speed || 0));
            if (rel > 3.2) {
              touched = true;
              applyDamage(pc, Math.min(13, rel * 0.55), 'car');
              applyDamage(o, Math.min(17, rel * 0.8), 'car');
              if (spd > 8) NEON.reportCrime('car', { speed: spd, police: !!o.police });
            }
          }
        }
        if (touched) dpc.lastHit = t;
      }
      /* 撞行人 */
      if (spd > 5) {
        for (const ped of peds) {
          if (ped._hitAt && t - ped._hitAt < 2400) continue;
          const pp = ped.group.position;
          if (Math.hypot(pp.x - p.x, pp.z - p.z) < 1.75) {
            ped._hitAt = t;
            ped.panic = 3;
            ped.fleeDir = [Math.sign(pp.x - p.x) || 1, 0];
            applyDamage(pc, 2.5, 'ped');
            NEON.reportCrime('ped', { speed: spd, x: p.x, z: p.z });
            sparks(p.x, p.z, 4);
          }
        }
      }
    }

    /* 所有车的状态机：冒烟 → 起火 → 爆炸 → 重生 */
    for (const c of cars) {
      const d = dmgOf(c);
      if (d.exploded) {
        if (d.respawnIn > 0) { d.respawnIn -= dt; if (d.respawnIn <= 0) { d.respawnIn = -1; respawn(c); } }
        continue;
      }
      const p = c.group.position;
      if (d.hp < 62) {
        d.smokeT -= dt;
        if (d.smokeT <= 0) { d.smokeT = d.hp < 25 ? 0.07 : 0.19; smoke(c, d.hp < 25); }
      }
      if (d.hp < 25) {
        d.fireT -= dt;
        if (d.fireT <= 0) { d.fireT = 0.045; fire(c); }
        applyDamage(c, dt * 2.4, 'burn');       // 起火后持续掉血
      }
      if (d.boomIn >= 0) { d.boomIn -= dt; if (d.boomIn <= 0) explode(c); }
    }

    /* 爆炸闪光衰减 */
    for (let i = boomLights.length - 1; i >= 0; i--) {
      const b = boomLights[i];
      b.t -= dt;
      b.light.intensity = Math.max(0, b.t / 0.75) * 3.2;
      if (b.t <= 0) { scene.remove(b.light); boomLights.splice(i, 1); }
    }
    updateParticles(dt);

    /* 玩家车损伤条 */
    const bar = document.getElementById('car-hp');
    if (bar) {
      if (pc) {
        const d = dmgOf(pc);
        bar.style.display = 'block';
        const fg = bar.querySelector('.fill');
        fg.style.width = Math.max(0, d.hp) + '%';
        fg.style.background = d.hp < 25 ? '#ff4a3a' : (d.hp < 62 ? '#ffb547' : '#6fe0ff');
      } else bar.style.display = 'none';
    }
  }

  /* ---------------- 零侵入挂接 ---------------- */
  // 建筑碰撞：包装 carCollide，用碰撞前速度计算损伤
  const origCarCollide = window.carCollide;
  if (typeof origCarCollide === 'function') {
    window.carCollide = function (car, dt) {
      const pre = Math.abs(car.speed);
      const hit = origCarCollide(car, dt);
      if (hit && pre > 6) {
        const d = dmgOf(car), t = nowMs();
        if (t - d.lastHit > 260) {
          d.lastHit = t;
          applyDamage(car, Math.min(24, pre * 0.72), 'wall');
        }
      }
      return hit;
    };
  }

  // 每帧驱动：包装 updateHUD（主循环必调用，且位于所有实体更新之后）
  const origHUD = window.updateHUD;
  if (typeof origHUD === 'function') {
    window.updateHUD = function (dt) {
      origHUD(dt);
      update(dt);
    };
  }

  NEON.damage = {
    update, applyDamage, explode, ejectPlayer, damageOf: dmgOf,
    debug: () => {
      const pc = player.mode === 'car' ? player.car : null;
      return {
        playerCarHp: pc ? dmgOf(pc).hp : null,
        damagedCars: cars.filter(c => dmgOf(c).hp < MAX_HP).length,
        exploded: cars.filter(c => dmgOf(c).exploded).length,
        liveParticles: pool.filter(p => p.life > 0).length
      };
    }
  };
})();
