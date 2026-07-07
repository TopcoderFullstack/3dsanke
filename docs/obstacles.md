# 障碍物设计:石头、树、随机摆放

这份文档梳理 step-10 里**障碍物系统**的完整设计。它回答三件事:

- **为什么**这样切分(职责、命名、文件边界)
- **怎么**实现(几何、雕刻、随机化、放置)
- **踩过哪些坑**(顶点扰动碎裂、看不见的撞墙)

涉及的文件:
- [`src/rock.ts`](../src/rock.ts) — 石头 mesh 工厂
- [`src/tree.ts`](../src/tree.ts) — 树 mesh 工厂
- [`src/obstacles.ts`](../src/obstacles.ts) — 随机摆放 + 碰撞查询
- [`src/snake.ts`](../src/snake.ts) — 在 tick 里查障碍碰撞、暴露"不能放"的格子
- [`src/world.ts`](../src/world.ts) — 大地板(遮挡地下部分)

---

## 1. 整体职责切分

```
            ┌─────────────────┐
            │ obstacles.ts    │  随机摆放 + wouldCollideAt 查询
            └────────┬────────┘
                     │ 用
        ┌────────────┼────────────┐
        │            │            │
        ▼            ▼            ▼
   ┌────────┐   ┌────────┐   ┌──────────────────┐
   │rock.ts │   │tree.ts │   │ snake.isCellForbidden
   └────────┘   └────────┘   │ (作为 forbidden 回调)
   mesh 工厂     mesh 工厂   └──────────────────┘
```

- **`rock.ts` / `tree.ts`** 只管"造一个石头/树 mesh",不知道棋盘也不知道蛇
- **`obstacles.ts`** 管"在哪、放多少、避开谁",**通过回调拿到"不能放"的格子**,所以它**不依赖** snake
- **`snake.ts`** 在 tick 里**反过来调** `obstacles.wouldCollideAt(col, row)` 检测撞死

这是**依赖反转** —— 避免 `obstacles ↔ snake` 循环依赖。`obstacles` 只关心"一个回调函数告诉我哪些格子不能用",至于谁定义这个回调它不在乎。

---

## 2. 雕刻设计

### 2.1 几何选择:`IcosahedronGeometry`(20 面体)

石头和树**用同一种基础几何**,这是个有意的选择:

- 20 面体本身就是粗糙、不规则的样子 —— 不需要建模软件
- 配合 `flatShading: true`,每个面平面着色,**强化"低多边形"风格**
- 只用 `geometry.scale` 改比例就能从"球状石头"变"细长针叶" —— 一种几何撑起两种物体

```ts
// 石头: 球状
new THREE.IcosahedronGeometry(0.5)

// 树: 拉成针叶状
const treeGeo = new THREE.IcosahedronGeometry(0.3)
treeGeo.scale(1, 6, 1)  // 几何级 scale, 一次性把高度拉 6 倍
```

### 2.2 雕刻参数(石头)

| 属性 | 值 | 作用 |
|---|---|---|
| `mesh.scale.x` | 0.6 ~ 1.2 | 宽度随机 |
| `mesh.scale.y` | 0.5 ~ 2.4(平方分布) | 高度随机,多矮少高 |
| `mesh.scale.z` | 0.6 ~ 1.2 | 深度随机 |
| `mesh.rotation.y` | 0 ~ 360° | 转向随机 |
| `mesh.rotation.x` | ±18°(微歪斜) | 自然感 |
| `mesh.position.y` | **-0.01** | 略低于地板,被切一刀有"扎根感" |

**关键不变量:**`scale.y 下限 0.5 × 几何半径 0.5 = 半高 0.25`,顶部 y ≥ -0.01 + 0.25 = **0.24** ≥ 0(地板)。**最矮的石头也保证露出 0.24 单位**,不会出现"完全沉地下"的看不见的撞墙。

### 2.3 雕刻参数(树)

| 属性 | 值 | 作用 |
|---|---|---|
| `geometry.scale(1, 6, 1)` | 模块加载时一次性 | 把球拉成针叶 |
| `mesh.scale.x` | 0.6 ~ 1.2 | 树底粗细 |
| `mesh.scale.y` | 0.7 ~ 1.4 | 树高 |
| `mesh.scale.z` | 0.6 ~ 1.2 | 树底粗细 |
| `mesh.rotation.y` | 0 ~ 360° | 转向随机 |
| `mesh.position.y` | **0** | 几何中心齐平地板,下半段陷地 |

树**有意陷地一半**(几何 y 范围 [-1.8, 1.8],下半段 y ∈ [-1.8, 0] 在地板下)。**依靠大地板遮挡**(见第 4 节)看不到地下部分。

### 2.4 共享 vs 独立:材质共享、几何独立

```ts
// 模块顶层:一份共享材质
const ROCK_MATERIAL = createThemedMaterial(...)

// 每次造石头:克隆基础几何,扰动顶点,共享材质
const cloned = ROCK_BASE_GEO.clone()
const geometry = jitterVertices(cloned, VERTEX_JITTER)
const mesh = new THREE.Mesh(geometry, ROCK_MATERIAL)
```

| | 共享 | 独立 |
|---|---|---|
| **几何 (geometry)** | ❌ 每个 mesh 独立 | 形状要不同,扰动得到位 |
| **材质 (material)** | ✅ 所有 mesh 共享 | 主题切换时一次 `.color.set()` 全部变色 |

为什么不全部共享几何? —— 形状不能多样。
为什么不让材质也独立? —— 主题切换时,15 个石头 + 15 棵树 = 30 次事件回调和 30 次 `.color.set()`,虽然便宜,但毫无理由。

---

## 3. 顶点扰动:让每块石头/树形状不同

### 3.1 为什么"只 scale 随机"看起来都差不多

如果所有石头共享同一份 IcosahedronGeometry,只靠 `mesh.scale` 改大小,**底层形状是同一个 20 面体**。配合 flatShading 一眼数清 20 个面,人眼立刻看出"都是同一块石头被压扁"。

要真正打破重复感,**必须改顶点位置本身**。

### 3.2 扰动算法

```ts
function jitterVertices(geo, amount) {
  // 见 3.3 的解释 - 必须先删 normal 和 uv
  geo.deleteAttribute('normal')
  geo.deleteAttribute('uv')

  // 1. 合并重复顶点 -> indexed geometry
  const indexed = mergeVertices(geo)

  // 2. 扰动每个唯一顶点
  const arr = indexed.attributes.position.array
  for (let i = 0; i < arr.length; i++) {
    arr[i] += (Math.random() - 0.5) * 2 * amount
  }

  // 3. 转回 non-indexed (让 flatShading 仍然生效)
  const result = indexed.toNonIndexed()

  // 4. 重算 face normal
  result.computeVertexNormals()

  return result
}
```

| 物体 | 扰动幅度 | 理由 |
|---|---|---|
| 石头 | ±0.075 单位(15% 半径) | 明显但不破坏多面体 |
| 树 | ±0.1 单位 | 细长轮廓需要更大扰动才看出差异 |

### 3.3 关键教训:`flatShading` 几何的扰动 = 4 个隐藏前提

刚开始我直接遍历 `IcosahedronGeometry` 的 position 数组扰动 —— **结果是"碎裂的多面体"**:石头变成几片三角形散开,树变成散落的针叶。

原因:`flatShading` 几何是 **non-indexed**:每个三角面**独立存自己的 3 个顶点**(为了每面独立的 face normal)。20 面体几何上 12 个顶点,但 position 数组里有 60 个槽 —— 同一个几何顶点被相邻 5 个面各存一份。

直接遍历扰动 = 同一个角的 5 份副本各自跑到不同位置 = 5 个面在那个角撕裂。

**正解三步走,但中间还藏着第四步**:

```
1. mergeVertices()         合并重复顶点
2. 扰动 indexed 顶点         共享的副本一起动
3. toNonIndexed()          恢复 flatShading 用的 non-indexed
4. computeVertexNormals()  扰动后法线必须重算
```

但**只这四步不够**。`mergeVertices` 通过比较顶点的**所有 attribute**(position + normal + uv)判断是否相同。`IcosahedronGeometry` 每个面有自己的 face normal,**同一个 position 的 5 份副本各有不同 normal** → `mergeVertices` 判定它们不同 → **不合并** → 撕裂依旧。

最终的**真正完整 5 步**:

```ts
// 0. 必不可少:删掉 normal 和 uv,否则 mergeVertices 是 no-op
geo.deleteAttribute('normal')
geo.deleteAttribute('uv')

// 1. 合并:60 个 position 槽 → 15 个唯一顶点(+ index 引用)
const indexed = mergeVertices(geo)

// 2. 扰动 15 个,而不是 60 个
扰动 indexed.attributes.position 的 array

// 3. 转回 non-indexed,让 flatShading 仍生效
const result = indexed.toNonIndexed()

// 4. 重算 face normal
result.computeVertexNormals()
```

这是 Three.js 低多边形雕刻的**标准模板**,几乎所有"扰动 IcosahedronGeometry/SphereGeometry 改形状"的项目都会撞这个坑。

### 3.4 内存:每个 mesh 独立 geometry 要 dispose

共享 geometry 时不用管 dispose(模块加载时建一次)。**独立 geometry 必须 dispose**,否则 `regenerate` 一遍泄漏一遍。在 [obstacles.ts](../src/obstacles.ts) 的 `regenerate` 里:

```ts
for (const o of list) {
  container.remove(o.mesh)
  ;(o.mesh as THREE.Mesh).geometry.dispose()
  // material 不要 dispose,它是共享的
}
```

---

## 4. 地下部分的遮挡

**树故意有一半几何在 y < 0**(地板下)。需要确保玩家看不见这部分。

### 4.1 大地板做遮挡

`world.ts` 里地板是一张 200×200 的 `PlaneGeometry`(MeshStandardMaterial,不透明)。棋盘 20×20 在地板正中央,**外围 90 单位的"外野"**保证从任何低角度看,地板都覆盖整个视野。

```ts
const GROUND_PLANE_SIZE = GRID_SIZE * 10  // = 200
```

### 4.2 为什么 20×20 不够

PlaneGeometry 是**无厚度的薄片**。`OrbitControls` 的 `maxPolarAngle = π/2 - 0.05` 让相机不能低到地板下方,但仍允许**几乎平视**。这时:

- 20×20 地板从侧面看是一条几乎消失的线
- 相机能从地板边缘"绕过去"看到地板背面 → 看到树根 / 石头底面

放大到 200×200 后,地板边缘在远到看不见的地方,任何低俯角度都被严严实实挡住。

### 4.3 为什么不让 PlaneGeometry 双面渲染?

`material.side = THREE.DoubleSide` 让背面也渲染,从底下也能挡住 —— 但**仍然解决不了"边缘可见"的问题**。视角接近水平时,地板**正面投影面积无限小**,几乎透明,看到对面的东西。**地板大小才是根本解法**。

---

## 5. 随机摆放规则

### 5.1 数量和类型

```ts
const total = Math.floor(Math.random() * 6) + 10  // 10 ~ 15
const type = Math.random() < 0.5 ? 'rock' : 'tree'  // 50% / 50%
```

数量照原项目设计(原项目默认 `size = Math.floor(Math.random()*6) + 10`)。

### 5.2 不能放的格子

`obstacles.regenerate(forbidden)` 接受一个 `(col, row) => boolean` 回调。`snake.isCellForbidden` 是这个回调的实际实现:

```ts
function isCellForbidden(col, row) {
  // 1. 蛇身全部当前节点
  for (const node of body) {
    if (node.col === col && node.row === row) return true
  }
  // 2. 蛇头【前方】SPAWN_CLEARANCE = 5 格(沿当前方向,含穿墙)
  const head = body.head!.data
  const safeOffset = GRID_SIZE * SPAWN_CLEARANCE
  for (let step = 1; step <= SPAWN_CLEARANCE; step++) {
    const fc = (head.col + direction.dCol * step + safeOffset) % GRID_SIZE
    const fr = (head.row + direction.dRow * step + safeOffset) % GRID_SIZE
    if (fc === col && fr === row) return true
  }
  return false
}
```

为什么蛇头前方要避开 5 格? —— **避免开局即死**。蛇默认自动前进,如果第一格前面就有树,玩家还没反应过来就撞死了。5 格相当于"开局有 5 个 tick 缓冲"。

### 5.3 防死循环

随机摆放用"试错"找位置 —— 随机一个格子 → 检查是否合法 → 不合法就再试。极端情况下(forbidden 格子太多 / 棋盘太满)可能永远找不到合法位置 → 死循环。

```ts
const maxAttempts = target * 30  // 防死循环
while (list.length < target && attempts < maxAttempts) { ... }
```

如果 30 倍尝试都放不下,就接受"实际生成数少于 target"。在 20×20 棋盘 + 蛇 10 节 + 前方 5 格的设定下,400 - 15 = 385 个合法格,放 10~15 个,**完全够用**。

### 5.4 鸡蛋问题:obstacles 和 snake 谁先创建?

- `obstacles` 第一次 `regenerate` 时要避开蛇 → 需要 snake 先存在
- `snake` tick 时要查 obstacles → 需要 obstacles 先存在

解法:**分两步构造**

```ts
// 1. 先建空 obstacles(还没 regenerate)
const obstacles = createObstacles(scene)

// 2. 建 snake,把空 obstacles 作为依赖收下(snake 的 tick 还没跑)
const snake = createSnake(camera, scene, obstacles)

// 3. 这时蛇身已经存在,触发第一次 regenerate
obstacles.regenerate(snake.isCellForbidden)
```

死亡重置时也是同样顺序:

```ts
function resetGame() {
  snake.reset()                              // 蛇先回中央
  obstacles.regenerate(snake.isCellForbidden) // 障碍按新蛇身重新摆
  // ...
}
```

---

## 6. 障碍碰撞检测:朴素遍历

```ts
function wouldCollideAt(col, row) {
  return list.some((o) => o.canCollide && o.col === col && o.row === row)
}
```

10 ~ 15 个障碍,蛇 tick 调用一次 —— 每 tick 比较 ~15 次。6 tick/秒下完全无感。

**故意不引入 `Map<"col,row", Obstacle>` 做 O(1) 查找**。这是为了 step-13 的**重构①**(把碰撞检测从分散的遍历提炼成 `CollisionSpace`)留下真实的痛点 —— 现在用朴素遍历,等 step-12 加食物、step-13 加更多死亡条件后,**散在多个文件的碰撞检测开始重复**,那时重构才有真实理由。

---

## 7. `canCollide` 字段:为未来留口子

```ts
type Obstacle = {
  col: number
  row: number
  type: 'rock' | 'tree'
  canCollide: boolean  // 这一步永远是 true
  mesh: THREE.Object3D
}
```

`canCollide` 这一步**总是 true**(石头和树都让蛇死)。但**接口已经预留**:第四幕"美术升级"会加**花**这种装饰物,`canCollide: false` —— 长在地上的花蛇可以直接踩过去。

预留比"那时再回头改"强 —— 因为 `wouldCollideAt` 里**已经在用** `o.canCollide && ...` 过滤,加新对象不会改既有代码。

---

## 8. 主题切换:石头/树跟着变色

材质来自 `createThemedMaterial(theme.rockColor / treeColor)` —— `material-factory.ts` 监听 `theme-change` 事件,切换时跑一次 `.color.set(新颜色)`。

因为**所有石头共享一份材质**(树同理),主题切换只触发 2 次 `.color.set()`(rock 一次 + tree 一次),与障碍数量无关。

如果以后障碍越来越多,这个共享设计保证主题切换永远 O(1)。

---

## 9. 这一步刻意不做的事

| 想做 | 留给 |
|---|---|
| Map<"col,row"> 加速碰撞 | step-13 重构① |
| 花(装饰、不撞死) | 第四幕美术升级 |
| 障碍物动画(摇晃、风吹) | 第四幕 GSAP 章节 |
| 障碍物自己用主题 emissive 发光 | 第四幕美术升级 |
| 多种障碍材质(原木皮、磨损石) | 第四幕美术升级 |

---

## 10. 验证清单(改这块代码时回头检查)

- [ ] 每块石头形状不一(顶点扰动生效,不是"都一样")
- [ ] 没有"碎裂的三角片"(`deleteAttribute('normal')` 没漏)
- [ ] 主题切换石头/树跟着变色(材质共享,事件订阅正常)
- [ ] 死亡重置后障碍重新随机(`regenerate` 在 `resetGame` 调到了)
- [ ] 反复死亡重开内存不涨(`geometry.dispose()` 漏没漏)
- [ ] 不会"撞到看不见的东西"(石头底部仍在地板上)
- [ ] 蛇头前方 5 格一定没障碍(`isCellForbidden` 正确)
- [ ] 低俯角视角看不见地板下面(地板 200×200)
