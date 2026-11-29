export const DEFAULT_HANDLE_OUT = { x: 0.33, y: 0 }
export const DEFAULT_HANDLE_IN = { x: -0.33, y: 0 }

const defaultHandle = (handleType) => (handleType === 'handleOut' ? DEFAULT_HANDLE_OUT : DEFAULT_HANDLE_IN)

export function readHandle(kf, handleType, dim) {
    const raw = kf?.[handleType]
    const handle = Array.isArray(raw) ? raw[dim ?? 0] : raw
    return handle || defaultHandle(handleType)
}

export function writeHandles(kf, handleType, handlesByDim) {
    if (!Array.isArray(kf.value)) {
        const scalarHandle = handlesByDim.get(null) ?? handlesByDim.get(0)
        return scalarHandle ? { ...kf, [handleType]: scalarHandle } : kf
    }
    const handles = kf.value.map((_, d) => handlesByDim.get(d) || readHandle(kf, handleType, d))
    return { ...kf, [handleType]: handles }
}

export function getHandleSlope(handle) {
    return Math.abs(handle.x) < 1e-6 ? 0 : handle.y / handle.x
}

export function getDimValue(value, dim) {
    const raw = dim === null ? value : value?.[dim]
    const num = Number(raw)
    return Number.isFinite(num) ? num : 0
}

export function getDimDelta(k1, k2, dim) {
    return getDimValue(k2.value, dim) - getDimValue(k1.value, dim)
}
