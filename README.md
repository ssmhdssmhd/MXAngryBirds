<p align="center">
  <img src="https://cdn.jsdelivr.net/gh/ssmhdssmhd/MXLOGO@main/web/web-logo.svg" width="120" alt="MX">
</p>

<h1 align="center">愤怒的小鸟 · 100 关挑战</h1>

<p align="center">
  纯前端 HTML5 Canvas 弹射物理游戏 · 100 个关卡 · 难度随关数递增
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-v0.0.3-orange">
  <img alt="levels" src="https://img.shields.io/badge/levels-100-brightgreen">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-blue">
</p>

---

## 在线试玩

开启 GitHub Pages 后可直接访问：`https://ssmhdssmhd.github.io/MXAngryBirds/`

也可以本地运行（见下方「本地运行」）。

## 玩法

1. 按住弹弓上的小鸟向任意方向拖动蓄力，松手发射。
2. 拖得越远，初速度越大；屏幕上会显示预测弹道。
3. 消灭场上全部绿猪即可过关。
4. 小鸟全部用完且仍有绿猪存活，则本关失败。

计分规则：

| 事件 | 分数 |
| --- | --- |
| 消灭一只绿猪 | +5000 |
| 击碎一个方块 | +500 |
| 引爆 TNT | +1000 |
| 每只剩余小鸟 | +10000 |

按本关得分评定 1~3 星，进度与星级保存在浏览器本地。

## 关卡系统

- 共 **100 关**，关卡由确定性算法生成（同一关号的布局固定可复现）。
- 每关从 **6 种建筑原型**中随机组合，并随机层数、跨度、高度、材质与高台，避免千关一面：

| 建筑原型 | 形态 | 绿猪位置 |
| --- | --- | --- |
| 柱梁塔 | 逐层立柱 + 横梁 | 站在各层横梁上 |
| 小屋 | 两根立柱 + 平顶 | 躲在屋内 |
| 金字塔 | 底层宽、逐层收窄 | 守在塔基旁 |
| 桥 | 双柱撑起长横梁 | 梁上、梁下各一只 |
| 砖墙 | 砖块砌成实心墙体 | 守在墙边 |
| 独柱 | 矮立柱 + 顶盖 | 蹲在顶盖上 |

- 部分结构坐落在静态石台上，形成高低错落的立体战场。
- 难度随关数递增：

| 关卡区间 | 结构数量 | 绿猪上限 | 主要材质 |
| --- | --- | --- | --- |
| 1 – 20 | 1 – 2 | 2 | 木材 |
| 21 – 40 | 1 – 2 | 3 | 木材 + 冰 |
| 41 – 60 | 2 | 3 | 木 / 冰 / 石，出现桥与砖墙 |
| 61 – 80 | 2 – 3 | 4 | 石材占比提升 |
| 81 – 100 | 2 – 3 | 6 | 石材为主，TNT 与矮柱障碍增多 |

- 四种主题场景（晴空草原 / 黄昏峡谷 / 星夜雪原 / 迷雾森林）随章节切换。
- 通关后自动解锁下一关，可随时从「选择关卡」返回任意已解锁关卡重玩。

## 技术实现

| 文件 | 说明 |
| --- | --- |
| [index.html](index.html) | 页面骨架、HUD、Canvas 容器 |
| [src/style.css](src/style.css) | 界面样式（响应式 / 移动端适配） |
| [src/util.js](src/util.js) | 数学工具与确定性随机数 |
| [src/physics.js](src/physics.js) | 自研 2D 刚体物理引擎 |
| [src/levels.js](src/levels.js) | 100 关程序化生成器 |
| [src/audio.js](src/audio.js) | WebAudio 实时合成音效 |
| [src/game.js](src/game.js) | 主循环、输入、渲染与关卡流程 |

物理引擎特性：

- 圆形刚体 + 带旋转的矩形（OBB）
- SAT 分离轴检测，圆-圆 / 圆-矩形 / 矩形-矩形
- 顺序冲量求解 + 跨帧冲量缓存（warm starting）
- 位置修正、休眠机制，保证堆叠结构稳定不抖动
- 固定时间步长（120Hz）+ 累加器，帧率无关

无任何第三方依赖，无需构建工具，原生 ES5 语法编写。

## 本地运行

由于使用普通 `<script>` 加载，可以直接双击 `index.html` 打开；
若浏览器限制本地文件，使用任意静态服务器：

```bash
python3 -m http.server 8899
# 打开 http://127.0.0.1:8899
```

## 部署

仓库内置 GitHub Actions 工作流 [deploy.yml](.github/workflows/deploy.yml)，
推送到 `main` 分支后自动构建并发布到 GitHub Pages。

首次使用需在仓库 **Settings → Pages → Source** 中选择 **GitHub Actions**。

## 素材来源

Logo / Favicon 来自 [MXLOGO](https://github.com/ssmhdssmhd/MXLOGO) 品牌资产库（jsDelivr CDN 直链）。
游戏内所有图形均由 Canvas 实时绘制，音效由 WebAudio 合成，无外部图片与音频资源。

## 版本历史

### v0.0.3 · 2026-11-26

- 修复发射后下一只小鸟迟迟不出现的问题：
  - 小鸟结束飞行后相机未回位，导致下一只小鸟在镜头外就位（画面看起来「不显示」）。
  - 相机在结算与瞄准阶段自动回到弹弓视野。
- 缩短回合等待：静止判定阈值放宽（速度 < 30）、静止计时 0.5 秒、结算停留 0.7 秒。
- 新增 4 秒飞行超时保护：小鸟卡在废墟中低速打转时也能自动进入结算，避免弹弓长期空置。

### v0.0.2 · 2026-11-26

- 重做关卡生成器：新增小屋、金字塔、桥、砖墙、独柱 5 种建筑原型，共 6 种。
- 每关随机组合结构类型、层数、跨度、高度、材质与静态高台，关卡不再重复。
- 圆形刚体加入滚动阻力，避免绿猪在平台上自行滚落。
- 修复 TNT 与高台侧面重叠导致位移的问题。
- 新增静态高台渲染与支撑（关卡地形高低错落）。

### v0.0.1 · 2026-11-26

- 首个版本发布。
- 自研 2D 刚体物理引擎（OBB + 顺序冲量 + warm starting）。
- 100 关程序化关卡，难度随关数递增。
- 拖拽蓄力发射、弹道预测、相机跟随、粒子与屏幕震动。
- 计分、星级评定、关卡解锁与本地存档。
- WebAudio 合成音效，移动端触摸适配。
- GitHub Actions 自动部署到 GitHub Pages。

完整变更记录见 [CHANGELOG.md](CHANGELOG.md)。

## 许可证

[MIT](LICENSE)
