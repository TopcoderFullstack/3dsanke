// tree.ts · 树 mesh 工厂
// -----------------------------------------------------------------------------
// 雕刻基础参数照本仓库根目录原项目 src/Tree.ts，但在【形状随机】上做了
// 额外的工作 —— 原项目所有树共享同一份"拉成针叶状"的几何，全靠 mesh.scale
// 三轴同步缩放区分大小，结果一片树看起来都是同一棵被复制的。
//
// 这里改成：
//
//   · 克隆基础 IcosahedronGeometry(0.3)，然后 scale(1, 6, 1) 拉成针叶
//   · 在拉伸后的几何上给每个顶点加随机偏移 —— 让每棵树轮廓有真正的差异
//   · mesh.scale 三轴(X/Y/Z)各自独立 —— 有些瘦高、有些矮胖
//
// 顶点扰动幅度小于石头(±0.1 单位)，因为树是细高轮廓，扰动太多会失去
// "针叶"的辨识度。
//
// 几何中心仍然在原点(y ∈ [-1.8, 1.8])。mesh.position.y = 0 → 几何下半段
// 陷入地下，依靠地板遮挡 —— 这是原项目做法。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { createThemedMaterial } from './material-factory'
import { colors } from './theme'
import { cellToWorldX, cellToWorldZ } from './grid'

const TREE_BASE_RADIUS = 0.3
const TREE_STRETCH_Y = 6
// 顶点扰动幅度：±0.1 单位。比石头(±0.075)稍大，因为树轮廓"细长"，
// 需要更明显的扰动才能看出差异
const VERTEX_JITTER = 0.1

// 基础几何：先拉成针叶，每棵树克隆这份再扰动
const TREE_BASE_GEO = new THREE.IcosahedronGeometry(TREE_BASE_RADIUS)
TREE_BASE_GEO.scale(1, TREE_STRETCH_Y, 1)

const TREE_MATERIAL = createThemedMaterial(THREE.MeshStandardMaterial, () => ({
  color: colors().treeColor,
  flatShading: true,
}))

// 见 rock.ts 同名函数的详细注释 —— 直接扰动 non-indexed geometry 会撕裂面，
// 必须先删 normal/uv 让 mergeVertices 能真正合并、扰动、再 toNonIndexed
// 恢复 flatShading。
function jitterVertices(
  geo: THREE.BufferGeometry,
  amount: number,
): THREE.BufferGeometry {
  // 关键：必须先删 normal，否则 mergeVertices 不会合并任何顶点
  geo.deleteAttribute('normal')
  geo.deleteAttribute('uv')

  const indexed = mergeVertices(geo)
  const positionAttr = indexed.attributes.position as THREE.BufferAttribute
  const arr = positionAttr.array as Float32Array
  for (let i = 0; i < arr.length; i++) {
    arr[i] += (Math.random() - 0.5) * 2 * amount
  }
  positionAttr.needsUpdate = true

  const result = indexed.toNonIndexed()
  result.computeVertexNormals()
  indexed.dispose()
  return result
}

export function createTreeMesh(col: number, row: number): THREE.Mesh {
  // 克隆 + 扰动 —— 每棵树独立形状
  const cloned = TREE_BASE_GEO.clone()
  const geometry = jitterVertices(cloned, VERTEX_JITTER)
  cloned.dispose()

  const mesh = new THREE.Mesh(geometry, TREE_MATERIAL)
  mesh.castShadow = true
  mesh.receiveShadow = true

  // 三轴各自随机：有些树整体更高、有些更瘦
  // X/Z 范围 0.6~1.2 不变(树底的粗细)
  // Y 范围 1.0~1.8(让树整体更高、更挺拔)
  mesh.scale.set(
    0.6 + Math.random() * 0.6,        // x: 0.6~1.2
    1.0 + Math.random() * 0.8,        // y: 1.0~1.8
    0.6 + Math.random() * 0.6,        // z: 0.6~1.2
  )
  mesh.rotation.y = Math.random() * Math.PI * 2

  // 几何中心抬高 → 下半段陷地变少、露出部分变多。
  // 原来 0:下沉 1.8 露出 1.8(一半埋一半露)
  // 现在 0.6:下沉 1.2 露出 2.4(三分之一埋,三分之二露)
  // 注意:y 抬太多会让最矮的树(scale.y=1.0 × 缩放后陷地 1.2 × 1.0 = 1.2)
  //      底部刚好在地表,再抬树底就悬空 —— 0.6 是安全上限
  mesh.position.set(cellToWorldX(col), 0.6, cellToWorldZ(row))

  return mesh
}
