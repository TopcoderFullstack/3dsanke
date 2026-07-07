// Step 14 · 15 档速度调节 + 调试埋点
// -----------------------------------------------------------------------------
// 在 step-13 的镜头模式之上加两件事:
//
//   1. 速度可调 —— 蛇的 tick 间隔从写死的 1/6 秒变成 15 档运行时状态。
//      底部一排 15 个小竖条(speed-bar),点击切档,1 档 200ms,15 档 60ms。
//      默认启动在 1 档(最慢),localStorage 持久化玩家选择。
//
//   2. 调试日志 —— 把按键、自动 tick、按键路径 tick、restartInterval 这些
//      时序事件实时 fetch 到本地 vite 插件,落盘到项目根 debug.log。
//      用来诊断"按键密度 vs 节拍"这类时序问题(看不到 console 直接打开文件)。
//
// main.ts 的协调点(相对 step-13):
//   · 启动时拍一次 clock.setInterval(currentIntervalSec())
//   · 监听 onSpeedChange → 再次 setInterval(同步刚切到的档位)
//   · 挂底部 speed-bar UI
//   · 三个埋点位置:input-controller 记 KEY、main 按键路径记 TICK_KEY、
//     clock 自己记 TICK_AUTO / RESTART
//   · 注册 F2 清空 debug.log
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { GRID_CENTER } from './grid'
import { createScene, bindResize } from './scene'
import { createCamera } from './camera'
import { createGround, createGrid } from './world'
import { createLighting, addLightingToScene } from './lighting'
import { createSun, enableSunDrag } from './sun-drag'
import { createSnake } from './snake'
import { createHelpersToggle } from './helpers-toggle'
import { createThemeButtons } from './theme-buttons'
import { createCameraModeButtons } from './camera-mode-buttons'
import { createClock } from './clock'
import { createPauseOverlay } from './pause-overlay'
import { createGameOverOverlay } from './game-over-overlay'
import { createObstacles } from './obstacles'
import { createFood } from './food'
import { createScenery } from './scenery'
import { createScore } from './score'
import { createInputController } from './input-controller'
import { logEvent, installDebugKeys } from './input-debug'
import { currentIntervalSec, onSpeedChange } from './speed'
import { createSpeedBar } from './speed-bar'

const center = new THREE.Vector3(GRID_CENTER, 0, GRID_CENTER)

// 1. 场景 + 渲染器
const { scene, renderer } = createScene()

// 2. 相机 controller —— 比 step-12 厚得多:管理 3 种模式 + 缓动过渡
//    底下其他模块(sun-drag, input-controller, scene resize)只关心 camera 和
//    controls 本体,所以我们解构出来同样的名字,接口保持兼容。
const cameraController = createCamera(renderer, center)
const { camera, controls } = cameraController

// 3. 地板 + 网格
scene.add(createGround())
scene.add(createGrid())

// 4. 灯光
const lighting = createLighting(center)
addLightingToScene(scene, lighting)

// 5. 可拖动的太阳
const sunMesh = createSun(lighting)
scene.add(sunMesh)
enableSunDrag({ sunMesh, lighting, camera, renderer, controls })

// 5.5. 外围环境装饰 —— 棋盘外的树/石头/花,不参与碰撞
const scenery = createScenery()
scenery.addToScene(scene)

// 6. 障碍物 + 食物 + 蛇
//
//    创建依赖链:
//      obstacles 不依赖任何东西(空壳)
//      food 不依赖任何东西(空壳)
//      snake 依赖 obstacles + food
//      然后 snake 存在后,obstacles 用 snake.isCellForbidden 摆位
//      然后 food 用【obstacles + snake】组合的 forbidden 摆位
const obstacles = createObstacles(scene)
const food = createFood()
scene.add(food.mesh)
const snake = createSnake(scene, obstacles, food)

// 给跟随模式镜头喂蛇头姿态 —— snake 必须先创建,所以注入放在这里
cameraController.setHeadProvider(snake.getHead)

// 食物摆位时的 forbidden:蛇身 + 蛇头前方 + 所有障碍(含花)
function foodForbidden(col: number, row: number): boolean {
  return snake.isCellForbidden(col, row) || obstacles.hasAt(col, row)
}

obstacles.regenerate(snake.isCellForbidden)
food.reset(foodForbidden)

// 6.5. 3D 计分牌 —— 异步加载字体,顶层 await
const score = await createScore()
scene.add(score.mesh)
// hud 姿态(跟随模式专用)需要实时读相机姿态,所以注入引用
score.setCamera(camera)

// 三种镜头模式各有对应的计分牌姿态:
//   free   → upright(立在棋盘后方)
//   top    → flat   (平躺在棋盘北侧地面,字面朝上)
//   follow → hud    (悬浮在相机正前方做 billboard,跟着相机走)
// onModeChange 在过渡【开始】那一刻触发 —— score 同时启动 0.8 秒缓动,跟相机同步。
cameraController.onModeChange((next) => {
  if (next === 'top') score.setPose('flat')
  else if (next === 'follow') score.setPose('hud')
  else score.setPose('upright')
})

// 7. 时钟 + 两个遮罩
const pauseOverlay = createPauseOverlay()

let dead = false

// tick 结果统一处理 —— onTick 和按键即响应都调它,行为完全一致
function handleTickResult(result: { dead: boolean; ate: boolean }) {
  if (result.dead) {
    dead = true
    clock.stop('snake-died')
    gameOverOverlay.show()
    return
  }
  // 吃到食物 → 食物随机搬到新位置(避开新蛇身 + 障碍) + 计分 +1
  if (result.ate) {
    food.randomMove(foodForbidden)
    score.addOne()
  }
}

const clock = createClock({
  // 启动间隔 = 当前档位对应的间隔 —— speed.ts 从 localStorage 读出来的
  // 上次档位,所以刷新页面也保留玩家选择
  intervalSec: currentIntervalSec(),
  onTick: () => handleTickResult(snake.tick()),
})

// 切档时同步到 clock —— speed.ts 只派发事件,clock 怎么响应是 main 的责任
onSpeedChange(() => clock.setInterval(currentIntervalSec()))

function resetGame() {
  snake.reset()
  obstacles.regenerate(snake.isCellForbidden)
  food.reset(foodForbidden)
  score.reset()
  dead = false
  gameOverOverlay.hide()
  pauseOverlay.hide()
}

const gameOverOverlay = createGameOverOverlay(resetGame)

// 8. 输入控制:键盘相关的事全部交给 input-controller 处理。详见 step-08 main.ts。
createInputController(camera, {
  onDirection: (dir) => {
    if (dead) return
    if (clock.isStopped()) clock.start()
    if (clock.isPaused()) return

    const changed = snake.requestDirectionChange(dir)
    if (!changed) return

    // 按键路径的 tick —— 记日志含按键时的 clock 状态,这样 debug.log 里能看到
    // "按下时 acc 距 interval 还差多远",和后面的 TICK_AUTO 对应起来一眼看出是否过密。
    const snap = clock.debugSnapshot()
    logEvent('TICK_KEY', { acc: +snap.acc.toFixed(4), interval: snap.interval, dir })
    handleTickResult(snake.tick())
    if (!dead) clock.restartInterval()
  },
  onSpace: () => {
    if (dead) {
      resetGame()
      return
    }
    const paused = clock.togglePause()
    if (paused) pauseOverlay.show()
    else pauseOverlay.hide()
  },
  onR: () => {
    if (dead) resetGame()
  },
})

// 9. 右上角辅助线开关
createHelpersToggle([lighting.lightHelper, lighting.shadowCamHelper], false)

// 10. 左侧主题切换按钮
createThemeButtons()

// 10.5. 顶部镜头模式切换按钮(三圆)
createCameraModeButtons(cameraController)

// 10.6. 底部 15 档速度条
createSpeedBar()

// 10.7. debug:F2 清空 debug.log。日志在 vite-plugin 端落盘到 step-14/debug.log。
//       不会进生产 build —— vite-plugin 是 apply:'serve',且 fetch 失败静默,所以
//       prod 时这些 logEvent 调用变成无害的 fetch 网络错误(被 .catch(()=>{}) 吞掉)。
//       要彻底剥离的话以后可以包一层 import.meta.env.DEV 守卫,这一步先这样。
installDebugKeys()

// 11. 窗口缩放
bindResize(camera, renderer)

// 12. 渲染循环
//     新增两件事:
//       · food.update(elapsed):颜色渐变 + y 浮动 + 粒子旋转 —— 连续动画,
//         每帧调,而不是按 tick(否则会卡顿)
//       · obstacles.update(elapsed):花瓣绕动 —— 同理
//     这两个是【动画】,和 clock 的【游戏逻辑节拍】是两套独立时间。
const renderClock = new THREE.Clock()
function animate() {
  requestAnimationFrame(animate)
  const dt = renderClock.getDelta()
  const elapsed = renderClock.getElapsedTime()

  clock.step(dt)
  food.update(elapsed)
  obstacles.update(elapsed)
  scenery.update(elapsed)          // 外围花的花瓣绕动
  snake.updateHeadFlower(elapsed)  // 蛇头小花的花瓣绕动
  score.update(dt)                 // 文字 dirty 时重建几何 + 推进姿态过渡

  // 相机控制器统一驱动:free 走 OrbitControls.update,top 锁,
  // follow 每帧按蛇头位置刷新;过渡中 smoothstep 插值。
  cameraController.update(dt)
  renderer.render(scene, camera)
}
animate()
