// sky.ts · 太阳 / 月亮 / 昼夜循环
// -----------------------------------------------------------------------------
// 整个【天空】被当作一个状态机:
//
//   day(90s)   :太阳沿轨道从 -X 升 → 头顶 → +X 落
//   night(60s) :月亮(球被遮成"弯月")沿同一条轨道走一遍
//   循环周期 :150s 一轮(day + night)
//
// === 轨道:【极高 + 极远】 ===================================================
// 项目里其他相机配置:
//   - 自由模式 maxDistance = 60,maxPolarAngle = π/2 - 0.05(几乎能平视)
//   - 俯视档位最高 48
//   - 相机 far plane = 1000
//
// 所以天体必须放在【自由相机怎么转都不会撞上、也不会平视看到】的位置。
// 数学上:相机距 center 最多 60,几乎平视 → 离 center 60 单位且 y < 60 的物体
// 都会进入视野。所以天体的高度 + 水平偏移都得【远超 60】。
//
//   TOP_Y         = 80   (天顶高度,远超 maxDistance=60)
//   Z_OFFSET      = 60   (始终在棋盘北侧 60 远 —— 出画面深处不挡视线)
//   ORBIT_RADIUS  = 80   (X 方向最远 80,日出日落都已经在屏幕边缘外)
//
// 天体尺寸也跟着放大 ~4 倍 —— 远了得画大才能看清。
//
// === 真 3D 建模(不是贴片) ====================================================
// 太阳 = 多层 SphereGeometry + 光芒射线(CylinderGeometry 棒子辐射状)
// 月亮 = 主球 + "暗球"覆盖在前(同色但偏一侧,挡掉主球一半,看起来像月牙)
//        + 蓝光 halo
// 全部用真实几何,无 ShapeGeometry / 贴图。
//
// === Fog 用作【远近过渡】 ====================================================
// scene.fog FOG_NEAR=20 / FOG_FAR=70。天体的轨道 z 在 [Z_NEAR=30, Z_FAR=90]:
//   - 端点 z=90 已超 fog far → 完全染成天空色 = 消失感(出入场)
//   - 顶点 z=30 接近 fog near → 几乎不染 = 清晰
// 所以【天体在远处自然淡入淡出】,跟你"模糊到清晰"的诉求对上。
// 全部 material【不】设 fog: false,让 fog 自然工作。
//
// === 自转 ====================================================================
// 太阳整组绕 Y 轴慢速自转 —— 光芒看起来在闪烁旋转,有"活力"。月亮不转。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import type { Lighting } from './lighting'

/** 白天 / 黑夜各自时长(秒) */
const DAY_SEC = 90
const NIGHT_SEC = 60
const CYCLE_SEC = DAY_SEC + NIGHT_SEC // 150s

/** 轨道:3D 弧 —— 起终点【远 z + 低 y】,顶点【近 z + 高 y】。
 *  这让太阳从远处淡入 → 飞近变清晰变高 → 又飞远淡出,fog 自然完成远近过渡。
 *
 *  【相机方向修正】 ——
 *  相机默认初始位置 (center.x, +22, center.z + 20),看向 center。
 *  所以相机【在棋盘 +Z 一边】、看向 -Z 方向。画面深处 = -Z 方向。
 *  天体必须放在 -Z 方向(相机前方)才能被玩家看到。
 *
 *  数学(以 center 为原点):
 *    x(t) = -cos(πt) · X_RADIUS                     从 -X_RADIUS 到 +X_RADIUS
 *    y(t) = Y_LOW + sin(πt) · (Y_HIGH - Y_LOW)      起终低 (Y_LOW)、顶点高 (Y_HIGH)
 *    z(t) = -Z_FAR + sin(πt) · (Z_FAR - Z_NEAR)     起终远(-Z_FAR)、顶点近(-Z_NEAR)
 *
 *  视觉:轨道是一条【在玩家正前方深处的高弧】,从左侧远天淡入,过画面中央顶部,
 *  从右侧远天淡出。
 */
const X_RADIUS = 60
/** 起终点 y —— 比地面高出一截,不被地平线障碍物挡 */
const Y_LOW = 15
/** 顶点 y —— 不要太高(否则飞出相机视野顶部);自由相机默认看向中心 y=0,
 *  视野半角 30°(fov 60°),从 +Z 20 + +Y 22 处看时,顶部视野 y 约 30~40,
 *  所以 Y_HIGH=50 顶点稍微出顶部一点,但玩家俯视模式或者拉远还是能看到。 */
const Y_HIGH = 50
/** 起终点 z(负数 = -Z 方向 = 相机前方深处)。超 fog far 70 → 天体完全淡入天空 */
const Z_FAR = 80
/** 顶点 z(也是负数,只是更靠近相机)。在 fog near 20 之外几格,半淡 */
const Z_NEAR = 25

/** 太阳的多层球半径 —— 由内到外 */
const SUN_CORE_RADIUS = 4.0
const SUN_MID_HALO_RADIUS = 5.5
const SUN_OUTER_HALO_RADIUS = 7.5

/** 月亮主球 + 用来"切月牙"的覆盖球 + 蓝光 halo */
const MOON_RADIUS = 4.0
/** 覆盖球比主球大一点,这样能完全遮住一边,形成清晰边界 */
const MOON_COVER_RADIUS = 4.0
/** 覆盖球相对主球的偏移(x 轴) —— 决定月牙"厚薄":偏多了变细弯月,偏少变饱满 */
const MOON_COVER_OFFSET_X = 1.8
/** 月亮蓝光 halo 半径 */
const MOON_HALO_RADIUS = 6.0

/** 太阳期间的 directional light */
const SUN_LIGHT_INTENSITY = 1.0
const SUN_LIGHT_COLOR = 0xffffff

/** 月亮期间的 directional light —— 弱 + 蓝色 */
const MOON_LIGHT_INTENSITY = 0.55
const MOON_LIGHT_COLOR = 0x6699ff

export type SkyPhase = 'day' | 'night'

export type Sky = {
  /** 太阳 + 月亮的容器,挂到 scene */
  group: THREE.Group
  /** 每帧调:推进昼夜 + 移动天体 + 同步方向光 */
  update: (elapsed: number) => void
  /** 当前阶段 */
  getPhase: () => SkyPhase
  /**
   * 监听【新阶段开始】事件 —— 一帧前是 night、这帧变 day(反之同理)那一刻触发。
   * 用于:weather 在每个 phase 起点 roll 一次雨。
   */
  onPhaseBegin: (handler: (phase: SkyPhase) => void) => () => void
  /**
   * 强制切换到指定 phase —— 让该 phase 从【起点 t=0】重新开始,自动循环继续走。
   * 玩家右侧手动控制按钮用这个。比如点"白天" → 太阳从东方地平线重新升起。
   *
   * 实现:调整内部 phaseOffset,让 (elapsed - offset) % CYCLE 落在目标 phase
   * 的起点。下一帧 update 用新 offset 算 phase,自动跟着走完后续循环。
   */
  forcePhase: (phase: SkyPhase) => void
}

/**
 * 算出 t ∈ [0, 1] 时天体在 3D 弧轨道上的位置(z 是相机前方方向,所以取负)。
 *   t = 0:左侧远处 (center.x - X_RADIUS, Y_LOW, center.z - Z_FAR)
 *   t = 0.5:顶点近处 (center.x,            Y_HIGH, center.z - Z_NEAR)
 *   t = 1:右侧远处 (center.x + X_RADIUS, Y_LOW, center.z - Z_FAR)
 *
 * 视觉:玩家从默认相机看,太阳【从左远处淡出 fog 中渐近】→ 划到顶部最清晰 →
 * 又向右远处沉入 fog。整条弧线在玩家正前方,既在画面边缘内可见,又靠 fog 自然
 * 完成"远模糊"的入场出场。
 */
function orbitPosition(t: number, center: THREE.Vector3, out: THREE.Vector3) {
  const theta = t * Math.PI
  const sinTheta = Math.sin(theta)
  out.set(
    -Math.cos(theta) * X_RADIUS + center.x,
    Y_LOW + sinTheta * (Y_HIGH - Y_LOW),
    center.z - (Z_FAR - sinTheta * (Z_FAR - Z_NEAR)),
  )
}

/**
 * 太阳 —— 真 3D:
 *   - 3 层嵌套球(核心 + 中晕 + 外晕),每层颜色/透明度不同 → 体积感
 *   - 全部 material 都【接受 fog】 —— 远处自然淡入天空色,实现"模糊到清晰"过渡
 */
function createSunMesh(): THREE.Group {
  const group = new THREE.Group()

  // 核心 —— 强亮黄,实心。【接受 fog】 —— 太阳在远处时被天空色染淡,实现"远模糊"
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(SUN_CORE_RADIUS, 32, 24),
    new THREE.MeshBasicMaterial({ color: 0xffe066 }),
  )
  group.add(core)

  // 中层光晕 —— 橙黄,additive,半透明
  const midHalo = new THREE.Mesh(
    new THREE.SphereGeometry(SUN_MID_HALO_RADIUS, 32, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffb74d,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  )
  group.add(midHalo)

  // 外层光晕 —— 浅黄,更柔,additive
  const outerHalo = new THREE.Mesh(
    new THREE.SphereGeometry(SUN_OUTER_HALO_RADIUS, 32, 24),
    new THREE.MeshBasicMaterial({
      color: 0xfff4c2,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  )
  group.add(outerHalo)

  return group
}

/**
 * 月亮 —— 真 3D 的"被遮的球":
 *   - 主球:实心亮蓝白,看起来是完整月亮
 *   - "暗球":尺寸跟主球相近、偏一侧(+X),深色实心,实体遮挡(z-buffer)主球
 *     一边 → 看起来像月牙
 *   - 蓝光 halo:大一圈球,additive blending,远观也能"发光"
 *
 * 全部【接受 fog】:远处淡入天空色,暗球的"分界"也被 fog 模糊掉,反而比刻意
 * 调暗球颜色匹配主题色更自然。近处月亮才显出清晰月牙形态。
 *
 * 这是【真 3D】 —— 不管相机从哪个角度看,都还是几个球的体积。
 */
function createMoonMesh(): THREE.Group {
  const group = new THREE.Group()

  // 主球 —— 实心亮蓝白。接受 fog,远处淡入天空色
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(MOON_RADIUS, 32, 24),
    new THREE.MeshBasicMaterial({ color: 0xddeeff }),
  )
  group.add(core)

  // 暗球 —— 偏 +X,深色实心,挡掉主球一边形成月牙。
  // 也接受 fog —— 远处暗球跟天空融为一体,看不出"切割"边缘;
  // 近处月亮清晰时,暗球的深色就成为月牙的"暗面"。
  const cover = new THREE.Mesh(
    new THREE.SphereGeometry(MOON_COVER_RADIUS, 32, 24),
    new THREE.MeshBasicMaterial({ color: 0x0a1428 }),
  )
  cover.position.set(MOON_COVER_OFFSET_X, 0, 0)
  group.add(cover)

  // 蓝光 halo —— 包住整个月亮,additive 让它在夜空里"发光"
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(MOON_HALO_RADIUS, 32, 24),
    new THREE.MeshBasicMaterial({
      color: 0x4477dd,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  )
  group.add(halo)

  return group
}

export function createSky(lighting: Lighting, center: THREE.Vector3): Sky {
  const sunMesh = createSunMesh()
  const moonMesh = createMoonMesh()

  const group = new THREE.Group()
  group.add(sunMesh)
  group.add(moonMesh)

  // 复用临时向量
  const _pos = new THREE.Vector3()

  // 当前阶段缓存,用于检测"翻越"
  let lastPhase: SkyPhase = 'day'

  // 阶段开始监听器
  const phaseBeginListeners: Array<(phase: SkyPhase) => void> = []

  // phaseOffset:用于"强制切换"时跳到指定 phase 的起点。
  // 自动循环时进度用 (elapsed - phaseOffset) % CYCLE_SEC。
  // forcePhase('day') → 设置 offset = elapsed (那一刻 cycleT = 0 = day 起点)
  // forcePhase('night') → 设置 offset = elapsed - DAY_SEC (cycleT = dayT = night 起点)
  let phaseOffset = 0
  // 最近一次 update 收到的 elapsed,forcePhase 需要它来算新 offset
  let lastElapsed = 0

  function update(elapsed: number) {
    lastElapsed = elapsed
    // 整个昼夜循环的进度 0~1。减去 phaseOffset 让"强制切换"生效。
    const cycleT = ((elapsed - phaseOffset) % CYCLE_SEC + CYCLE_SEC) % CYCLE_SEC / CYCLE_SEC
    const dayT = DAY_SEC / CYCLE_SEC // 0.6

    let phase: SkyPhase
    let phaseT: number // 当前阶段内的 0~1 进度

    if (cycleT < dayT) {
      phase = 'day'
      phaseT = cycleT / dayT
    } else {
      phase = 'night'
      phaseT = (cycleT - dayT) / (1 - dayT)
    }

    // 阶段切换:触发监听器
    if (phase !== lastPhase) {
      for (const fn of phaseBeginListeners) fn(phase)
      lastPhase = phase
    }

    // 算出当前天体的位置
    orbitPosition(phaseT, center, _pos)

    if (phase === 'day') {
      sunMesh.visible = true
      moonMesh.visible = false
      sunMesh.position.copy(_pos)

      lighting.directional.position.copy(_pos)
      lighting.directional.intensity = SUN_LIGHT_INTENSITY
      lighting.directional.color.set(SUN_LIGHT_COLOR)
    } else {
      sunMesh.visible = false
      moonMesh.visible = true
      moonMesh.position.copy(_pos)

      lighting.directional.position.copy(_pos)
      lighting.directional.intensity = MOON_LIGHT_INTENSITY
      lighting.directional.color.set(MOON_LIGHT_COLOR)
    }

    // helpers 同步,debug 开关亮时能看到方向光更新
    lighting.lightHelper.update()
    lighting.shadowCamHelper.update()
  }

  function onPhaseBegin(handler: (phase: SkyPhase) => void) {
    phaseBeginListeners.push(handler)
    return () => {
      const i = phaseBeginListeners.indexOf(handler)
      if (i >= 0) phaseBeginListeners.splice(i, 1)
    }
  }

  function forcePhase(phase: SkyPhase) {
    // 把 cycleT 跳到目标 phase 的起点 t=0:
    //   day 起点 -> cycleT = 0    -> (lastElapsed - offset) % CYCLE = 0
    //   night 起点 -> cycleT = dayT -> (lastElapsed - offset) % CYCLE = DAY_SEC
    // 解出 offset.
    if (phase === 'day') {
      phaseOffset = lastElapsed
    } else {
      phaseOffset = lastElapsed - DAY_SEC
    }
    // 同步 lastPhase 让 getPhase() 立即反映新状态。
    // 【不触发 phaseBeginListeners】 —— 那个事件的语义是【自动循环翻越】,
    // weather 用它 roll 雨概率。手动切换不应触发概率事件,否则玩家按"切白天"
    // 可能意外开始下雨。weather-buttons 的高亮自己在 onClick 时刷新,不依赖
    // 这个事件。
    lastPhase = phase
  }

  return {
    group,
    update,
    getPhase: () => lastPhase,
    onPhaseBegin,
    forcePhase,
  }
}
