import React from 'react'
import useStore from '../../store/useStore'
import ScrubbableInput from '../ScrubbableInput'
import { ensureFontLoaded } from '../../utils/fontLoader'
import { Type, AlignLeft, AlignCenter, AlignRight, Palette } from 'lucide-react'
import { FONT_FAMILIES } from '../../constants/captionStudio'

const FONT_WEIGHTS = [
    { id: 'normal', label: 'Regular' },
    { id: 'bold', label: 'Bold' },
    { id: '900', label: 'Black / Heavy' },
    { id: '300', label: 'Light' }
]

export default function StyleTab() {
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const selectedSegmentIds = useStore(state => state.captionStudioSelectedSegmentIds || [])
    const updateTracksTextProperty = useStore(state => state.updateTracksTextProperty)
    const commitHistory = useStore(state => state.commitHistory)

    const selectedTracks = activeComp?.tracks?.filter(t => selectedSegmentIds.includes(t.id)) || []
    const firstTrack = selectedTracks[0]
    const firstOpts = firstTrack?.textOptions || {}

    // Check mixed state for a given property
    const getPropValue = (prop, defaultValue) => {
        if (!firstTrack) return defaultValue
        return firstOpts[prop] !== undefined ? firstOpts[prop] : defaultValue
    }

    const isPropMixed = (prop) => {
        if (selectedTracks.length <= 1) return false
        const firstVal = firstOpts[prop]
        return selectedTracks.some(t => t.textOptions?.[prop] !== firstVal)
    }

    const handleChange = (prop, val, shouldCommit = true) => {
        if (selectedSegmentIds.length === 0) return
        if (prop === 'fontFamily') {
            ensureFontLoaded(val)
        }
        updateTracksTextProperty(selectedSegmentIds, prop, val, { commit: shouldCommit })
    }

    const fontFamily = getPropValue('fontFamily', 'Arial')
    const fontWeight = getPropValue('fontWeight', 'normal')
    const fontSize = getPropValue('fontSize', 64)
    const fillColor = getPropValue('fillColor', '#ffffff')
    const align = getPropValue('align', 'center')

    const strokeEnabled = getPropValue('strokeEnabled', false)
    const strokeWidth = getPropValue('strokeWidth', 3)
    const strokeColor = getPropValue('strokeColor', '#000000')

    const shadowEnabled = getPropValue('shadowEnabled', false)
    const shadowColor = getPropValue('shadowColor', '#000000')
    const shadowBlur = getPropValue('shadowBlur', 8)
    const shadowOffsetX = getPropValue('shadowOffsetX', 0)
    const shadowOffsetY = getPropValue('shadowOffsetY', 3)

    return (
        <div className="h-full flex flex-col p-6 space-y-6 overflow-y-auto custom-scrollbar select-none text-ae-text">
            <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-ae-text mb-1">
                    <Type className="w-4 h-4 text-ae-accent" />
                    <span>Typography & Text Styling</span>
                </div>
                <p className="text-xs text-ae-muted">
                    Format typography and colors across all {selectedSegmentIds.length} selected subtitle segment(s).
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* 1. Font Family & Weight */}
                <div className="bg-black/30 border border-ae-border rounded-lg p-4 space-y-4">
                    <span className="text-2xs font-semibold text-ae-muted uppercase tracking-wider block">
                        Font & Weight
                    </span>

                    <div className="space-y-3">
                        <div>
                            <div className="flex justify-between text-2xs text-ae-muted mb-1 font-medium">
                                <span>Font Family</span>
                                {isPropMixed('fontFamily') && <span className="text-amber-400 font-mono">Mixed</span>}
                            </div>
                            <select
                                className="w-full bg-ae-surface text-ae-text border border-ae-border rounded px-2.5 py-1.5 text-xs outline-none focus:border-ae-accent"
                                value={fontFamily}
                                onChange={(e) => handleChange('fontFamily', e.target.value)}
                            >
                                {FONT_FAMILIES.map(font => (
                                    <option key={font} value={font}>{font}</option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <div className="flex justify-between text-2xs text-ae-muted mb-1 font-medium">
                                <span>Font Weight</span>
                                {isPropMixed('fontWeight') && <span className="text-amber-400 font-mono">Mixed</span>}
                            </div>
                            <select
                                className="w-full bg-ae-surface text-ae-text border border-ae-border rounded px-2.5 py-1.5 text-xs outline-none focus:border-ae-accent"
                                value={fontWeight}
                                onChange={(e) => handleChange('fontWeight', e.target.value)}
                            >
                                {FONT_WEIGHTS.map(w => (
                                    <option key={w.id} value={w.id}>{w.label}</option>
                                ))}
                            </select>
                        </div>
                    </div>
                </div>

                {/* 2. Size, Fill & Alignment */}
                <div className="bg-black/30 border border-ae-border rounded-lg p-4 space-y-4">
                    <span className="text-2xs font-semibold text-ae-muted uppercase tracking-wider block">
                        Appearance & Alignment
                    </span>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <div className="flex justify-between text-2xs text-ae-muted mb-1 font-medium">
                                <span>Font Size (px)</span>
                                {isPropMixed('fontSize') && <span className="text-amber-400 font-mono">Mixed</span>}
                            </div>
                            <div className="bg-ae-surface border border-ae-border rounded px-2 py-1.5 flex items-center justify-between">
                                <ScrubbableInput
                                    className="font-mono text-xs text-ae-accent text-right w-full"
                                    value={fontSize}
                                    onDragStart={() => commitHistory('Change Caption Font Size')}
                                    onChange={(val) => handleChange('fontSize', val, false)}
                                />
                            </div>
                        </div>

                        <div>
                            <div className="flex justify-between text-2xs text-ae-muted mb-1 font-medium">
                                <span>Fill Color</span>
                                {isPropMixed('fillColor') && <span className="text-amber-400 font-mono">Mixed</span>}
                            </div>
                            <div className="bg-ae-surface border border-ae-border rounded px-2 py-1 flex items-center gap-2">
                                <input
                                    type="color"
                                    value={fillColor}
                                    onFocus={() => commitHistory('Change Caption Color')}
                                    onChange={(e) => handleChange('fillColor', e.target.value)}
                                    className="w-6 h-6 rounded border-0 cursor-pointer bg-transparent"
                                />
                                <span className="font-mono text-2xs uppercase text-ae-muted">{fillColor}</span>
                            </div>
                        </div>
                    </div>

                    <div>
                        <div className="flex justify-between text-2xs text-ae-muted mb-1 font-medium">
                            <span>Text Alignment</span>
                            {isPropMixed('align') && <span className="text-amber-400 font-mono">Mixed</span>}
                        </div>
                        <div className="grid grid-cols-3 gap-1 bg-black/40 p-1 rounded border border-ae-border">
                            {[
                                { id: 'left', icon: <AlignLeft size={13} />, label: 'Left' },
                                { id: 'center', icon: <AlignCenter size={13} />, label: 'Center' },
                                { id: 'right', icon: <AlignRight size={13} />, label: 'Right' },
                            ].map(item => (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => handleChange('align', item.id)}
                                    className={`py-1 rounded text-2xs flex items-center justify-center gap-1 font-medium transition-colors ${
                                        align === item.id ? 'bg-ae-accent text-white' : 'text-ae-muted hover:text-ae-text hover:bg-ae-surface'
                                    }`}
                                >
                                    {item.icon}
                                    <span>{item.label}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* 3. Text Stroke */}
                <div className="bg-black/30 border border-ae-border rounded-lg p-4 space-y-4">
                    <div className="flex items-center justify-between">
                        <span className="text-2xs font-semibold text-ae-muted uppercase tracking-wider">
                            Text Stroke
                        </span>
                        <label className="flex items-center gap-1.5 cursor-pointer text-2xs font-medium text-ae-text">
                            <input
                                type="checkbox"
                                checked={strokeEnabled}
                                onChange={(e) => handleChange('strokeEnabled', e.target.checked)}
                                className="accent-ae-accent"
                            />
                            <span>Enable Stroke</span>
                        </label>
                    </div>

                    {strokeEnabled && (
                        <div className="grid grid-cols-2 gap-3 pt-1">
                            <div>
                                <span className="text-2xs text-ae-muted mb-1 block font-medium">Width (px)</span>
                                <div className="bg-ae-surface border border-ae-border rounded px-2 py-1.5 flex items-center justify-between">
                                    <ScrubbableInput
                                        className="font-mono text-xs text-ae-accent text-right w-full"
                                        value={strokeWidth}
                                        onDragStart={() => commitHistory('Change Caption Stroke Width')}
                                        onChange={(val) => handleChange('strokeWidth', val, false)}
                                    />
                                </div>
                            </div>

                            <div>
                                <span className="text-2xs text-ae-muted mb-1 block font-medium">Color</span>
                                <div className="bg-ae-surface border border-ae-border rounded px-2 py-1 flex items-center gap-2">
                                    <input
                                        type="color"
                                        value={strokeColor}
                                        onFocus={() => commitHistory('Change Caption Stroke Color')}
                                        onChange={(e) => handleChange('strokeColor', e.target.value)}
                                        className="w-6 h-6 rounded border-0 cursor-pointer bg-transparent"
                                    />
                                    <span className="font-mono text-2xs uppercase text-ae-muted">{strokeColor}</span>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* 4. Drop Shadow */}
                <div className="bg-black/30 border border-ae-border rounded-lg p-4 space-y-4">
                    <div className="flex items-center justify-between">
                        <span className="text-2xs font-semibold text-ae-muted uppercase tracking-wider">
                            Drop Shadow
                        </span>
                        <label className="flex items-center gap-1.5 cursor-pointer text-2xs font-medium text-ae-text">
                            <input
                                type="checkbox"
                                checked={shadowEnabled}
                                onChange={(e) => handleChange('shadowEnabled', e.target.checked)}
                                className="accent-ae-accent"
                            />
                            <span>Enable Shadow</span>
                        </label>
                    </div>

                    {shadowEnabled && (
                        <div className="space-y-3 pt-1">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <span className="text-2xs text-ae-muted mb-1 block font-medium">Blur (px)</span>
                                    <div className="bg-ae-surface border border-ae-border rounded px-2 py-1.5 flex items-center justify-between">
                                        <ScrubbableInput
                                            className="font-mono text-xs text-ae-accent text-right w-full"
                                            value={shadowBlur}
                                            onDragStart={() => commitHistory('Change Caption Shadow Blur')}
                                            onChange={(val) => handleChange('shadowBlur', val, false)}
                                        />
                                    </div>
                                </div>

                                <div>
                                    <span className="text-2xs text-ae-muted mb-1 block font-medium">Color</span>
                                    <div className="bg-ae-surface border border-ae-border rounded px-2 py-1 flex items-center gap-2">
                                        <input
                                            type="color"
                                            value={shadowColor}
                                            onFocus={() => commitHistory('Change Caption Shadow Color')}
                                            onChange={(e) => handleChange('shadowColor', e.target.value)}
                                            className="w-6 h-6 rounded border-0 cursor-pointer bg-transparent"
                                        />
                                        <span className="font-mono text-2xs uppercase text-ae-muted">{shadowColor}</span>
                                    </div>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <span className="text-2xs text-ae-muted mb-1 block font-medium">Offset X (px)</span>
                                    <div className="bg-ae-surface border border-ae-border rounded px-2 py-1.5 flex items-center justify-between">
                                        <ScrubbableInput
                                            className="font-mono text-xs text-ae-accent text-right w-full"
                                            value={shadowOffsetX}
                                            onDragStart={() => commitHistory('Change Caption Shadow Offset X')}
                                            onChange={(val) => handleChange('shadowOffsetX', val, false)}
                                        />
                                    </div>
                                </div>
                                <div>
                                    <span className="text-2xs text-ae-muted mb-1 block font-medium">Offset Y (px)</span>
                                    <div className="bg-ae-surface border border-ae-border rounded px-2 py-1.5 flex items-center justify-between">
                                        <ScrubbableInput
                                            className="font-mono text-xs text-ae-accent text-right w-full"
                                            value={shadowOffsetY}
                                            onDragStart={() => commitHistory('Change Caption Shadow Offset Y')}
                                            onChange={(val) => handleChange('shadowOffsetY', val, false)}
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
