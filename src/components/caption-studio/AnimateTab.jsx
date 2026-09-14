import React, { useState } from 'react'
import useStore from '../../store/useStore'
import { getAllEffects, getEffectById } from '../../text-effects'
import EffectPreviewCanvas from './EffectPreviewCanvas'
import ScrubbableInput from '../ScrubbableInput'
import { 
    Wand2, Sparkles, Check,
    Activity, Keyboard, Zap, Gauge, Waves, ArrowUpRight, Maximize2,
    CheckSquare, Square, Layers, X
} from 'lucide-react'

const FEATURED_PRESETS = [
    {
        id: 'whole-text-bounce',
        name: 'Whole Text 0-100 Bounce',
        desc: 'All characters scale together from 0 to 100 with elastic spring',
        effectIds: ['whole-text-bounce'],
        icon: <Maximize2 size={17} />
    },
    {
        id: 'scale-bounce',
        name: 'Elastic Size Bounce',
        desc: 'Dynamic character size spring and elastic pulsing per char',
        effectIds: ['scale-bounce'],
        icon: <Zap size={17} />
    },
    {
        id: 'bounce',
        name: 'Physics Bounce',
        desc: 'Vertical damped bounce dropping onto the baseline',
        effectIds: ['bounce-effect'],
        icon: <Activity size={17} />
    },
    {
        id: 'scale-pop',
        name: 'Scale Pop In',
        desc: 'Snappy scale expansion popping into standard size',
        effectIds: ['scale-pop-in'],
        icon: <ArrowUpRight size={17} />
    },
    {
        id: 'fade-combo',
        name: 'Fade In / Out',
        desc: 'Smooth character alpha dissolve at entrance and exit',
        effectIds: ['fade-in-char', 'fade-out-char'],
        icon: <Sparkles size={17} />
    },
    {
        id: 'wavy',
        name: 'Wavy Ripple',
        desc: 'Fluid vertical undulating soundwave motion',
        effectIds: ['wavy-text'],
        icon: <Waves size={17} />
    },
    {
        id: 'typewriter',
        name: 'Typewriter',
        desc: 'Sequential character typewriter entrance',
        effectIds: ['typewriter'],
        icon: <Keyboard size={17} />
    }
]

export default function AnimateTab() {
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const selectedSegmentIds = useStore(state => state.captionStudioSelectedSegmentIds || [])
    const addTrackEffect = useStore(state => state.addTrackEffect)
    const updateActiveComposition = useStore(state => state.updateActiveComposition)
    const commitHistory = useStore(state => state.commitHistory)
    const addToast = useStore(state => state.addToast)

    const [selectedEffectIds, setSelectedEffectIds] = useState(['whole-text-bounce'])
    const [activePresetId, setActivePresetId] = useState('whole-text-bounce')

    // Motion & Timing Tuning Controls
    const [speedMultiplier, setSpeedMultiplier] = useState(1.2)
    const [bounceHeight, setBounceHeight] = useState(80)
    const [scaleAmplitude, setScaleAmplitude] = useState(0.9)
    const [charStagger, setCharStagger] = useState(0.04)

    const selectedTracks = activeComp?.tracks?.filter(t => selectedSegmentIds.includes(t.id)) || []
    const firstTrack = selectedTracks[0]
    const defaultSampleText = firstTrack?.textOptions?.text || 'Motion Caption Preview'
    const [sampleText, setSampleText] = useState(defaultSampleText)

    const handleSelectPreset = (preset) => {
        setActivePresetId(preset.id)
        setSelectedEffectIds(preset.effectIds)
    }

    const toggleEffectSelection = (effectId) => {
        setSelectedEffectIds(prev => {
            const next = prev.includes(effectId) 
                ? prev.filter(id => id !== effectId) 
                : [...prev, effectId]
            setActivePresetId('custom-selection')
            return next
        })
    }

    const removeEffectFromSelection = (effectId) => {
        setSelectedEffectIds(prev => prev.filter(id => id !== effectId))
        setActivePresetId('custom-selection')
    }

    const clearAllEffectsSelection = () => {
        setSelectedEffectIds([])
        setActivePresetId('none')
    }

    const getControlsOverride = () => ({
        height: bounceHeight,
        amplitude: scaleAmplitude,
        overshoot: scaleAmplitude,
        stagger: charStagger,
        duration: 0.4 / speedMultiplier,
        frequency: 12 * speedMultiplier
    })

    const handleApplyCurrentSelection = () => {
        if (selectedSegmentIds.length === 0) {
            addToast('Select at least one caption segment first.', 'warning', 'No Segment Selected')
            return
        }

        if (selectedEffectIds.length === 0) {
            addToast('Select at least one effect to apply.', 'warning', 'No Effects Selected')
            return
        }

        commitHistory(`Apply ${selectedEffectIds.length} Caption Effects`)

        const overrides = getControlsOverride()

        selectedSegmentIds.forEach(trackId => {
            selectedEffectIds.forEach(effId => {
                const fx = getEffectById(effId)
                if (fx) {
                    const clonedControls = fx.controls ? fx.controls.map(ctrl => ({
                        ...ctrl,
                        default: overrides[ctrl.id] !== undefined ? overrides[ctrl.id] : ctrl.default
                    })) : []

                    addTrackEffect(trackId, {
                        ...fx,
                        controls: clonedControls,
                        instanceId: 'inst_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6)
                    }, { skipHistory: true })
                }
            })
        })

        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => selectedSegmentIds.includes(t.id) ? {
                ...t,
                captionMeta: {
                    ...(t.captionMeta || {}),
                    animationPresetId: activePresetId
                }
            } : t)
        }))

        addToast(`Applied ${selectedEffectIds.length} effect(s) to ${selectedSegmentIds.length} segment(s)`, 'success', 'Effects Applied')
    }

    const allEffects = getAllEffects().filter(fx => fx && fx.id)
    const activeTextOpts = firstTrack?.textOptions || {
        fontSize: 32,
        fontFamily: 'Montserrat',
        fontWeight: 'bold',
        fillColor: '#ffffff'
    }

    return (
        <div className="h-full flex flex-col p-6 space-y-4 overflow-y-auto custom-scrollbar select-none text-ae-text">
            <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-ae-text mb-1">
                    <Wand2 className="w-4 h-4 text-ae-accent" />
                    <span>Effect Selections & Kinetic Motion Tuning</span>
                </div>
                <p className="text-xs text-ae-muted">
                    Multi-select & stack kinetic effects (whole text 0-100 bounce, character spring, waves) with speed controls.
                </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start flex-1 min-h-0">
                {/* Left Side: Preset Cards & Multi-Effect Selection List (7 cols) */}
                <div className="lg:col-span-7 space-y-3.5">
                    {/* Quick Presets Grid */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-2xs font-semibold text-ae-muted uppercase tracking-wider block">
                                Quick Motion Presets
                            </span>
                            {selectedEffectIds.length > 0 && (
                                <button
                                    type="button"
                                    onClick={clearAllEffectsSelection}
                                    className="text-[10px] text-ae-muted hover:text-red-400 transition-colors"
                                >
                                    Clear Selection
                                </button>
                            )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {FEATURED_PRESETS.map((preset) => {
                                const isPresetActive = activePresetId === preset.id
                                const isSelected = preset.effectIds.every(id => selectedEffectIds.includes(id))

                                return (
                                    <div
                                        key={preset.id}
                                        onClick={() => handleSelectPreset(preset)}
                                        className={`p-3 rounded-lg border text-left cursor-pointer transition-all flex flex-col justify-between gap-2 ${
                                            isPresetActive || isSelected
                                                ? 'bg-ae-accent/15 border-ae-accent shadow-sm'
                                                : 'bg-black/30 border-ae-border hover:border-ae-muted hover:bg-black/40'
                                        }`}
                                    >
                                        <div className="flex items-start gap-2.5">
                                            <div className="p-1.5 rounded bg-ae-surface text-ae-accent border border-white/5 shrink-0">
                                                {preset.icon}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center justify-between gap-1 mb-0.5">
                                                    <span className="font-semibold text-xs text-ae-text truncate">
                                                        {preset.name}
                                                    </span>
                                                    {isSelected && (
                                                        <span className="text-[9px] bg-ae-accent/20 text-ae-accent px-1.5 py-0.2 rounded font-mono font-medium flex items-center gap-0.5 shrink-0">
                                                            <Check size={9} /> Active
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[11px] text-ae-muted leading-relaxed line-clamp-2">
                                                    {preset.desc}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between pt-1 border-t border-white/5 text-[10px]">
                                            <span className="text-ae-muted font-mono">
                                                {preset.effectIds.length} effect(s)
                                            </span>
                                            <span className="text-ae-accent font-medium">
                                                {isSelected ? 'Selected' : 'Use Preset'}
                                            </span>
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    </div>

                    {/* Multi-Effect Selection Checklist */}
                    <div className="bg-black/30 border border-ae-border rounded-lg p-3 space-y-2.5">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5 text-2xs font-semibold text-ae-muted uppercase tracking-wider">
                                <Layers size={13} className="text-ae-accent" />
                                <span>Multi-Select & Stack Effects ({selectedEffectIds.length} selected)</span>
                            </div>
                        </div>

                        {/* Selected tags */}
                        {selectedEffectIds.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 p-2 bg-black/40 rounded border border-ae-border/60">
                                {selectedEffectIds.map(id => {
                                    const fx = getEffectById(id)
                                    return (
                                        <span
                                            key={id}
                                            className="inline-flex items-center gap-1 text-[11px] font-medium bg-ae-accent/20 border border-ae-accent/40 text-white px-2 py-0.5 rounded-full"
                                        >
                                            <span>{fx?.name || id}</span>
                                            <button
                                                type="button"
                                                onClick={() => removeEffectFromSelection(id)}
                                                className="hover:text-red-400 p-0.5"
                                            >
                                                <X size={10} />
                                            </button>
                                        </span>
                                    )
                                })}
                            </div>
                        )}

                        {/* Checkbox grid of all available text effects */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto custom-scrollbar pt-1">
                            {allEffects.map(fx => {
                                const isChecked = selectedEffectIds.includes(fx.id)
                                return (
                                    <button
                                        key={fx.id}
                                        type="button"
                                        onClick={() => toggleEffectSelection(fx.id)}
                                        className={`px-2.5 py-1.5 rounded text-left border text-2xs transition-colors flex items-center justify-between gap-2 ${
                                            isChecked
                                                ? 'bg-ae-accent/20 border-ae-accent text-white font-medium shadow-xs'
                                                : 'bg-ae-surface/50 border-ae-border text-ae-muted hover:text-ae-text hover:bg-ae-hover'
                                        }`}
                                    >
                                        <span className="truncate">{fx.name}</span>
                                        <div className="shrink-0 text-ae-accent">
                                            {isChecked ? <CheckSquare size={13} /> : <Square size={13} className="text-ae-muted opacity-60" />}
                                        </div>
                                    </button>
                                )
                            })}
                        </div>
                    </div>
                </div>

                {/* Right Side: Interactive Live Animation Canvas & Timing Tuning Controls (5 cols) */}
                <div className="lg:col-span-5 space-y-3">
                    <div className="bg-black/30 border border-ae-border rounded-lg p-3.5 space-y-3">
                        <div className="flex items-center justify-between">
                            <span className="text-2xs font-semibold text-ae-muted uppercase tracking-wider block">
                                Real-Time Stack Preview
                            </span>
                            <span className="text-xs font-semibold text-ae-accent truncate max-w-[140px]">
                                {selectedEffectIds.length} Effect(s) Active
                            </span>
                        </div>

                        <div className="h-36">
                            <EffectPreviewCanvas
                                effectIds={selectedEffectIds}
                                sampleText={sampleText}
                                textOptions={activeTextOpts}
                                speedMultiplier={speedMultiplier}
                                controlsOverride={getControlsOverride()}
                            />
                        </div>

                        <div>
                            <input
                                type="text"
                                value={sampleText}
                                onChange={(e) => setSampleText(e.target.value)}
                                className="w-full bg-ae-surface text-ae-text border border-ae-border rounded px-2.5 py-1 text-2xs outline-none focus:border-ae-accent"
                                placeholder="Type preview caption text..."
                            />
                        </div>

                        {/* Motion Timing & Speed Tuning */}
                        <div className="bg-black/40 border border-ae-border rounded-lg p-3 space-y-2.5">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1 text-2xs font-semibold text-ae-muted uppercase tracking-wider">
                                    <Gauge size={12} className="text-ae-accent" />
                                    <span>Animation Speed</span>
                                </div>
                                <span className="font-mono text-2xs font-semibold text-ae-accent">
                                    {speedMultiplier.toFixed(1)}x
                                </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                                {[
                                    { label: '0.5x Slow', val: 0.5 },
                                    { label: '1.0x Normal', val: 1.0 },
                                    { label: '1.5x Fast', val: 1.5 },
                                    { label: '2.0x Kinetic', val: 2.0 },
                                ].map(spd => (
                                    <button
                                        key={spd.val}
                                        type="button"
                                        onClick={() => setSpeedMultiplier(spd.val)}
                                        className={`flex-1 py-1 rounded text-[10px] font-medium border transition-colors ${
                                            speedMultiplier === spd.val
                                                ? 'bg-ae-accent text-white border-ae-accent'
                                                : 'bg-ae-surface border-ae-border text-ae-muted hover:text-ae-text'
                                        }`}
                                    >
                                        {spd.label}
                                    </button>
                                ))}
                            </div>

                            <input
                                type="range"
                                min="0.25"
                                max="3.0"
                                step="0.05"
                                value={speedMultiplier}
                                onChange={(e) => setSpeedMultiplier(parseFloat(e.target.value))}
                                className="w-full accent-ae-accent h-1 cursor-pointer"
                            />

                            {/* Fine Intensity Controls */}
                            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/5">
                                <div>
                                    <span className="text-[10px] text-ae-muted block font-medium mb-0.5">Size / Pop Factor</span>
                                    <div className="bg-ae-surface border border-ae-border rounded px-2 py-0.5 flex items-center justify-between">
                                        <ScrubbableInput
                                            className="font-mono text-[11px] text-ae-accent text-right w-full"
                                            value={Math.round(scaleAmplitude * 100)}
                                            onChange={(val) => setScaleAmplitude(Math.max(10, val) / 100)}
                                        />
                                        <span className="text-[9px] text-ae-muted ml-0.5">%</span>
                                    </div>
                                </div>

                                <div>
                                    <span className="text-[10px] text-ae-muted block font-medium mb-0.5">Char Stagger</span>
                                    <div className="bg-ae-surface border border-ae-border rounded px-2 py-0.5 flex items-center justify-between">
                                        <ScrubbableInput
                                            className="font-mono text-[11px] text-ae-accent text-right w-full"
                                            value={Math.round(charStagger * 1000)}
                                            onChange={(val) => setCharStagger(Math.max(0, val) / 1000)}
                                        />
                                        <span className="text-[9px] text-ae-muted ml-0.5">ms</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={handleApplyCurrentSelection}
                            disabled={selectedSegmentIds.length === 0 || selectedEffectIds.length === 0}
                            className="w-full py-2.5 bg-ae-accent hover:bg-ae-accent/90 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-md shadow flex items-center justify-center gap-1.5 transition-all"
                        >
                            <Wand2 size={13} />
                            <span>Apply {selectedEffectIds.length} Effect(s) ({speedMultiplier}x)</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}
