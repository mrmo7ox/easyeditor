import { LAYER_EFFECTS } from './layer-effects.js'
import { TEXT_EFFECTS } from '../text-effects/index.js'

const layerEffectIds = new Set(LAYER_EFFECTS.map(effect => effect.id))
const AUDIO_EFFECT_LAYER_TYPES = new Set(['audio', 'video', 'composition'])

export const isTextAnimation = (effectId) => !!TEXT_EFFECTS[effectId] && !layerEffectIds.has(effectId)

export const isAudioEffect = (effectId) => typeof effectId === 'string' && effectId.startsWith('audio-')

export function effectFitsLayer(effectId, layerType) {
    if (isTextAnimation(effectId)) return layerType === 'text'
    if (isAudioEffect(effectId)) return AUDIO_EFFECT_LAYER_TYPES.has(layerType)
    return true
}
