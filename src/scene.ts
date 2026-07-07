// scene.ts · 场景 + 渲染器
// -----------------------------------------------------------------------------
// 沿用 step-04 / step-03，但 scene.background 改为跟随主题（用 fogColor）。
// 原项目里 Fundamentals.ts 也是这么处理的：scene 监听 UPDATE_COLOR 自己更新背景。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { colors, onThemeChange } from './theme'

const FOG_NEAR = 20
const FOG_FAR = 70

export function createScene() {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(colors().fogColor)
  // Fog 让远处物体融入 fogColor,见 step-06 scene.ts 详细说明
  scene.fog = new THREE.Fog(colors().fogColor, FOG_NEAR, FOG_FAR)

  onThemeChange(() => {
    ;(scene.background as THREE.Color).set(colors().fogColor)
    ;(scene.fog as THREE.Fog).color.set(colors().fogColor)
  })

  const renderer = new THREE.WebGLRenderer({
    antialias: window.devicePixelRatio < 2,
    logarithmicDepthBuffer: true,
  })
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap

  // Tone Mapping —— 鲜活电影感,见 step-06 scene.ts 详细说明
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 2.8

  document.body.appendChild(renderer.domElement)

  return { scene, renderer }
}

export function bindResize(
  camera: THREE.PerspectiveCamera,
  renderer: THREE.WebGLRenderer,
) {
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(window.innerWidth, window.innerHeight)
  })
}
