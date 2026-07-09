// effects.ts · GSAP 反馈动效的【集中配置】 + 几个复用 helper
// -----------------------------------------------------------------------------
// 设计动机:把所有动效参数(duration / ease / peak 值等)从【实现散落各处】
// 抽到一个文件,跟 `theme.ts` / `speed.ts` 同款思路 —— 参数集中,实现就近。
//
// 跟原项目 `src/Data.ts.#gsap` 的对应关系:
//
//   原 Data.ts.#gsap.entity.in    → ENTITY_IN
//   原 Data.ts.#gsap.entity.out   → ENTITY_OUT
//   原 Data.ts.#gsap.snake.eatWave → SNAKE_EAT_WAVE
//
// step-15 在原项目基础上【激活 Entity.in/out 死代码】 + 补两个原项目没接的:
//   FOOD_RELOCATE :食物换位时旧位置缩 + 新位置弹出(原项目瞬间移动)
//   SCORE_POP     :加分时计分牌轻微弹跳(原项目数字直接刷新)
//
// 为什么不把动效全压进一个 effects.ts 集中【实现】?
//   · 动效跟它所属的实体绑定很紧 —— 比如 eatWave 要遍历蛇身链表节点,
//     这种"链表内部知识"放到 effects.ts 反而泄露
//   · 原项目的拆分(参数集中 + 实现就近)是合理的,直接照抄
// -----------------------------------------------------------------------------

import gsap from 'gsap'

// ============================================================================
// 入场 / 出场弹性 —— Entity 基类那一族
// ============================================================================
//
// 视觉:scale 从 0 弹到 1(in),或从 1 弹回 0(out)。
// 用的是 GSAP 的 elastic.out(amplitude, period):
//   · amplitude 1.5 = 反弹幅度较大,有"砰"一下的感觉
//   · period 0.5   = 反弹周期较短,弹个 2-3 下就稳住
//
// 用法:
//   gsap.from(mesh.scale, ENTITY_IN)   // 入场:scale 从 (0,0,0) → (1,1,1)
//   gsap.to(mesh.scale, ENTITY_OUT)    // 出场:scale 从当前 → (0,0,0)
//
// from() 把 mesh.scale 临时置 0,然后 tween 到当前实际值。to() 反过来。

export const ENTITY_IN = {
  duration: 2,
  x: 0,
  y: 0,
  z: 0,
  ease: 'elastic.out(1.5, 0.5)',
} as const

export const ENTITY_OUT = {
  duration: 1.5,
  x: 0,
  y: 0,
  z: 0,
  ease: 'elastic.out(1.5, 0.5)',
} as const

// ============================================================================
// 吃食物波浪 —— 蛇头吃到食物时,从头往尾每节延迟一点弹一下
// ============================================================================
//
// 视觉:
//   · 蛇身每个节点 scale 弹一下(1 → peak → 1),back.out(2) ease 让"超调"明显
//   · 同时材质 emissiveIntensity 闪一下(基础值 → peak → 基础值)
//   · 节与节之间错开 staggerPerNode 秒,看起来像【波浪从头扩散到尾】
//
// 关键参数:
//   · staggerPerNode 0.06s:60ms 一节,5 节差 300ms,既能看清扩散又不会拖沓
//   · scale peak 1.25:不夸张,跟蛇身原本 0.8 立方体比正好"鼓"
//   · emissive peak 0.6:够亮但不刺眼,在所有主题下都能识别

export const SNAKE_EAT_WAVE = {
  staggerPerNode: 0.06,
  scale: {
    peak: 1.25,
    duration: 0.12,
    ease: 'back.out(2)',
  },
  emissive: {
    peak: 0.6,
    duration: 0.12,
    ease: 'sine.out',
  },
} as const

// ============================================================================
// 食物换位 —— 旧位置 scale 缩到 0,新位置从 0 弹出
// ============================================================================
//
// 原项目 food.randomMove() 就是 mesh.position 瞬间换 —— 没有过渡。
// 这里把它做成"缩走 + 弹来"两段,中间立刻搬位置 —— 玩家会清楚地看到:
//   1. 老位置的食物收缩消失
//   2. 新位置的食物弹出
//
// 用 gsap.timeline 把两段串起来,中间用 onComplete 切位置。

export const FOOD_RELOCATE = {
  /** 收缩段 —— 老位置 scale 1 → 0 */
  shrink: {
    duration: 0.18,
    scale: 0,
    ease: 'back.in(1.4)',
  },
  /** 弹出段 —— 新位置 scale 0 → 1 */
  pop: {
    duration: 0.4,
    scale: 1,
    ease: 'back.out(2.2)',
  },
} as const

// ============================================================================
// 分数 +1 弹跳 —— 计分牌轻微 scale pop
// ============================================================================
//
// 视觉:从 1 → 1.2 → 1,持续 0.3s。比"吃食物波浪"温和,因为计分牌位置远,
// 不应该过度抢镜。peak 1.2 是反复试出来的甜区。
//
// 注意:计分牌在 step-13 的 hud 模式下每帧重写 scale (跟相机),那种情况下
// pop 没意义 —— 我们只在【非 hud 模式】下播这段动画。判定写在 score.ts 里。

export const SCORE_POP = {
  duration: 0.3,
  peak: 1.2,
  ease: 'back.out(3)',
} as const

// ============================================================================
// 障碍物批量入场 —— regenerate 时所有 Tree/Rock/Flower 一起出现的错落弹出
// ============================================================================
//
// 原 Entity.in 已经能让单个 mesh 弹出,但批量出现时整齐划一不好看。
// 加一个随机 0~stagger 秒延迟,让一片障碍物【参差出现】 —— 更像"自然界本来就在那里"。

export const OBSTACLE_BATCH_IN = {
  /** 单个障碍物的入场 = 复用 ENTITY_IN,但 duration 砍半,免得开局太久看不见 */
  in: {
    duration: 1,
    x: 0,
    y: 0,
    z: 0,
    ease: 'elastic.out(1.4, 0.6)',
  },
  /** 整批的随机延迟最大值 —— 实际每个障碍 delay = Math.random() * stagger */
  stagger: 0.5,
} as const

// ============================================================================
// Helpers
// ============================================================================

/**
 * 取消一组 target 上正在进行的 tween —— 用于死亡 / 重置时,避免之前还在
 * 播的 eat-wave / 入场弹性继续把 scale 拽来拽去,产生跟新动画的冲突。
 *
 * 包成 helper 是因为典型用法是【一次清多个】 —— 蛇全身节点 + 它们的材质。
 */
export function killTweensOf(...targets: unknown[]): void {
  for (const t of targets) {
    if (t !== null && t !== undefined) gsap.killTweensOf(t)
  }
}

/**
 * 重新导出 gsap 给各实现模块用 —— 它们 import 时只 import 这个文件,
 * 不直接 import 'gsap'。好处:未来想换库 / 加 wrapper,只有这一个文件改。
 */
export { gsap }
