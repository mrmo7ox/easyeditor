import { getInterpolatedValue } from './interpolation'
import { getDimValue, getDimDelta, readHandle } from './keyframeHandles'

export const GRAPH_EDITOR_HEIGHT = 180
export const MIN_INFLUENCE = 0.1
export const MAX_INFLUENCE = 1
export const COMBINED_CURVE_COLOR = '#ffffff'
export const DIM_CURVE_COLORS = ['#ff5a5a', '#4ade80', '#60a5fa']

const PIXEL_UNIT_KEYS = ['position', 'positionZ', 'anchorPoint', 'anchor', 'fontSize', 'tracking', 'strokeWidth']
const PERCENT_UNIT_KEYS = ['scale', 'opacity', 'volume', 'speed']
const DEGREE_UNIT_KEYS = ['rotation', 'rotationX', 'rotationY', 'textSkew', 'textSkewAxis', 'modelRotationX', 'modelRotationY', 'modelRotationZ', 'lightAzimuth', 'lightElevation']
const TIME_GRID_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600]
const MIN_TIME_GRID_SPACING_PX = 24
const MAX_GRID_INTERVALS = 7
const MIN_SAMPLES_PER_SEGMENT = 8
const MAX_SAMPLES_PER_SEGMENT = 400
const PIXELS_PER_SAMPLE = 3

export const clampInfluence = (value) => Math.min(MAX_INFLUENCE, Math.max(MIN_INFLUENCE, value))

export function getGraphUnit(propKey) {
    if (PIXEL_UNIT_KEYS.includes(propKey) || propKey.startsWith('mask_')) return 'px'
    if (PERCENT_UNIT_KEYS.includes(propKey)) return '%'
    if (DEGREE_UNIT_KEYS.includes(propKey)) return 'deg'
    return 'units'
}

const isFiniteNumber = (v) => typeof v !== 'boolean' && v !== null && v !== '' && Number.isFinite(Number(v))

export function isGraphableValue(value) {
    if (Array.isArray(value)) return value.length > 0 && value.every(isFiniteNumber)
    return isFiniteNumber(value)
}

export function getDimKeys(value, idx) {
    if (!Array.isArray(value)) return [null]
    if (idx !== null && idx !== undefined) return [idx]
    return value.map((_, d) => d)
}

export function getDominantDimPos(k1, k2, dimKeys) {
    let best = 0
    dimKeys.forEach((d, pos) => {
        if (Math.abs(getDimDelta(k1, k2, d)) > Math.abs(getDimDelta(k1, k2, dimKeys[best]))) best = pos
    })
    return best
}

const sampleCount = (segmentPx) => Math.min(MAX_SAMPLES_PER_SEGMENT, Math.max(MIN_SAMPLES_PER_SEGMENT, Math.ceil(segmentPx / PIXELS_PER_SAMPLE)))

const valueVectorAt = (ctx, time) => {
    const value = getInterpolatedValue(ctx.prop, time, ctx.trackTransform, ctx.propKey)
    return ctx.dimKeys.map(d => getDimValue(value, d))
}

function sampleSegments(ctx, sampleAt, flatSamples) {
    const { kfs, zoom } = ctx
    const segments = []
    for (let i = 0; i < kfs.length - 1; i++) {
        const t1 = kfs[i].time
        const t2 = kfs[i + 1].time
        const duration = t2 - t1
        if (duration <= 0 || kfs[i].easing === 'hold') {
            segments.push({ index: i, duration, samples: flatSamples(kfs[i], kfs[i + 1]) })
            continue
        }
        const n = sampleCount(duration * zoom)
        const samples = []
        for (let j = 0; j <= n; j++) {
            const t = t1 + (j / n) * duration
            samples.push({ t, v: sampleAt(t, t1, t2, duration) })
        }
        segments.push({ index: i, duration, samples })
    }
    return segments
}

function sampleVelocitySegments(ctx) {
    const zeros = ctx.dimKeys.map(() => 0)
    return sampleSegments(ctx, (t, t1, t2, duration) => {
        const h = Math.max(duration * 1e-3, 1e-6)
        const a = Math.max(t1, t - h)
        const b = Math.min(t2, t + h)
        const va = valueVectorAt(ctx, a)
        const vb = valueVectorAt(ctx, b)
        return va.map((x, d) => (vb[d] - x) / (b - a))
    }, (k1, k2) => [{ t: k1.time, v: zeros }, { t: k2.time, v: zeros }])
}

function sampleValueSegments(ctx) {
    const vectorOf = (kf) => ctx.dimKeys.map(d => getDimValue(kf.value, d))
    return sampleSegments(
        ctx,
        (t) => valueVectorAt(ctx, t),
        (k1, k2) => [{ t: k1.time, v: vectorOf(k1) }, { t: k2.time, v: vectorOf(k1) }, { t: k2.time, v: vectorOf(k2) }]
    )
}

function pickGridStep(span) {
    if (!Number.isFinite(span) || span <= 0) return 1
    const baseExponent = Math.floor(Math.log10(span)) - 2
    for (let exponent = baseExponent; exponent <= baseExponent + 4; exponent++) {
        for (const mult of [1, 2, 5]) {
            const step = mult * Math.pow(10, exponent)
            if (Math.ceil(span / step - 1e-9) <= MAX_GRID_INTERVALS) return step
        }
    }
    return Math.pow(10, baseExponent + 4)
}

export function computeNiceScale(lo, hi, anchorZero) {
    const rawSpan = hi - lo
    const span = rawSpan > 0 ? rawSpan : Math.max(Math.abs(hi), 1)
    const headroom = span * 0.1
    const paddedLo = anchorZero && lo >= 0 ? 0 : lo - headroom
    const paddedHi = anchorZero && hi <= 0 ? 0 : hi + headroom
    const step = pickGridStep(paddedHi - paddedLo)
    const bottom = Math.floor(paddedLo / step + 1e-9) * step
    const ceilTop = Math.ceil(paddedHi / step - 1e-9) * step
    const top = ceilTop > bottom ? ceilTop : bottom + step
    return { bottom, top, step }
}

export function getGridValues(scale) {
    const count = Math.round((scale.top - scale.bottom) / scale.step)
    return Array.from({ length: count + 1 }, (_, i) => scale.bottom + i * scale.step)
}

export function formatGridNumber(value, step) {
    const decimals = Math.max(0, Math.min(4, -Math.floor(Math.log10(step) + 1e-9)))
    const rounded = Number(value.toFixed(decimals))
    return (Object.is(rounded, -0) ? 0 : rounded).toFixed(decimals)
}

export function getTimeGridStep(zoom) {
    return TIME_GRID_STEPS.find(s => s * zoom >= MIN_TIME_GRID_SPACING_PX) || TIME_GRID_STEPS[TIME_GRID_STEPS.length - 1]
}

const valueRange = (numbers) => numbers.reduce(
    (acc, n) => ({ lo: Math.min(acc.lo, n), hi: Math.max(acc.hi, n) }),
    { lo: Infinity, hi: -Infinity }
)

function buildCurveDefs(dimKeys, combineDimensions) {
    if (combineDimensions) {
        return [{ key: 'combined', color: COMBINED_CURVE_COLOR, combined: true, dimPos: null, project: (v) => Math.hypot(...v) }]
    }
    if (dimKeys.length === 1) {
        return [{ key: 'single', color: COMBINED_CURVE_COLOR, combined: false, dimPos: 0, project: (v) => v[0] }]
    }
    return dimKeys.map((_, pos) => ({
        key: `dim-${pos}`,
        color: DIM_CURVE_COLORS[pos % DIM_CURVE_COLORS.length],
        combined: false,
        dimPos: pos,
        project: (v) => v[pos],
    }))
}

const projectSegments = (segments, project) => segments.map(seg => ({
    index: seg.index,
    duration: seg.duration,
    points: seg.samples.map(s => ({ t: s.t, y: project(s.v) })),
}))

const keyframeLevels = (segments) => {
    const levels = segments.map(seg => seg.points[0].y)
    const last = segments[segments.length - 1]
    levels.push(last.points[last.points.length - 1].y)
    return levels
}

function buildSpeedHandles(ctx, def, segments) {
    const { kfs, dimKeys } = ctx
    const handles = []
    segments.forEach(seg => {
        const k1 = kfs[seg.index]
        const k2 = kfs[seg.index + 1]
        if (k1.easing !== 'bezier' || seg.duration <= 0) return
        const refDim = dimKeys[def.combined ? getDominantDimPos(k1, k2, dimKeys) : def.dimPos]
        const outInfluence = clampInfluence(readHandle(k1, 'handleOut', refDim).x)
        const inInfluence = clampInfluence(-readHandle(k2, 'handleIn', refDim).x)
        const first = seg.points[0]
        const last = seg.points[seg.points.length - 1]
        handles.push({ segment: seg.index, handleType: 'handleOut', kfIndex: seg.index, anchorT: k1.time, t: k1.time + outInfluence * seg.duration, y: first.y })
        handles.push({ segment: seg.index, handleType: 'handleIn', kfIndex: seg.index + 1, anchorT: k2.time, t: k2.time - inInfluence * seg.duration, y: last.y })
    })
    return handles
}

export function buildSpeedModel(ctx, separateDimensions) {
    const combineDimensions = ctx.dimKeys.length > 1 && !separateDimensions
    const velocitySegments = sampleVelocitySegments(ctx)
    const curves = buildCurveDefs(ctx.dimKeys, combineDimensions).map(def => {
        const segments = projectSegments(velocitySegments, def.project)
        return { ...def, scaleIndex: 0, segments, levels: keyframeLevels(segments), handles: buildSpeedHandles(ctx, def, segments) }
    })
    const allSpeeds = curves.flatMap(c => c.segments.flatMap(s => s.points.map(p => p.y)))
    const { lo, hi } = valueRange(allSpeeds)
    const scale = computeNiceScale(Math.min(0, lo), Math.max(0, hi), true)
    return { curves, scales: [scale], sharedScale: true }
}

export function buildValueModel(ctx, separateDimensions) {
    const valueSegments = sampleValueSegments(ctx)
    const perDimScale = separateDimensions && ctx.dimKeys.length > 1
    const curves = buildCurveDefs(ctx.dimKeys, false).map((def, i) => {
        const segments = projectSegments(valueSegments, def.project)
        return { ...def, scaleIndex: perDimScale ? i : 0, segments, levels: keyframeLevels(segments), handles: [] }
    })
    const rangeOf = (list) => valueRange(list.flatMap(c => c.segments.flatMap(s => s.points.map(p => p.y))))
    const toScale = ({ lo, hi }) => computeNiceScale(lo, hi, false)
    const scales = perDimScale ? curves.map(c => toScale(rangeOf([c]))) : [toScale(rangeOf(curves))]
    return { curves, scales, sharedScale: !perDimScale }
}
