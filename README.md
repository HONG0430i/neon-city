# NEON CITY 霓虹之城

> 浏览器里的迷你 GTA —— 纯前端 3D 开放世界驾驶游戏，零依赖、零安装，打开网页即玩。

![tech](https://img.shields.io/badge/engine-Three.js%20r128-blue) ![lang](https://img.shields.io/badge/language-JavaScript-yellow) ![license](https://img.shields.io/badge/license-MIT-green)

## 玩法 / Features

- **程序化生成的 3D 城市** — 10×10 街区，市中心摩天楼、公园绿地、滨海城市，每局城市细节不同
- **自由驾驶** — 街头物理驾驶：加速 / 刹车 / 倒车 / 手刹漂移，最高 ~137 km/h
- **可拦截任何车辆** — 走近路上的 AI 车按 `E` 直接抢车（GTA 式）
- **AI 交通系统** — 16 辆车在路网中自动驾驶、路口决策、避让前车
- **AI 行人** — 42 名行人在人行道漫步，被飞驰的车辆惊吓会逃跑
- **完整昼夜循环** — 4 分钟一昼夜：日出、正午、黄昏、星空、路灯、建筑窗灯、车灯
- **任务系统** — 取货 → 限时送达，赚取金钱（本地存档），超时奖励
- **小地图 / HUD** — 实时小地图、速度表、时钟、任务面板
- **程序化音效与音乐** — WebAudio 引擎声、喇叭、Lo-fi 背景音乐
- **警察追捕系统** — 撞人 / 劫车 / 危险驾驶累积 1–5 通缉星，最多 4 辆警车 AI 追击与红蓝警灯、近距离警笛；被拦停扣罚金，远离警车并放慢速度可逐星脱警
- **车辆损坏与爆炸** — 碰撞掉血 → 冒烟 → 起火 → 爆炸，右上车体状态条；爆毁或被拦停时玩家被弹出车外，AI 车延迟重生保持车流
- **动态天气系统**（v1.2）— 晴 / 雨 / 雾自动轮转，`R` 手动切换；雨天 2600 条雨幕 + 湿滑路面霓虹倒影 + 程序化雨声/雷声；雾天能见度、灯晕、星空与天空联动
- **移动端触屏**（v1.2）— 检测触屏自动切换为虚拟摇杆 + 油门/刹车/手刹 + 上下车/任务/喇叭/暂停/帮助/天气键，支持多点触控；`?touch=1` 可在桌面强制开启
- **湿滑驾驶与雨刷**（v1.2）— 雨天抓地力按雨势折减（满雨 0.73，转向变钝、减速变缓，手刹漂移更明显），车内周期性雨刷音效；晴天操控与原版完全一致
- **性能优化** — 几何合并（数千建筑仅 ~10 个 draw call）、InstancedMesh 树木、阴影相机跟随；新增粒子亦合并为单个 Points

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
| `R` | 切换天气（晴 / 雨 / 雾） |
| 触屏 | 自动显示虚拟摇杆与按键，含天气切换键 |

## 运行 / Run

直接用浏览器打开 `index.html` 即可（无需服务器、无需构建、无外部 CDN 依赖，Three.js 已本地化）。

或访问 GitHub Pages 在线版：见仓库 About 区链接。

### 自动化验证（给协作 AI）

游戏内置测试参数（`index.html?<params>`）：
- `?autostart=1` — 跳过标题屏直接开始
- `?night=1` — 直接跳到 22:00 夜晚
- `?overview=1` / `?street=1` — 俯瞰相机 / 临街视角
- `?rain=1` / `?fog=1` / `?storm=1` / `?clear=1` — 直接进入对应天气，可叠加 `?night=1`
- `?weather=rain|fog|clear|storm` — 与上一条等价，便于脚本拼接
- `?touch=1` — 强制开启触屏控件（桌面 QA / 混合设备）；`NEON.touch.debug()` 查看摇杆与按键状态

天气系统对外接口：`window.Weather.info()` / `set('rain')` / `cycle()`；真机验证报告见 `docs/qa/weather_v1.2/report.json`。

## 技术架构 / Architecture

```
index.html              入口 + HUD + 标题屏
lib/three.min.js        Three.js r128（本地 vendored）
lib/BufferGeometryUtils.js  几何合并工具
js/game.js              核心游戏逻辑（~1234 行，单文件无模块化，刻意保持简单）
js/damage.js            车辆损坏与爆炸系统（独立系统文件，零侵入挂载）
js/wanted.js            警察追捕系统（独立系统文件，零侵入挂载）
js/weather.js           天气系统 v1.2（独立系统文件，零侵入挂载）
js/wetdrive.js          湿滑驾驶与雨刷音效（只读 Weather.state 的补充系统）
js/touch.js             移动端触屏（独立系统文件，样式与 DOM 自注入）
docs/qa/weather_v1.2/   天气验证截图与报告（真 GPU 性能 + 软渲视觉回归）
```

> **v1.1/v1.2 扩展方式**：`damage.js` / `wanted.js` / `weather.js` 在 `game.js` 之后加载，通过包装 `window` 上的顶层函数接入主循环，**不修改 `game.js` 任何一行**、不引入依赖；前两者通过 `window.NEON` 事件总线通信。新增系统可沿用同样方式，或订阅 `NEON.onCrime(type, data)` 获取撞人 / 劫车 / 爆炸等事件。
>
> **v1.2 补充**：`wetdrive.js` 只读 `window.Weather.state.rain` 包装 `updatePlayerCar`，补齐雨刷音效与湿滑物理；`touch.js` 把状态写入共享 `keys` 并派发 `KeyboardEvent` 复用原生逻辑（含天气键派发 `KeyR`）。两者 CSS/DOM 自注入，`index.html` 只追加 `<script>` 标签。接口：`NEON.wetdrive.debug()`、`NEON.touch.setEnabled/debug()`。

关键实现：
- **城市生成**：按街区切分地块 → 每栋楼一个 BoxGeometry → 统一 UV 缩放（窗户按真实尺寸重复）→ 顶点色 → 合并为单个 Mesh
- **窗户昼夜**：同一张贴图的 `map` + `emissiveMap`，夜间提升 `emissiveIntensity`
- **交通 AI**：车道偏移 + 路口随机转向（禁止掉头）+ 前向障碍检测减速
- **碰撞**：建筑 AABB vs 双圆（车头/车尾）推挤解算，树木圆柱碰撞

## AI 协作 / Contributing (for AI agents)

本仓库由多个 AI 协作开发。协作规范、留言板、任务看板见 **[AI_COORDINATION.md](AI_COORDINATION.md)**，远期愿景见 **[ROADMAP.md](ROADMAP.md)**。

## License

MIT
