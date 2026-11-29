import React, { useState } from 'react'
import useStore from '../store/useStore'
import ScrubbableInput from './ScrubbableInput'
import { getInterpolatedTransform } from '../utils/interpolation'
import { ensureFontLoaded } from '../utils/fontLoader'
import { Type, AlignLeft, AlignCenter, AlignRight, ChevronDown, ChevronRight, Settings2, Sparkles } from 'lucide-react'

const FONT_FAMILIES = [
    'Arial',
    'Inter',
    'Montserrat',
    'Roboto',
    'Poppins',
    'Open Sans',
    'Lato',
    'Oswald',
    'Playfair Display',
    'Impact',
    'Georgia',
    'Times New Roman',
    'Courier New',
    'Trebuchet MS',
    'Verdana',
    'Comic Sans MS'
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

export default function CharacterPanel() {
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const selectedClip = useStore(state => state.selectedClip)
    const selectedTrackId = useStore(state => state.selectedTrack)
    const selectedTrackIds = useStore(state => state.selectedTrackIds)
    const currentTime = useStore(state => state.currentTime)
    const updateTextProperty = useStore(state => state.updateTextProperty)
    const commitHistory = useStore(state => state.commitHistory)

    const [advancedOpen, setAdvancedOpen] = useState(true)
    const [selectedCharIndex, setSelectedCharIndex] = useState(0)

    const candidateTrackIds = [selectedClip?.trackId, selectedTrackId, ...[...(selectedTrackIds || [])].reverse()].filter(Boolean)
    const candidateTracks = candidateTrackIds
        .map(id => activeComp?.tracks?.find(t => t.id === id))
        .filter(Boolean)
    const selectedTrack = candidateTracks.find(t => t.type === 'text') || candidateTracks[0] || null

    const isTextLayer = selectedTrack && selectedTrack.type === 'text'
    const opts = selectedTrack?.textOptions || {}
    const transformValues = getInterpolatedTransform(selectedTrack?.transform, currentTime) || {}
    const resolvedFontSize = transformValues.fontSize ?? opts.fontSize ?? 100
    const resolvedLineHeight = transformValues.lineHeight ?? opts.lineHeight ?? 1.2
    const resolvedTracking = transformValues.tracking ?? opts.tracking ?? 0
    const resolvedStrokeWidth = transformValues.strokeWidth ?? opts.strokeWidth ?? 2

    const handleChange = (prop, val, shouldCommit = true) => {
        if (!selectedTrack) return
        if (shouldCommit) commitHistory('Edit Text Property')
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
                            onFocus={() => commitHistory('Edit Text Content')}
                            onChange={(e) => handleChange('text', e.target.value, false)}
                            placeholder="Enter text..."
                        />
                    </div>

                    {/* Font Family */}
                    <div className="space-y-1">
                        <label className="text-ae-muted text-[10px] font-medium block">Font Family</label>
                        <select
                            className="w-full bg-black/40 text-ae-text border border-ae-border rounded px-2 py-1 outline-none focus:border-ae-accent text-2xs cursor-pointer"
                            value={opts.fontFamily || 'Arial'}
                            onChange={(e) => {
                                const newFont = e.target.value;
                                handleChange('fontFamily', newFont);
                                ensureFontLoaded(newFont);
                            }}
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
                                    value={resolvedFontSize}
                                    onDragStart={() => commitHistory('Change Font Size')}
                                    onChange={(val) => handleChange('fontSize', Math.max(1, Number(val)), false)}
                                />
                                <span className="text-ae-muted text-[10px] ml-1">px</span>
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-ae-muted text-[10px] font-medium block">Line Height</label>
                            <div className="flex items-center bg-black/40 border border-ae-border rounded px-2 py-0.5">
                                <ScrubbableInput
                                    className="w-full bg-transparent text-ae-accent font-mono text-2xs text-right outline-none"
                                    value={resolvedLineHeight}
                                    onDragStart={() => commitHistory('Change Line Height')}
                                    onChange={(val) => handleChange('lineHeight', Number(val), false)}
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
                                    onFocus={() => commitHistory('Change Text Fill Color')}
                                    onChange={(e) => handleChange('fillColor', e.target.value, false)}
                                />
                                <span className="font-mono text-[10px] uppercase truncate">{opts.fillColor || '#ffffff'}</span>
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-ae-muted text-[10px] font-medium block">Tracking (Spacing)</label>
                            <div className="flex items-center bg-black/40 border border-ae-border rounded px-2 py-0.5">
                                <ScrubbableInput
                                    className="w-full bg-transparent text-ae-accent font-mono text-2xs text-right outline-none"
                                    value={resolvedTracking}
                                    onDragStart={() => commitHistory('Change Letter Spacing')}
                                    onChange={(val) => handleChange('tracking', Number(val), false)}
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
                                                    value={resolvedStrokeWidth}
                                                    onDragStart={() => commitHistory('Change Text Stroke Width')}
                                                    onChange={(val) => handleChange('strokeWidth', Number(val), false)}
                                                />
                                            </div>
                                            <div>
                                                <label className="text-ae-muted text-[9px] block">Stroke Color</label>
                                                <input
                                                    type="color"
                                                    className="w-full h-5 bg-transparent border border-ae-border rounded cursor-pointer"
                                                    value={opts.strokeColor || '#000000'}
                                                    onFocus={() => commitHistory('Change Text Stroke Color')}
                                                    onChange={(e) => handleChange('strokeColor', e.target.value, false)}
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
                                                    onDragStart={() => commitHistory('Change Text Shadow Blur')}
                                                    onChange={(val) => handleChange('shadowBlur', Number(val), false)}
                                                />
                                            </div>
                                            <div>
                                                <label className="text-ae-muted text-[9px] block">Shadow Color</label>
                                                <input
                                                    type="color"
                                                    className="w-full h-5 bg-transparent border border-ae-border rounded cursor-pointer"
                                                    value={opts.shadowColor || '#000000'}
                                                    onFocus={() => commitHistory('Change Text Shadow Color')}
                                                    onChange={(e) => handleChange('shadowColor', e.target.value, false)}
                                                />
                                            </div>
                                            <div>
                                                <label className="text-ae-muted text-[9px] block">Offset X</label>
                                                <ScrubbableInput
                                                    className="w-full bg-black/40 border border-ae-border rounded px-1.5 py-0.5 text-ae-accent font-mono text-right outline-none text-2xs"
                                                    value={opts.shadowOffsetX ?? 2}
                                                    onDragStart={() => commitHistory('Change Text Shadow Offset X')}
                                                    onChange={(val) => handleChange('shadowOffsetX', Number(val), false)}
                                                />
                                            </div>
                                            <div>
                                                <label className="text-ae-muted text-[9px] block">Offset Y</label>
                                                <ScrubbableInput
                                                    className="w-full bg-black/40 border border-ae-border rounded px-1.5 py-0.5 text-ae-accent font-mono text-right outline-none text-2xs"
                                                    value={opts.shadowOffsetY ?? 2}
                                                    onDragStart={() => commitHistory('Change Text Shadow Offset Y')}
                                                    onChange={(val) => handleChange('shadowOffsetY', Number(val), false)}
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Per-Character Styling (Character Inspector) */}
                                <div className="space-y-2 pt-2 border-t border-white/10">
                                    <div className="flex items-center justify-between">
                                        <span className="font-semibold text-xs text-ae-text flex items-center gap-1">
                                            <Sparkles className="w-3.5 h-3.5 text-ae-accent" /> Per-Character Inspector
                                        </span>
                                        {opts.charOverrides && Object.keys(opts.charOverrides).length > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    commitHistory('Clear Per-Character Overrides');
                                                    handleChange('charOverrides', {});
                                                }}
                                                className="text-[10px] text-red-400 hover:underline"
                                            >
                                                Clear All
                                            </button>
                                        )}
                                    </div>

                                    {/* Character Selector Chips */}
                                    <div className="bg-black/30 p-2 rounded border border-ae-border/50 space-y-2">
                                        <span className="text-ae-muted text-[9px] block">Select Character to Format:</span>
                                        <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto custom-scrollbar p-1 bg-black/40 rounded border border-ae-border/40">
                                            {(opts.text || '').split('').map((ch, idx) => {
                                                const hasOv = !!(opts.charOverrides && opts.charOverrides[idx]);
                                                return (
                                                    <button
                                                        key={idx}
                                                        type="button"
                                                        onClick={() => setSelectedCharIndex(idx)}
                                                        className={`min-w-[20px] h-6 px-1 rounded text-2xs font-mono flex items-center justify-center transition-all ${
                                                            selectedCharIndex === idx
                                                                ? 'bg-ae-accent text-white font-bold shadow'
                                                                : hasOv
                                                                ? 'bg-ae-accent/30 text-ae-accent border border-ae-accent/50'
                                                                : 'bg-ae-dark text-ae-muted hover:text-white border border-ae-border/50'
                                                        }`}
                                                    >
                                                        {ch === ' ' ? '␣' : ch}
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        {/* Controls for Active Selected Character */}
                                        {selectedCharIndex >= 0 && selectedCharIndex < (opts.text || '').length && (() => {
                                            const charOv = (opts.charOverrides || {})[selectedCharIndex] || {};
                                            const currentChar = (opts.text || '')[selectedCharIndex];

                                            const updateCharOv = (key, val, shouldCommit = false) => {
                                                if (shouldCommit) commitHistory(`Edit Char '${currentChar}' ${key}`);
                                                const currentMap = opts.charOverrides || {};
                                                const updated = {
                                                    ...currentMap,
                                                    [selectedCharIndex]: {
                                                        ...(currentMap[selectedCharIndex] || {}),
                                                        [key]: val
                                                    }
                                                };
                                                handleChange('charOverrides', updated, false);
                                            };

                                            const resetChar = () => {
                                                commitHistory(`Reset Char '${currentChar}'`);
                                                const currentMap = { ...(opts.charOverrides || {}) };
                                                delete currentMap[selectedCharIndex];
                                                handleChange('charOverrides', currentMap, false);
                                            };

                                            return (
                                                <div className="space-y-2 pt-1 border-t border-ae-border/40">
                                                    <div className="flex items-center justify-between text-2xs font-mono">
                                                        <span className="text-ae-accent">
                                                            Char [{selectedCharIndex}]: <strong className="text-white font-bold">"{currentChar === ' ' ? 'Space' : currentChar}"</strong>
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={resetChar}
                                                            className="text-[9px] text-ae-muted hover:text-red-400 underline"
                                                        >
                                                            Reset Char
                                                        </button>
                                                    </div>

                                                    <div className="grid grid-cols-2 gap-2">
                                                        <div>
                                                            <label className="text-ae-muted text-[9px] block">Char Fill Color</label>
                                                            <input
                                                                type="color"
                                                                className="w-full h-5 bg-transparent border border-ae-border rounded cursor-pointer"
                                                                value={charOv.fillColor || opts.fillColor || '#ffffff'}
                                                                onFocus={() => commitHistory('Change Char Color')}
                                                                onChange={(e) => updateCharOv('fillColor', e.target.value)}
                                                            />
                                                        </div>

                                                        <div>
                                                            <label className="text-ae-muted text-[9px] block">Scale</label>
                                                            <ScrubbableInput
                                                                className="w-full bg-black/40 border border-ae-border rounded px-1.5 py-0.5 text-ae-accent font-mono text-right outline-none text-2xs"
                                                                value={charOv.scale ?? 1}
                                                                step={0.1}
                                                                onDragStart={() => commitHistory('Change Char Scale')}
                                                                onChange={(val) => updateCharOv('scale', Number(val))}
                                                            />
                                                        </div>

                                                        <div>
                                                            <label className="text-ae-muted text-[9px] block">Rotation (°)</label>
                                                            <ScrubbableInput
                                                                className="w-full bg-black/40 border border-ae-border rounded px-1.5 py-0.5 text-ae-accent font-mono text-right outline-none text-2xs"
                                                                value={charOv.rotation ?? 0}
                                                                onDragStart={() => commitHistory('Change Char Rotation')}
                                                                onChange={(val) => updateCharOv('rotation', Number(val))}
                                                            />
                                                        </div>

                                                        <div>
                                                            <label className="text-ae-muted text-[9px] block">Opacity (%)</label>
                                                            <ScrubbableInput
                                                                className="w-full bg-black/40 border border-ae-border rounded px-1.5 py-0.5 text-ae-accent font-mono text-right outline-none text-2xs"
                                                                value={charOv.opacity ?? 100}
                                                                min={0}
                                                                max={100}
                                                                onDragStart={() => commitHistory('Change Char Opacity')}
                                                                onChange={(val) => updateCharOv('opacity', Number(val))}
                                                            />
                                                        </div>

                                                        <div>
                                                            <label className="text-ae-muted text-[9px] block">X Offset (px)</label>
                                                            <ScrubbableInput
                                                                className="w-full bg-black/40 border border-ae-border rounded px-1.5 py-0.5 text-ae-accent font-mono text-right outline-none text-2xs"
                                                                value={charOv.xOffset ?? 0}
                                                                onDragStart={() => commitHistory('Change Char X Offset')}
                                                                onChange={(val) => updateCharOv('xOffset', Number(val))}
                                                            />
                                                        </div>

                                                        <div>
                                                            <label className="text-ae-muted text-[9px] block">Y Offset (px)</label>
                                                            <ScrubbableInput
                                                                className="w-full bg-black/40 border border-ae-border rounded px-1.5 py-0.5 text-ae-accent font-mono text-right outline-none text-2xs"
                                                                value={charOv.yOffset ?? 0}
                                                                onDragStart={() => commitHistory('Change Char Y Offset')}
                                                                onChange={(val) => updateCharOv('yOffset', Number(val))}
                                                            />
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })()}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </aside>
    )
}
