// lighting.ts · 灯光系统
// -----------------------------------------------------------------------------
// 沿用 step-04：阴影相机视锥 ±15 罩住整个棋盘，光瞄准棋盘中心。
// -----------------------------------------------------------------------------

import * as THREE from 'three'

export type Lighting = {
  ambient: THREE.AmbientLight
  directional: THREE.DirectionalLight
  lightHelper: THREE.DirectionalLightHelper
  shadowCamHelper: THREE.CameraHelper
}

export function createLighting(target: THREE.Vector3): Lighting {
  // ambient 0.75 —— 跟原项目对齐,配合 tone mapping 阴影区不偏黑
  const ambient = new THREE.AmbientLight(0xffffff, 0.75)

  const directional = new THREE.DirectionalLight(0xffffff, 1)
  directional.position.set(target.x + 8, target.y + 15, target.z + 5)
  directional.castShadow = true
  directional.target.position.copy(target)

  directional.shadow.mapSize.set(2048, 2048)

  // 阴影柔化 + Bias 防 acne —— 跟原项目对齐
  directional.shadow.radius = 8        // 默认 1,数值越大阴影边缘越软
  directional.shadow.blurSamples = 12  // 默认 8,采样数越多模糊越均匀
  directional.shadow.bias = -0.0005    // 防"shadow acne"(自身阴影虚影)
  directional.shadow.normalBias = 0.03 // 沿法线偏移,处理斜面 acne

  const shadowCam = directional.shadow.camera
  shadowCam.left = -15
  shadowCam.right = 15
  shadowCam.top = 15
  shadowCam.bottom = -15
  shadowCam.near = 0.5
  // far 必须足够大覆盖光源到棋盘的最远距离。step-16 太阳轨道端点距 center
  // ≈ √(60² + 15² + 80²) ≈ 102,所以 far 设到 150 留出余量。
  // shadow camera 的远平面 = 光源到能投影到的最远点的距离;太小会让阴影【消失】。
  shadowCam.far = 150
  shadowCam.updateProjectionMatrix()

  const lightHelper = new THREE.DirectionalLightHelper(directional, 1, 0xffaa00)
  const shadowCamHelper = new THREE.CameraHelper(directional.shadow.camera)

  return { ambient, directional, lightHelper, shadowCamHelper }
}

export function addLightingToScene(scene: THREE.Scene, lighting: Lighting) {
  scene.add(lighting.ambient)
  scene.add(lighting.directional)
  scene.add(lighting.directional.target)
  scene.add(lighting.lightHelper)
  scene.add(lighting.shadowCamHelper)
}
