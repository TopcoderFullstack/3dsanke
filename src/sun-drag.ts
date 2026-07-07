// sun-drag.ts · 让“太阳”看得见、能拖
// -----------------------------------------------------------------------------
// 沿用 step-03 / step-04 的实现，逻辑完全一致。
// 这里的 raycaster 只对 sunMesh 做检测，所以不会和蛇头的键盘控制冲突。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Lighting } from './lighting'

export function createSun(lighting: Lighting) {
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xffd54a }),
  )
  sunMesh.position.copy(lighting.directional.position)
  return sunMesh
}

export type SunDragDeps = {
  sunMesh: THREE.Mesh
  lighting: Lighting
  camera: THREE.PerspectiveCamera
  renderer: THREE.WebGLRenderer
  controls: OrbitControls
}

export function enableSunDrag({
  sunMesh,
  lighting,
  camera,
  renderer,
  controls,
}: SunDragDeps) {
  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  const dragPlane = new THREE.Plane()
  const dragPoint = new THREE.Vector3()
  let isDragging = false

  function updatePointer(event: PointerEvent) {
    pointer.x = (event.clientX / window.innerWidth) * 2 - 1
    pointer.y = -(event.clientY / window.innerHeight) * 2 + 1
  }

  renderer.domElement.addEventListener('pointerdown', (event) => {
    updatePointer(event)
    raycaster.setFromCamera(pointer, camera)
    if (raycaster.intersectObject(sunMesh, false).length === 0) return

    isDragging = true
    controls.enabled = false
    dragPlane.setFromNormalAndCoplanarPoint(
      camera.getWorldDirection(new THREE.Vector3()).negate(),
      sunMesh.position,
    )
    renderer.domElement.setPointerCapture(event.pointerId)
  })

  renderer.domElement.addEventListener('pointermove', (event) => {
    if (!isDragging) return
    updatePointer(event)
    raycaster.setFromCamera(pointer, camera)
    if (raycaster.ray.intersectPlane(dragPlane, dragPoint)) {
      dragPoint.y = Math.max(dragPoint.y, 1)
      sunMesh.position.copy(dragPoint)
      lighting.directional.position.copy(dragPoint)
      lighting.lightHelper.update()
      lighting.shadowCamHelper.update()
    }
  })

  function endDrag(event: PointerEvent) {
    if (!isDragging) return
    isDragging = false
    controls.enabled = true
    renderer.domElement.releasePointerCapture(event.pointerId)
  }
  renderer.domElement.addEventListener('pointerup', endDrag)
  renderer.domElement.addEventListener('pointercancel', endDrag)
}
