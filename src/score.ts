// score.ts · 3D 文字计分牌
// -----------------------------------------------------------------------------
// 棋盘后方悬浮一串大数字,蛇吃到食物 = 数字 + 1。颜色跟主题(snakeColor)。
//
// 实现要点:
//   · 字体:用 three.js 自带的 helvetiker_bold.typeface.json,Vite 的 ?url 模式
//     让它走静态资源管线 —— 不联网,离线也跑。FontLoader 异步解析这个 URL。
//   · 几何:TextGeometry,带 bevel 斜角,看起来像立体雕刻的文字。
//   · 材质:MeshStandardMaterial + flatShading,主题切换时变色。
//   · 位置:棋盘后方 (x = 中心, y = 3, z = -3.5) —— 浮在棋盘"前缘上方"。
//   · 居中:TextGeometry 默认锚点在左下角,每次更新数字会让文字"长"出去。
//     用 computeBoundingBox + translate 把锚点拉到水平中心,数字才"居中扩张"。
//   · 性能:不是每帧重建几何,只有 addOne / reset 时标 dirty,update() 才重建。
//
// 异步:createScore 返回 Promise(因为字体异步加载)。main.ts await 它再继续。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { FontLoader, type Font } from 'three/examples/jsm/loaders/FontLoader.js'
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js'
import helvetikerBoldUrl from 'three/examples/fonts/helvetiker_bold.typeface.json?url'
import { GRID_CENTER } from './grid'
import { createThemedMaterial } from './material-factory'
import { colors } from './theme'
import { gsap, SCORE_POP } from './effects'

/**
 * 计分牌姿态:
 *   - upright: 竖立在棋盘后方(自由模式默认)
 *   - flat   : 平躺在棋盘北侧地面、字面朝上(俯视模式)
 *   - hud    : 跟随模式专用 —— 永远悬浮在相机正前方,做 billboard 朝相机
 */
export type ScorePose = 'upright' | 'flat' | 'hud'

/** 与 camera.ts 的过渡时长保持一致,这样镜头到位时计分牌也刚好到位 */
const POSE_TRANSITION_DURATION = 0.8

/** 竖立姿态:棋盘后方 z=-3.5,抬高 y=3 */
const UPRIGHT_POS = new THREE.Vector3(GRID_CENTER - 0.5, 3, -3.5)
/** identity quaternion —— 文字默认就是 +z 朝前,绕原点,不需要转 */
const UPRIGHT_QUAT = new THREE.Quaternion()

/**
 * 平躺姿态:摆在棋盘【后方区域】的地板上(z ≈ 棋盘北缘外两格),y 稍微抬一点
 * 避免和地板 z-fighting。绕 X 轴翻 -π/2 —— 让文字"正面"朝上,这样俯视相机
 * 就能从上往下看到它。
 *
 * x 方向继续用 GRID_CENTER - 0.5 让它水平居中。
 */
const FLAT_POS = new THREE.Vector3(GRID_CENTER - 0.5, 0.05, -2.5)
const FLAT_QUAT = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  -Math.PI / 2,
)

/**
 * HUD 姿态参数 —— 文字相对相机的偏移(以相机【局部】坐标算):
 *   - 朝相机前方 HUD_FORWARD 米
 *   - 朝相机 up 方向 HUD_UP 米(抬到画面上半,不挡蛇)
 *   - 缩放 HUD_SCALE 倍(原尺寸是给棋盘外远观看的,做 HUD 太大)
 *
 * 这些数字没有"理论最优",是反复试出来的:文字大小合适、不挡视线、
 * 在相机视锥内不会因 fov / 长宽比变化而出框。
 */
const HUD_FORWARD = 10
const HUD_UP = 3.2
const HUD_SCALE = 0.55

function smoothstep(t: number): number {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

// TextGeometry 参数 —— 完全照原项目 Data.ts #score.geometry
const TEXT_GEOMETRY_OPTIONS = {
  size: 3,           // 字号:大,远处也能看清
  depth: 1,          // 文字"厚度"
  curveSegments: 12,
  bevelEnabled: true,
  bevelThickness: 0.1,
  bevelSize: 0.1,
  bevelOffset: 0,
  bevelSegments: 5,
}

export type Score = {
  mesh: THREE.Mesh
  /** 蛇吃到食物时调,数字 +1。仅置 dirty,下一帧 update() 才真正重建几何 */
  addOne: () => void
  /** 游戏重置时调,清零 */
  reset: () => void
  /**
   * 每帧调:重建 dirty 的几何 + 推进姿态过渡 + (hud 模式)跟随相机。
   * dt 单位秒,用于姿态过渡插值。
   */
  update: (dt?: number) => void
  /** 当前分数(供外部读取展示) */
  value: () => number
  /**
   * 切换姿态:upright / flat / hud。切换启动一个 0.8 秒的 smoothstep 缓动 ——
   * 跟 camera 模式过渡同步。hud 模式必须先调过 setCamera。
   */
  setPose: (pose: ScorePose) => void
  /**
   * 注入相机引用 —— hud 模式每帧需要读相机姿态算出"相机前方位置"。
   * main.ts 在 createCamera 之后、第一次 setPose('hud') 之前调一次。
   */
  setCamera: (camera: THREE.PerspectiveCamera) => void
}

export async function createScore(): Promise<Score> {
  // 异步加载字体 —— 阻塞到字体可用为止
  const loader = new FontLoader()
  const font: Font = await loader.loadAsync(helvetikerBoldUrl)

  // 共享材质 —— 主题切换时跟着 snakeColor 变
  const material = createThemedMaterial(THREE.MeshStandardMaterial, () => ({
    color: colors().snakeColor,
    flatShading: true,
  }))

  let value = 0
  let dirty = true

  // 几何:用临时 placeholder,update() 第一次会立刻替换成真实的 "0"
  let geometry: TextGeometry = new TextGeometry('0', { font, ...TEXT_GEOMETRY_OPTIONS })
  centerGeometryX(geometry)

  const mesh = new THREE.Mesh(geometry, material)
  // 初始姿态 = 竖立。
  mesh.position.copy(UPRIGHT_POS)
  mesh.quaternion.copy(UPRIGHT_QUAT)
  mesh.scale.setScalar(1)
  mesh.castShadow = true

  // 相机引用 —— hud 模式必需。其他模式可以不注入,upright/flat 用不到。
  let cameraRef: THREE.PerspectiveCamera | null = null

  // ---- 姿态过渡状态 -----------------------------------------------------
  let currentPose: ScorePose = 'upright'
  /**
   * 过渡中非 null。我们存的是【起点的快照】 + 经过时长。终点姿态【每帧重算】
   * (在 update 里)—— 这样 hud 的终点能跟着相机走,过渡过程中也是丝滑的。
   *
   * upright / flat 的终点是静态的,每帧重算的结果就是常量,没浪费。
   */
  let poseTransition: {
    fromPos: THREE.Vector3
    fromQuat: THREE.Quaternion
    fromScale: number
    elapsed: number
  } | null = null

  // 复用的临时对象,避免每帧 new
  const _tmpPos = new THREE.Vector3()
  const _tmpQuat = new THREE.Quaternion()
  const _tmpUp = new THREE.Vector3()
  const _tmpForward = new THREE.Vector3()

  /**
   * 算出指定姿态【当前一帧】的目标 (pos, quat, scale)。
   * hud 模式依赖 cameraRef —— 没注入就退化成 upright,避免崩溃。
   */
  function targetPose(pose: ScorePose): {
    pos: THREE.Vector3
    quat: THREE.Quaternion
    scale: number
  } {
    if (pose === 'flat') {
      return { pos: FLAT_POS, quat: FLAT_QUAT, scale: 1 }
    }
    if (pose === 'hud' && cameraRef !== null) {
      // 相机前方 HUD_FORWARD 米 + 相机 up 抬 HUD_UP 米。
      // 从相机的世界矩阵直接取 forward / up,避免依赖 camera.lookAt 的副作用。
      cameraRef.getWorldDirection(_tmpForward) // 单位向量,指向相机看的方向
      _tmpUp.set(0, 1, 0).applyQuaternion(cameraRef.quaternion) // 相机局部 up → 世界
      _tmpPos
        .copy(cameraRef.position)
        .addScaledVector(_tmpForward, HUD_FORWARD)
        .addScaledVector(_tmpUp, HUD_UP)
      // billboard:朝向直接抄相机 —— 这样字面正对相机
      _tmpQuat.copy(cameraRef.quaternion)
      return { pos: _tmpPos, quat: _tmpQuat, scale: HUD_SCALE }
    }
    return { pos: UPRIGHT_POS, quat: UPRIGHT_QUAT, scale: 1 }
  }

  function centerGeometryX(geo: TextGeometry) {
    geo.computeBoundingBox()
    const bbox = geo.boundingBox!
    const xCenter = (bbox.min.x + bbox.max.x) / 2
    geo.translate(-xCenter, 0, 0)
  }

  function regenerate() {
    geometry.dispose()
    geometry = new TextGeometry(String(value), { font, ...TEXT_GEOMETRY_OPTIONS })
    centerGeometryX(geometry)
    mesh.geometry = geometry
    dirty = false
  }

  return {
    mesh,
    addOne() {
      value += 1
      dirty = true
      // 动效 6:加分弹跳 —— 只在【稳态 upright/flat】下播。
      // 跳过的情形:
      //   · 正在过渡(poseTransition !== null):scale 被 lerp 写,pop 会被冲掉
      //   · hud 模式:每帧 mesh.scale.setScalar(target.scale) 强行写,pop 同样会被冲掉
      // 这种时候本来玩家就在看视觉变化(过渡飞 / 跟着相机),数字 +1 已经够明显
      if (poseTransition === null && currentPose !== 'hud') {
        gsap.fromTo(
          mesh.scale,
          { x: SCORE_POP.peak, y: SCORE_POP.peak, z: SCORE_POP.peak },
          {
            x: 1, y: 1, z: 1,
            duration: SCORE_POP.duration,
            ease: SCORE_POP.ease,
            overwrite: 'auto',
          },
        )
      }
    },
    reset() {
      value = 0
      dirty = true
    },
    update(dt = 0) {
      if (dirty) regenerate()

      // 终点姿态每帧实时算 —— hud 终点跟着相机走,upright/flat 是常量
      const target = targetPose(currentPose)

      if (poseTransition !== null) {
        poseTransition.elapsed += dt
        const t = smoothstep(poseTransition.elapsed / POSE_TRANSITION_DURATION)
        mesh.position.lerpVectors(poseTransition.fromPos, target.pos, t)
        mesh.quaternion.slerpQuaternions(poseTransition.fromQuat, target.quat, t)
        const s = THREE.MathUtils.lerp(poseTransition.fromScale, target.scale, t)
        mesh.scale.setScalar(s)
        if (poseTransition.elapsed >= POSE_TRANSITION_DURATION) {
          poseTransition = null
        }
      } else if (currentPose === 'hud') {
        // 稳态 hud:相机在动,文字必须每帧跟着重新摆位 + billboard
        mesh.position.copy(target.pos)
        mesh.quaternion.copy(target.quat)
        mesh.scale.setScalar(target.scale)
      }
      // 稳态 upright / flat 不需要每帧更新,姿态过渡完就静止了
    },
    value: () => value,
    setPose(pose: ScorePose) {
      if (pose === currentPose && poseTransition === null) return
      currentPose = pose
      // 起点 = 当前 mesh 的实际姿态(可能正在上一次过渡半路上)
      poseTransition = {
        fromPos: mesh.position.clone(),
        fromQuat: mesh.quaternion.clone(),
        fromScale: mesh.scale.x,
        elapsed: 0,
      }
    },
    setCamera(camera: THREE.PerspectiveCamera) {
      cameraRef = camera
    },
  }
}
