/* =========================================================================
 * NEON CITY 霓虹之城 — 浏览器开放世界驾驶游戏
 * 引擎: Three.js r128 (本地 vendored)
 * 特性: 程序化城市 / 昼夜循环 / AI交通 / 行人 / 驾驶与步行 / 任务系统 / 小地图
 * ========================================================================= */
'use strict';

/* ---------------- 全局常量 ---------------- */
const GRID   = 10;                    // 街区数(每轴)
const ROAD   = 14;                    // 道路宽
const CELL   = 60;                    // 街区+道路
const HALF   = (GRID * CELL + ROAD) / 2;   // 城市半径 307
const TEX_WORLD = 8;                  // 一格窗户贴图覆盖的世界尺寸(米)
const DAY_LENGTH = 240;               // 一昼夜秒数
const CAR_MAX_F = 38;                 // 前进最大速度 m/s (~137km/h)
const CAR_MAX_R = 10;

const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
const lerp  = (a, b, t) => a + (b - a) * t;
const rand  = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const pick  = arr => arr[Math.floor(Math.random() * arr.length)];

/* 道路中心线坐标: line(i) = -300 + i*60, i∈[0,10] */
const lineCoord = i => -HALF + ROAD / 2 + i * CELL;

/* =========================================================================
 * 1. 渲染器 / 场景 / 相机
 * ========================================================================= */
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputEncoding = THREE.sRGBEncoding;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b5e5);
scene.fog = new THREE.Fog(0x87b5e5, 160, 780);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 2200);
camera.position.set(0, 30, 60);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

/* ---------------- 光照 ---------------- */
const hemiLight = new THREE.HemisphereLight(0xbdd7ff, 0x54545a, 0.85);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff2d5, 1.15);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 10;
sunLight.shadow.camera.far = 700;
sunLight.shadow.camera.left = -110; sunLight.shadow.camera.right = 110;
sunLight.shadow.camera.top = 110;   sunLight.shadow.camera.bottom = -110;
sunLight.shadow.bias = -0.0006;
scene.add(sunLight);
scene.add(sunLight.target);

const sunDisc = new THREE.Mesh(
  new THREE.SphereGeometry(22, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0xffedb0, fog: false })
);
const moonDisc = new THREE.Mesh(
  new THREE.SphereGeometry(13, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0xcfd8e8, fog: false })
);
scene.add(sunDisc, moonDisc);

/* =========================================================================
 * 2. 程序化城市生成
 * ========================================================================= */
const colliders = [];        // 建筑AABB {minX,maxX,minZ,maxZ}
const treeColliders = [];    // 树木圆 {x,z,r}
const parks = [];            // 公园街区中心

/* ---- 窗户贴图(白天外观 + 夜间自发光) ---- */
function makeBuildingTextures() {
  const px = 128, ctxW = document.createElement('canvas'), ctxE = document.createElement('canvas');
  ctxW.width = ctxW.height = ctxE.width = ctxE.height = px;
  const w = ctxW.getContext('2d'), e = ctxE.getContext('2d');

  // 墙面
  w.fillStyle = '#c8cdd4'; w.fillRect(0, 0, px, px);
  for (let i = 0; i < 380; i++) {           // 墙面噪点
    w.fillStyle = `rgba(${randi(100,150)},${randi(105,155)},${randi(115,165)},0.08)`;
    w.fillRect(rand(0, px), rand(0, px), rand(1, 3), rand(1, 3));
  }
  e.fillStyle = '#000'; e.fillRect(0, 0, px, px);

  // 左上角16px 深色区域 → 屋顶采样点
  w.fillStyle = '#3a4048'; w.fillRect(0, 0, 16, 16);
  e.fillStyle = '#0c0c0c'; e.fillRect(0, 0, 16, 16);

  // 4列x2行窗户, 一格贴图 = 8m x 8m
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      const x = 16 + col * 28 + 4, y = 14 + row * 60, ww = 18, wh = 34;
      w.fillStyle = '#25304a'; w.fillRect(x, y, ww, wh);
      w.fillStyle = 'rgba(160,190,230,0.25)'; w.fillRect(x + 2, y + 2, ww - 4, 12); // 玻璃反光
      const lit = Math.random() < 0.55;         // 夜间随机亮灯
      if (lit) {
        const b = randi(150, 255);
        e.fillStyle = `rgb(${b},${Math.round(b*0.82)},${Math.round(b*0.5)})`;
        e.fillRect(x, y, ww, wh);
        if (Math.random() < 0.4) { e.fillStyle = 'rgba(255,255,220,0.35)'; e.fillRect(x + 3, y + 3, ww - 10, 10); }
      }
    }
  }
  const map = new THREE.CanvasTexture(ctxW);
  const emi = new THREE.CanvasTexture(ctxE);
  [map, emi].forEach(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; });
  map.encoding = THREE.sRGBEncoding;
  return { map, emi };
}

/* 调整盒子UV: 侧面按实际尺寸重复窗户, 顶/底采样深色角落 */
function scaleBoxUVs(geom, w, h, d) {
  const uv = geom.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);           // 0:px 1:nx 2:py 3:ny 4:pz 5:nz
    if (face === 2 || face === 3) { uv.setXY(i, 0.06, 0.06); continue; }
    const side = (face === 0 || face === 1) ? d : w;
    uv.setXY(i, uv.getX(i) * side / TEX_WORLD, uv.getY(i) * h / TEX_WORLD);
  }
  return geom;
}

function buildCity() {
  const { map, emi } = makeBuildingTextures();
  const buildingMat = new THREE.MeshLambertMaterial({
    map, emissiveMap: emi, emissive: 0xffd9a0, emissiveIntensity: 0, vertexColors: true
  });

  const wallGeoms = [], curbGeoms = [], grassGeoms = [], poleGeoms = [], headGeoms = [];
  const lampGlowPos = [];
  const aspectGeoms = { NS: {red:[],yellow:[],green:[]}, EW: {red:[],yellow:[],green:[]} };
  const trunkMats = [], leafMats = [], leafColors = [];

  /* 楼体颜色 */
  const palette = [0xf2ede4, 0xd8dde3, 0xc9b8a5, 0xb9c4cf, 0xd6c8bb,
                   0xa8b2bd, 0xe0d6c6, 0x93a0ad, 0xcfd5da, 0xbfae9a];

  const isPark = (bi, bj) => {
    const c = Math.abs(bi - 4.5) < 1 && Math.abs(bj - 4.5) < 1;   // 中央广场
    return c || parks.some(p => p.bi === bi && p.bj === bj);
  };

  // 随机公园 + 中央广场(4块)
  while (parks.length < 6) {
    const bi = randi(0, 9), bj = randi(0, 9);
    if (!parks.some(p => p.bi === bi && p.bj === bj) && !(bi>=4&&bi<=5&&bj>=4&&bj<=5))
      parks.push({ bi, bj });
  }
  for (const [bi, bj] of [[4,4],[4,5],[5,4],[5,5]]) parks.push({ bi, bj, plaza: true });

  const signAnchors = [], roofAnchors = [], beaconPos = [];

  for (let bi = 0; bi < GRID; bi++) {
    for (let bj = 0; bj < GRID; bj++) {
      const cx = lineCoord(bi) + CELL / 2, cz = lineCoord(bj) + CELL / 2;   // 街区中心

      /* -- 人行道(整块凸台) -- */
      const curb = new THREE.BoxGeometry(46, 0.32, 46);
      curb.translate(cx, 0.16, cz);
      curbGeoms.push(curb);

      if (isPark(bi, bj)) {          /* 公园: 草地+树 */
        const p = parks.find(p => p.bi === bi && p.bj === bj);
        if (p) { p.x = cx; p.z = cz; }
        const g = new THREE.BoxGeometry(38, 0.06, 38);
        g.translate(cx, 0.36, cz);
        grassGeoms.push(g);
        const nTrees = p.plaza ? 10 : randi(9, 14);
        for (let t = 0; t < nTrees; t++) {
          const tx = cx + rand(-16, 16), tz = cz + rand(-16, 16);
          const s = rand(0.8, 1.4);
          const tm = new THREE.Matrix4();
          tm.makeScale(s, s, s); tm.setPosition(tx, 1.25 * s, tz);
          trunkMats.push(tm);
          const lm = new THREE.Matrix4();
          lm.makeScale(s, s * rand(0.9, 1.4), s); lm.setPosition(tx, 3.6 * s, tz);
          leafMats.push(lm);
          leafColors.push(new THREE.Color().setHSL(rand(0.24, 0.34), rand(0.4, 0.62), rand(0.28, 0.42)));
          treeColliders.push({ x: tx, z: tz, r: 0.6 * s });
        }
        continue;
      }

      /* -- 普通街区: 切分地块建楼 -- */
      const inset = 3;
      const lots = [];
      const nCols = randi(2, 3), nRows = randi(2, 3);
      const lotW = (46 - inset * 2) / nCols, lotD = (46 - inset * 2) / nRows;
      for (let c = 0; c < nCols; c++) {
        for (let r = 0; r < nRows; r++) {
          if (Math.random() < 0.12) continue;      // 偶尔留空地
          lots.push({
            x: cx - 23 + inset + lotW * (c + 0.5),
            z: cz - 23 + inset + lotD * (r + 0.5),
            w: lotW - rand(1.5, 3.5),
            d: lotD - rand(1.5, 3.5)
          });
        }
      }
      const centerDist = Math.sqrt(cx * cx + cz * cz) / HALF;
      const hBase = lerp(82, 16, centerDist);
      for (const lot of lots) {
        const h = clamp(hBase * rand(0.55, 1.25), 8, 96);
        const g = new THREE.BoxGeometry(lot.w, h, lot.d);
        scaleBoxUVs(g, lot.w, h, lot.d);
        g.translate(lot.x, h / 2 + 0.3, lot.z);
        const col = new THREE.Color(pick(palette));
        const cnt = g.attributes.position.count;
        const colors = new Float32Array(cnt * 3);
        for (let i = 0; i < cnt; i++) { colors[i*3] = col.r; colors[i*3+1] = col.g; colors[i*3+2] = col.b; }
        g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        wallGeoms.push(g);
        colliders.push({ minX: lot.x - lot.w/2, maxX: lot.x + lot.w/2, minZ: lot.z - lot.d/2, maxZ: lot.z + lot.d/2 });
        if (h > 24 && Math.random() < 0.42) signAnchors.push({ x: lot.x, z: lot.z, w: lot.w, d: lot.d, h, cx, cz });
        if (Math.random() < 0.5) signAnchors.push({ x: lot.x, z: lot.z, w: lot.w, d: lot.d, h: 7, cx, cz, store: true });
        if (h > 50 && Math.random() < 0.7) {
          roofAnchors.push({ x: lot.x, z: lot.z, h });
          beaconPos.push(lot.x, h + 2.2, lot.z);
        }
      }
    }
  }

  /* -- 路灯(路口四角中取两角) + 红绿灯(挂同一根杆) -- */
  for (let i = 0; i <= GRID; i++) {
    for (let j = 0; j <= GRID; j++) {
      const ix = lineCoord(i), iz = lineCoord(j);
      for (const s of [[-1,-1],[1,1]]) {
        const lx = ix + s[0] * (ROAD/2 + 1.2), lz = iz + s[1] * (ROAD/2 + 1.2);
        const orient = (s[0] === -1) ? 'NS' : 'EW';       // 该杆负责的红绿灯朝向组
        const pole = new THREE.CylinderGeometry(0.09, 0.12, 6, 6);
        pole.translate(lx, 3, lz);
        poleGeoms.push(pole);
        const arm = new THREE.BoxGeometry(0.1, 0.1, 1.6);
        const ax = lx - s[0] * 0.8, az = lz - s[1] * 0.8;
        arm.rotateY(Math.atan2(-s[0], -s[1]));
        arm.translate(ax, 5.95, az);
        poleGeoms.push(arm);
        const head = new THREE.BoxGeometry(0.55, 0.16, 0.3);
        head.rotateY(Math.atan2(-s[0], -s[1]));
        head.translate(lx - s[0]*1.5, 5.9, lz - s[1]*1.5);
        headGeoms.push(head);
        lampGlowPos.push(lx - s[0]*1.5, 5.8, lz - s[1]*1.5);
        /* 红绿灯灯箱(挂在杆中部, 朝向路面) */
        const box = new THREE.BoxGeometry(0.34, 1.0, 0.34);
        const bx = lx - s[0]*1.0, bz = lz - s[1]*1.0;
        box.translate(bx, 4.35, bz);
        poleGeoms.push(box);
        const armT = new THREE.BoxGeometry(0.08, 0.08, 0.9);
        armT.rotateY(Math.atan2(-s[0], -s[1]));
        armT.translate(lx - s[0]*0.5, 4.85, lz - s[1]*0.5);
        poleGeoms.push(armT);
        for (const [color, cy] of [['red',4.6],['yellow',4.32],['green',4.04]]) {
          const sg = new THREE.SphereGeometry(0.26, 8, 6);
          sg.translate(bx, cy, bz);
          aspectGeoms[orient][color].push(sg);
        }
      }
    }
  }

  /* -- 道路虚线 -- */
  const dashGeoms = [];
  for (let i = 0; i <= GRID; i++) {
    const c = lineCoord(i);
    for (let d = -HALF + 4; d < HALF - 4; d += 8) {
      const g1 = new THREE.BoxGeometry(3, 0.02, 0.18); g1.translate(c, 0.012, d);
      const g2 = new THREE.BoxGeometry(0.18, 0.02, 3); g2.translate(d, 0.012, c);
      dashGeoms.push(g1, g2);
    }
  }

  /* ---- 合并静态几何并加入场景 ---- */
  const merge = geoms => THREE.BufferGeometryUtils.mergeBufferGeometries(geoms);

  const buildings = new THREE.Mesh(merge(wallGeoms), buildingMat);
  buildings.castShadow = buildings.receiveShadow = true;
  scene.add(buildings);

  const curbs = new THREE.Mesh(merge(curbGeoms),
    new THREE.MeshLambertMaterial({ color: 0x9a9a92 }));
  curbs.receiveShadow = true;
  scene.add(curbs);

  if (grassGeoms.length) {
    const grass = new THREE.Mesh(merge(grassGeoms), new THREE.MeshLambertMaterial({ color: 0x2e5c33 }));
    grass.receiveShadow = true;
    scene.add(grass);
  }

  scene.add(new THREE.Mesh(merge(dashGeoms), new THREE.MeshBasicMaterial({ color: 0xd8d8ce })));
  scene.add(new THREE.Mesh(merge(poleGeoms), new THREE.MeshLambertMaterial({ color: 0x30343c })));

  window.__lampHeads = new THREE.Mesh(merge(headGeoms),
    new THREE.MeshLambertMaterial({ color: 0x888888, emissive: 0xfff3c8, emissiveIntensity: 0 }));
  scene.add(window.__lampHeads);

  /* 路灯光晕(点精灵, 一个draw call) */
  const glowCanvas = document.createElement('canvas'); glowCanvas.width = glowCanvas.height = 64;
  const gctx = glowCanvas.getContext('2d');
  const grad = gctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,240,200,1)'); grad.addColorStop(0.35, 'rgba(255,220,150,0.5)'); grad.addColorStop(1, 'rgba(255,220,150,0)');
  gctx.fillStyle = grad; gctx.fillRect(0, 0, 64, 64);
  const glowTex = new THREE.CanvasTexture(glowCanvas);
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(lampGlowPos, 3));
  window.__lampGlows = new THREE.Points(glowGeo, new THREE.PointsMaterial({
    map: glowTex, size: 7, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false
  }));
  scene.add(window.__lampGlows);

  /* -- 树木(InstancedMesh) -- */
  if (trunkMats.length) {
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.32, 2.6, 6),
      new THREE.MeshLambertMaterial({ color: 0x5a4028 }), trunkMats.length);
    const leaves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.7, 0),
      new THREE.MeshLambertMaterial({ color: 0xffffff }), leafMats.length);
    trunkMats.forEach((m, i) => trunks.setMatrixAt(i, m));
    leafMats.forEach((m, i) => { leaves.setMatrixAt(i, m); leaves.setColorAt(i, leafColors[i]); });
    trunks.castShadow = leaves.castShadow = true;
    leaves.instanceColor.needsUpdate = true;
    scene.add(trunks, leaves);
  }

  /* -- 地面: 沥青 + 海洋 -- */
  const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(GRID*CELL+ROAD+6, GRID*CELL+ROAD+6),
    new THREE.MeshLambertMaterial({ color: 0x2b2d31 }));
  asphalt.rotation.x = -Math.PI / 2;
  asphalt.receiveShadow = true;
  scene.add(asphalt);

  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000),
    new THREE.MeshLambertMaterial({ color: 0x0e2a44 }));
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.y = -0.6;
  scene.add(ocean);

  /* -- 星空 -- */
  const starPos = [];
  for (let i = 0; i < 900; i++) {
    const a = rand(0, Math.PI * 2), ph = rand(0.05, Math.PI / 2.2), r = 1500;
    starPos.push(Math.cos(a) * Math.cos(ph) * r, Math.sin(ph) * r, Math.sin(a) * Math.cos(ph) * r);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  window.__stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    color: 0xdfe8ff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false
  }));
  scene.add(window.__stars);

  /* -- v1.1 装饰: 红绿灯 / 霓虹招牌 / 楼顶警示灯 / 云 -- */
  buildTrafficLightMeshes(aspectGeoms);
  buildNeonSigns(signAnchors, roofAnchors);
  buildBeacons(beaconPos);
  buildClouds();
}

/* =========================================================================
 * 2.5 装饰系统: 霓虹招牌 / 红绿灯 / 云 / 楼顶警示灯  (v1.1)
 * ========================================================================= */
let worldT = 0;                                    // 世界累计时间(红绿灯相位/灯闪烁用)
let tlPhase = { NS: 'green', EW: 'red' };
const TL_COLORS = { red: 0xff3b30, yellow: 0xffcc00, green: 0x35d460 };

function radialGlowTexture(hex) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, hex + 'ff');
  g.addColorStop(0.35, hex + '80');
  g.addColorStop(1, hex + '00');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/* 车灯光晕共享材质(所有车共用 → 每帧只改 2 个 opacity) */
const headGlowMat = new THREE.SpriteMaterial({
  map: radialGlowTexture('#fff0c0'), transparent: true, opacity: 0,
  blending: THREE.AdditiveBlending, depthWrite: false
});
const tailGlowMat = new THREE.SpriteMaterial({
  map: radialGlowTexture('#ff2200'), transparent: true, opacity: 0,
  blending: THREE.AdditiveBlending, depthWrite: false
});
/* 车头地面光池(夜间照亮前方路面) */
const poolMat = new THREE.MeshBasicMaterial({
  map: radialGlowTexture('#ffe8b0'), color: 0xffe8b0, transparent: true, opacity: 0,
  blending: THREE.AdditiveBlending, depthWrite: false
});

/* ---- 霓虹招牌 ---- */
const NEON_WORDS = ['霓虹','夜市','酒家','龙','电玩','拉面','旅社','药堂','武馆','茶','网吧','KTV','24H','HOTEL','BAR','影院'];
const NEON_COLORS = ['#ff2e7e', '#2ee6ff', '#ffd94a', '#7dff5a', '#b46bff', '#ff8a3d'];

function makeNeonTexture(word, color, vertical) {
  const W = vertical ? 128 : Math.max(160, word.length * 90);
  const H = vertical ? Math.max(180, word.length * 110) : 140;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  // 面板底色(半透明深色 + 边框霓虹管)
  ctx.fillStyle = 'rgba(8,10,18,0.78)';
  ctx.fillRect(6, 6, W - 12, H - 12);
  ctx.lineWidth = 5; ctx.strokeStyle = color;
  ctx.shadowColor = color; ctx.shadowBlur = 16;
  ctx.strokeRect(6, 6, W - 12, H - 12);
  // 文字(发光)
  ctx.shadowBlur = 22;
  ctx.fillStyle = color;
  ctx.font = `bold ${Math.floor(Math.min(W, H) * (vertical ? 0.62 : 0.55))}px "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (vertical) {
    const step = (H - 30) / word.length;
    for (let i = 0; i < word.length; i++) ctx.fillText(word[i], W / 2, 18 + step * (i + 0.5));
  } else {
    ctx.fillText(word, W / 2, H / 2 + 4);
  }
  // 二次描亮中心
  ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(255,255,255,0.55)';
  if (vertical) {
    const step = (H - 30) / word.length;
    for (let i = 0; i < word.length; i++) ctx.fillText(word[i], W / 2, 18 + step * (i + 0.5));
  } else {
    ctx.fillText(word, W / 2, H / 2 + 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return { tex, aspect: W / H };
}

function buildNeonSigns(facades, roofs) {
  const designs = [];
  for (let i = 0; i < 16; i++) {
    const word = NEON_WORDS[i % NEON_WORDS.length];
    const color = NEON_COLORS[i % NEON_COLORS.length];
    const vertical = word.length <= 3 && Math.random() < 0.6;
    const { tex, aspect } = makeNeonTexture(word, color, vertical);
    designs.push({ mat: new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }), vertical, aspect });
  }
  const place = (d, x, y, z, rotY, scale) => {
    const hgt = d.vertical ? rand(3.2, 5.2) : rand(1.6, 2.4);
    const wdt = hgt * d.aspect;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(wdt * scale, hgt * scale), d.mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    scene.add(m);
  };
  /* 立面招牌: 优先贴在离街区边缘最近(最临街)的墙面 */
  const faces = [
    { rot: 0,          dx: 0,  dz: 1,  expo: a => (a.cz + 23) - (a.z + a.d / 2) },
    { rot: Math.PI,    dx: 0,  dz: -1, expo: a => (a.z - a.d / 2) - (a.cz - 23) },
    { rot: Math.PI/2,  dx: 1,  dz: 0,  expo: a => (a.cx + 23) - (a.x + a.w / 2) },
    { rot: -Math.PI/2, dx: -1, dz: 0,  expo: a => (a.x - a.w / 2) - (a.cx - 23) }
  ];
  for (const a of facades) {
    let best = faces[0], bv = 1e9;                        // 取离街区边缘最近(最临街)的面
    for (const f of faces) { const v = f.expo(a); if (v < bv) { bv = v; best = f; } }
    const d = pick(designs);
    const off = 0.16;
    const px = a.x + best.dx * (a.w / 2 + off * Math.abs(best.dx));
    const pz = a.z + best.dz * (a.d / 2 + off * Math.abs(best.dz));
    if (a.store) {
      place(d, px, rand(2.6, 5.2), pz, best.rot, rand(0.8, 1.2));   // 底层店面招牌
    } else {
      place(d, px, a.h * rand(0.42, 0.72), pz, best.rot, rand(0.9, 1.5));
    }
  }
  /* 屋顶大牌: 立在楼顶边缘 */
  for (const a of roofs.slice(0, 40)) {
    const d = pick(designs.filter(x => !x.vertical));
    const rot = pick([0, Math.PI/2, Math.PI, -Math.PI/2]);
    place(d, a.x, a.h + 1.9, a.z, rot, rand(1.6, 2.6));
  }
}

/* ---- 红绿灯网格 ---- */
function buildTrafficLightMeshes(aspectGeoms) {
  window.__tlMats = { NS: {}, EW: {} };
  for (const o of ['NS', 'EW']) {
    for (const c of ['red', 'yellow', 'green']) {
      const mat = new THREE.MeshBasicMaterial({ color: TL_COLORS[c], transparent: true, opacity: 0.12 });
      const geo = THREE.BufferGeometryUtils.mergeBufferGeometries(aspectGeoms[o][c]);
      scene.add(new THREE.Mesh(geo, mat));
      window.__tlMats[o][c] = mat;
    }
  }
}

function updateTrafficLights() {
  const t = worldT % 12;
  let ns, ew;
  if (t < 5)       { ns = 'green';  ew = 'red'; }
  else if (t < 6)  { ns = 'yellow'; ew = 'red'; }
  else if (t < 11) { ns = 'red';    ew = 'green'; }
  else             { ns = 'red';    ew = 'yellow'; }
  tlPhase.NS = ns; tlPhase.EW = ew;
  for (const o of ['NS', 'EW'])
    for (const c of ['red', 'yellow', 'green'])
      window.__tlMats[o][c].opacity = (tlPhase[o] === c) ? 1 : 0.12;
}

function distToNextLine(x, z, dir) {         // 沿行驶方向到下一条路口线的距离
  let best = null;
  const horiz = dir[0] !== 0;
  const sgn = horiz ? Math.sign(dir[0]) : Math.sign(dir[1]);
  for (let i = 0; i <= GRID; i++) {
    const lc = lineCoord(i);
    const d = (horiz ? (lc - x) : (lc - z)) * sgn;
    if (d > 0.5 && (best === null || d < best)) best = d;
  }
  return best;
}

/* ---- 楼顶红色警示灯 ---- */
function buildBeacons(posArray) {
  if (!posArray.length) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posArray, 3));
  window.__beacons = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xff3030, size: 4.6, transparent: true, opacity: 0.2, depthWrite: false
  }));
  scene.add(window.__beacons);
}

/* ---- 飘云 ---- */
function buildClouds() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 9; i++) {
    const x = rand(30, 226), y = rand(30, 98), r = rand(18, 44);
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  window.__cloudMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.5, depthWrite: false });
  window.__clouds = [];
  for (let i = 0; i < 12; i++) {
    const s = new THREE.Sprite(window.__cloudMat);
    s.scale.set(rand(150, 300), rand(60, 120), 1);
    s.position.set(rand(-HALF - 250, HALF + 250), rand(170, 260), rand(-HALF - 250, HALF + 250));
    scene.add(s);
    window.__clouds.push(s);
  }
}

function updateClouds(dt) {
  if (!window.__clouds) return;
  for (const s of window.__clouds) {
    s.position.x += 3.2 * dt;
    if (s.position.x > HALF + 350) s.position.x = -HALF - 350;
  }
}

/* =========================================================================
 * 3. 载具 & 人物模型工厂
 * ========================================================================= */
const CAR_COLORS = [0xd93636, 0x2e63d9, 0xe8e8ea, 0x1c1e24, 0xd9a52e, 0x2f9e63, 0x8a4fd9, 0xd96a2e, 0x5a6a78];

function makeCar(color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.5, 1.0, 2.0),
    new THREE.MeshLambertMaterial({ color }));
  body.position.y = 0.9; body.castShadow = true;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.85, 1.8),
    new THREE.MeshLambertMaterial({ color: 0x14161c }));
  cabin.position.set(-0.25, 1.75, 0); cabin.castShadow = true;
  g.add(body, cabin);

  const wheels = [];
  const wgeo = new THREE.CylinderGeometry(0.48, 0.48, 0.36, 10);
  wgeo.rotateX(Math.PI / 2);                    // 车轴沿局部z
  const wmat = new THREE.MeshLambertMaterial({ color: 0x15161a });
  for (const [wx, wz, front] of [[1.45,0.95,1],[1.45,-0.95,1],[-1.45,0.95,0],[-1.45,-0.95,0]]) {
    const w = new THREE.Mesh(wgeo, wmat);
    w.position.set(wx, 0.48, wz);
    w.castShadow = true;
    g.add(w);
    wheels.push({ mesh: w, front });
  }

  const hlMat = new THREE.MeshLambertMaterial({ color: 0xfff8d0, emissive: 0xfff8d0, emissiveIntensity: 0.15 });
  for (const hz of [0.65, -0.65]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.36), hlMat);
    hl.position.set(2.26, 0.95, hz);
    g.add(hl);
  }
  const tlMat = new THREE.MeshLambertMaterial({ color: 0xff3322, emissive: 0xff2200, emissiveIntensity: 0.3 });
  for (const hz of [0.7, -0.7]) {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.34), tlMat);
    tl.position.set(-2.26, 1.0, hz);
    g.add(tl);
  }
  /* v1.1: 头灯/尾灯光晕(共享材质, 夜间点亮) */
  for (const hz of [0.65, -0.65]) {
    const s = new THREE.Sprite(headGlowMat);
    s.scale.set(2.5, 2.5, 1);
    s.position.set(2.42, 0.95, hz);
    g.add(s);
  }
  for (const hz of [0.7, -0.7]) {
    const s = new THREE.Sprite(tailGlowMat);
    s.scale.set(2.0, 2.0, 1);
    s.position.set(-2.42, 1.0, hz);
    g.add(s);
  }
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 3.4), poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(4.8, 0.08, 0);
  g.add(pool);
  g.userData = { wheels, hlMat, tlMat };
  return g;
}

function makePerson(shirt) {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.75, 0.34),
    new THREE.MeshLambertMaterial({ color: shirt }));
  torso.position.y = 1.15; torso.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8),
    new THREE.MeshLambertMaterial({ color: 0xd9a978 }));
  head.position.y = 1.78;
  const legMat = new THREE.MeshLambertMaterial({ color: 0x24304a });
  const legs = [];
  for (const s of [-0.16, 0.16]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.78, 0.24), legMat);
    leg.geometry.translate(0, -0.39, 0);
    leg.position.set(s, 0.78, 0);
    g.add(leg); legs.push(leg);
  }
  const arms = [];
  for (const s of [-0.42, 0.42]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.66, 0.18),
      new THREE.MeshLambertMaterial({ color: shirt }));
    arm.geometry.translate(0, -0.33, 0);
    arm.position.set(s, 1.48, 0);
    g.add(arm); arms.push(arm);
  }
  g.add(torso, head);
  g.userData = { legs, arms };
  return g;
}

/* =========================================================================
 * 4. 实体: 玩家 / 车辆 / 行人
 * ========================================================================= */
const player = {
  mode: 'foot',                       // foot | car
  pos: new THREE.Vector3(lineCoord(5) - 4, 0, lineCoord(5) - 4),
  heading: 0,
  speed: 0,
  money: parseInt(localStorage.getItem('neon-money') || '0'),
  mesh: null, car: null
};

const cars = [];                      // {group, ai, dir, lane, speed, parked}
const peds = [];                      // {group, dir, speed, phase, panic}

function spawnCar(ai) {
  const car = {
    group: makeCar(pick(CAR_COLORS)),
    ai, dir: pick([[1,0],[-1,0],[0,1],[0,-1]]),
    speed: ai ? rand(8, 13) : 0,
    heading: 0, targetSpeed: rand(8, 12), brake: 0
  };
  if (ai) {
    const horiz = car.dir[0] !== 0;
    const line = lineCoord(randi(0, GRID));
    const along = rand(-HALF + 20, HALF - 20);
    const perp = line + laneOffsetFor(car.dir);
    if (horiz) car.group.position.set(along, 0, perp); else car.group.position.set(perp, 0, along);
    car.heading = Math.atan2(car.dir[0], car.dir[1]);
  } else {
    const line = lineCoord(randi(1, GRID - 1));
    const along = rand(-HALF + 30, HALF - 30);
    car.group.position.set(line + 5, 0, along);
    car.heading = Math.PI / 2;
  }
  car.group.rotation.y = car.heading - Math.PI / 2;
  scene.add(car.group);
  cars.push(car);
  return car;
}

function laneOffsetFor(dir) { return 3.5 * (dir[0] !== 0 ? Math.sign(dir[0]) : -Math.sign(dir[1])); }

const SHIRTS = [0xd95a5a, 0x4a7dd9, 0xd9b54a, 0x62c46a, 0x9a6ad9, 0xd9d9d9, 0x5a4a3a, 0x2ea8a8];

function spawnPed() {
  const ped = {
    group: makePerson(pick(SHIRTS)),
    dir: pick([[1,0],[-1,0],[0,1],[0,-1]]),
    speed: rand(1.2, 2.0), phase: rand(0, Math.PI * 2), panic: 0
  };
  const horiz = ped.dir[0] !== 0;
  const line = lineCoord(randi(0, GRID));
  const along = rand(-HALF + 10, HALF - 10);
  const off = ROAD / 2 + 2.2;
  const side = Math.random() < 0.5 ? 1 : -1;
  if (horiz) ped.group.position.set(along, 0.32, line + off * side);
  else ped.group.position.set(line + off * side, 0.32, along);
  ped.group.rotation.y = Math.atan2(ped.dir[0], ped.dir[1]);
  scene.add(ped.group);
  peds.push(ped);
}

function initEntities() {
  player.mesh = makePerson(0xffd95a);
  player.mesh.position.copy(player.pos);
  scene.add(player.mesh);

  for (let i = 0; i < 16; i++) spawnCar(true);
  for (let i = 0; i < 8; i++) spawnCar(false);     // 路边停的车
  for (let i = 0; i < 42; i++) spawnPed();

  /* 玩家出生点旁边的专属座驾(紧邻, 按E即上) */
  const startCar = spawnCar(false);
  startCar.group.position.set(player.pos.x + 5, 0, player.pos.z);
  startCar.heading = Math.PI / 2;
  startCar.group.rotation.y = startCar.heading - Math.PI / 2;
}

/* =========================================================================
 * 5. 碰撞
 * ========================================================================= */
function collideCircle(px, pz, r) {          // 返回修正后的 {x, z}
  let x = px, z = pz;
  for (const c of colliders) {
    const nx = clamp(x, c.minX, c.maxX), nz = clamp(z, c.minZ, c.maxZ);
    const dx = x - nx, dz = z - nz, d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      const d = Math.sqrt(d2) || 0.001;
      x = nx + dx / d * r; z = nz + dz / d * r;
    }
  }
  for (const t of treeColliders) {
    const dx = x - t.x, dz = z - t.z, rr = r + t.r;
    const d2 = dx * dx + dz * dz;
    if (d2 < rr * rr) {
      const d = Math.sqrt(d2) || 0.001;
      x = t.x + dx / d * rr; z = t.z + dz / d * rr;
    }
  }
  const B = HALF - 2;
  x = clamp(x, -B, B); z = clamp(z, -B, B);
  return { x, z };
}

function carCollide(car, dt) {
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  let hit = false;
  for (const off of [1.7, -1.7]) {
    const cx = car.group.position.x + fx * off, cz = car.group.position.z + fz * off;
    const res = collideCircle(cx, cz, 1.25);
    if (res.x !== cx || res.z !== cz) {
      hit = true;
      car.group.position.x += res.x - cx;
      car.group.position.z += res.z - cz;
    }
  }
  if (hit) car.speed *= -0.25;
  return hit;
}

/* =========================================================================
 * 6. 昼夜循环
 * ========================================================================= */
let dayTime = 10 / 24;                 // 从上午10点开始
const skyDay = new THREE.Color(0x87b5e5), skyNight = new THREE.Color(0x0a0e1c),
      skySunset = new THREE.Color(0xd97a4a);

function getActivePos() {
  return player.mode === 'car' ? player.car.group.position : player.pos;
}

const hlLightL = new THREE.SpotLight(0xfff4cc, 0, 90, 0.5, 0.45, 1.2);
const hlLightR = new THREE.SpotLight(0xfff4cc, 0, 90, 0.5, 0.45, 1.2);
const hlTargetL = new THREE.Object3D(), hlTargetR = new THREE.Object3D();
scene.add(hlLightL, hlLightR, hlTargetL, hlTargetR);
hlLightL.target = hlTargetL; hlLightR.target = hlTargetR;

function updateDayNight(dt) {
  dayTime = (dayTime + dt / DAY_LENGTH) % 1;
  const elev = Math.sin((dayTime - 0.25) * Math.PI * 2);
  const azim = (dayTime - 0.25) * Math.PI * 2;
  const sunDir = new THREE.Vector3(Math.cos(azim) * 0.6, Math.max(elev, -0.35), Math.sin(azim) * 0.6).normalize();

  const ap = getActivePos();
  const daylight = clamp((elev + 0.12) / 0.35, 0, 1);
  const sunsetW = clamp(1 - Math.abs(elev) / 0.3, 0, 1) * daylight;

  sunLight.position.copy(sunDir).multiplyScalar(320).add(new THREE.Vector3(ap.x, 0, ap.z));
  sunLight.target.position.set(ap.x, 0, ap.z);
  sunLight.intensity = daylight * 1.25;
  sunLight.color.setHSL(0.1, 0.35 * sunsetW, 0.5 + 0.45 * (1 - sunsetW));
  hemiLight.intensity = 0.16 + daylight * 0.75;

  const sky = skyNight.clone().lerp(skyDay, daylight).lerp(skySunset, sunsetW * 0.55);
  scene.background = sky;
  scene.fog.color.copy(sky);
  scene.fog.near = lerp(90, 170, daylight);
  scene.fog.far = lerp(560, 800, daylight);

  sunDisc.position.copy(sunDir).multiplyScalar(1400).add(camera.position);
  sunDisc.visible = elev > -0.1;
  moonDisc.position.copy(sunDir).multiplyScalar(-1400).add(camera.position);
  moonDisc.visible = elev < 0.1;

  const night = 1 - daylight;
  window.__night = night;
  window.__stars.material.opacity = night * 0.9;
  window.__stars.position.copy(camera.position);
  window.__lampHeads.material.emissiveIntensity = night * 1.6;
  window.__lampGlows.material.opacity = night * 0.75;
  buildingMatNight(night);

  /* v1.1: 云 / 警示灯 / 车灯光晕 */
  if (window.__cloudMat) {
    window.__cloudMat.opacity = 0.07 + daylight * 0.5;
    window.__cloudMat.color.setScalar(0.3 + 0.7 * daylight + sunsetW * 0.15);
  }
  if (window.__beacons) {
    const pulse = 0.45 + 0.55 * Math.abs(Math.sin(worldT * 1.8));
    window.__beacons.material.opacity = (0.12 + 0.88 * night) * pulse;
  }
  headGlowMat.opacity = night * 0.85;
  tailGlowMat.opacity = night * 0.55;
  poolMat.opacity = night * 0.42;

  /* 玩家车大灯(夜间) */
  if (player.mode === 'car' && player.car) {
    const c = player.car;
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    const sx = fz, sz = -fx;                      // 车右侧
    for (const [light, target, side] of [[hlLightL, hlTargetL, -0.65], [hlLightR, hlTargetR, 0.65]]) {
      light.position.set(c.group.position.x + fx * 2.3 + sx * side, 1.1, c.group.position.z + fz * 2.3 + sz * side);
      target.position.set(c.group.position.x + fx * 30 + sx * side * 3, 0, c.group.position.z + fz * 30 + sz * side * 3);
      light.intensity = night * 2.2;
    }
  } else {
    hlLightL.intensity = 0; hlLightR.intensity = 0;
  }

  const hrs = Math.floor(dayTime * 24), min = Math.floor((dayTime * 24 % 1) * 60);
  document.getElementById('clock').textContent = `${String(hrs).padStart(2,'0')}:${String(min).padStart(2,'0')}`;
}

let __buildingMat = null;
function buildingMatNight(n) {
  if (!__buildingMat) {
    scene.traverse(o => { if (o.isMesh && o.material && o.material.emissiveMap) __buildingMat = o.material; });
  }
  if (__buildingMat) __buildingMat.emissiveIntensity = n * 1.05;
}

/* =========================================================================
 * 7. 音频 (WebAudio: 引擎 / 喇叭 / 音效 / 音乐)
 * ========================================================================= */
const audio = { ctx: null, engine: null, engineGain: null, musicOn: true, master: null };

function initAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  audio.ctx = new AC();
  audio.master = audio.ctx.createGain();
  audio.master.gain.value = 0.5;
  audio.master.connect(audio.ctx.destination);

  const osc = audio.ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 55;
  const osc2 = audio.ctx.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 28;
  const lp = audio.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320;
  const g = audio.ctx.createGain(); g.gain.value = 0;
  osc.connect(lp); osc2.connect(lp); lp.connect(g); g.connect(audio.master);
  osc.start(); osc2.start();
  audio.engine = { osc, osc2 }; audio.engineGain = g;

  /* v1.1: 轮胎打滑白噪声(常驻, 增益控制) */
  const nb = audio.ctx.createBuffer(1, audio.ctx.sampleRate, audio.ctx.sampleRate);
  const nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const nsrc = audio.ctx.createBufferSource(); nsrc.buffer = nb; nsrc.loop = true;
  const bp = audio.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.8;
  const ng = audio.ctx.createGain(); ng.gain.value = 0;
  nsrc.connect(bp); bp.connect(ng); ng.connect(audio.master);
  nsrc.start();
  audio.skid = ng;

  startMusic();
}

function beep(freq, dur, type = 'sine', vol = 0.4) {
  if (!audio.ctx) return;
  const o = audio.ctx.createOscillator(), g = audio.ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, audio.ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.ctx.currentTime + dur);
  o.connect(g); g.connect(audio.master);
  o.start(); o.stop(audio.ctx.currentTime + dur);
}

function dingOk() { beep(880, 0.12, 'sine', 0.5); setTimeout(() => beep(1318, 0.25, 'sine', 0.5), 110); }
function dingFail() { beep(220, 0.3, 'square', 0.3); setTimeout(() => beep(165, 0.5, 'square', 0.3), 180); }

/* 简易 Lo-fi 循环: Am 小调五声音阶琶音 + 低音 */
const MUSIC_STEPS = [220, 0, 261.6, 329.6, 0, 392, 329.6, 0, 220, 0, 261.6, 0, 196, 0, 246.9, 0];
let musicTimer = null, musicStep = 0;
function startMusic() {
  if (musicTimer) return;
  musicTimer = setInterval(() => {
    if (!audio.ctx || !audio.musicOn) return;
    const f = MUSIC_STEPS[musicStep % MUSIC_STEPS.length];
    if (f) {
      const t = audio.ctx.currentTime;
      const o = audio.ctx.createOscillator(), g = audio.ctx.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      o.connect(g); g.connect(audio.master);
      o.start(t); o.stop(t + 0.6);
      if (musicStep % 4 === 0) {                       // 低音
        const ob = audio.ctx.createOscillator(), gb = audio.ctx.createGain();
        ob.type = 'sine'; ob.frequency.value = f / 4;
        gb.gain.setValueAtTime(0.12, t);
        gb.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
        ob.connect(gb); gb.connect(audio.master);
        ob.start(t); ob.stop(t + 1);
      }
    }
    musicStep++;
  }, 300);
}

/* =========================================================================
 * 8. 任务系统
 * ========================================================================= */
const mission = {
  state: 'idle', pickup: null, deliver: null, timer: 0, reward: 0,
  marker: null, pkg: null
};

function randomIntersection() {
  return { x: lineCoord(randi(1, GRID - 1)) + rand(-3, 3), z: lineCoord(randi(1, GRID - 1)) + rand(-3, 3) };
}

function makeMarker(color) {
  const g = new THREE.Group();
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(3.4, 3.4, 50, 24, 1, true),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
  );
  beam.position.y = 25;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(3.4, 0.22, 8, 32),
    new THREE.MeshBasicMaterial({ color })
  );
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.4;
  g.add(beam, ring);
  return g;
}

function startMission() {
  if (mission.state !== 'idle') {          // 放弃当前
    cleanupMission();
    showMsg('任务已放弃', '');
    dingFail();
    return;
  }
  mission.pickup = randomIntersection();
  mission.state = 'pickup';
  if (mission.marker) scene.remove(mission.marker);
  mission.marker = makeMarker(0xffd95a);
  mission.marker.position.set(mission.pickup.x, 0, mission.pickup.z);
  scene.add(mission.marker);
  if (mission.pkg) scene.remove(mission.pkg);
  mission.pkg = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1),
    new THREE.MeshLambertMaterial({ color: 0xd9a02e }));
  mission.pkg.position.set(mission.pickup.x, 1.5, mission.pickup.z);
  mission.pkg.castShadow = true;
  scene.add(mission.pkg);
  showMsg('新任务：取货', '跟随黄色光柱取包裹 (按 M 放弃)');
  dingOk();
}

function cleanupMission() {
  mission.state = 'idle'; mission.timer = 0;
  if (mission.marker) { scene.remove(mission.marker); mission.marker = null; }
  if (mission.pkg) { scene.remove(mission.pkg); mission.pkg = null; }
}

function updateMission(dt) {
  if (mission.state === 'idle') return;
  const tp = (player.mode === 'car') ? player.car.group.position : player.pos;
  const tgt = mission.state === 'pickup' ? mission.pickup : mission.deliver;

  if (mission.pkg && mission.state === 'pickup') {
    mission.pkg.rotation.y += dt * 2;
    mission.pkg.position.y = 1.5 + Math.sin(performance.now() / 400) * 0.25;
  }
  if (mission.marker) mission.marker.rotation.y += dt * 0.8;

  if (mission.state === 'deliver') {
    mission.timer -= dt;
    if (mission.timer <= 0) {
      showMsg('任务失败：超时', '');
      dingFail();
      cleanupMission();
      updateMissionUI();
      return;
    }
  }

  const dist = Math.hypot(tp.x - tgt.x, tp.z - tgt.z);
  if (dist < 5.5) {
    if (mission.state === 'pickup') {
      mission.deliver = randomIntersection();
      // 保证送货点有距离
      while (Math.hypot(mission.deliver.x - tgt.x, mission.deliver.z - tgt.z) < 150) mission.deliver = randomIntersection();
      const dd = Math.hypot(mission.deliver.x - tgt.x, mission.deliver.z - tgt.z);
      mission.timer = dd / 14 + 12;
      mission.reward = Math.round(dd * 1.2 + 150);
      mission.state = 'deliver';
      scene.remove(mission.pkg); mission.pkg = null;
      scene.remove(mission.marker);
      mission.marker = makeMarker(0x5aff8a);
      mission.marker.position.set(mission.deliver.x, 0, mission.deliver.z);
      scene.add(mission.marker);
      showMsg('包裹已取！', `送往绿色光柱 · 报酬 $${mission.reward}`);
      dingOk();
    } else {
      const bonus = Math.round(mission.timer * 5);
      player.money += mission.reward + bonus;
      localStorage.setItem('neon-money', player.money);
      showMsg(`任务完成！+$${mission.reward + bonus}`, `含超时奖励 $${bonus}`);
      dingOk(); dingOk();
      cleanupMission();
    }
  }
  updateMissionUI(dist);
}

function updateMissionUI(dist) {
  const box = document.getElementById('mission-box');
  if (mission.state === 'idle') { box.style.display = 'none'; return; }
  box.style.display = 'block';
  if (mission.state === 'pickup') {
    document.getElementById('mission-title').textContent = '取货任务';
    document.getElementById('mission-desc').textContent = '前往黄色光柱取包裹';
    document.getElementById('mission-timer').textContent = '';
    document.getElementById('mission-dist').textContent = dist !== undefined ? `距离 ${Math.round(dist)} m` : '';
  } else {
    document.getElementById('mission-title').textContent = '送货任务';
    document.getElementById('mission-desc').textContent = `报酬 $${mission.reward}`;
    document.getElementById('mission-timer').textContent = `${Math.ceil(mission.timer)} 秒`;
    document.getElementById('mission-dist').textContent = dist !== undefined ? `距离 ${Math.round(dist)} m` : '';
  }
}

/* =========================================================================
 * 9. 输入
 * ========================================================================= */
const keys = {};
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  if (k === 'm') startMission();
  if (k === 'h') { const p = document.getElementById('help-panel'); p.style.display = p.style.display === 'block' ? 'none' : 'block'; }
  if (k === 'n') { audio.musicOn = !audio.musicOn; showMsg(audio.musicOn ? '音乐：开' : '音乐：关', ''); }
  if (k === 'q') beep(392, 0.35, 'square', 0.25);
  if (k === 'e') tryToggleVehicle();
  if (k === 'p') { paused = !paused; showMsg(paused ? '已暂停' : '继续', ''); }
  if ([' ', 'w', 'a', 's', 'd'].includes(k)) e.preventDefault();
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

function tryToggleVehicle() {
  if (player.mode === 'car') {                 // 下车
    const c = player.car;
    player.mode = 'foot';
    player.pos.set(c.group.position.x + Math.cos(c.heading) * 2.8, 0, c.group.position.z - Math.sin(c.heading) * 2.8);
    player.mesh.visible = true;
    player.mesh.position.copy(player.pos);
    player.car = null;
    c.speed = 0;
    showMsg('已下车', '');
    return;
  }
  // 找最近的车
  let best = null, bestD = 6;
  for (const c of cars) {
    const d = player.pos.distanceTo(c.group.position);
    if (d < bestD) { best = c; bestD = d; }
  }
  if (!best) { showMsg('附近没有车辆', '走近一辆车按 E'); return; }
  if (best.ai) {                                 // 拦截AI车 → AI下车逃跑
    best.ai = false;
    showMsg('拦截成功！', '这辆车现在归你了');
    const na = spawnCar(true);
    na.group.position.x = clamp(best.group.position.x + 40, -HALF+10, HALF-10);
  } else {
    showMsg('上车', 'WASD 驾驶');
  }
  player.mode = 'car';
  player.car = best;
  player.mesh.visible = false;
  beep(330, 0.1, 'sine', 0.3);
}

/* =========================================================================
 * 10. 实体更新
 * ========================================================================= */
function updatePlayerCar(dt) {
  const c = player.car;
  const fwd = keys['w'] ? 1 : 0, back = keys['s'] ? 1 : 0;
  const steer = (keys['a'] ? 1 : 0) - (keys['d'] ? 1 : 0);
  const hand = keys[' '];

  if (fwd) c.speed += 14 * dt;
  if (back) c.speed -= (c.speed > 0.2 ? 26 : 9) * dt;
  c.speed -= c.speed * 0.35 * dt;                       // 滚动阻力
  c.speed -= Math.sign(c.speed) * Math.abs(c.speed) * Math.abs(c.speed) * 0.004 * dt;  // 风阻
  if (hand) c.speed -= Math.sign(c.speed) * Math.min(30 * dt, Math.abs(c.speed));
  if (!fwd && !back && Math.abs(c.speed) < 0.4) c.speed = 0;
  c.speed = clamp(c.speed, -CAR_MAX_R, CAR_MAX_F);

  const steerEff = steer * 1.6 / (1 + Math.abs(c.speed) * 0.028);
  if (Math.abs(c.speed) > 0.5) c.heading += steerEff * dt * Math.sign(c.speed) * (hand ? 1.6 : 1);

  c.group.position.x += Math.sin(c.heading) * c.speed * dt;
  c.group.position.z += Math.cos(c.heading) * c.speed * dt;
  c.group.rotation.y = c.heading - Math.PI / 2;

  carCollide(c, dt);

  // 车与AI车碰撞: 推开
  for (const o of cars) {
    if (o === c) continue;
    const dx = o.group.position.x - c.group.position.x, dz = o.group.position.z - c.group.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 3.6 && d > 0.01) {
      o.group.position.x += dx / d * (3.6 - d) * 0.6;
      o.group.position.z += dz / d * (3.6 - d) * 0.6;
      if (o.ai) o.brake = 1;
      c.speed *= 0.92;
    }
  }

  // 前轮转向(视觉)
  for (const w of c.group.userData.wheels) {
    if (w.front) w.mesh.rotation.y = -steer * 0.45;
  }

  /* v1.1: 刹车灯 + 轮胎打滑音 */
  c.group.userData.tlMat.emissiveIntensity =
    (back || (hand && Math.abs(c.speed) > 6)) ? 1.4 : 0.3 + (window.__night || 0) * 0.4;
  if (audio.skid) audio.skid.gain.value = (hand && Math.abs(c.speed) > 9) ? 0.2 : 0;

  // 引擎音
  if (audio.engineGain) {
    const sp = Math.abs(c.speed);
    audio.engineGain.gain.value = clamp(sp / 40, 0, 1) * 0.35 + (sp > 0.5 ? 0.05 : 0);
    audio.engine.osc.frequency.value = 50 + sp * 5.5;
    audio.engine.osc2.frequency.value = 25 + sp * 2.7;
  }
}

function updatePlayerFoot(dt) {
  const move = (keys['w'] ? 1 : 0) - (keys['s'] ? 1 : 0);
  const turn = (keys['a'] ? 1 : 0) - (keys['d'] ? 1 : 0);
  player.heading += turn * 2.6 * dt;
  const sp = (move > 0 ? (keys['shift'] ? 8.5 : 4.2) : move < 0 ? -2.2 : 0);
  if (move !== 0) {
    player.pos.x += Math.sin(player.heading) * sp * dt;
    player.pos.z += Math.cos(player.heading) * sp * dt;
  }
  const res = collideCircle(player.pos.x, player.pos.z, 0.55);
  player.pos.x = res.x; player.pos.z = res.z;

  player.mesh.position.copy(player.pos);
  player.mesh.rotation.y = player.heading;

  // 走路摆腿
  const t = performance.now() / 1000;
  const amp = move !== 0 ? (keys['shift'] ? 0.9 : 0.55) : 0;
  player.mesh.userData.legs[0].rotation.x = Math.sin(t * (sp > 4 ? 11 : 7)) * amp;
  player.mesh.userData.legs[1].rotation.x = -Math.sin(t * (sp > 4 ? 11 : 7)) * amp;
  player.mesh.userData.arms[0].rotation.x = -Math.sin(t * (sp > 4 ? 11 : 7)) * amp * 0.7;
  player.mesh.userData.arms[1].rotation.x = Math.sin(t * (sp > 4 ? 11 : 7)) * amp * 0.7;

  if (audio.engineGain) audio.engineGain.gain.value = 0;
}

function laneOffsetFor(dir) { return 3.5 * (dir[0] !== 0 ? Math.sign(dir[0]) : -Math.sign(dir[1])); }

function updateAICars(dt) {
  for (const c of cars) {
    if (!c.ai || c === player.car) continue;

    /* 前方障碍检测(同向近距离) */
    let blocked = false;
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    for (const o of cars) {
      if (o === c) continue;
      const dx = o.group.position.x - c.group.position.x, dz = o.group.position.z - c.group.position.z;
      const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
      if (along > 0 && along < 12 && side < 2.4) { blocked = true; break; }
    }
    const px = player.mode === 'foot' ? player.pos : player.car.group.position;
    const pdx = px.x - c.group.position.x, pdz = px.z - c.group.position.z;
    const pAlong = pdx * fx + pdz * fz, pSide = Math.abs(pdx * fz - pdz * fx);
    if (pAlong > 0 && pAlong < 10 && pSide < 2.6) blocked = true;

    /* v1.1: 遵守红绿灯(黄灯太近则通过) */
    const axis = c.dir[0] !== 0 ? 'EW' : 'NS';
    const state = tlPhase[axis];
    if (state !== 'green') {
      const dLine = distToNextLine(c.group.position.x, c.group.position.z, c.dir);
      if (dLine !== null && dLine > 2.5 && dLine < 14 && !(state === 'yellow' && dLine < 4)) blocked = true;
    }

    c.targetSpeed = blocked ? 0 : rand(8, 13);
    c.brake = Math.max(0, c.brake - dt * 2);
    const goal = blocked ? 0 : c.targetSpeed;
    c.speed = lerp(c.speed, goal, dt * (blocked ? 4 : 0.8));
    if (Math.abs(c.speed) < 0.05 && !blocked) c.speed = 1;

    c.group.position.x += fx * c.speed * dt;
    c.group.position.z += fz * c.speed * dt;

    /* 到路口: 随机转向(不掉头) */
    const gx = c.group.position.x, gz = c.group.position.z;
    const horiz = Math.abs(fx) > 0.5;
    let atNode = false;
    for (let i = 0; i <= GRID; i++) {
      const lc = lineCoord(i);
      // 水平行驶 → 检测横穿纵向道路(x≈lc); 垂直行驶 → 检测横穿横向道路(z≈lc)
      if (Math.abs((horiz ? gx : gz) - lc) < 1.6) { atNode = true; break; }
    }
    if (atNode && Math.random() < 0.5) {
      const cd = c.dir;
      const options = [[1,0],[-1,0],[0,1],[0,-1]].filter(d => !(d[0] === -cd[0] && d[1] === -cd[1]));
      const nd = pick(options);
      c.dir = nd;
      c.heading = Math.atan2(nd[0], nd[1]);
      // 吸附到目标道路的正确车道
      if (nd[0] !== 0) { c.group.position.z = Math.round((gz + 300) / CELL) * CELL - 300 + laneOffsetFor(nd); }
      else { c.group.position.x = Math.round((gx + 300) / CELL) * CELL - 300 + laneOffsetFor(nd); }
    }

    /* 驶出边界 → 掉头 */
    if (Math.abs(gx) > HALF - 6 || Math.abs(gz) > HALF - 6) {
      c.dir = [-c.dir[0], -c.dir[1]];
      c.heading = Math.atan2(c.dir[0], c.dir[1]);
    }

    c.group.rotation.y = c.heading - Math.PI / 2;

    /* 夜间车灯 */
    const night = 1 - clamp((Math.sin((dayTime - 0.25) * Math.PI * 2) + 0.12) / 0.35, 0, 1);
    c.group.userData.hlMat.emissiveIntensity = 0.15 + night * 0.85;
    c.group.userData.tlMat.emissiveIntensity = (c.speed < 1 && blocked) ? 1.2 : 0.3 + night * 0.4;
  }
}

function nearIntersection(x, z, horiz) {
  for (let i = 0; i <= GRID; i++) {
    const lc = lineCoord(i);
    if (horiz && Math.abs(x - lc) < 4) return true;
    if (!horiz && Math.abs(z - lc) < 4) return true;
  }
  return false;
}

function updatePeds(dt) {
  const carPos = player.mode === 'car' ? player.car.group.position : null;
  for (const p of peds) {
    /* 惊吓检测 */
    if (carPos) {
      const d = Math.hypot(p.group.position.x - carPos.x, p.group.position.z - carPos.z);
      const carSp = Math.abs(player.car.speed);
      if (d < 6 && carSp > 8) {
        p.panic = 2.5;
        const ax = p.group.position.x - carPos.x, az = p.group.position.z - carPos.z;
        p.fleeDir = [Math.abs(ax) > Math.abs(az) ? Math.sign(ax) : 0, Math.abs(ax) > Math.abs(az) ? 0 : Math.sign(az)];
      }
    }
    p.panic = Math.max(0, p.panic - dt);
    const sp = p.panic > 0 ? 5.5 : p.speed;
    const dir = p.panic > 0 ? p.fleeDir : p.dir;

    p.group.position.x += dir[0] * sp * dt;
    p.group.position.z += dir[1] * sp * dt;
    p.group.rotation.y = Math.atan2(dir[0], dir[1]);

    /* 沿人行道走: 超出街区边缘时转向 */
    const x = p.group.position.x, z = p.group.position.z;
    const off = ROAD / 2 + 2.2;
    let snap = false;
    for (let i = 0; i <= GRID; i++) {
      const lc = lineCoord(i);
      if (Math.abs(z - (lc - off)) < 0.6 && p.dir[1] === 0) { p.group.position.z = lc - off; snap = true; }
      if (Math.abs(z - (lc + off)) < 0.6 && p.dir[1] === 0) { p.group.position.z = lc + off; snap = true; }
      if (Math.abs(x - (lc - off)) < 0.6 && p.dir[0] === 0) { p.group.position.x = lc - off; snap = true; }
      if (Math.abs(x - (lc + off)) < 0.6 && p.dir[0] === 0) { p.group.position.x = lc + off; snap = true; }
    }
    /* 路口转向 */
    if (nearIntersection(x, z, p.dir[0] !== 0) && Math.random() < 0.02) {
      p.dir = pick([[1,0],[-1,0],[0,1],[0,-1]].filter(d => !(d[0] === -p.dir[0] && d[1] === -p.dir[1])));
    }
    if (Math.abs(x) > HALF - 3 || Math.abs(z) > HALF - 3) {
      p.dir = [-p.dir[0], -p.dir[1]];
      p.group.position.x = clamp(x, -HALF + 3, HALF - 3);
      p.group.position.z = clamp(z, -HALF + 3, HALF - 3);
    }

    /* 走路动画 */
    p.phase += dt * (p.panic > 0 ? 14 : 7);
    const amp = 0.55;
    p.group.userData.legs[0].rotation.x = Math.sin(p.phase) * amp;
    p.group.userData.legs[1].rotation.x = -Math.sin(p.phase) * amp;
    p.group.userData.arms[0].rotation.x = -Math.sin(p.phase) * amp * 0.7;
    p.group.userData.arms[1].rotation.x = Math.sin(p.phase) * amp * 0.7;
  }
}

/* =========================================================================
 * 11. 相机
 * ========================================================================= */
const camTarget = new THREE.Vector3();
const camPos = new THREE.Vector3(0, 40, 80);
let CAM_LOCKED = false;      // 测试用: 锁定相机(overview)
function updateCamera(dt) {
  if (CAM_LOCKED) return;
  let tx, tz, th, dist, height;
  if (player.mode === 'car') {
    tx = player.car.group.position.x; tz = player.car.group.position.z; th = player.car.heading;
    dist = 10.5 + Math.abs(player.car.speed) * 0.12;
    height = 4.6 + Math.abs(player.car.speed) * 0.04;
  } else {
    tx = player.pos.x; tz = player.pos.z; th = player.heading;
    dist = 8.5; height = 3.8;
  }
  const k = 1 - Math.pow(0.0015, dt);
  camPos.lerp(new THREE.Vector3(
    tx - Math.sin(th) * dist, height, tz - Math.cos(th) * dist
  ), k);
  // 相机不穿楼
  const res = collideCircle(camPos.x, camPos.z, 0.8);
  camera.position.set(res.x, Math.max(camPos.y, 2.2), res.z);
  camTarget.lerp(new THREE.Vector3(tx + Math.sin(th) * 6, 1.6, tz + Math.cos(th) * 6), k);
  camera.lookAt(camTarget);

  const targetFov = player.mode === 'car' ? 62 + clamp(Math.abs(player.car.speed) - 15, 0, 23) * 0.6 : 62;
  if (Math.abs(camera.fov - targetFov) > 0.3) {
    camera.fov = lerp(camera.fov, targetFov, dt * 3);
    camera.updateProjectionMatrix();
  }
}

/* =========================================================================
 * 12. 小地图
 * ========================================================================= */
const mmCanvas = document.getElementById('minimap');
const mmCtx = mmCanvas.getContext('2d');
function drawMinimap() {
  const S = 190, W = HALF * 2 + 20;
  const toMap = (x, z) => [ (x + W / 2) * S / W, S - (z + W / 2) * S / W ];
  mmCtx.clearRect(0, 0, S, S);
  mmCtx.fillStyle = 'rgba(14,18,28,0.9)';
  mmCtx.fillRect(0, 0, S, S);

  // 街区
  mmCtx.fillStyle = 'rgba(52,60,76,0.85)';
  for (let i = 0; i < GRID; i++) {
    for (let j = 0; j < GRID; j++) {
      const [x1, y1] = toMap(lineCoord(i) + ROAD/2, lineCoord(j) + ROAD/2);
      const [x2, y2] = toMap(lineCoord(i+1) - ROAD/2, lineCoord(j+1) - ROAD/2);
      mmCtx.fillRect(x1, y2, x2 - x1, y1 - y2);
    }
  }
  // 公园
  mmCtx.fillStyle = 'rgba(60,120,70,0.9)';
  for (const p of parks) {
    if (p.x === undefined) continue;
    const [x1, y1] = toMap(p.x - 23, p.z + 23);
    mmCtx.fillRect(x1, y1, 46 * S / W, 46 * S / W);
  }
  // 道路
  mmCtx.strokeStyle = 'rgba(150,165,190,0.9)';
  mmCtx.lineWidth = 2.5;
  for (let i = 0; i <= GRID; i++) {
    const [x1, y1] = toMap(lineCoord(i), -HALF);
    const [x2, y2] = toMap(lineCoord(i), HALF);
    mmCtx.beginPath(); mmCtx.moveTo(x1, y1); mmCtx.lineTo(x2, y2); mmCtx.stroke();
    const [x3, y3] = toMap(-HALF, lineCoord(i));
    const [x4, y4] = toMap(HALF, lineCoord(i));
    mmCtx.beginPath(); mmCtx.moveTo(x3, y3); mmCtx.lineTo(x4, y4); mmCtx.stroke();
  }

  // 任务标记
  if (mission.state !== 'idle') {
    const t = mission.state === 'pickup' ? mission.pickup : mission.deliver;
    const [mx, my] = toMap(t.x, t.z);
    mmCtx.fillStyle = mission.state === 'pickup' ? '#ffd95a' : '#5aff8a';
    mmCtx.beginPath(); mmCtx.arc(mx, my, 4.5, 0, Math.PI * 2); mmCtx.fill();
    mmCtx.strokeStyle = '#fff'; mmCtx.lineWidth = 1.5; mmCtx.stroke();
  }

  // AI车
  mmCtx.fillStyle = 'rgba(220,225,235,0.75)';
  for (const c of cars) {
    if (c === player.car) continue;
    const [mx, my] = toMap(c.group.position.x, c.group.position.z);
    mmCtx.fillRect(mx - 1.5, my - 1.5, 3, 3);
  }
  // 玩家: 三角
  const pp = player.mode === 'car' ? player.car.group.position : player.pos;
  const ph = player.mode === 'car' ? player.car.heading : player.heading;
  const [mx, my] = toMap(pp.x, pp.z);
  mmCtx.save();
  mmCtx.translate(mx, my);
  mmCtx.rotate(ph);
  mmCtx.fillStyle = '#ff5a9e';
  mmCtx.beginPath();
  mmCtx.moveTo(0, -6); mmCtx.lineTo(4.2, 5); mmCtx.lineTo(-4.2, 5); mmCtx.closePath();
  mmCtx.fill();
  mmCtx.strokeStyle = '#fff'; mmCtx.lineWidth = 1.2; mmCtx.stroke();
  mmCtx.restore();

  // 视野框
  mmCtx.strokeStyle = 'rgba(120,200,255,0.4)';
  mmCtx.lineWidth = 1;
  mmCtx.strokeRect(0.5, 0.5, S - 1, S - 1);
}

/* =========================================================================
 * 13. 消息 / HUD
 * ========================================================================= */
let msgTimeout = null;
function showMsg(main, sub) {
  const el = document.getElementById('center-msg');
  el.innerHTML = `${main}${sub ? `<span class="sub">${sub}</span>` : ''}`;
  el.classList.add('show');
  clearTimeout(msgTimeout);
  msgTimeout = setTimeout(() => el.classList.remove('show'), 2600);
}

let fpsFrames = 0, fpsTime = 0;
function updateHUD(dt) {
  document.getElementById('money').textContent = player.money.toLocaleString();
  fpsFrames++; fpsTime += dt;
  if (fpsTime >= 0.5) {
    document.getElementById('fps').textContent = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0; fpsTime = 0;
  }
  const speedo = document.getElementById('speedo');
  if (player.mode === 'car') {
    speedo.style.display = 'block';
    const kmh = Math.round(Math.abs(player.car.speed) * 3.6);
    const sv = document.getElementById('speed-val');
    sv.textContent = kmh;
    sv.classList.toggle('hot', kmh > 100);
    document.getElementById('gear-label').textContent = player.car.speed < -0.3 ? 'R' : (player.car.speed < 0.15 ? 'N' : 'D');
  } else {
    speedo.style.display = 'none';
  }
}

/* =========================================================================
 * 14. 主循环
 * ========================================================================= */
let paused = false, started = false;

/* v1.1: 性能自适应(开局 5 秒采样, 低帧自动降级一次) */
const perf = { t: 0, frames: 0, done: false };
function updatePerf(dt) {
  if (perf.done || !started) return;
  perf.t += dt; perf.frames++;
  if (perf.t >= 5) {
    const fps = perf.frames / perf.t;
    perf.done = true;
    if (fps < 45) {
      renderer.setPixelRatio(1);
      if (fps < 28) sunLight.castShadow = false;
      showMsg('已启用性能模式', `检测到 ${Math.round(fps)} FPS, 已自动优化画质`);
    }
  }
}

buildCity();
initEntities();

function startGame() {
  document.getElementById('intro').classList.add('hide');
  if (!started) {
    started = true;
    try { initAudio(); } catch (e) { /* 部分浏览器禁音频 */ }
    showMsg('欢迎来到霓虹之城', '按 M 接取任务 · 按 E 上车 · H 查看帮助');
  }
}
document.getElementById('intro').addEventListener('click', startGame);
/* 自动化测试: ?autostart=1 */
if (location.search.indexOf('autostart') >= 0) setTimeout(startGame, 100);
if (location.search.indexOf('night') >= 0) dayTime = 22 / 24;   // 测试: 直接跳到夜晚
if (location.search.indexOf('overview') >= 0) {                 // 测试: 高空俯瞰
  CAM_LOCKED = true;
  camera.position.set(230, 260, 230);
  camera.lookAt(0, 0, 0);
}
if (location.search.indexOf('street') >= 0) {                   // 测试: 街景(建筑立面+招牌)
  player.pos.set(lineCoord(6) + 2, 0, 90);
  player.heading = Math.PI;
  player.mesh.position.copy(player.pos);
  player.mesh.rotation.y = player.heading;
}

let lastT = performance.now();
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now();
  let dt = (now - lastT) / 1000;
  lastT = now;
  if (dt > 0.05) dt = 0.05;
  if (!started || paused) { renderer.render(scene, camera); return; }

  worldT += dt;
  updateTrafficLights();
  updateClouds(dt);
  updatePerf(dt);

  if (player.mode === 'car') updatePlayerCar(dt); else updatePlayerFoot(dt);
  updateAICars(dt);
  updatePeds(dt);
  updateMission(dt);
  updateDayNight(dt);
  updateCamera(dt);
  drawMinimap();
  updateHUD(dt);

  renderer.render(scene, camera);
}
loop();
