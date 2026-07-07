// rock.ts · 石头 mesh 工厂
// -----------------------------------------------------------------------------
// 雕刻基础参数照本仓库根目录原项目 src/Rock.ts，但在【形状随机】上做了
// 额外的工作：原项目所有石头共享同一份 IcosahedronGeometry，只靠 scale
// 随机区分 —— 障碍少的时候人眼能立刻看出来"都是同一块石头被压扁的"。
//
// 这里改成【每块石头独立 geometry + 顶点位置扰动】：
//
//   · 克隆基础 IcosahedronGeometry(0.5)
//   · 给每个顶点的位置加 ±15% 半径的随机偏移
//   · scale 三轴(X/Y/Z)都各自随机，不再固定 Z=1
//
// 这样每块石头从形状到比例都真的不同，肉眼能区分。
// 代价：每块石头一份 geometry（10~15 个 × 20 顶点 ≈ 300 个数字），完全无感。
//
// 材质仍然共享(createThemedMaterial 创建一次)——主题切换时所有石头一起变色。
//
// 关于陷地：照原项目设计，中心比地板低 0.01，让底面被切一刀有扎根感。
// scale.y 下限 0.5 + 几何半径 0.5 保证最矮石头顶部仍露 ≥ 0.24 单位。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { createThemedMaterial } from './material-factory'
import { colors } from './theme'
import { cellToWorldX, cellToWorldZ } from './grid'

const ROCK_BASE_RADIUS = 0.5
// 顶点扰动幅度：每个顶点最多偏移 ±15% 半径
const VERTEX_JITTER = 0.15 * ROCK_BASE_RADIUS
// 中心【高于】地板,让石头更多露出地面。
// 原本 0.01(几乎对半埋),改成 -0.25 → 把"中心"抬到地表 +0.25,
// 缩放后整块石头大部分在地上,只有底部一点扎根感。
const RISE_OFFSET = 0.25

// 基础几何：共享一份，每块石头克隆出来再扰动。基础几何不参与扰动，
// 保留原状供下次克隆 —— 重置游戏时重新生成的石头仍然能从干净的基础开始。
const ROCK_BASE_GEO = new THREE.IcosahedronGeometry(ROCK_BASE_RADIUS)

// 材质共享：主题切换时一次 .color.set() 所有石头跟着变
const ROCK_MATERIAL = createThemedMaterial(THREE.MeshStandardMaterial, () => ({
  color: colors().rockColor,
  flatShading: true,
}))

// 工具：给 geometry 的每个【真正的顶点】加随机偏移
//
// 直接对 IcosahedronGeometry 扰动会破碎 —— 它是 non-indexed geometry，
// 每个三角面独立存 3 个顶点，几何上的"同一个角"在 position 缓冲里被复制
// 5 次(被相邻 5 个面共用)。如果直接扰动 position 数组，那 5 个副本各自
// 跑到不同位置 → 5 个面在那个角"撕裂" → 视觉上像碎裂的多面体。
//
// 正解：
//   0. 【先删掉 normal 和 uv】 —— 这是关键的一步。否则 mergeVertices 会因为
//      "同一个 position 但不同 normal(face normal)"判定它们不是同一个顶点，
//      合并失败、形状仍然撕裂。20 面体每个面有自己的 face normal，所以
//      不删 normal 就 merge 不动。
//   1. mergeVertices()         合并重复顶点 → 60 顶点降到 ~12，
//                              "同一个角"只存一次。
//   2. 扰动 indexed 顶点         所有共享它的面一起移动，不撕裂。
//   3. .toNonIndexed()         展开成 non-indexed，让 flatShading 生效。
//   4. computeVertexNormals()  按新位置重算 face normal。
function jitterVertices(
  geo: THREE.BufferGeometry,
  amount: number,
): THREE.BufferGeometry {
  // 0. 删掉 normal / uv —— 我们不需要 uv(没贴图)，normal 之后会重算。
  //    这一步必须做，否则 mergeVertices 比较 normal 后认为顶点不同 → 不合并。
  geo.deleteAttribute('normal')
  geo.deleteAttribute('uv')

  // 1. 合并重复顶点
  const indexed = mergeVertices(geo)

  // 2. 扰动 indexed geometry 的顶点(每个顶点只动一次)
  const positionAttr = indexed.attributes.position as THREE.BufferAttribute
  const arr = positionAttr.array as Float32Array
  for (let i = 0; i < arr.length; i++) {
    arr[i] += (Math.random() - 0.5) * 2 * amount
  }
  positionAttr.needsUpdate = true

  // 3. 转回 non-indexed 让 flatShading 生效(每个面有独立的 face normal)
  const result = indexed.toNonIndexed()

  // 4. 重算法线 —— 顶点位置变了，法线必须重算才能正确受光
  result.computeVertexNormals()

  // indexed 是临时几何，dispose 掉
  indexed.dispose()

  return result
}

export function createRockMesh(col: number, row: number): THREE.Mesh {
  // 克隆基础几何 + 扰动顶点 —— 每块石头独立
  // 注意：jitterVertices 内部需要把几何 merge → 扰动 → toNonIndexed，
  // 返回的是一个【新】几何，原来的 clone 用完就 dispose
  const cloned = ROCK_BASE_GEO.clone()
  const geometry = jitterVertices(cloned, VERTEX_JITTER)
  cloned.dispose()

  const mesh = new THREE.Mesh(geometry, ROCK_MATERIAL)
  mesh.castShadow = true
  mesh.receiveShadow = true

  // 三轴 scale 都独立随机。
  // X/Z 控制【水平尺寸】—— 限制在 ≤ 0.87 保证不超出 1 格。
  //   原始几何半径 0.5,顶点扰动后最远 ≈ 0.575,× 0.87 ≈ 0.5 = 半格。
  //   取 0.4~0.85 是【最大不超格】的安全上限。
  // Y 控制【高度】—— 不受格子宽度约束,保持 0.6~3.0 让石头有高低差异。
  mesh.scale.set(
    0.4 + Math.random() * 0.45,       // x: 0.4~0.85,水平最大约半格
    0.6 + Math.random() ** 2 * 2.4,   // y: 0.6~3.0,平方分布多矮少高
    0.4 + Math.random() * 0.45,       // z: 0.4~0.85
  )

  mesh.rotation.order = 'YXZ'
  mesh.rotation.y = Math.random() * Math.PI * 2
  mesh.rotation.x = Math.random() * Math.PI * 0.1 // 微歪斜，原项目 ±18°

  // 中心抬到地表上方,石头大部分露出。
  mesh.position.set(cellToWorldX(col), RISE_OFFSET, cellToWorldZ(row))

  return mesh
}
