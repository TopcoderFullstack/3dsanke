// weather.ts · 天气状态机:晴 / 雨 + 多云联动
// -----------------------------------------------------------------------------
// 协调 clouds + rain + ambient light:每次进入【白天】或【夜晚】时掷一次骰子,
// 25% 概率切到"雨天",雨天 20~30 秒后回到"晴天"。
//
// 雨天联动:
//   - rain.start() / stop()
//   - clouds.addClouds(N) / removeClouds(N) —— 让"雨来云变多"
//   - clouds.setDarkness(0 → 1) —— 让"已有云也变黑"(gsap 过渡 1.5 秒)
//   - ambient.intensity 0.75 → 0.4 —— 整体环境光变暗
//
// 触发口子:订阅 sky.onPhaseBegin —— 太阳起 / 月亮起的那一刻 roll 一次。
// 这样不管白天还是夜晚都可能下雨,平均下雨频率 = 每 5 分钟一次左右(2 phase/周期,
// 每个 25%,期望 ≈ 0.5 场/周期)。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { gsap } from './effects'
import type { Clouds } from './clouds'
import type { Rain } from './rain'
import type { Sky } from './sky'

/** 每次 phase 开始时下雨的概率 */
const RAIN_PROBABILITY_PER_PHASE = 0.25

/** 雨持续时间范围(秒) —— 实际值在 [MIN, MAX] 区间随机 */
const RAIN_DURATION_MIN = 20
const RAIN_DURATION_MAX = 30

/** 雨天联动:加多少朵额外云 */
const RAIN_EXTRA_CLOUDS = 5

/** 阴沉度 / 环境光过渡时长 —— 跟雨开始/结束同步过渡 */
const WEATHER_TRANSITION_SEC = 1.5

/** 雨天的 ambient 强度 vs 晴天 —— 雨天明显变暗,但不至于黑成晚上 */
const AMBIENT_INTENSITY_SUNNY = 0.75
const AMBIENT_INTENSITY_RAINY = 0.4

type WeatherState = 'clear' | 'rainy'

export type Weather = {
  /**
   * 每帧调,推进雨天计时。dt 单位秒。
   * (新阶段开始的"roll 雨"由 sky.onPhaseBegin 触发,不在这里。)
   */
  update: (dt: number) => void
  /** 立即触发一场雨 —— 给手动 UI 按钮 / debug 用。已经在下则忽略 */
  forceStartRain: () => void
  /** 立即停止当前雨 —— 给手动 UI 按钮用。已经晴则忽略 */
  forceEndRain: () => void
  /** 当前是不是雨天 */
  isRaining: () => boolean
  /** 订阅"雨开始 / 结束"事件 —— UI 按钮用来刷新选中态 */
  onChange: (handler: () => void) => () => void
}

export type WeatherDeps = {
  sky: Sky
  clouds: Clouds
  rain: Rain
  ambient: THREE.AmbientLight
}

export function createWeather({ sky, clouds, rain, ambient }: WeatherDeps): Weather {
  let state: WeatherState = 'clear'
  let rainEndsAt = 0 // 雨天结束时刻(用累计 elapsed 秒数)
  let elapsedTotal = 0 // 自创建以来累计秒数,用于判断 rainEndsAt 是否到了

  const changeListeners: Array<() => void> = []
  function notifyChange() {
    for (const fn of changeListeners) fn()
  }

  function startRain() {
    if (state === 'rainy') return
    state = 'rainy'
    notifyChange()

    // 雨持续随机 20~30 秒
    const duration =
      RAIN_DURATION_MIN + Math.random() * (RAIN_DURATION_MAX - RAIN_DURATION_MIN)
    rainEndsAt = elapsedTotal + duration

    // 雨丝立刻开始下
    rain.start()

    // 加几朵云,让天空"压抑感"上来
    clouds.addClouds(RAIN_EXTRA_CLOUDS)

    // 云变黑(setDarkness 0 → 1) + ambient 变暗 —— 用 gsap 做过渡
    // setDarkness 是函数不是 property,用 gsap "{}" 状态对象 + onUpdate 中转
    const darkenState = { t: 0 }
    gsap.to(darkenState, {
      t: 1,
      duration: WEATHER_TRANSITION_SEC,
      ease: 'sine.inOut',
      onUpdate: () => clouds.setDarkness(darkenState.t),
      overwrite: 'auto',
    })
    gsap.to(ambient, {
      intensity: AMBIENT_INTENSITY_RAINY,
      duration: WEATHER_TRANSITION_SEC,
      ease: 'sine.inOut',
      overwrite: 'auto',
    })
  }

  function endRain() {
    if (state === 'clear') return
    state = 'clear'
    notifyChange()

    // 雨丝停掉(立即,不过渡 —— 雨"由小变小"很难做得好看,直接消失反而干净)
    rain.stop()

    // 移除之前加的额外云 + 云变回白 + ambient 回归 —— gsap 同时长过渡
    clouds.removeClouds(RAIN_EXTRA_CLOUDS)

    const lightenState = { t: 1 }
    gsap.to(lightenState, {
      t: 0,
      duration: WEATHER_TRANSITION_SEC,
      ease: 'sine.inOut',
      onUpdate: () => clouds.setDarkness(lightenState.t),
      overwrite: 'auto',
    })
    gsap.to(ambient, {
      intensity: AMBIENT_INTENSITY_SUNNY,
      duration: WEATHER_TRANSITION_SEC,
      ease: 'sine.inOut',
      overwrite: 'auto',
    })
  }

  function update(dt: number) {
    elapsedTotal += dt

    // 雨天到时间结束
    if (state === 'rainy' && elapsedTotal >= rainEndsAt) {
      endRain()
    }
  }

  // 订阅 sky:每次"白天开始"或"夜晚开始"那一刻 roll 一次雨概率
  sky.onPhaseBegin(() => {
    if (state === 'clear' && Math.random() < RAIN_PROBABILITY_PER_PHASE) {
      startRain()
    }
  })

  function forceStartRain() {
    startRain()
  }

  function forceEndRain() {
    endRain()
  }

  function onChange(handler: () => void) {
    changeListeners.push(handler)
    return () => {
      const i = changeListeners.indexOf(handler)
      if (i >= 0) changeListeners.splice(i, 1)
    }
  }

  return {
    update,
    forceStartRain,
    forceEndRain,
    isRaining: () => state === 'rainy',
    onChange,
  }
}
