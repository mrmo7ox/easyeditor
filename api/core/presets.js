import { getInterpolatedValue } from '../../src/utils/interpolation.js'
import { isPlainObject } from '../../src/store/projectData.js'
import { invalid } from './errors.js'
import { setKeyframes } from './projectModel.js'

const DIRECTIONS = {
  left: ([x, y], comp) => [x - comp.width, y],
  right: ([x, y], comp) => [x + comp.width, y],
  up: ([x, y], comp) => [x, y - comp.height],
  down: ([x, y], comp) => [x, y + comp.height]
}

const scaleBy = ([x, y], factor) => [x * factor, y * factor]

const restValue = (track, key, fallback, time) => {
  const prop = track.transform[key]
  if (prop === undefined) return fallback
  if (!isPlainObject(prop)) return prop
  return getInterpolatedValue(prop, time, track.transform, key) ?? fallback
}

function entrance(key, from, to, start, duration, easing) {
  return { key, keyframes: [{ time: start, value: from, easing }, { time: start + duration, value: to, easing: 'linear' }] }
}

function exit(key, from, to, end, duration, easing) {
  return { key, keyframes: [{ time: end - duration, value: from, easing }, { time: end, value: to, easing: 'linear' }] }
}

const PRESETS = {
  'fade-in': { kind: 'in', description: 'Opacity from 0 to the current value', build: ({ track, start, duration, easing }) => [
    entrance('opacity', 0, restValue(track, 'opacity', 100, start + duration), start, duration, easing)
  ] },
  'fade-out': { kind: 'out', description: 'Opacity from the current value to 0', build: ({ track, end, duration, easing }) => [
    exit('opacity', restValue(track, 'opacity', 100, end - duration), 0, end, duration, easing)
  ] },
  'pop-in': { kind: 'in', description: 'Scale from 0 with a small overshoot, plus fade in', build: ({ track, start, duration }) => {
    const rest = restValue(track, 'scale', [100, 100], start + duration)
    return [
      { key: 'scale', keyframes: [
        { time: start, value: [0, 0], easing: 'ease-out' },
        { time: start + duration * 0.7, value: scaleBy(rest, 1.1), easing: 'ease-in-out' },
        { time: start + duration, value: rest, easing: 'linear' }
      ] },
      entrance('opacity', 0, restValue(track, 'opacity', 100, start + duration), start, duration * 0.5, 'ease-out')
    ]
  } },
  'pop-out': { kind: 'out', description: 'Scale and fade down to 0', build: ({ track, end, duration, easing }) => [
    exit('scale', restValue(track, 'scale', [100, 100], end - duration), [0, 0], end, duration, easing),
    exit('opacity', restValue(track, 'opacity', 100, end - duration), 0, end, duration, easing)
  ] },
  'spin-in': { kind: 'in', description: 'Rotate in one full turn while fading in', build: ({ track, start, duration, easing }) => {
    const rest = restValue(track, 'rotation', 0, start + duration)
    return [
      entrance('rotation', rest - 360, rest, start, duration, easing),
      entrance('opacity', 0, restValue(track, 'opacity', 100, start + duration), start, duration, easing)
    ]
  } },
  'ken-burns': { kind: 'span', description: 'Slow push in (scale +15%) across the whole layer', build: ({ track, start, end }) => {
    const rest = restValue(track, 'scale', [100, 100], start)
    return [entrance('scale', rest, scaleBy(rest, 1.15), start, end - start, 'ease-in-out')]
  } },
  'zoom-out': { kind: 'span', description: 'Slow pull out (scale -15%) across the whole layer', build: ({ track, start, end }) => {
    const rest = restValue(track, 'scale', [100, 100], start)
    return [entrance('scale', scaleBy(rest, 1.15), rest, start, end - start, 'ease-in-out')]
  } }
}

Object.entries(DIRECTIONS).forEach(([direction, offset]) => {
  PRESETS[`slide-in-${direction}`] = {
    kind: 'in',
    description: `Slide in from the ${direction} edge`,
    build: ({ track, comp, start, duration, easing }) => {
      const rest = restValue(track, 'position', [comp.width / 2, comp.height / 2], start + duration)
      return [entrance('position', offset(rest, comp), rest, start, duration, easing)]
    }
  }
  PRESETS[`slide-out-${direction}`] = {
    kind: 'out',
    description: `Slide out towards the ${direction} edge`,
    build: ({ track, comp, end, duration, easing }) => {
      const rest = restValue(track, 'position', [comp.width / 2, comp.height / 2], end - duration)
      return [exit('position', rest, offset(rest, comp), end, duration, easing)]
    }
  }
})

export const ANIMATION_PRESET_NAMES = Object.keys(PRESETS)

export const listAnimationPresets = () => Object.entries(PRESETS).map(([name, preset]) => ({ name, kind: preset.kind, description: preset.description }))

const DEFAULT_EASING = { in: 'ease-out', out: 'ease-in', span: 'ease-in-out' }

export function applyAnimationPreset(track, comp, input) {
  const preset = PRESETS[input.preset]
  if (!preset) throw invalid(`Unknown preset "${input.preset}". Presets: ${ANIMATION_PRESET_NAMES.join(', ')}`)
  if (track.type === 'audio') throw invalid('Animation presets need a visual layer')
  const clip = track.clips?.[0]
  const layerStart = clip?.start ?? 0
  const layerEnd = clip ? clip.start + clip.duration : comp.duration
  const duration = Math.min(input.duration, Math.max(0.05, layerEnd - layerStart))
  const start = input.at ?? layerStart
  const end = input.at !== undefined ? input.at + duration : layerEnd
  const easing = input.easing || DEFAULT_EASING[preset.kind]
  const changes = preset.build({ track, comp, start, end, duration, easing })
  changes.forEach(({ key, keyframes }) => setKeyframes(track, key, keyframes, 'merge'))
  return changes.map(change => ({ property: change.key, keyframes: change.keyframes.length }))
}
