# Step 14 · 15 档速度调节 + 调试埋点

> **这一步做什么**:把蛇的移动节拍变成一个可调旋钮 —— 15 档,从 200ms/步
> (最慢)到 60ms/步(最快),每档间隔 10ms。屏幕底部一排"音量条"风格按钮
> 实时切换。同时埋下一套【调试日志】基础设施,把按键 / tick 节拍精确写到磁盘,
> 方便诊断"按键密度 vs 节拍"这种时序问题。
>
> **运行后你能看到**:屏幕底部居中一排 15 个小竖条,点击哪一格蛇的移动速度
> 立刻变成对应的档位。默认启动在第 1 档(最慢)。开发者按 F2 清空 debug.log,
> 项目根目录会有一份 debug.log 持续追加按键/tick 事件,看时序一目了然。

## 为什么不是常量,而是 15 档

step-13 之前 tick 间隔写死在 `clock.ts` 默认值里(1/6 ≈ 167ms),意味着每次想
试不同速度都得改代码。这一步把它**变成运行时状态** —— 玩家也能调,
开发者也能调,而且能直接看到不同档位的手感差异。

15 档 / 等差 10ms 是反复试出来的甜区:
  · 200ms 起步:新手友好,跟经典 Nokia 贪吃蛇接近
  · 每档差 10ms ≈ 5%,人眼能察觉但不至于突兀
  · 顶档 60ms:手指要跟上,但仍然可玩

## 实现要点

### 1. speed.ts — 15 档常量 + EventTarget 状态机

完全照搬 `theme.ts` 的模板:

```ts
export const SPEED_TIERS = [200, 190, 180, ...60]  // 单位 ms
let currentTier = 1                                 // 1-indexed
const bus = new EventTarget()

export function setTier(t: number)         // 派发 'speed-change'
export function onSpeedChange(fn: () => void)
export function currentIntervalSec(): number
```

localStorage 持久化键 `'speedTier'` —— 刷新页面保留上次选择。

### 2. speed-bar.ts — 底部 15 格 UI

屏幕底部水平居中,15 个 `8×24px` 小竖条,每格代表一档。视觉:
  · 未选中档位 + 未到达档位:30% 不透明
  · 已到达档位(≤ currentTier):80% 不透明
  · 当前选中那一档:100% 不透明 + 白色高亮边

这样视觉上像一个【音量条】,玩家一眼能看出"我现在在第几档,后面还有多少档可选"。

### 3. main.ts 接线

```ts
import { onSpeedChange, currentIntervalSec } from './speed'
import { createSpeedBar } from './speed-bar'

clock.setInterval(currentIntervalSec())          // 启动时拍一次
onSpeedChange(() => clock.setInterval(currentIntervalSec()))  // 切档自动跟
createSpeedBar()                                 // 挂 UI
```

clock 内部 `setInterval(sec)` 早就有了(预留多步),这一步终于有人用它。

### 4. 调试日志 — vite-plugin + input-debug.ts

`vite.config.ts` 注册一个本地插件 `debugLogPlugin`:
  · 在 dev server 上挂 `POST /__debug_log` 路由
  · 启动时新建 `debug-logs/<ISO timestamp>.log`,追加 POST 进来的事件
  · 单文件 ≥ 10000 行就 rotate 到新文件(文件名是新时间戳)
  · 目录里超过 100 份历史就删最老的(按文件名 = 时间戳排)
  · 还提供 `POST /__debug_log/clear` 一键清空整个目录 + 新开一份

`src/input-debug.ts` 提供 `logEvent('TYPE', { ... })` 接口,内部 `fetch` 到
那个 endpoint。客户端 → vite middleware → fs.appendFileSync,日志真的落到
磁盘上 —— 不靠 console、不靠下载,bug 复现后打开 `debug-logs/` 里最新那份
`.log` 看时序。

八种事件类型:
  生命周期(锚点):
    · `SESSION_START` :clock.start() —— 一局开始,detail 含上一个状态
    · `SESSION_END`   :clock.stop()  —— 一局结束,detail 含 reason(如 snake-died)
    · `PAUSE`         :clock 进入 paused
    · `RESUME`        :clock 从 paused 恢复 running
  节拍 / 按键:
    · `KEY`           :keydown 进入 input-controller(方向键)
    · `TICK_KEY`      :按键路径主动调 snake.tick()
    · `TICK_AUTO`     :clock 自动累计到 interval 触发 onTick
    · `RESTART`       :clock.restartInterval() 把 acc 清零

埋点位置:
  · `clock.ts`            → start/stop/togglePause/pause/resume 自动埋
  · `input-controller.ts` → 在 onDirection 分发前记 KEY
  · `main.ts`             → 按键路径调 tick 前记 TICK_KEY

按 F2 清空整个 `debug-logs/` 目录、新开一份从零开始。

> `debug-logs/` 在 `.gitignore` 里,不会进仓库。

## 运行

```bash
pnpm install
pnpm dev
```

打开 dev server 终端 + 浏览器 console,各会有一行 sink 就绪提示:
```
# dev server stdout
[debug-log] sink ready -> .../step-14-speed-tiers/debug-logs/<ISO>.log
[debug-log]   rotate=10000 lines, keep=100 files

# 浏览器 console
[input-debug] installed — press F2 to clear debug.log
```

复现想诊断的时序后,打开 `debug-logs/` 里最新那份 `.log` 看每条事件的相对时间戳 +
距上次 tick 间隔。生命周期事件(`SESSION_START` / `SESSION_END` / `PAUSE` /
`RESUME`)把日志按【局】自然分段,不用后期推断死亡边界。

## 留给下一步的问题

碰撞检测散落在 snake、obstacles、food 几个文件里,每帧都遍历整张地图。
提炼成 `CollisionSpace`,用 `Map` 做 O(1) 查找。

→ Step 15 · 重构①:CollisionSpace(规划中)
