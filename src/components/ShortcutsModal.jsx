import React, { useState, useEffect, useRef } from 'react'
import useStore from '../store/useStore'
import { pipeline, env } from '@xenova/transformers'

env.allowLocalModels = false
env.useBrowserCache = true

// ── Preset palette ──────────────────────────────────────────────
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

const WHISPER_MODELS = [
    { id: 'Xenova/whisper-tiny.en',  size: '~75MB',  desc: 'English only, fastest' },
    { id: 'Xenova/whisper-base.en',  size: '~145MB', desc: 'English only, more accurate' },
    { id: 'Xenova/whisper-small.en', size: '~465MB', desc: 'English only, most accurate of English set' },
    { id: 'Xenova/whisper-tiny',     size: '~75MB',  desc: 'Multilingual' },
    { id: 'Xenova/whisper-base',     size: '~145MB', desc: 'Multilingual' },
]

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

    // Keep hex input in sync when accent changes externally
    useEffect(() => { setHexInput(accentColor) }, [accentColor])

    // Check browser Cache Storage to discover models already downloaded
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
            updateShortcut(listeningTo, e.code)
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

    const shortcutLabels = {
        playPause:       'Play / Pause',
        nextKeyframe:    'Jump to Next Keyframe',
        prevKeyframe:    'Jump to Previous Keyframe',
        easyEase:        'Easy Ease (Bezier)',
        deleteKeyframes: 'Delete Selected Keyframes',
        splitLayer:      'Blade / Cut Layer (C)',
        workAreaStart:   'Set Work Area Start (B)',
        workAreaEnd:     'Set Work Area End (N)',
        revealPosition:  'Reveal Position (P)',
        revealScale:     'Reveal Scale (S)',
        revealRotation:  'Reveal Rotation (R)',
        revealOpacity:   'Reveal Opacity (T)',
        revealAnimated:  'Reveal Animated Properties (U)',
    }

    return (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[100] flex items-center justify-center">
            <div
                className="bg-ae-panel border border-ae-border rounded-xl shadow-2xl flex flex-col overflow-hidden"
                style={{ width: 480, maxHeight: '90vh' }}
            >
                {/* Header */}
                <div className="h-11 border-b border-ae-border flex items-center justify-between px-5 shrink-0"
                    style={{ background: 'rgba(0,0,0,0.2)' }}>
                    <h2 className="text-sm font-semibold text-ae-text">⚙ Settings &amp; Shortcuts</h2>
                    <button
                        onClick={() => setShowShortcutsModal(false)}
                        className="w-6 h-6 flex items-center justify-center rounded hover:bg-ae-hover text-ae-muted hover:text-white text-lg leading-none"
                    >×</button>
                </div>

                <div className="overflow-y-auto flex-1 p-5 flex flex-col gap-6">

                    {/* ── THEME COLOR SECTION ─────────────────────────────── */}
                    <section>
                        <h3 className="text-xs font-semibold text-ae-accent uppercase tracking-widest mb-3">
                            🎨 Theme Accent Color
                        </h3>

                        {/* Current color preview + picker trigger */}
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
                                        className={`flex-1 bg-ae-surface border rounded px-2 py-1 text-xs font-mono text-ae-text outline-none focus:border-ae-accent ${hexValid ? 'border-ae-border' : 'border-red-500'}`}
                                        maxLength={6}
                                        placeholder="007acc"
                                    />
                                    <button
                                        onClick={applyHexInput}
                                        className="px-2 py-1 rounded text-2xs bg-ae-accent text-white hover:brightness-110 transition-all"
                                    >Apply</button>
                                </div>
                                {!hexValid && (
                                    <span className="text-red-400 text-2xs ml-8">Invalid hex color</span>
                                )}
                            </div>
                            {/* Hidden native color picker */}
                            <input
                                ref={colorInputRef}
                                type="color"
                                value={accentColor}
                                onChange={e => setAccentColor(e.target.value)}
                                className="sr-only"
                            />
                        </div>

                        {/* Preset swatches */}
                        <div className="grid grid-cols-6 gap-2">
                            {PRESETS.map(({ name, color }) => (
                                <button
                                    key={color}
                                    title={name}
                                    onClick={() => setAccentColor(color)}
                                    className="group relative w-full aspect-square rounded-lg border-2 transition-all duration-150 hover:scale-110 hover:shadow-lg"
                                    style={{
                                        backgroundColor: color,
                                        borderColor: accentColor === color ? '#fff' : 'transparent',
                                        boxShadow: accentColor === color ? `0 0 0 2px ${color}88` : undefined,
                                    }}
                                >
                                    {accentColor === color && (
                                        <span className="absolute inset-0 flex items-center justify-center text-white text-xs font-bold drop-shadow">✓</span>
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

                    {/* ── TRANSCRIPTION MODEL SECTION ─────────────────────────────── */}
                    <section>
                        <h3 className="text-xs font-semibold text-ae-accent uppercase tracking-widest mb-3">
                            🎙️ Transcription Model
                        </h3>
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
                                            {/* Radio circle */}
                                            <div
                                                className={`w-4 h-4 rounded-full border shrink-0 flex items-center justify-center transition-colors ${
                                                    isSelected ? 'border-ae-accent bg-ae-accent' : 'border-ae-border'
                                                }`}
                                            >
                                                {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                                            </div>

                                            {/* Model details */}
                                            <div className="flex flex-col min-w-0 flex-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className={`text-xs font-mono font-medium ${isSelected ? 'text-white' : 'text-ae-text'}`}>
                                                        {model.id}
                                                    </span>
                                                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-ae-surface border border-ae-border text-ae-muted shrink-0">
                                                        {model.size}
                                                    </span>
                                                </div>
                                                <span className="text-2xs text-ae-muted truncate mt-0.5">
                                                    {model.desc}
                                                </span>
                                            </div>
                                        </div>

                                        {/* Download button / status */}
                                        <div className="shrink-0 flex items-center" onClick={e => e.stopPropagation()}>
                                            {isDownloaded ? (
                                                <span className="text-[11px] font-medium text-emerald-400 flex items-center gap-1 bg-emerald-500/10 px-2 py-1 rounded border border-emerald-500/20">
                                                    ✓ Downloaded
                                                </span>
                                            ) : isDownloading ? (
                                                <div className="flex flex-col items-end gap-1 w-24">
                                                    <div className="text-[10px] font-mono text-ae-accent font-medium">
                                                        {progress}%
                                                    </div>
                                                    <div className="w-full h-1.5 bg-black/50 rounded-full overflow-hidden border border-ae-border/40">
                                                        <div
                                                            className="h-full bg-ae-accent transition-all duration-150"
                                                            style={{ width: `${progress}%` }}
                                                        />
                                                    </div>
                                                </div>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={(e) => handleDownloadModel(e, model.id)}
                                                    className="px-2.5 py-1 rounded text-2xs bg-ae-surface hover:bg-ae-hover border border-ae-border text-ae-text hover:text-white transition-all flex items-center gap-1 font-medium"
                                                >
                                                    Download
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    </section>

                    <div className="h-px bg-ae-border" />

                    {/* ── CANVAS & TIMELINE NAVIGATION SHORTCUTS ──────────────────────── */}
                    <section>
                        <h3 className="text-xs font-semibold text-ae-accent uppercase tracking-widest mb-3">
                            🔍 Zoom & Navigation Shortcuts
                        </h3>
                        <div className="flex flex-col gap-2 bg-black/20 p-3 rounded-lg border border-ae-border/40 text-xs">
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Set Work Area Start</span>
                                <span className="font-mono text-2xs bg-ae-surface px-2 py-0.5 rounded border border-ae-border text-ae-text">N</span>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-ae-muted">Set Work Area End</span>
                                <span className="font-mono text-2xs bg-ae-surface px-2 py-0.5 rounded border border-ae-border text-ae-text">V</span>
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

                    {/* ── KEYBOARD SHORTCUTS SECTION ──────────────────────── */}
                    <section>
                        <h3 className="text-xs font-semibold text-ae-accent uppercase tracking-widest mb-3">
                            ⌨ Keyboard Shortcuts
                        </h3>
                        <p className="text-2xs text-ae-muted mb-3">Click a shortcut to rebind it, then press the desired key.</p>

                        <div className="flex flex-col gap-2.5">
                            {Object.keys(shortcuts).map(action => (
                                <div key={action} className="flex justify-between items-center text-xs">
                                    <span className="text-ae-text">{shortcutLabels[action]}</span>
                                    <button
                                        onClick={() => setListeningTo(action)}
                                        className={`px-3 py-1.5 rounded border transition-colors w-36 text-center font-mono text-2xs
                                            ${listeningTo === action
                                                ? 'border-ae-accent text-white'
                                                : 'bg-ae-surface border-ae-border text-ae-muted hover:text-white hover:border-ae-muted'}`}
                                        style={listeningTo === action ? { backgroundColor: accentColor } : {}}
                                    >
                                        {listeningTo === action ? '⌨ Listening...' : shortcuts[action]}
                                    </button>
                                </div>
                            ))}
                        </div>
                    </section>
                </div>

                {/* Footer */}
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
