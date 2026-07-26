import React, { useState } from 'react'
import useStore from '../store/useStore'
import ScrubbableInput from './ScrubbableInput'
import { Type, AlignLeft, AlignCenter, AlignRight, ChevronDown, ChevronRight, Settings2, Sparkles, Layers } from 'lucide-react'

const FONT_FAMILIES = [
    'Arial',
    'Inter',
    'Impact',
    'Georgia',
    'Times New Roman',
    'Courier New',
    'Trebuchet MS',
    'Verdana',
    'Comic Sans MS',
    'Montserrat',
    'Roboto'
]

const FONT_WEIGHTS = [
    { id: 'normal', label: 'Regular' },
    { id: 'bold', label: 'Bold' },
    { id: '900', label: 'Black / Heavy' },
    { id: '300', label: 'Light' }
]

const TEXT_TRANSFORMS = [
    { id: 'none', label: 'Normal' },
    { id: 'uppercase', label: 'ALL CAPS' },
    { id: 'lowercase', label: 'lowercase' },
    { id: 'capitalize', label: 'Capitalize' }
]

const BLEND_MODES = [
    { id: 'source-over', label: 'Normal' },
    { id: 'screen', label: 'Screen' },
    { id: 'multiply', label: 'Multiply' },
    { id: 'overlay', label: 'Overlay' },
    { id: 'difference', label: 'Difference' },
    { id: 'color-dodge', label: 'Color Dodge' }
]

export default function CharacterPanel() {
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const selectedClip = useStore(state => state.selectedClip)
    const updateTextProperty = useStore(state => state.updateTextProperty)
    const commitHistory = useStore(state => state.commitHistory)

    const [advancedOpen, setAdvancedOpen] = useState(true)

    let selectedTrack = null
    if (activeComp && selectedClip) {
        selectedTrack = activeComp.tracks?.find(t => t.id === selectedClip.trackId)
    }

    const isTextLayer = selectedTrack && selectedTrack.type === 'text'
    const opts = selectedTrack?.textOptions || {}

    const handleChange = (prop, val) => {
        if (!selectedTrack) return
        commitHistory()
        updateTextProperty(selectedTrack.id, prop, val)
    }

    return (
        <aside className="w-full h-full bg-ae-panel flex flex-col overflow-y-auto text-ae-text select-none">
            <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-3 shrink-0 panel-header">
                <Type className="w-3.5 h-3.5 mr-1.5 text-ae-accent" />
                <span className="text-2xs font-semibold">Character & Typography</span>
            </div>

            {!isTextLayer ? (
                <div className="flex-1 flex flex-col items-center justify-center p-4 text-center text-ae-muted text-2xs opacity-70">
                    <Type className="w-8 h-8 mb-2 opacity-30" />
                    <span>Select a Text Layer in the timeline to edit character properties</span>
                </div>
            ) : (
                <div className="p-3 space-y-4 text-2xs overflow-y-auto custom-scrollbar flex-1">
                    {/* Active Layer Name */}
                    <div className="text-2xs font-semibold text-ae-text pb-2 border-b border-ae-border flex items-center justify-between">
                        <span className="truncate">{selectedTrack.name}</span>
                        <span className="text-[10px] text-ae-accent bg-ae-accent/10 px-1.5 py-0.5 rounded font-mono">TEXT</span>
                    </div>

                    {/* Text Input Content */}
                    <div className="space-y-1">
                        <label className="text-ae-muted text-[10px] font-medium block">Text Content</label>
                        <textarea
                            className="w-full bg-black/40 text-ae-text border border-ae-border rounded p-2 outline-none focus:border-ae-accent text-xs font-sans resize-y custom-scrollbar"
                            rows="2"
                            value={opts.text || ''}
                            onChange={(e) => handleChange('text', e.target.value)}
                            placeholder="Enter text..."
                        />
                    </div>

                    {/* Font Family */}
                    <div className="space-y-1">
                        <label className="text-ae-muted text-[10px] font-medium block">Font Family</label>
                        <select
                            className="w-full bg-black/40 text-ae-text border border-ae-border rounded px-2 py-1 outline-none focus:border-ae-accent text-2xs cursor-pointer"
                            value={opts.fontFamily || 'Arial'}
                            onChange={(e) => handleChange('fontFamily', e.target.value)}
                        >
                            {FONT_FAMILIES.map(font => (
                                <option key={font} value={font} style={{ fontFamily: font }}>
                                    {font}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Font Size & Line Height */}
                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                            <label className="text-ae-muted text-[10px] font-medium block">Font Size (px)</label>
                            <div className="flex items-center bg-black/40 border border-ae-border rounded px-2 py-0.5">
                                <ScrubbableInput
                                    className="w-full bg-transparent text-ae-accent font-mono text-2xs text-right outline-none"
                                    value={opts.fontSize || 100}
                                    onChange={(val) => handleChange('fontSize', Math.max(1, Number(val)))}
                                />
                                <span className="text-ae-muted text-[10px] ml-1">px</span>
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-ae-muted text-[10px] font-medium block">Line Height</label>
                            <div className="flex items-center bg-black/40 border border-ae-border rounded px-2 py-0.5">
                                <ScrubbableInput
                                    className="w-full bg-transparent text-ae-accent font-mono text-2xs text-right outline-none"
                                    value={opts.lineHeight ?? 1.2}
                                    onChange={(val) => handleChange('lineHeight', Number(val))}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Fill Color & Letter Spacing */}
                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                            <label className="text-ae-muted text-[10px] font-medium block">Fill Color</label>
                            <div className="flex items-center gap-2 bg-black/40 border border-ae-border rounded p-1">
                                <input
                                    type="color"
                                    className="w-6 h-5 bg-transparent border-none outline-none cursor-pointer rounded shrink-0"
                                    value={opts.fillColor || '#ffffff'}
                                    onChange={(e) => handleChange('fillColor', e.target.value)}
                                />
                                <span className="font-mono text-[10px] uppercase truncate">{opts.fillColor || '#ffffff'}</span>
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-ae-muted text-[10px] font-medium block">Tracking (Spacing)</label>
                            <div className="flex items-center bg-black/40 border border-ae-border rounded px-2 py-0.5">
                                <ScrubbableInput
                                    className="w-full bg-transparent text-ae-accent font-mono text-2xs text-right outline-none"
                                    value={opts.tracking ?? 0}
                                    onChange={(val) => handleChange('tracking', Number(val))}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Text Alignment */}
                    <div className="space-y-1 pt-1">
                        <label className="text-ae-muted text-[10px] font-medium block">Text Alignment</label>
                        <div className="flex items-center gap-1 bg-black/30 p-1 rounded border border-ae-border/60">
                            {[
                                { id: 'left', icon: AlignLeft, label: 'Align Left' },
                                { id: 'center', icon: AlignCenter, label: 'Align Center' },
                                { id: 'right', icon: AlignRight, label: 'Align Right' },
                            ].map(item => {
                                const IconComponent = item.icon
                                const isActive = (opts.align || 'center') === item.id
                                return (
                                    <button
                                        key={item.id}
                                        title={item.label}
                                        onClick={() => handleChange('align', item.id)}
                                        className={`flex-1 py-1 flex justify-center items-center rounded transition-colors ${
                                            isActive ? 'bg-ae-accent text-white font-semibold' : 'hover:bg-ae-hover text-ae-muted hover:text-ae-text'
                                        }`}
                                    >
                                        <IconComponent className="w-3.5 h-3.5" />
                                    </button>
                                )
                            })}
                        </div>
                    </div>

                    {/* ADVANCED TEXT SETTINGS DROPDOWN */}
                    <div className="pt-3 border-t border-ae-border space-y-2">
                        <button
                            onClick={() => setAdvancedOpen(!advancedOpen)}
                            className="w-full flex items-center justify-between py-1 px-1.5 rounded hover:bg-ae-hover font-semibold text-ae-text text-xs transition-colors"
                        >
                            <div className="flex items-center gap-1.5">
                                <Settings2 className="w-3.5 h-3.5 text-ae-accent" />
                                <span>Advanced Text Settings</span>
                            </div>
                            {advancedOpen ? (
                                <ChevronDown className="w-3.5 h-3.5 text-ae-muted" />
                            ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-ae-muted" />
                            )}
                        </button>

                        {advancedOpen && (
                            <div className="space-y-3 pl-1 pr-1 pt-1 animate-in fade-in duration-150">
                                {/* Text Transform / Case */}
                                <div className="space-y-1">
                                    <label className="text-ae-muted text-[10px] font-medium block">Text Case</label>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        {TEXT_TRANSFORMS.map(tf => (
                                            <button
                                                key={tf.id}
                                                onClick={() => handleChange('textTransform', tf.id)}
                                                className={`py-1 px-2 rounded text-[11px] font-medium border transition-colors ${
                                                    (opts.textTransform || 'none') === tf.id
                                                        ? 'bg-ae-accent text-white border-ae-accent font-semibold'
                                                        : 'bg-black/30 text-ae-muted border-ae-border/60 hover:text-ae-text'
                                                }`}
                                            >
                                                {tf.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Font Weight / Style */}
                                <div className="space-y-1">
                                    <label className="text-ae-muted text-[10px] font-medium block">Font Weight</label>
                                    <select
                                        className="w-full bg-black/40 text-ae-text border border-ae-border rounded px-2 py-1 outline-none focus:border-ae-accent text-2xs cursor-pointer"
                                        value={opts.fontWeight || 'normal'}
                                        onChange={(e) => handleChange('fontWeight', e.target.value)}
                                    >
                                        {FONT_WEIGHTS.map(w => (
                                            <option key={w.id} value={w.id}>
                                                {w.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                {/* Text Stroke / Outline */}
                                <div className="space-y-2 pt-1 border-t border-white/5">
                                    <div className="flex items-center justify-between">
                                        <span className="font-medium text-[10px] text-ae-muted">Text Stroke (Outline)</span>
                                        <input
                                            type="checkbox"
                                            checked={!!opts.strokeEnabled}
                                            onChange={(e) => handleChange('strokeEnabled', e.target.checked)}
                                            className="w-3.5 h-3.5 accent-ae-accent cursor-pointer"
                                        />
                                    </div>

                                    {opts.strokeEnabled && (
                                        <div className="grid grid-cols-2 gap-2 bg-black/30 p-2 rounded border border-ae-border/50">
                                            <div>
                                                <label className="text-ae-muted text-[9px] block">Width (px)</label>
                                                <ScrubbableInput
                                                    className="w-full bg-black/40 border border-ae-border rounded px-1.5 py-0.5 text-ae-accent font-mono text-right outline-none text-2xs"
                                                    value={opts.strokeWidth ?? 2}
                                                    onChange={(val) => handleChange('strokeWidth', Number(val))}
                                                />
                                            </div>
                                            <div>
                                                <label className="text-ae-muted text-[9px] block">Stroke Color</label>
                                                <input
                                                    type="color"
                                                    className="w-full h-5 bg-transparent border border-ae-border rounded cursor-pointer"
                                                    value={opts.strokeColor || '#000000'}
                                                    onChange={(e) => handleChange('strokeColor', e.target.value)}
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Text Drop Shadow */}
                                <div className="space-y-2 pt-1 border-t border-white/5">
                                    <div className="flex items-center justify-between">
                                        <span className="font-medium text-[10px] text-ae-muted">Text Drop Shadow</span>
                                        <input
                                            type="checkbox"
                                            checked={!!opts.shadowEnabled}
                                            onChange={(e) => handleChange('shadowEnabled', e.target.checked)}
                                            className="w-3.5 h-3.5 accent-ae-accent cursor-pointer"
                                        />
                                    </div>

                                    {opts.shadowEnabled && (
                                        <div className="grid grid-cols-2 gap-2 bg-black/30 p-2 rounded border border-ae-border/50">
                                            <div>
                                                <label className="text-ae-muted text-[9px] block">Blur Radius</label>
                                                <ScrubbableInput
                                                    className="w-full bg-black/40 border border-ae-border rounded px-1.5 py-0.5 text-ae-accent font-mono text-right outline-none text-2xs"
                                                    value={opts.shadowBlur ?? 8}
                                                    onChange={(val) => handleChange('shadowBlur', Number(val))}
                                                />
                                            </div>
                                            <div>
                                                <label className="text-ae-muted text-[9px] block">Shadow Color</label>
                                                <input
                                                    type="color"
                                                    className="w-full h-5 bg-transparent border border-ae-border rounded cursor-pointer"
                                                    value={opts.shadowColor || '#000000'}
                                                    onChange={(e) => handleChange('shadowColor', e.target.value)}
                                                />
                                            </div>
                                            <div>
                                                <label className="text-ae-muted text-[9px] block">Offset X</label>
                                                <ScrubbableInput
                                                    className="w-full bg-black/40 border border-ae-border rounded px-1.5 py-0.5 text-ae-accent font-mono text-right outline-none text-2xs"
                                                    value={opts.shadowOffsetX ?? 2}
                                                    onChange={(val) => handleChange('shadowOffsetX', Number(val))}
                                                />
                                            </div>
                                            <div>
                                                <label className="text-ae-muted text-[9px] block">Offset Y</label>
                                                <ScrubbableInput
                                                    className="w-full bg-black/40 border border-ae-border rounded px-1.5 py-0.5 text-ae-accent font-mono text-right outline-none text-2xs"
                                                    value={opts.shadowOffsetY ?? 2}
                                                    onChange={(val) => handleChange('shadowOffsetY', Number(val))}
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </aside>
    )
}
