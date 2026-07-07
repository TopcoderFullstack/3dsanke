// camera.ts · 相机 + OrbitControls + 三模式切换 + 丝滑过渡
// -----------------------------------------------------------------------------
// step-12 之前这个文件只是建相机 + OrbitControls 就完事。step-13 在它之上加了
// 一个【模式控制器】:
//
//   - 'free'   :沿用 OrbitControls 自由视角(老行为)
//   - 'top'    :相机垂直俯视,看整张棋盘。OrbitControls 锁住
//   - 'follow' :第三人称跟随蛇头。OrbitControls 大部分能力锁住,只留滚轮 ——
//                 但滚轮也被劫持成"改 followDistance",而不是改 controls 自己的
//                 distance —— 因为 target 每帧被我们覆盖,controls 自己的
//                 distance 会被冲掉。
//
// 切换模式时镜头【丝滑过渡】 —— 这里有一个微妙的坑值得说清楚:
//
//   位置 lerp + 每帧 lookAt(target) 在【从倾斜飞到俯视】这种切换里会出 bug:
//   位置已经飞到正上方时,camera.up = (0,1,0) 跟"看向中心"的 forward 几乎平行,
//   lookAt 内部解 up × forward 时数值不稳定,结果就是【最后一刻 roll 猛地一翻】
//   —— 玩家眼里"镜头到位后忽然旋转了一下"。
//
//   修法:不依赖 lookAt 每帧硬看 target,而是在过渡【开始时】用一个临时相机算出
//   终点 quaternion,然后用 slerp(startQuat, endQuat, t) 让朝向也走插值。
//   这样位置和朝向【沿同一条 t 曲线】同步变化,中间不会出任何跳变。
//
// 跟随模式的目标姿态【每帧重算】 —— 蛇在走,镜头要追。所以即使过渡结束,
// 还是要按 follow 公式继续刷新 (pos, target),只是不再用插值,直接 set。
// 跟随过渡期间的终点 quaternion 也要每帧重算(蛇可能正在转弯)。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

export type CameraMode = 'free' | 'top' | 'follow'

/** 蛇头姿态访问器,由 snake.getHead 提供 */
export type HeadProvider = () => { x: number; z: number; dirX: number; dirZ: number }

/** 过渡时长(秒) —— 0.8 秒在"快"和"看得清"之间是常见的甜区 */
const TRANSITION_DURATION = 0.8

/** 跟随模式的距离范围(米) */
const FOLLOW_MIN_DIST = 6
const FOLLOW_MAX_DIST = 24
const FOLLOW_INITIAL_DIST = 12
/** 跟随模式镜头抬高的高度 */
const FOLLOW_HEIGHT = 6
/** 跟随模式 target 在蛇头前方多远 —— 让画面"看向蛇前进方向"而不是"盯着蛇头" */
const FOLLOW_LOOK_AHEAD = 4

/**
 * 俯视模式的相机高度范围(米) + 初始值。
 *   · MIN 18:再低棋盘就裁掉边了
 *   · MAX 48:再高棋盘小到看不清,且远超 OrbitControls 自己的 maxDistance 也没意义
 *   · INITIAL 32:刚切到俯视时大约能完整看到 20×20 棋盘外加一圈装饰
 */
const TOP_MIN_HEIGHT = 18
const TOP_MAX_HEIGHT = 48
const TOP_INITIAL_HEIGHT = 32

/**
 * 跟随模式的【追踪平滑度】:目标姿态变化时,相机用指数衰减朝它靠拢的
 * 时间常数(秒)。值越小越紧贴(像贴在蛇屁股上),越大越像电影摄影机
 * (蛇转弯后镜头慢悠悠摇过去)。
 *
 * 实现:每帧的插值系数 α = 1 - exp(-dt / TAU) —— 这是【帧率独立】的指数
 * 衰减,30 / 60 / 144 fps 下感觉一样,不像 lerp(a, b, 0.1) 那样跟帧率绑死。
 *
 * 经验值:0.18 秒 = 蛇转弯后镜头在约 0.5 秒内基本对齐,挺接近主流第三人称
 * 游戏的"摇镜头"手感。
 */
const FOLLOW_TRACKING_TAU = 0.18

/**
 * smoothstep 缓动:t ∈ [0,1] → 在两头平滑,中间略加速。比线性更"丝滑"。
 *   smoothstep(t) = t² * (3 - 2t)
 */
function smoothstep(t: number): number {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

type Pose = { pos: THREE.Vector3; target: THREE.Vector3 }

/**
 * 从一对 (pos, target) 算出"相机站在 pos 看向 target"时的世界 quaternion。
 * 用一个临时相机做中介,不污染传入的主相机。复用全局单例,免得每帧 new。
 */
const _probeCam = new THREE.PerspectiveCamera()
function quatFromPose(pos: THREE.Vector3, target: THREE.Vector3): THREE.Quaternion {
  _probeCam.position.copy(pos)
  _probeCam.up.set(0, 1, 0) // 世界 up,保证 roll = 0
  _probeCam.lookAt(target)
  return _probeCam.quaternion.clone()
}

export function createCamera(
  renderer: THREE.WebGLRenderer,
  center: THREE.Vector3,
) {
  const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.1,
    1000,
  )
  // 初始姿态就是 step-12 的 free 视角
  camera.position.set(center.x, center.y + 22, center.z + 20)

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.copy(center)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.maxPolarAngle = Math.PI / 2 - 0.05
  controls.minDistance = 8
  controls.maxDistance = 60

  // === 状态 ================================================================
  let mode: CameraMode = 'free'
  let followDistance = FOLLOW_INITIAL_DIST
  let topHeight = TOP_INITIAL_HEIGHT

  /**
   * 自由模式的【最后已知姿态】 —— 切到其他模式时拍快照,切回 free 时用它恢复。
   * 没有快照(从未离开过 free)时用初始默认值。
   * 这样玩家在 free 转好的视角不会因为去看一眼俯视/跟随就丢掉。
   */
  let freeSnapshot: Pose = {
    pos: camera.position.clone(),
    target: controls.target.clone(),
  }

  /**
   * 正在过渡时非 null;过渡完成后置 null。
   * fromQuat / toQuat 是【起点 / 终点的相机世界 quaternion】 —— 过渡里直接 slerp
   * 这两个,而不是依赖 camera.lookAt(target),避免数值不稳定导致的最后一刻翻转。
   */
  type Transition = {
    from: Pose
    to: Pose
    fromQuat: THREE.Quaternion
    toQuat: THREE.Quaternion
    elapsed: number
    duration: number
  }
  let transition: Transition | null = null

  /**
   * 模式切换的副作用回调 —— main.ts 在【过渡开始时】拿到新旧模式,可以同步
   * 计分牌姿态(俯视时躺平 / 其他时竖立)等。
   */
  type ModeChangeListener = (next: CameraMode, prev: CameraMode) => void
  const modeListeners: ModeChangeListener[] = []

  /** 提供蛇头姿态的回调 —— main.ts 在创建 snake 后调 setHeadProvider 注入 */
  let headProvider: HeadProvider | null = null
  function setHeadProvider(p: HeadProvider) {
    headProvider = p
  }

  // === 各模式的目标姿态 =====================================================
  /**
   * 自由模式:用【最后一次离开 free 时】的快照 —— 玩家在 free 转好的视角
   * 不会因为切去俯视/跟随再切回来就丢掉。
   */
  function poseForFree(): Pose {
    return {
      pos: freeSnapshot.pos.clone(),
      target: freeSnapshot.target.clone(),
    }
  }

  /**
   * 俯视模式:正上方往下看,target = 棋盘中心。
   * 高度 topHeight 由滚轮在 [TOP_MIN_HEIGHT, TOP_MAX_HEIGHT] 内调节。
   */
  function poseForTop(): Pose {
    return {
      pos: new THREE.Vector3(center.x, center.y + topHeight, center.z),
      target: center.clone(),
    }
  }

  /**
   * 跟随模式:相机在蛇屁股后方 followDistance 米 + 抬高 FOLLOW_HEIGHT 米,
   * target 在蛇头【前方】FOLLOW_LOOK_AHEAD 米 —— 这样画面里蛇头更靠近中心,
   * 玩家也能看清前方将要走的几格。
   *
   * 没有蛇头数据时(理论上不会发生)就退化成俯视。
   */
  function poseForFollow(): Pose {
    if (headProvider === null) return poseForTop()
    const h = headProvider()
    return {
      pos: new THREE.Vector3(
        h.x - h.dirX * followDistance,
        FOLLOW_HEIGHT,
        h.z - h.dirZ * followDistance,
      ),
      target: new THREE.Vector3(
        h.x + h.dirX * FOLLOW_LOOK_AHEAD,
        0.4, // 蛇头本身高度
        h.z + h.dirZ * FOLLOW_LOOK_AHEAD,
      ),
    }
  }

  function poseForMode(m: CameraMode): Pose {
    if (m === 'free') return poseForFree()
    if (m === 'top') return poseForTop()
    return poseForFollow()
  }

  // === 滚轮劫持:top / follow 模式下用滚轮改自己的距离字段 ====================
  // OrbitControls 在 'free' 模式正常处理滚轮(它自己的 zoom)。
  // 'top' 模式:滚轮改 topHeight(相机距棋盘地面的高度)
  // 'follow' 模式:滚轮改 followDistance(相机距蛇头的距离)
  //
  // 这两个模式下 OrbitControls 都被锁住(controls.enabled = false),它自己的
  // zoom 通道不会触发,所以我们在这里独立处理 deltaY,deltaY > 0 = 拉远。
  renderer.domElement.addEventListener(
    'wheel',
    (e) => {
      if (mode === 'follow') {
        e.preventDefault()
        // 系数 0.02:典型 deltaY ≈ 100/step,单次滚动改约 2 米
        followDistance = THREE.MathUtils.clamp(
          followDistance + e.deltaY * 0.02,
          FOLLOW_MIN_DIST,
          FOLLOW_MAX_DIST,
        )
      } else if (mode === 'top') {
        e.preventDefault()
        // 系数 0.04:俯视区间(18~48)比跟随(6~24)大一倍,系数加倍让"滚一格能看出差别"
        topHeight = THREE.MathUtils.clamp(
          topHeight + e.deltaY * 0.04,
          TOP_MIN_HEIGHT,
          TOP_MAX_HEIGHT,
        )
      }
      // free 模式不拦截,留给 OrbitControls 自己处理
    },
    { passive: false },
  )

  // === 模式切换 ============================================================
  function setMode(next: CameraMode) {
    if (next === mode && transition === null) return
    const prev = mode
    mode = next

    // 【离开 free】这一刻拍快照,记下玩家自己转好的视角 ——
    // 只在 prev === 'free' 且【没有进行中的过渡】时拍,否则记到的会是过渡半路
    // 的中间帧,不是玩家想留住的姿态。
    if (prev === 'free' && transition === null) {
      freeSnapshot = {
        pos: camera.position.clone(),
        target: controls.target.clone(),
      }
    }

    // 监听器在【过渡开始】这一刻触发 —— 计分牌的躺平 / 竖立翻转,在过渡过程中
    // 也跟着翻,体验更连贯。
    for (const fn of modeListeners) fn(next, prev)

    // 始发姿态 = 当前相机所在 (pos, target),终点 = 新模式的目标姿态。
    // 起点 quaternion 直接读当前相机的 —— 它包含玩家在 free 模式可能转过的 yaw,
    // 用 quatFromPose(camera.position, controls.target) 反算反而会丢这部分信息。
    const from: Pose = {
      pos: camera.position.clone(),
      target: controls.target.clone(),
    }
    const to = poseForMode(next)
    transition = {
      from,
      to,
      fromQuat: camera.quaternion.clone(),
      toQuat: quatFromPose(to.pos, to.target),
      elapsed: 0,
      duration: TRANSITION_DURATION,
    }

    // 过渡期间锁住 controls,不让 damping 把 target 拉回去
    controls.enabled = false
  }

  /** 过渡完成后,根据新模式决定是否重新启用 OrbitControls */
  function applyControlsForMode() {
    if (mode === 'free') {
      controls.enabled = true
      controls.enableZoom = true
      controls.enableRotate = true
      controls.enablePan = true
    } else if (mode === 'top') {
      // 完全锁死 —— 俯视是一个静态视角
      controls.enabled = false
    } else {
      // follow:OrbitControls 本身锁住,target 每帧由 follow 公式覆盖。
      // 滚轮被上面的事件监听拦截,不走 controls 自己的 zoom 通道。
      controls.enabled = false
      controls.enableZoom = false
    }
  }

  // === 每帧更新 ============================================================
  /** main.ts 的 animate 每帧调,dt 单位秒 */
  function update(dt: number) {
    if (transition !== null) {
      // 过渡中:沿同一条 smoothstep(t) 同时插值【位置】、【target】、【朝向】。
      transition.elapsed += dt
      const t = smoothstep(transition.elapsed / transition.duration)

      // 跟随模式的 to 是【动态】的 —— 蛇在走,目标姿态也在动。所以每帧重算 to
      // + 重算终点 quaternion(蛇可能正在转弯,终点朝向跟着改)。
      if (mode === 'follow') {
        transition.to = poseForFollow()
        transition.toQuat = quatFromPose(transition.to.pos, transition.to.target)
      }

      camera.position.lerpVectors(transition.from.pos, transition.to.pos, t)
      controls.target.lerpVectors(transition.from.target, transition.to.target, t)
      // 关键:用 slerp 直接给相机定向,不依赖 lookAt —— 避免 up × forward 在
      // 垂直俯视那一刻接近平行时的 roll 翻转。
      camera.quaternion.slerpQuaternions(transition.fromQuat, transition.toQuat, t)

      if (transition.elapsed >= transition.duration) {
        // 收尾:用 lookAt 锚定一次,保证最终朝向跟 (pos, target) 严格一致 ——
        // 避免长时间累积浮点误差。这一刻 pos 和 target 都到位了,lookAt 是安全的。
        camera.lookAt(controls.target)
        transition = null
        applyControlsForMode()
      }
      return
    }

    // 不在过渡:按模式继续刷新
    if (mode === 'follow') {
      // 跟随模式:每帧算出【目标姿态】,但相机不【等于】它,而是【追】它。
      // 这样蛇转弯瞬间方向反转,镜头不会硬切,而是用指数衰减摇过去 ——
      // 就是主流第三人称游戏那种"摄影机被蛇拽着走"的手感。
      const target = poseForFollow()
      // α = 1 - e^(-dt/τ):dt 越大 / τ 越小 → α 越接近 1 → 这一帧追得越紧。
      // 帧率独立:60fps 和 30fps 下,1 秒内追上的比例完全一样。
      const alpha = 1 - Math.exp(-dt / FOLLOW_TRACKING_TAU)
      camera.position.lerp(target.pos, alpha)
      controls.target.lerp(target.target, alpha)
      // 朝向也走 slerp —— 同一条 alpha 曲线,跟位置同步
      const targetQuat = quatFromPose(target.pos, target.target)
      camera.quaternion.slerp(targetQuat, alpha)
      // 防御:sun-drag 拖完会把 controls.enabled 重新设回 true,
      // 我们每帧把它压回 false,避免左键被 OrbitControls 误抢去转视角。
      if (controls.enabled) controls.enabled = false
    } else if (mode === 'free') {
      // OrbitControls 自己处理 damping + 用户输入
      controls.update()
    } else {
      // top:大部分时间静止,但滚轮改 topHeight 后要丝滑追上去 ——
      // 复用 follow 同款的指数衰减追踪。τ 改小一点(0.12s)因为俯视模式没有
      // "蛇转弯"那种大角度变化,只有高度上下,追快一点手感更"跟手"。
      const target = poseForTop()
      const alpha = 1 - Math.exp(-dt / 0.12)
      camera.position.lerp(target.pos, alpha)
      controls.target.lerp(target.target, alpha)
      // 防御:sun-drag 拖完会把 controls 解锁,这里压回去
      if (controls.enabled) controls.enabled = false
    }
  }

  function onModeChange(fn: ModeChangeListener) {
    modeListeners.push(fn)
  }

  return {
    camera,
    controls,
    /** 每帧调一次,传入 delta 秒 */
    update,
    /** 切到指定模式,触发缓动过渡 */
    setMode,
    /** 当前模式(刚开始或刚切换都返回切换【目标】) */
    getMode: () => mode,
    /** 监听模式变化(过渡开始那一刻触发,不等过渡结束) */
    onModeChange,
    /** 注入蛇头姿态访问器 */
    setHeadProvider,
  }
}

export type CameraController = ReturnType<typeof createCamera>
