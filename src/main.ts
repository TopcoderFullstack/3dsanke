// Step 16 · 天气系统
// -----------------------------------------------------------------------------
// 在 step-15 之上加四件事 —— 让天空"活"起来:
//
//   1. 太阳:之前那个可拖动小球变成沿【斜半圆轨道】东升西落的真·太阳 ——
//      自动匀速走,2 分钟一个周期。同时驱动 directional light 位置(阴影跟着动)。
//      拖拽功能去掉(太阳要自己走)。
//
//   2. 云:5 朵 + 起始,飘动方向一致(东偏南风),每朵速度不同;飞出区域
//      wrap 回来,玩家永远能看到云。
//
//   3. 雨:1000 条 LineSegments 雨丝。平时藏起来,雨天才显示。
//
//   4. 天气状态机:每个昼夜周期 25% 概率下场 20-30 秒的雨 —— 雨来时云
//      变多 + 已有云变黑 + ambient 变暗,雨停后反向。所有过渡 1.5 秒 gsap。
//
// 实现散落在 sun.ts / clouds.ts / rain.ts / weather.ts,main 只负责接线。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { GRID_CENTER } from './grid'
import { createScene, bindResize } from './scene'
import { createCamera } from './camera'
import { createGround, createGrid } from './world'
import { createLighting, addLightingToScene } from './lighting'
import { createSky } from './sky'
import { createClouds } from './clouds'
import { createRain } from './rain'
import { createWeather } from './weather'
import { createWeatherButtons } from './weather-buttons'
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

// 2. 相机 controller —— 管理 3 种模式 + 缓动过渡
const cameraController = createCamera(renderer, center)
const { camera } = cameraController

// 3. 地板 + 网格
scene.add(createGround())
scene.add(createGrid())

// 4. 灯光
const lighting = createLighting(center)
addLightingToScene(scene, lighting)

// 5. 天空(昼夜) + 云 + 雨 + 天气
//
// 创建依赖链:
//   sky     不依赖任何东西(管太阳+月亮+方向光位置/颜色/强度)
//   clouds  不依赖任何东西
//   rain    不依赖任何东西
//   weather 依赖 sky(订阅 phase 变化 roll 雨) + clouds + rain + ambient
//
// animate 里每帧调:sky.update(elapsed) 推动天体走 + 同步方向光;
// weather.update(dt) 推进雨天计时(roll 雨的事件由 sky 触发,不在这里)。
const sky = createSky(lighting, center)
scene.add(sky.group)
const clouds = createClouds(5)
scene.add(clouds.group)
const rain = createRain()
scene.add(rain.mesh)
const weather = createWeather({ sky, clouds, rain, ambient: lighting.ambient })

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

// 10.65. 右侧天气手动控制(白天/夜晚 + 晴天/雨天)
createWeatherButtons(sky, weather)

// 10.7. debug:F2 清空 debug.log。日志在 vite-plugin 端落盘到 step-14/debug.log。
//       不会进生产 build —— vite-plugin 是 apply:'serve',且 fetch 失败静默,所以
//       prod 时这些 logEvent 调用变成无害的 fetch 网络错误(被 .catch(()=>{}) 吞掉)。
//       要彻底剥离的话以后可以包一层 import.meta.env.DEV 守卫,这一步先这样。
installDebugKeys()

// 11. 窗口缩放
bindResize(camera, renderer)

// 12. 渲染循环
//     step-16 新增四个 update —— sun / clouds / rain / weather。
//     这些跟 clock(游戏逻辑节拍)是【两套独立时间】,所以在 clock.step 之外。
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

  // 天气系统:sky 推天体走 + 触发 phase begin 事件;weather 监听事件 roll 雨
  sky.update(elapsed)
  clouds.update(dt)
  rain.update(dt)
  weather.update(dt)

  // 相机控制器统一驱动:free 走 OrbitControls.update,top 锁,
  // follow 每帧按蛇头位置刷新;过渡中 smoothstep 插值。
  cameraController.update(dt)
  renderer.render(scene, camera)
}
animate()
