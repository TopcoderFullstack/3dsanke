// snake.ts · 长身跟随 + 头进尾出 + 身体雕刻 + 自撞检测 + 180° 反转保护
// -----------------------------------------------------------------------------
// 这一步把"单节蛇头"扩展成"真正的蛇"。两个大变化：
//
//   1. 用【双向链表】LinkedList 存所有节点。
//      head 节点 = 蛇头，tail 节点 = 蛇尾。
//      每个 tick：链表头 prepend 一个新节点(头进)，链表尾 removeTail 一个节点
//      (尾出)，链表大小不变 —— 这就是"蛇在走"。
//
//   2. 三种节点【雕刻】：
//        头     = 头体 + 双眼 + 嘴 + 方向尾   (脸 + 来路指示)
//        身体   = 头体 + 方向尾              (来路指示)
//        最后一节 = 头体                     (没有"下一格"，所以不画方向尾)
//      切主题时所有节点共享同一份材质，主题事件触发只跑一次 .color.set()。
//
// 新增的两个保护：
//   - 自撞检测：tick 时如果新头位置已经被【非尾节点】占着 → dead
//     (尾节点这格本 tick 就要消失，所以不算撞)
//   - 180° 反转保护：键盘按到与当前方向完全相反的键就忽略，避免一秒撞自己
//
// 状态归属：所有蛇相关的状态(链表、方向、起点、运动状态)封装在 createSnake
// 内部。main.ts 只看 head Group(已经过时的命名，现在含整条蛇)、tick / reset。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { GRID_SIZE, cellToWorldX, cellToWorldZ } from './grid'
import { createThemedMaterial } from './material-factory'
import { colors } from './theme'
import type { GridDirection } from './camera-direction'
import { LinkedList, type ListNode } from './linked-list'
import type { Obstacles } from './obstacles'
import type { Food } from './food'
import { createFlowerGroup, type FlowerGroup } from './flower-group'
import { gsap, killTweensOf, ENTITY_IN, ENTITY_OUT, SNAKE_EAT_WAVE } from './effects'

// 蛇头【前方】这么多格不允许放障碍 —— 避免开局就堵死
const SPAWN_CLEARANCE = 5

type Direction = GridDirection

const INITIAL_DIRECTION: Direction = { dCol: +1, dRow: 0 }
const INITIAL_BODY_LENGTH = 3 // 头 + 2 节身体，照原项目设置

// 每个节点的状态。mesh 通过 attachDirectionTail 字段记录"它现在有没有方向尾"
// —— 因为"成为新尾"或"新尾变非尾"时需要动态加 / 减方向尾 mesh。
type SnakeNode = {
  col: number
  row: number
  direction: Direction
  mesh: THREE.Group
  directionTailMesh: THREE.Mesh | null // null 表示当前不带方向尾
}

// ============================================================================
// 几何：所有节点共用同一份 geometry 缓存，节省内存。
// 材质在 createSnake 里建一次共享，主题切换时只跑 3 次 .color.set()，与蛇身
// 长度无关。
// ============================================================================
const HEAD_BODY_GEO = new RoundedBoxGeometry(0.8, 0.8, 0.8, 5, 0.1)
const DIRECTION_TAIL_GEO = new RoundedBoxGeometry(0.1, 0.85, 0.85, 5, 0.1)
const MOUTH_GEO = new RoundedBoxGeometry(0.9, 0.1, 0.5, 5, 0.1)
const EYE_GEO = new THREE.SphereGeometry(0.2, 10, 10)

// scene 用于本模块自己 add/remove 节点 mesh
// obstacles 用于 tick 时查询"新头位置是不是障碍物" → 撞了就死
// food 用于 tick 时查询"新头位置是不是食物" → 吃了 (蛇变长 + main 协调食物搬位)
// (按键 → 方向翻译现在由 main 用 camera 完成,再调 requestDirectionChange,
//  所以 snake 自己不再需要 camera。)
export function createSnake(scene: THREE.Scene, obstacles: Obstacles, food: Food) {
  // ---- 共享材质：所有节点复用同一份，主题切换时一次到位 -------------------
  //
  // step-15 给 body material 加上 emissive(用蛇身色) + emissiveIntensity 0 —— 默认
  // 不发光,跟 step-12 视觉一致。吃食物波浪时 gsap 临时把 emissiveIntensity 拉到
  // SNAKE_EAT_WAVE.emissive.peak,yoyo 一下回 0。
  // 因为 material 共享,所有节点会【同时】闪光 —— 跟"按节延迟"的 scale 波浪
  // 配合,综合效果仍然清晰:scale 错开 = 波浪扩散,emissive 同闪 = 整条都被点亮。
  const bodyMaterial = createThemedMaterial(THREE.MeshStandardMaterial, () => ({
    color: colors().snakeColor,
    emissive: colors().snakeColor,
    emissiveIntensity: 0,
    flatShading: true,
  }))
  const mouthMaterial = createThemedMaterial(THREE.MeshStandardMaterial, () => ({
    color: colors().mouthColor,
  }))
  const directionTailMaterial = createThemedMaterial(
    THREE.MeshStandardMaterial,
    () => ({ color: colors().directionColor }),
  )
  // 眼白/瞳孔不接主题，永远是白底黑瞳
  const eyeWhiteMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff })
  const eyeHoleMaterial = new THREE.MeshStandardMaterial({ color: 0x333333 })

  // 【当前头节点上挂的小花】—— 每次造新头时刷新这个引用,旧的随着旧头降级为身体
  // 时被丢弃(没有 update 调用就不会动了,也不会泄漏 —— mesh 跟着旧头 group 销毁)。
  // 暴露 updateHeadFlower 给 main.ts 每帧调,让花瓣绕动。
  let currentHeadFlower: FlowerGroup | null = null

  // ---- 构造单个节点的 mesh ----------------------------------------------
  // isHead: true 才装眼睛和嘴 + 头顶小花
  // withDirectionTail: true 才装屁股那片方向尾
  // playInAnimation: 创建后是否立即播一次入场弹性(scale 0 → 1)。
  //   【默认 false】 —— 因为 tick 时每格都会重建蛇头 mesh,如果默认 true 会让
  //   蛇头每走一格都"弹一下",视觉嘈杂且动画会跨格子。
  //   只有【开局/重置时建初始三节】这种"真有节点被创造出来"的场景才显式传 true。
  function createNodeMesh(opts: {
    isHead: boolean
    withDirectionTail: boolean
    playInAnimation?: boolean
  }) {
    const group = new THREE.Group()

    // 头体：所有节点都有
    const body = new THREE.Mesh(HEAD_BODY_GEO, bodyMaterial)
    body.castShadow = true
    group.add(body)

    if (opts.isHead) {
      // 左右眼 + 瞳孔
      for (const xSign of [+1, -1] as const) {
        const eye = new THREE.Mesh(EYE_GEO, eyeWhiteMaterial)
        eye.scale.x = 0.1
        eye.position.set(0.4 * xSign, 0.12, -0.1)

        const hole = new THREE.Mesh(EYE_GEO, eyeHoleMaterial)
        hole.position.x = xSign > 0 ? 0.5 : -0.5
        hole.scale.set(1, 0.6, 0.6)
        eye.add(hole)

        group.add(eye)
      }

      // 嘴
      const mouth = new THREE.Mesh(MOUTH_GEO, mouthMaterial)
      mouth.rotation.x = -Math.PI * 0.01
      mouth.position.set(0, -0.19, 0.23)
      group.add(mouth)

      // 头顶小花 —— FlowerGroup 缩到 0.2,挂在头顶 y=0.8 处
      // 原项目 src/Snake.ts:#createSnakeFlower 就是这么做的
      const headFlower = createFlowerGroup()
      headFlower.mesh.scale.set(0.2, 0.2, 0.2)
      headFlower.mesh.position.set(0, 0.8, 0)
      group.add(headFlower.mesh)
      // 替换"当前头小花"引用 —— 旧的从此不再 update,跟着旧头 group 一起被丢
      currentHeadFlower = headFlower
    }

    let directionTailMesh: THREE.Mesh | null = null
    if (opts.withDirectionTail) {
      directionTailMesh = new THREE.Mesh(DIRECTION_TAIL_GEO, directionTailMaterial)
      directionTailMesh.position.set(0, 0.1, -0.5)
      group.add(directionTailMesh)
    }

    // 动效 2:入场弹性 —— 新节点 scale 从 0 弹到 1。
    // gsap.from 会把当前 scale 临时设到 ENTITY_IN.x/y/z (= 0),然后 tween 回当前
    // 实际值(= 1)。所以视觉上是【砰一下冒出来】。
    //
    // 【固定 2 秒】 —— 跟原项目一致,不随档位变化。开局/重置时玩家本来就在
    // 看场景,慢档下 2s 弹性显得更优雅,快档下虽然会跨几个 tick,但开局玩家
    // 还没按键,不会有视觉冲突。
    if (opts.playInAnimation === true) {
      gsap.from(group.scale, ENTITY_IN)
    }

    return { group, directionTailMesh }
  }

  // 把方向尾【去掉】。用在：旧倒数第二节升级为新尾巴时。
  // (反向操作"动态加方向尾"在 step-12 吃食物变长时会用到，这里先不写。)
  function detachDirectionTail(node: SnakeNode) {
    if (node.directionTailMesh === null) return
    node.mesh.remove(node.directionTailMesh)
    node.directionTailMesh = null
  }

  // ---- 同步一个节点的 mesh：根据 col/row/direction 摆位 + 朝向 ----------
  function syncNodeTransform(node: SnakeNode) {
    node.mesh.position.set(cellToWorldX(node.col), 0.4, cellToWorldZ(node.row))
    node.mesh.lookAt(
      node.mesh.position.x + node.direction.dCol,
      node.mesh.position.y,
      node.mesh.position.z + node.direction.dRow,
    )
  }

  // === 状态 ================================================================
  const body = new LinkedList<SnakeNode>()
  let direction: Direction = { ...INITIAL_DIRECTION }
  let pendingDirection: Direction = { ...INITIAL_DIRECTION }
  let moved = false

  // 暴露给 main.ts 的容器 —— 用一个 Group 是为了让 main.ts 一行
  // scene.add(snake.container) 就能放入所有节点。
  const container = new THREE.Group()
  scene.add(container)

  // ---- 创建链表的初始状态：起点 + 朝右 + 3 节 -----------------------------
  function createInitialBody() {
    const startCol = Math.floor(GRID_SIZE / 2)
    const startRow = Math.floor(GRID_SIZE / 2)

    // 头节点 —— 开局这一节要播入场动画(playInAnimation: true)
    const headData: SnakeNode = (() => {
      const { group, directionTailMesh } = createNodeMesh({
        isHead: true,
        withDirectionTail: true,
        playInAnimation: true,
      })
      container.add(group)
      return {
        col: startCol,
        row: startRow,
        direction: { ...INITIAL_DIRECTION },
        mesh: group,
        directionTailMesh,
      }
    })()
    body.append(headData)
    syncNodeTransform(headData)

    // 其余节点：沿当前方向【反方向】依次摆下去
    // 最后一节(尾巴)不带方向尾，其余带
    // 这些也是开局/reset 时新生节点 —— 都要播入场动画
    for (let i = 1; i < INITIAL_BODY_LENGTH; i++) {
      const isLast = i === INITIAL_BODY_LENGTH - 1
      const { group, directionTailMesh } = createNodeMesh({
        isHead: false,
        withDirectionTail: !isLast,
        playInAnimation: true,
      })
      container.add(group)

      const node: SnakeNode = {
        col: startCol - i * INITIAL_DIRECTION.dCol,
        row: startRow - i * INITIAL_DIRECTION.dRow,
        direction: { ...INITIAL_DIRECTION },
        mesh: group,
        directionTailMesh,
      }
      body.append(node)
      syncNodeTransform(node)
    }
  }
  createInitialBody()

  // ---- 动效 1:吃食物波浪 ------------------------------------------------
  // 从蛇头开始,沿链表【按节延迟 stagger 秒】给每个 group.scale 弹一下,同时
  // body material 的 emissiveIntensity 闪一下。视觉:
  //   · scale 错开 = 波浪从头扩散到尾(每节 1 → 1.25 → 1, back.out 超调)
  //   · emissive 同闪 = 整条蛇被一瞬间点亮再回到默认(0 → peak → 0)
  //
  // 【固定时长】 —— 不跟着 tick 节拍变化。吃食物是【事件级反馈】,在任何档位
  // 下都用同样的视觉节奏(总时长约 0.36s = 0.06 stagger × 4 + 0.12 duration),
  // 玩家会被波浪短暂吸引,不去注意它跨了几个格子。60ms 快档下波浪能跨 6 个 tick
  // —— 没关系,它就是奖励反馈。
  //
  // overwrite: 'auto' —— 玩家极速吃两个食物不会让 scale 残留 1.25 不复位。
  function playEatWave() {
    const { staggerPerNode, scale, emissive } = SNAKE_EAT_WAVE

    // emissive 共享 material,只播一次(整条同闪)
    gsap.to(bodyMaterial, {
      emissiveIntensity: emissive.peak,
      duration: emissive.duration,
      ease: emissive.ease,
      yoyo: true,
      repeat: 1,
      overwrite: 'auto',
    })

    // scale 每节独立 + 按位置延迟
    let cursor: ListNode<SnakeNode> | null = body.head
    let i = 0
    while (cursor !== null) {
      gsap.to(cursor.data.mesh.scale, {
        x: scale.peak,
        y: scale.peak,
        z: scale.peak,
        duration: scale.duration,
        ease: scale.ease,
        yoyo: true,
        repeat: 1,
        delay: i * staggerPerNode,
        overwrite: 'auto',
      })
      cursor = cursor.next
      i++
    }
  }

  // ---- 键盘 -------------------------------------------------------------
  // --- 方向变更入口:由 main.ts 调用 ----------------------------------------
  // main 监听键盘 + 翻译"画面相对方向"+ 调这个方法。返回 true 表示方向真的
  // 变了 —— main 收到后立即触发一次 tick,实现"按键即响应"。
  function requestDirectionChange(want: Direction): boolean {
    if (want.dCol === direction.dCol && want.dRow === direction.dRow) return false
    if (want.dCol === -direction.dCol && want.dRow === -direction.dRow) return false
    pendingDirection = want
    moved = true
    return true
  }

  // ---- tick：头进尾出(吃食物时尾不出 → 蛇变长) -------------------------
  function tick(): { dead: boolean; ate: boolean } {
    // 1. 固化方向意图
    direction = pendingDirection

    // 2. 算新头位置 —— 【穿墙】用模运算回环。+GRID_SIZE 防 -1 % N = -1
    const oldHead = body.head!.data // 链表初始非空
    const newCol = (oldHead.col + direction.dCol + GRID_SIZE) % GRID_SIZE
    const newRow = (oldHead.row + direction.dRow + GRID_SIZE) % GRID_SIZE

    // 3. 障碍物碰撞 → 死
    if (obstacles.wouldCollideAt(newCol, newRow)) {
      return { dead: true, ate: false }
    }

    // 4. 是不是吃到食物?(只是查询,不立刻搬走;搬走由 main 协调)
    const ate = food.wouldEatAt(newCol, newRow)

    // 5. 自撞检测
    //    遍历从【第二节】开始的所有节点。
    //    【跳过最后一节】 —— 它本 tick 就要消失,新头走到它的格子上不算撞。
    //    【但如果吃到食物,尾不会消失】 —— 这时尾节点也要纳入检测。
    //    ate 时把 tailGuard 设为 null(等同于不跳过任何节点)
    let cursor: ListNode<SnakeNode> | null = body.head!.next
    const tailGuard = ate ? null : body.tail
    while (cursor !== null && cursor !== tailGuard) {
      if (cursor.data.col === newCol && cursor.data.row === newRow) {
        return { dead: true, ate: false }
      }
      cursor = cursor.next
    }

    // 5. 头进：旧头降级为身体 + 创建新头节点
    //
    //    旧头节点身上有眼睛/嘴，现在它不再是头了，需要"脱去这张脸"。
    //    最简单的做法是【整个 mesh 重建】 —— 反正几何和材质都共享，
    //    新建一个只有头体+方向尾的 Group 几乎零开销，比 remove 子物体清晰。
    //
    //    a. 把旧头的 mesh 换成"身体节点" mesh，位置/方向沿用它原来的
    container.remove(oldHead.mesh)
    // 默认 playInAnimation = false —— 这是"旧头降级为身体",
    // 玩家视觉是【头变成身体】,不是新节点冒出。
    const newOldHeadMeshes = createNodeMesh({
      isHead: false,
      withDirectionTail: true,
    })
    container.add(newOldHeadMeshes.group)
    oldHead.mesh = newOldHeadMeshes.group
    oldHead.directionTailMesh = newOldHeadMeshes.directionTailMesh
    syncNodeTransform(oldHead) // 用旧头自己保留的 col/row/direction 重新摆位

    //    b. 建新头节点 —— 同样默认不播入场。蛇走一格 = 头【挪到】下一格,
    //    不是头【冒出来】。如果每格都弹一下,动画会跨格、视觉嘈杂。
    const newHeadMeshes = createNodeMesh({ isHead: true, withDirectionTail: true })
    container.add(newHeadMeshes.group)
    const newHead: SnakeNode = {
      col: newCol,
      row: newRow,
      direction: { ...direction },
      mesh: newHeadMeshes.group,
      directionTailMesh: newHeadMeshes.directionTailMesh,
    }
    body.prepend(newHead)
    syncNodeTransform(newHead)

    // 6. 尾出 —— 【吃到食物时跳过这一步】,蛇身因此变长一节
    if (!ate) {
      const removedTail = body.removeTail()
      if (removedTail !== null) {
        container.remove(removedTail.mesh)
      }

      // 7. 新尾巴(原倒数第二节)摘掉方向尾 —— 它现在是终点了
      const newTailNode = body.tail
      if (newTailNode !== null) {
        detachDirectionTail(newTailNode.data)
      }
    }
    // 吃到食物时:旧尾仍然是尾,它本来就没方向尾,不需要处理 mesh。
    // 旧的倒数第二节仍然是非尾,它的方向尾保持不变。整条蛇外观正确,只是多了一节。

    // 动效 1:吃食物波浪 —— 整条蛇按节延迟弹一下 + emissive 闪一下
    if (ate) playEatWave()

    return { dead: false, ate }
  }

  // ---- reset：清空链表、清场景、重建初始状态 -----------------------------
  // 动效 3:死亡 / 重置退场 —— 不是【瞬间从 scene remove】,而是【scale 弹回 0】
  // 1.5 秒后再 remove。同时 killTweensOf 取消所有正在播的 eat wave / 入场动画,
  // 避免它们跟出场 tween 抢同一个 scale 字段。
  //
  // 因为 reset 之后立即 createInitialBody 会创建新蛇,出场动画用旧的 mesh 引用
  // 异步播完才 remove —— 视觉上是【旧蛇缩成一点消失】同时【新蛇弹出来】,
  // 两段同时发生,刚好填补"游戏重开"的过渡感。
  function reset() {
    // 给旧蛇身的每个节点播出场动画 + 杀掉它身上正在播的别的 tween
    body.forEach((node) => {
      killTweensOf(node.mesh.scale)
      // 拷一份 mesh 引用到闭包 —— 因为下面 body.clear() 之后链表节点就不再持有了
      const meshToRemove = node.mesh
      gsap.to(meshToRemove.scale, {
        ...ENTITY_OUT,
        onComplete: () => container.remove(meshToRemove),
        overwrite: 'auto',
      })
    })
    // 也清掉共享 body material 的 emissive tween,避免新蛇带着残留的 emissiveIntensity
    killTweensOf(bodyMaterial)
    bodyMaterial.emissiveIntensity = 0

    body.clear()

    // 状态归零
    direction = { ...INITIAL_DIRECTION }
    pendingDirection = { ...INITIAL_DIRECTION }
    moved = false

    // 重建初始 3 节
    createInitialBody()
  }

  // ---- 给 obstacles 用：返回"障碍不能放"的判定函数 -----------------------
  // 不能放的格子 = 蛇身全部当前位置 + 蛇头【前方】SPAWN_CLEARANCE 格
  //
  // 蛇头前方 5 格也避开，避免"开局蛇头直接撞死"的尴尬。前方走过会环绕的话
  // 还要考虑穿墙后落在哪 —— 用模运算就好。
  function isCellForbidden(col: number, row: number): boolean {
    // 蛇身节点
    for (const node of body) {
      if (node.col === col && node.row === row) return true
    }
    // 蛇头前方 SPAWN_CLEARANCE 格(沿当前 direction，含穿墙)
    // 用大数 + GRID_SIZE 兜底负数：+ GRID_SIZE * SPAWN_CLEARANCE 一定 ≥ 0
    const head = body.head!.data
    const safeOffset = GRID_SIZE * SPAWN_CLEARANCE
    for (let step = 1; step <= SPAWN_CLEARANCE; step++) {
      const fc = (head.col + direction.dCol * step + safeOffset) % GRID_SIZE
      const fr = (head.row + direction.dRow * step + safeOffset) % GRID_SIZE
      if (fc === col && fr === row) return true
    }
    return false
  }

  return {
    container,
    tick,
    reset,
    hasMoved: () => moved,
    isCellForbidden,
    requestDirectionChange,
    /** 每帧调:让蛇头上的小花花瓣绕动 */
    updateHeadFlower: (elapsedTime: number) => {
      currentHeadFlower?.update(elapsedTime)
    },
    /**
     * 蛇头当前姿态(世界坐标 + 朝向单位向量),给跟随相机用。
     * dirX/dirZ 是 ±1 / 0 的格子方向,可以直接当成世界 XZ 平面单位向量用 —— 因为
     * cellToWorldX/Z 都是恒等映射,所以"+1 col" 在世界里就是 "+1 x"。
     */
    getHead(): { x: number; z: number; dirX: number; dirZ: number } {
      const h = body.head!.data
      return {
        x: cellToWorldX(h.col),
        z: cellToWorldZ(h.row),
        dirX: direction.dCol,
        dirZ: direction.dRow,
      }
    },
  }
}

export type Snake = ReturnType<typeof createSnake>
