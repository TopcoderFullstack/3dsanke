# Step 16 · 天气系统:太阳 / 云 / 雨

> **这一步做什么**:把"天空"从一片静态背景升级成会动的天气系统:
>
>   - **太阳** 沿斜轨东升西落,2 分钟一个周期,带动场景阴影实时移动
>   - **云** 一直在天上飘,统一【风向】(东偏南风),每朵云速度不同
>   - **雨** 每个昼夜周期 25% 概率下一场,持续 20~30 秒
>   - **多云联动**:雨来时云变多 + 已有云变黑 + 环境光变暗,雨停反向
>
> **运行后你能看到**:慢慢转动的太阳投出实时的阴影,云慢慢飘过棋盘,
> 偶尔(平均每 8 分钟一次)开始下雨 —— 那时整个天空会暗下来,雨丝从天而降,
> 持续 20-30 秒后回归晴天。

## 设计骨架

### 1. 模块拆分

| 文件 | 职责 | 依赖 |
|---|---|---|
| [sun.ts](src/sun.ts) | 太阳 mesh(核心 + 光晕)+ 斜轨道运动 + 同步 directional light | lighting |
| [clouds.ts](src/clouds.ts) | 云团 mesh 集合 + 风向 + 速度差异 + 增减 API + setDarkness | — |
| [rain.ts](src/rain.ts) | LineSegments 雨丝 + 启停 + wrap-around | — |
| [weather.ts](src/weather.ts) | 天气状态机:晴/雨切换 + 联动 clouds/rain/ambient | clouds + rain + ambient |

main.ts 只负责【接线】 + 在 animate 里调每个模块的 update。

### 2. 太阳轨道

斜半圆,从棋盘东南角 (+X +Z) 升起,过天顶(y = 16),落到西北 (-X -Z)。
```
y = sin(t·π) · TOP_Y          (t ∈ [0, 1] 一个周期)
x = cos(t·π) · ORBIT_RADIUS / √2 + center.x
z = cos(t·π) · ORBIT_RADIUS / √2 + center.z
```

t = 0 是日出,t = 0.5 是正午,t = 1 是日落。再下个周期太阳又从 t = 0 开始。

每帧 `sun.update(elapsed)` 算 t、设位置,同时把 `lighting.directional.position`
copy 过去 —— **场景里所有物体的阴影会跟着太阳实时移动**。

### 3. 云的飘动

全场云**共享**一个风向单位向量 `(1, 0, 0.3).normalize()` —— 东偏南方向。
每朵云有自己的 `speedMul ∈ [0.5, 1.5]`,让快慢错落,看着自然。

云飘出 `CLOUD_HALF_EXTENT`(棋盘半边长)以外 → 从对面 wrap 回来,云永远在视野里。

每朵云 = `THREE.Group` 包 3-5 个白色球(`SphereGeometry`),不规则堆叠。
每朵云用【独立的 material 实例】 —— 这样 setDarkness 能让单朵云独立变色。

### 4. 雨的实现:LineSegments

1000 条雨丝,每条 = 2 个顶点(上 + 下)的短线段(`THREE.LineSegments`)。
`LineBasicMaterial` 半透明亮蓝白。每帧把所有顶点 y 减少(速度 18 单位/秒,
±4 随机扰动),落到地面就 wrap 到顶部 + 重置 xz —— 视觉上是【无限密集】的雨。

为什么不用 Points:Points 只能画圆点,没有"雨丝方向感"。

`mesh.frustumCulled = false` —— 雨丝覆盖大区域,bbox 计算不值得。

### 5. 天气状态机

```
       ┌──────────────────────────────────┐
       │ 每周期翻越点:roll 25% 概率       │
       │                                  ▼
   clear ─────────────────────────────► rainy
       ▲                                  │
       │  rainy 持续 20-30s 后回去        │
       └──────────────────────────────────┘
```

进入 rainy 时同时触发:
  - `rain.start()`
  - `clouds.addClouds(5)` 加 5 朵
  - `clouds.setDarkness(0 → 1)` —— 1.5s gsap 过渡到深灰
  - `ambient.intensity 0.75 → 0.4` —— 同步 gsap 过渡变暗

退出 rainy 时反向。

**周期翻越**用 `sun.getCycleProgress()` 比上一帧小这个简单条件判定,
跟太阳天然同步。

### 6. gsap 过渡

`clouds.setDarkness` 是函数不是属性,gsap 不能直接 tween。用一个中转状态对象:

```ts
const darkenState = { t: 0 }
gsap.to(darkenState, {
  t: 1,
  duration: 1.5,
  ease: 'sine.inOut',
  onUpdate: () => clouds.setDarkness(darkenState.t),
})
```

这是 gsap 给任意状态加过渡的通用套路。

## 拖拽功能去掉了

step-15 之前太阳可以鼠标拖动(`sun-drag.ts`)。step-16 太阳要自动走,
拖拽就矛盾了,所以彻底删掉。`main.ts` 也不再需要 `controls` 引用做 raycaster。

## 运行

```bash
pnpm install
pnpm dev
```

启动后立刻能看到:
  - 太阳从东南升起(已经在轨道上某个 t 位置,看启动时机)
  - 5 朵云在飘,方向一致速度不同
  - 蛇 / 食物 / 障碍物 / 镜头模式 / 调速 / GSAP 动效全部保留

等 1~2 个昼夜周期,大概率能遇到一场雨。

## 留给下一步的问题

碰撞检测散落在 snake、obstacles、food 几个文件里,每帧都遍历整张地图。
提炼成 `CollisionSpace`,用 `Map` 做 O(1) 查找。

→ Step 17 · 重构①:CollisionSpace(规划中)
