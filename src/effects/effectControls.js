import { LAYER_EFFECTS } from './layer-effects.js'

const definitionsById = new Map(LAYER_EFFECTS.map(definition => [definition.id, definition]))

export function getEffectControls(effect) {
    const existing = Array.isArray(effect?.controls) ? effect.controls : []
    const definition = definitionsById.get(effect?.id)
    if (!definition) return existing
    const existingIds = new Set(existing.map(control => control.id))
    const missing = definition.controls.filter(control => !existingIds.has(control.id))
    return missing.length ? [...existing, ...missing] : existing
}
