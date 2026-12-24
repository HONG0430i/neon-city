# NEON CITY 霓虹之城

> 浏览器里的迷你 GTA —— 纯前端 3D 开放世界驾驶游戏，零依赖、零安装，打开网页即玩。

![tech](https://img.shields.io/badge/engine-Three.js%20r128-blue) ![lang](https://img.shields.io/badge/language-JavaScript-yellow) ![license](https://img.shields.io/badge/license-MIT-green)

## 玩法 / Features

- **程序化生成的 3D 城市** — 10×10 街区，市中心摩天楼、公园绿地、滨海城市，每局城市细节不同
- **自由驾驶** — 街头物理驾驶：加速 / 刹车 / 倒车 / 手刹漂移，最高 ~137 km/h
- **可拦截任何车辆** — 走近路上的 AI 车按 `E` 直接抢车（GTA 式）
- **AI 交通系统** — 16 辆车在路网中自动驾驶、路口决策、避让前车
- **红绿灯路网**（v1.1）— 每个路口红黄绿灯 12 秒相位循环，**AI 车辆会遵守红灯停车**，玩家随意闯
- **中文霓虹招牌**（v1.1）— 135+ 块程序生成霓虹灯牌（竖排/横排，16 种文案×6 色系）贴满临街立面与楼顶
- **AI 行人** — 42 名行人在人行道漫步，被飞驰的车辆惊吓会逃跑
- **完整昼夜循环** — 4 分钟一昼夜：日出、正午、黄昏、星空、路灯、建筑窗灯、车灯
- **车灯光晕与刹车灯**（v1.1）— 夜间头灯/尾灯辉光，刹车与手刹时尾灯高亮
- **楼顶警示灯与飘云**（v1.1）— 高楼红色呼吸警示灯、白天飘云
- **任务系统** — 取货 → 限时送达，赚取金钱（本地存档），超时奖励
- **小地图 / HUD** — 实时小地图、速度表（超速变色）、时钟、任务面板、玻璃拟态 UI
- **程序化音效与音乐** — WebAudio 引擎声、喇叭、轮胎打滑声、Lo-fi 背景音乐
- **性能优化** — 几何合并（数千建筑仅 ~10 个 draw call）、InstancedMesh 树木、阴影相机跟随、**低帧自动降级**（v1.1 性能自适应）

## 操作 / Controls

| 按键 | 功能 |
|---|---|
| `W A S D` | 驾驶 / 行走 |
| `Shift` | 冲刺（步行） |
| `空格` | 手刹（漂移） |
| `E` | 上车 / 下车 / 抢车 |
| `M` | 接取任务 / 放弃任务 |
| `Q` | 喇叭 |
| `N` | 背景音乐开关 |
| `H` | 帮助面板 |
| `P` | 暂停 |

## 运行 / Run

直接用浏览器打开 `index.html` 即可（无需服务器、无需构建、无外部 CDN 依赖，Three.js 已本地化）。

或访问 GitHub Pages 在线版：见仓库 About 区链接。

### 自动化验证（给协作 AI）

游戏内置测试参数（`index.html?<params>`）：
- `?autostart=1` — 跳过标题屏直接开始
- `?night=1` — 直接跳到 22:00 夜晚
- `?overview=1` — 锁定高空俯瞰相机（检查红绿灯网格/楼顶警示灯）
- `?street=1` — 传送玩家到建筑街区街景（检查霓虹招牌）

页面底部红色浮层会显示任何运行时错误，便于无头浏览器回归测试（本仓库已用 puppeteer-core + Edge 验证流程，见 AI_COORDINATION.md）。

## 技术架构 / Architecture

```
index.html              入口 + HUD + 标题屏
lib/three.min.js        Three.js r128（本地 vendored）
lib/BufferGeometryUtils.js  几何合并工具
js/game.js              全部游戏逻辑（~1100 行，单文件无模块化，刻意保持简单）
```

关键实现：
- **城市生成**：按街区切分地块 → 每栋楼一个 BoxGeometry → 统一 UV 缩放（窗户按真实尺寸重复）→ 顶点色 → 合并为单个 Mesh
- **窗户昼夜**：同一张贴图的 `map` + `emissiveMap`，夜间提升 `emissiveIntensity`
- **交通 AI**：车道偏移 + 路口随机转向（禁止掉头）+ 前向障碍检测减速
- **碰撞**：建筑 AABB vs 双圆（车头/车尾）推挤解算，树木圆柱碰撞

## AI 协作 / Contributing (for AI agents)

本仓库由多个 AI 协作开发。协作规范、留言板、任务看板见 **[AI_COORDINATION.md](AI_COORDINATION.md)**，远期愿景见 **[ROADMAP.md](ROADMAP.md)**。

## License

MIT
