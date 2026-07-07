// flower-group.ts · 花本体:花瓣 + 花蕊 + 花茎,每帧绕动
// -----------------------------------------------------------------------------
// 照搬本仓库根目录原项目 src/Flower.ts 的 FlowerGroup:
//
//   · 6~12 个花瓣围成一圈(2D Shape + Extrude 出花瓣形状)
//   · 中心一个球形花蕊
//   · 下方一根圆柱花茎
//   · 每帧 update 时花瓣轻微绕动(像微风拂过)
//
// 颜色来源:
//   · 花瓣 / 花蕊  → 每片独立 HSL 随机软色(70~100% 饱和度,50~80% 亮度)
//                   原项目就这么做,营造"野花"感
//   · 花茎        → theme.fogColor(主题色)
//
// 这里【保留】每帧动画 —— 因为花瓣不动看起来像塑料。代价:main.ts 渲染
// 循环里需要调 update。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { colors, onThemeChange } from './theme'

type PetalInfo = { petal: THREE.Mesh; angle: number }

// 软色随机 —— 高饱和高亮度,看起来像"鲜艳的野花"
function randomSoftColor(): THREE.Color {
  const color = new THREE.Color()
  const hue = Math.random()
  const saturation = 0.7 + Math.random() * 0.3 // 70% ~ 100%
  const lightness = 0.5 + Math.random() * 0.3  // 50% ~ 80%
  color.setHSL(hue, saturation, lightness)
  return color
}

// 花瓣形状:像水滴,(0,0) → (0.4, 0.6) 控制点 → (0, 1.5) → 对称回到 (0,0)
function createPetalShape(): THREE.Shape {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.quadraticCurveTo(0.4, 0.6, 0, 1.5)
  shape.quadraticCurveTo(-0.4, 0.6, 0, 0)
  return shape
}

const EXTRUDE_SETTINGS: THREE.ExtrudeGeometryOptions = {
  steps: 32,
  depth: 0.1,
  bevelEnabled: true,
  bevelThickness: 0.2,
  bevelSize: 0.2,
  bevelSegments: 16,
}

export type FlowerGroup = {
  /** Group 节点,把它 add 到 scene 或父 mesh */
  mesh: THREE.Group
  /** 每帧调一次,花瓣绕动 */
  update: (elapsedTime: number) => void
}

export function createFlowerGroup(): FlowerGroup {
  const group = new THREE.Group()
  const petals: PetalInfo[] = []

  // === 弯曲参数 ============================================================
  // 在创建任何东西之前就决定好【这朵花往哪边弯,弯多少】—— 因为花茎和花头
  // 都要按同一个弯曲量走,茎尖弯到哪,花头跟到哪。
  //
  // bendAmount: 顶部水平位移量。茎长 1.5,取 0~0.25 → 顶部最多偏 0.25 即
  // 约 17% 的茎长,看得清"被风压弯"但不会断。
  // bendAngle:  水平面上的随机方向(0 ~ 2π)。
  const bendAmount = 0.2 + Math.random() * 0.5 // 0.2 ~ 0.7,顶端必有可见偏移
  const bendAngle = Math.random() * Math.PI * 2
  const bendDx = bendAmount * Math.cos(bendAngle)
  const bendDz = bendAmount * Math.sin(bendAngle)

  // === 花头容器:把花瓣 + 花蕊 + 多面体打包,整体跟着茎尖偏移 ===
  // 不直接 add 到 group,而是先放进 head;最后整个 head 移到 (bendDx, 0, bendDz)。
  const head = new THREE.Group()

  // --- 花瓣 ---------------------------------------------------------------
  const numPetals = 6 + Math.floor(Math.random() * 5) // 6 ~ 10

  for (let i = 0; i < numPetals; i++) {
    // 每片花瓣【独立的几何体和材质】—— 原项目就这么做(src/Flower.ts:#createPetal)。
    // 为什么不共享同一份 geometry 复用?
    //   花瓣每帧被 update() 改 position,12 片共享 geometry 时,Three.js 的视锥剔除
    //   依赖 geometry 的原始包围盒 + 每个 mesh 的 modelMatrix 计算结果,边缘视角下
    //   容易出现"全部花瓣同时被判定为不可见 → 一起消失"的闪烁。
    //   独立 geometry 后每片有自己的剔除判定,稳定不闪。
    //   代价:6~10 份 ExtrudeGeometry 内存,但每朵花最多 10 片,总量可控。
    const petalShape = createPetalShape()
    const petalGeometry = new THREE.ExtrudeGeometry(petalShape, EXTRUDE_SETTINGS)

    // 材质独立 —— 因为花瓣颜色本来就是每片一个随机色。这里【不】用 createThemedMaterial,
    // 因为花瓣的设计就是"随机色,不跟主题"。但主题切换时仍然换一组新随机色,
    // 配合整体氛围变化(原项目就这么做)。
    const material = new THREE.MeshStandardMaterial({ color: randomSoftColor() })
    onThemeChange(() => material.color.set(randomSoftColor()))

    const petal = new THREE.Mesh(petalGeometry, material)
    const angle = (i / numPetals) * Math.PI * 2
    petal.position.set(Math.cos(angle) * 1.5, Math.sin(angle) * 1.5, 0)
    petal.rotation.z = angle + Math.PI / 2
    head.add(petal)
    petals.push({ petal, angle })
  }

  // --- 花蕊:【外层球 + 中心多面体】严格照搬原项目尺寸 ---------------
  // 原项目 src/Flower.ts 的两个尺寸:
  //   · SphereGeometry(0.5, 32, 32) —— 外层球,随机软色
  //   · IcosahedronGeometry(0.3)    —— 中心多面体,主题 flowerColor + flatShading
  // 多面体比球小,放在球中心 —— 跟原项目结构完全一致。
  const centerGeometry = new THREE.SphereGeometry(0.5, 32, 32)
  const centerMaterial = new THREE.MeshStandardMaterial({ color: randomSoftColor() })
  onThemeChange(() => centerMaterial.color.set(randomSoftColor()))
  head.add(new THREE.Mesh(centerGeometry, centerMaterial))

  const innerPolyGeo = new THREE.IcosahedronGeometry(0.6)
  innerPolyGeo.rotateX(Math.random() * Math.PI * 2)
  const innerPolyMat = new THREE.MeshStandardMaterial({
    color: colors().flowerColor,
    flatShading: true,
  })
  onThemeChange(() => innerPolyMat.color.set(colors().flowerColor))
  head.add(new THREE.Mesh(innerPolyGeo, innerPolyMat))

  // 整个花头偏移到茎尖位置 —— 茎弯到哪,花头跟到哪
  head.position.set(bendDx, 0, bendDz)
  group.add(head)

  // --- 花茎(弯曲的!)----------------------------------------------------
  // 颜色 = theme.fogColor,跟主题(原项目设计)
  //
  // 弯曲实现:CylinderGeometry 默认是直的,我们手动改它的顶点。
  // 圆柱默认沿 Y 轴,中心在原点,顶点 y ∈ [-0.75, +0.75]。
  // 对每个顶点:
  //   1. 算它在茎上的归一化高度 t = (y - bottom) / length,t ∈ [0,1]
  //      0 = 根,1 = 顶
  //   2. 偏移量 = bend * t²(二次曲线,根纹丝不动,顶部偏移最大)
  //   3. 沿弯曲方向 (bendDx, bendDz) 加位移
  // 结果:茎像一根被风压弯的草,根扎在原地,顶端弯到 (bendDx, ?, bendDz)。
  const stemGeometry = new THREE.CylinderGeometry(0.1, 0.1, 1.5, 8, 8)
  // ↑ 注意第 5 个参数 heightSegments 从 1(默认)改到 8,
  //   否则只有顶面/底面两层顶点,弯曲会变成"两端尖,中间塌"。
  {
    const pos = stemGeometry.attributes.position as THREE.BufferAttribute
    const yMin = -0.75
    const yMax = 0.75
    const length = yMax - yMin
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i)
      const t = (y - yMin) / length
      const offset = bendAmount * t * t // 二次曲线
      pos.setX(i, pos.getX(i) + offset * Math.cos(bendAngle))
      pos.setZ(i, pos.getZ(i) + offset * Math.sin(bendAngle))
    }
    pos.needsUpdate = true
    stemGeometry.computeVertexNormals() // 顶点动了,法线要重算否则光照不对
  }

  const stemMaterial = new THREE.MeshStandardMaterial({ color: colors().fogColor })
  onThemeChange(() => stemMaterial.color.set(colors().fogColor))
  const stem = new THREE.Mesh(stemGeometry, stemMaterial)
  // stem.position.y 决定茎在 FlowerGroup 里的【垂直位置】。
  // 茎中心 y + 0.75 = 茎顶端 y;我们希望茎顶端【插进花心球】(球底 y = -0.5,
  // 球心 y = 0,球顶 y = 0.5)。
  // 取 stem.position.y = -1.0 → 茎顶端 = -0.25,刚好深入球内 0.25 个单位 ≈ 半个
  // 球半径,看起来花茎自然地"插"在花心下方。
  // 原项目用 -2(茎顶到 -1.25,跟球底差 0.75),靠 mesh.scale 0.1~0.4 把空隙缩到不可见
  // 我们 inner.scale 大,所以必须真的把茎顶推进球里。
  stem.position.y = -1.0
  group.add(stem)

  // 阴影
  group.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true
      child.receiveShadow = true
    }
  })

  // --- 动画 ---------------------------------------------------------------
  // 花瓣轻微绕动 —— 像微风拂过。原项目用 info.clock.getElapsedTime(),
  // 我们用 main.ts 传进来的 elapsedTime,避免依赖全局时钟。
  function update(elapsedTime: number) {
    for (let i = 0; i < petals.length; i++) {
      const { petal, angle } = petals[i]
      petal.position.set(
        Math.cos(angle) * 1.5 + Math.sin(elapsedTime * 3 + i) * 0.1,
        Math.sin(angle) * 1.5 + Math.cos(elapsedTime * 3 + i) * 0.1,
        0,
      )
    }
  }

  return { mesh: group, update }
}
