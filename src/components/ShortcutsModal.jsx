import React, { useState, useEffect, useRef } from 'react'
import useStore from '../store/useStore'
import { pipeline, env } from '@xenova/transformers'
import { Palette, Cpu, ZoomIn, Keyboard, Settings, X, Check, AlertTriangle } from 'lucide-react'
import { WHISPER_MODELS } from '../constants/captionStudio'

env.allowLocalModels = false
env.useBrowserCache = true

const PRESETS = [
    { name: 'Blue',       color: '#007acc' },
    { name: 'Purple',     color: '#7c4dff' },
    { name: 'Cyan',       color: '#00bcd4' },
    { name: 'Green',      color: '#2ecc71' },
    { name: 'Orange',     color: '#f39c12' },
    { name: 'Red',        color: '#e74c3c' },
    { name: 'Pink',       color: '#e91e63' },
    { name: 'Gold',       color: '#f0a030' },
    { name: 'Teal',       color: '#009688' },
    { name: 'Indigo',     color: '#3f51b5' },
    { name: 'Lime',       color: '#8bc34a' },
    { name: 'White',      color: '#d4d4d4' },
]

const SHORTCUT_LABELS = {
    playPause:       'Play / Pause',
    nextKeyframe:    'Jump to Next Keyframe',
    prevKeyframe:    'Jump to Previous Keyframe',
    easyEase:        'Easy Ease (Bezier)',
    deleteKeyframes: 'Delete Selection',
    splitLayer:      'Blade / Cut Layer',
    workAreaStart:   'Set Work Area Start',
    workAreaEnd:     'Set Work Area End',
    revealAnchorPoint: 'Reveal Anchor Point',
    revealPosition:  'Reveal Position',
    revealScale:     'Reveal Scale',
    revealRotation:  'Reveal Rotation',
    revealOpacity:   'Reveal Opacity',
    revealAnimated:  'Reveal Animated Properties',
}

const formatKeyCode = (code) => {
    if (!code) return 'Unbound'
    if (code.startsWith('Key')) return code.slice(3)
    if (code.startsWith('Digit')) return code.slice(5)
    if (code.startsWith('Arrow')) return code.slice(5)
    if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`
    return code
}

const findDuplicateBindings = (shortcuts) => {
    const actionsByCode = {}
    Object.entries(shortcuts).forEach(([action, code]) => {
        if (!code) return
        actionsByCode[code] = [...(actionsByCode[code] || []), action]
    })
    return Object.values(actionsByCode).filter(actions => actions.length > 1)
}

function KeyBadge({ children }) {
    return <span className="font-mono text-2xs bg-ae-surface px-2 py-0.5 rounded border border-ae-border text-ae-text">{children}</span>
}

export default function ShortcutsModal() {
    const showShortcutsModal   = useStore(state => state.showShortcutsModal)
    const setShowShortcutsModal = useStore(state => state.setShowShortcutsModal)
    const shortcuts             = useStore(state => state.shortcuts)
    const updateShortcut        = useStore(state => state.updateShortcut)
    const accentColor           = useStore(state => state.accentColor)
    const setAccentColor        = useStore(state => state.setAccentColor)
    const whisperModel          = useStore(state => state.whisperModel)
    const setWhisperModel       = useStore(state => state.setWhisperModel)

    const [listeningTo, setListeningTo] = useState(null)
    const [hexInput, setHexInput]       = useState(accentColor)
    const [hexValid, setHexValid]       = useState(true)
    const [downloadedModels, setDownloadedModels] = useState({})
    const [downloadingState, setDownloadingState] = useState({})
    const colorInputRef = useRef(null)

    const currentWhisperModel = whisperModel || 'Xenova/whisper-tiny.en'

    useEffect(() => { setHexInput(accentColor) }, [accentColor])

    useEffect(() => {
        if (!showShortcutsModal) return
        let isMounted = true
        const checkCache = async () => {
            if (typeof window === 'undefined' || !('caches' in window)) return
            try {
                const cacheNames = await caches.keys()
                const cachedMap = {}
                for (const model of WHISPER_MODELS) {
                    let isCached = false
                    for (const name of cacheNames) {
                        const cache = await caches.open(name)
                        const keys = await cache.keys()
                        if (keys.some(req => req.url.includes(model.id) || req.url.includes(encodeURIComponent(model.id)))) {
                            isCached = true
                            break
                        }
                    }
                    if (isCached) {
                        cachedMap[model.id] = true
                    }
                }
                if (isMounted) {
                    setDownloadedModels(prev => ({ ...prev, ...cachedMap }))
                }
            } catch (err) {
                console.warn('[ShortcutsModal] Cache check failed:', err)
            }
        }
        checkCache()
        return () => { isMounted = false }
    }, [showShortcutsModal])

    useEffect(() => {
        if (!listeningTo) return
        const handleKeyDown = (e) => {
            e.preventDefault()
            e.stopPropagation()
            if (e.code !== 'Escape') updateShortcut(listeningTo, e.code)
            setListeningTo(null)
        }
        window.addEventListener('keydown', handleKeyDown, { capture: true })
        return () => window.removeEventListener('keydown', handleKeyDown, { capture: true })
    }, [listeningTo, updateShortcut])

    const applyHexInput = () => {
        const clean = hexInput.trim()
        const full  = clean.startsWith('#') ? clean : '#' + clean
        if (/^#[0-9A-Fa-f]{6}$/.test(full)) {
            setHexValid(true)
            setAccentColor(full)
        } else {
            setHexValid(false)
        }
    }

    const handleDownloadModel = async (e, modelId) => {
        e.stopPropagation()
        setDownloadingState(prev => ({
            ...prev,
            [modelId]: { isDownloading: true, progress: 0 }
        }))

        try {
            await pipeline('automatic-speech-recognition', modelId, {
                progress_callback: (p) => {
                    if (p.status === 'progress' || p.status === 'downloading') {
                        const loadedPct = Math.round(p.progress || 0)
                        setDownloadingState(prev => ({
                            ...prev,
                            [modelId]: { isDownloading: true, progress: loadedPct }
                        }))
                    }
                }
            })
            setDownloadedModels(prev => ({ ...prev, [modelId]: true }))
        } catch (err) {
            console.error(`[ShortcutsModal] Failed to pre-download ${modelId}:`, err)
        } finally {
            setDownloadingState(prev => ({
                ...prev,
                [modelId]: { isDownloading: false, progress: 0 }
            }))
        }
    }

    if (!showShortcutsModal) return null

    const duplicateGroups = findDuplicateBindings(shortcuts)
    const duplicateActions = new Set(duplicateGroups.flat())

    return (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[100] flex items-center justify-center">
            <div
                className="bg-ae-panel border border-ae-border rounded-xl shadow-2xl flex flex-col overflow-hidden"
                style={{ width: 480, maxHeight: '90vh' }}
            >
                <div className="h-11 border-b border-ae-border flex items-center justify-between px-5 shrink-0"
                    style={{ background: 'rgba(0,0,0,0.2)' }}>
                    <div className="flex items-center gap-2">
                        <Settings size={15} className="text-ae-accent" />
                        <h2 className="text-sm font-semibold text-ae-text">Settings &amp; Shortcuts</h2>
                    </div>
                    <button
                        onClick={() => setShowShortcutsModal(false)}
                        className="w-6 h-6 flex items-center justify-center rounded hover:bg-ae-hover text-ae-muted hover:text-white"
                    >
                        <X size={15} />
                    </button>
                </div>

                <div className="overflow-y-auto flex-1 p-5 flex flex-col gap-6">

                    <section>
                        <div className="flex items-center gap-2 text-xs font-semibold text-ae-accent uppercase tracking-widest mb-3">
                            <Palette size={14} />
                            <span>Theme Accent Color</span>
                        </div>

                        <div className="flex items-center gap-3 mb-4">
                            <button
                                title="Open colour picker"
                                onClick={() => colorInputRef.current?.click()}
                                className="w-10 h-10 rounded-lg border-2 border-ae-border shadow-lg transition-transform hover:scale-110"
                                style={{ backgroundColor: accentColor }}
                            />
                            <div className="flex flex-col gap-1 flex-1">
                                <div className="flex items-center gap-2">
                                    <span className="text-ae-muted text-2xs w-6">#</span>
                                    <input
                                        type="text"
                                        value={hexInput.replace('#', '')}
                                        onChange={e => {
                                            setHexInput('#' + e.target.value)
                                            setHexValid(true)
                                        }}
                                        onBlur={applyHexInput}
                                        onKeyDown={e => { if (e.key === 'Enter') applyHexInput() }}
                                        maxLength={6}
                                        placeholder="007acc"
                                        className={`bg-ae-dark border rounded px-2 py-1 text-xs font-mono w-28 uppercase
                                            ${hexValid ? 'border-ae-border text-ae-text' : 'border-red-500 text-red-400'}`}
                                    />
                                    <button
                                        onClick={applyHexInput}
                                        className="px-2.5 py-1 text-2xs rounded bg-ae-surface hover:bg-ae-hover text-ae-text border border-ae-border transition-colors font-medium"
                                    >
                                        Apply
                                    </button>
                                </div>
                                {!hexValid && (
                                    <span className="text-red-400 text-2xs">Enter a valid 6-character hex code</span>
                                )}
                            </div>
                            <input
                                ref={colorInputRef}
                                type="color"
                                value={accentColor}
                                onChange={e => {
                                    setAccentColor(e.target.value)
                                    setHexInput(e.target.value)
                                    setHexValid(true)
                                }}
                                className="sr-only"
                            />
                        </div>

                        <div className="flex gap-2 flex-wrap">
                            {PRESETS.map(({ name, color }) => (
                                <button
                                    key={color}
                                    title={name}
                                    onClick={() => {
                                        setAccentColor(color)
                                        setHexInput(color)
                                        setHexValid(true)
                                    }}
                                    className={`w-7 h-7 rounded-md transition-all relative border ${
                                        accentColor === color
                                            ? 'border-white scale-110 shadow-md ring-2 ring-white/30'
                                            : 'border-transparent hover:scale-105 opacity-80 hover:opacity-100'
                                    }`}
                                    style={{ backgroundColor: color }}
                                >
                                    {accentColor === color && (
                                        <span className="absolute inset-0 flex items-center justify-center text-white text-xs font-bold drop-shadow">
                                            <Check size={12} />
                                        </span>
                                    )}
                                    <span className="sr-only">{name}</span>
                                </button>
                            ))}
                        </div>

                        <p className="text-2xs text-ae-muted mt-3">
                            Changes apply live — affects buttons, highlights, keyframes and selected states across the entire UI.
                        </p>
                    </section>

                    <div className="h-px bg-ae-border" />

                    <section>
                        <div className="flex items-center gap-2 text-xs font-semibold text-ae-accent uppercase tracking-widest mb-3">
                            <Cpu size={14} />
                            <span>Transcription Model</span>
                        </div>
                        <p className="text-2xs text-ae-muted mb-3">
                            Select a Whisper speech recognition model for auto-subtitles. Download models in advance for instant transcription.
                        </p>

                        <div className="flex flex-col gap-2">
                            {WHISPER_MODELS.map((model) => {
                                const isSelected = currentWhisperModel === model.id
                                const isDownloaded = !!downloadedModels[model.id]
                                const downloadingInfo = downloadingState[model.id]
                                const isDownloading = downloadingInfo?.isDownloading
                                const progress = downloadingInfo?.progress || 0

                                return (
                                    <div
                                        key={model.id}
                                        onClick={() => setWhisperModel(model.id)}
                                        className={`p-3 rounded-lg border cursor-pointer transition-all flex items-center justify-between gap-3 ${
                                            isSelected
                                                ? 'bg-ae-accent/15 border-ae-accent shadow-sm'
                                                : 'bg-black/20 border-ae-border/60 hover:border-ae-muted hover:bg-black/30'
                                        }`}
                                    >
                                        <div className="flex items-center gap-3 min-w-0 flex-1">
                                            <div
                                                className={`w-4 h-4 rounded-full border shrink-0 flex items-center justify-center transition-colors ${
                                                    isSelected ? 'border-ae-accent bg-ae-accent' : 'border-ae-border'
                                                }`}
                                            >
                                                {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                                            </div>

                                            <div className="flex flex-col min-w-0 flex-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className={`text-xs font-mono font-medium ${isSelected ? 'text-white' : 'text-ae-text'}`}>
                                                        {model.id}
                                                    </span>
                                                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-ae-surface border border-ae-border text-ae-muted shrink-0">
                                                        {model.size}
                                                    </span>
                                                </div>
                                                <span className="text-2xs text-ae-muted mt-0.5">{model.desc}</span>
                                            </div>
                                        </div>

                                        <div className="shrink-0 flex items-center gap-2">
                                            {isDownloading ? (
                                                <div className="flex items-center gap-2 text-2xs font-mono text-ae-accent">
                                                    <span className="animate-pulse">Downloading...</span>
                                                    <span className="w-10 text-right">{progress}%</span>
                                                </div>
                                            ) : isDownloaded ? (
                                                <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded flex items-center gap-1">
                                                    <Check size={10} /> Downloaded
                                                </span>
                                            ) : (
                                                <button
                                                    onClick={(e) => handleDownloadModel(e, model.id)}
                                                    className="px-2.5 py-1 text-2xs bg-ae-surface hover:bg-ae-hover border border-ae-border rounded text-ae-text transition-colors"
                                                >
                                                    Pre-download
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    </section>

                    <div className="h-px bg-ae-border" />

                    <section>
                        <div className="flex items-center gap-2 text-xs font-semibold text-ae-accent uppercase tracking-widest mb-3">
                            <ZoomIn size={14} />
                            <span>Zoom & Navigation Shortcuts</span>
                        </div>
                        <div className="flex flex-col gap-2 bg-black/20 p-3 rounded-lg border border-ae-border/40 text-xs">
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Play from Start (restarts if playing)</span>
                                <KeyBadge>0 / Numpad 0</KeyBadge>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Go to Work Area Start / End</span>
                                <KeyBadge>Home / End</KeyBadge>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Previous / Next Frame</span>
                                <KeyBadge>Page Up / Page Down</KeyBadge>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Split Layer at Playhead</span>
                                <KeyBadge>{formatKeyCode(shortcuts.splitLayer)} / Ctrl + K / Ctrl + Shift + D</KeyBadge>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Duplicate Layer</span>
                                <KeyBadge>Ctrl + D</KeyBadge>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Copy / Paste Layers (any composition)</span>
                                <KeyBadge>Ctrl + C / Ctrl + V</KeyBadge>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Copy Selected Effect / Paste onto Selected Layers</span>
                                <KeyBadge>Ctrl + C / Ctrl + V</KeyBadge>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Selection / Hand / Zoom / Pen Tools</span>
                                <KeyBadge>V / H / Z / G</KeyBadge>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Zoom Viewport Canvas In / Out</span>
                                <span className="font-mono text-2xs bg-ae-surface px-2 py-0.5 rounded border border-ae-border text-ae-text">Ctrl + (+) / Ctrl + (-)</span>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Reset Viewport Zoom (Fit Screen)</span>
                                <span className="font-mono text-2xs bg-ae-surface px-2 py-0.5 rounded border border-ae-border text-ae-text">Ctrl + 0</span>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Zoom Timeline Tracks</span>
                                <span className="font-mono text-2xs bg-ae-surface px-2 py-0.5 rounded border border-ae-border text-ae-text">Mouse Wheel on Timeline</span>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Scroll Timeline Horizontally</span>
                                <span className="font-mono text-2xs bg-ae-surface px-2 py-0.5 rounded border border-ae-border text-ae-text">Shift + Mouse Wheel</span>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Deselect Keyframes</span>
                                <span className="font-mono text-2xs bg-ae-surface px-2 py-0.5 rounded border border-ae-border text-ae-text">Click Empty Space</span>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Single-Click Field Edit</span>
                                <span className="font-mono text-2xs bg-ae-surface px-2 py-0.5 rounded border border-ae-border text-ae-text">Single Click Number Field</span>
                            </div>
                        </div>
                    </section>

                    <div className="h-px bg-ae-border" />

                    <section>
                        <div className="flex items-center gap-2 text-xs font-semibold text-ae-accent uppercase tracking-widest mb-3">
                            <Keyboard size={14} />
                            <span>Keyboard Shortcuts</span>
                        </div>
                        <p className="text-2xs text-ae-muted mb-3">Click a shortcut to rebind it, then press the desired key. Press Escape to cancel.</p>

                        {duplicateGroups.length > 0 && (
                            <div className="mb-3 flex items-start gap-2 text-2xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2.5 py-2">
                                <AlertTriangle size={12} className="shrink-0 mt-px" />
                                <div className="flex flex-col gap-0.5">
                                    {duplicateGroups.map(actions => (
                                        <span key={actions.join('|')}>
                                            {formatKeyCode(shortcuts[actions[0]])} is bound to {actions.map(a => SHORTCUT_LABELS[a] || a).join(', ')}. Only one of these actions will run.
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className="flex flex-col gap-2.5">
                            {Object.keys(shortcuts).map(action => (
                                <div key={action} className="flex justify-between items-center text-xs">
                                    <span className="text-ae-text">{SHORTCUT_LABELS[action] || action}</span>
                                    <button
                                        onClick={() => setListeningTo(action)}
                                        className={`px-3 py-1.5 rounded border transition-colors w-36 text-center font-mono text-2xs flex items-center justify-center gap-1
                                            ${listeningTo === action
                                                ? 'border-ae-accent text-white'
                                                : duplicateActions.has(action)
                                                ? 'bg-ae-surface border-amber-500/60 text-amber-300 hover:text-white'
                                                : 'bg-ae-surface border-ae-border text-ae-muted hover:text-white hover:border-ae-muted'}`}
                                        style={listeningTo === action ? { backgroundColor: accentColor } : {}}
                                    >
                                        {listeningTo === action ? 'Listening...' : (
                                            <>
                                                {duplicateActions.has(action) && <AlertTriangle size={10} />}
                                                {formatKeyCode(shortcuts[action])}
                                            </>
                                        )}
                                    </button>
                                </div>
                            ))}
                        </div>
                    </section>
                </div>

                <div className="h-12 border-t border-ae-border flex items-center justify-end px-5 shrink-0"
                    style={{ background: 'rgba(0,0,0,0.15)' }}>
                    <button
                        onClick={() => setShowShortcutsModal(false)}
                        className="px-5 py-1.5 text-white text-xs rounded-lg hover:brightness-110 transition-all font-medium"
                        style={{ backgroundColor: accentColor }}
                    >Done</button>
                </div>
            </div>
        </div>
    )
}
