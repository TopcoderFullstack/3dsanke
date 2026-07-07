// material-factory.ts · 会自动跟随主题的材质工厂
// -----------------------------------------------------------------------------
// 这是从原项目 src/Material.ts 提炼的核心模式：
//
//   关键点：参数不是【一个固定对象】，而是【一个返回参数的函数】。
//   工厂内部生成 Three.js 材质，并订阅 'theme-change' 事件，
//   切换主题时重新调用 paramsFactory()、把最新颜色 .set() 进 material.color。
//
// 不重建 material —— 只改它的 color/emissive 属性，所以场景里所有用了
// 这份材质的 mesh 都会瞬间变色，零开销。
//
// 用法示例：
//
//   const mat = createThemedMaterial(THREE.MeshStandardMaterial, () => ({
//     color: theme.colors().snakeColor,
//   }))
//   const mesh = new THREE.Mesh(geometry, mat)
//
// 切主题后 snake mesh 自动跟着变色，不需要任何额外代码。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { onThemeChange } from './theme'

type MaterialCtor<M extends THREE.Material> = new (params: any) => M
type ParamsFactory = () => { color?: number; emissive?: number; [k: string]: any }

export function createThemedMaterial<M extends THREE.Material>(
  MaterialClass: MaterialCtor<M>,
  paramsFactory: ParamsFactory,
): M {
  const material = new MaterialClass(paramsFactory())

  onThemeChange(() => {
    const params = paramsFactory()
    // .color / .emissive 都是 THREE.Color 实例，直接 .set(0xRRGGBB) 即可
    const mat = material as unknown as THREE.MeshStandardMaterial
    if (mat.color && params.color !== undefined) mat.color.set(params.color)
    if (mat.emissive && params.emissive !== undefined) mat.emissive.set(params.emissive)
  })

  return material
}
