import React from 'react'
import { Box, Grid3x3, Hexagon } from 'lucide-react'
import ScrubbableInput from './ScrubbableInput'
import { getInterpolatedTransform, findKeyframeIndexAtTime } from '../utils/interpolation'
import { MODEL_MATERIALS, MODEL_PROPERTIES, normalizeModelOptions } from '../models/modelOptions'

function KeyframeToggle({ track, propKey, currentTime, onToggle, label }) {
    const prop = track.transform?.[propKey]
    const hasKf = findKeyframeIndexAtTime(prop?.keyframes, currentTime) >= 0
    const isAnimated = (prop?.keyframes?.length || 0) > 0
    return (
        <button
            type="button"
            onClick={() => onToggle(track, propKey)}
            title={hasKf ? `Remove ${label} Keyframe` : `Add ${label} Keyframe`}
            className={`text-[10px] transition-colors ${hasKf ? 'text-ae-accent font-bold scale-110' : isAnimated ? 'text-blue-400 hover:text-white' : 'text-ae-muted/30 group-hover/ctrl:text-ae-muted'}`}
        >
            {hasKf || isAnimated ? '◆' : '◇'}
        </button>
    )
}

export default function ModelControls({ track, asset, currentTime, commitHistory, updateActiveComposition, updateTrackTransform, toggleTrackKeyframe }) {
    if (track.type !== 'model') return null
    const options = normalizeModelOptions(track.modelOptions)
    const preset = MODEL_MATERIALS.find(m => m.id === options.material)
    const values = getInterpolatedTransform(track.transform, currentTime)

    const setOptions = (changes, label) => {
        if (label) commitHistory(label)
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => t.id === track.id ? { ...t, modelOptions: normalizeModelOptions({ ...t.modelOptions, ...changes }) } : t)
        }))
    }

    return (
        <div className="bg-black/30 border border-ae-border/60 rounded p-2.5 space-y-2 mb-3">
            <div className="font-semibold text-ae-text text-xs pb-1 border-b border-white/10 flex items-center justify-between">
                <div className="flex items-center gap-1.5 min-w-0">
                    <Box className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                    <span className="text-white font-bold">3D Model</span>
                </div>
                {asset?.model && (
                    <span className="text-[10px] text-ae-muted font-mono truncate" title={`${asset.model.vertices} vertices`}>
                        {asset.model.faces.toLocaleString()} faces
                    </span>
                )}
            </div>

            <div className="space-y-2 pt-1 text-2xs">
                <div className="flex justify-between items-center gap-2">
                    <span className="text-ae-muted">Material</span>
                    <select
                        value={options.material}
                        onChange={(e) => setOptions({ material: e.target.value }, 'Change Model Material')}
                        className="flex-1 max-w-[9rem] bg-black/40 border border-ae-border rounded px-1 py-0.5 text-ae-accent text-2xs outline-none focus:border-ae-accent cursor-pointer"
                    >
                        {MODEL_MATERIALS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </select>
                </div>

                {preset?.usesColor && (
                    <div className="flex justify-between items-center">
                        <span className="text-ae-muted">Color</span>
                        <div className="flex items-center gap-1.5">
                            <input
                                type="color"
                                value={options.color}
                                onFocus={() => commitHistory('Change Model Color')}
                                onChange={(e) => setOptions({ color: e.target.value })}
                                className="w-5 h-5 bg-transparent rounded border border-ae-border cursor-pointer p-0"
                            />
                            <span className="font-mono text-[10px] text-ae-muted">{options.color}</span>
                        </div>
                    </div>
                )}

                <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 cursor-pointer text-ae-muted hover:text-ae-text">
                        <input type="checkbox" checked={options.wireframe} onChange={(e) => setOptions({ wireframe: e.target.checked }, 'Toggle Wireframe')} className="accent-ae-accent w-3.5 h-3.5 cursor-pointer" />
                        <Grid3x3 className="w-3 h-3" />
                        Wireframe
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer text-ae-muted hover:text-ae-text">
                        <input type="checkbox" checked={options.flatShading} onChange={(e) => setOptions({ flatShading: e.target.checked }, 'Toggle Flat Shading')} className="accent-ae-accent w-3.5 h-3.5 cursor-pointer" />
                        <Hexagon className="w-3 h-3" />
                        Flat shading
                    </label>
                </div>

                <div className="pt-1 border-t border-white/5 space-y-1.5">
                    {MODEL_PROPERTIES.map(({ key, label, unit, default: fallback, min, description }) => (
                        <div key={key} className="flex justify-between items-center group/ctrl" title={description}>
                            <div className="flex items-center gap-1">
                                <KeyframeToggle track={track} propKey={key} currentTime={currentTime} onToggle={toggleTrackKeyframe} label={label} />
                                <span className="text-ae-muted">{label} ({unit})</span>
                            </div>
                            <ScrubbableInput
                                className="w-16 bg-black/40 border border-ae-border rounded px-1 text-ae-accent font-mono text-right outline-none focus:border-ae-accent"
                                value={values[key] ?? fallback}
                                onDragStart={() => commitHistory(`Change ${label}`)}
                                onChange={(val) => updateTrackTransform(track, key, min !== undefined ? Math.max(min, val) : val, true)}
                            />
                        </div>
                    ))}
                </div>
            </div>
        </div>
    )
}
