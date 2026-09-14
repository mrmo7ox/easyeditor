import React, { useState, useEffect, useRef } from 'react'
import useStore from '../../store/useStore'
import { LAYER_TYPES } from '../../layers/LayerTypes'
import { createTextLayer } from '../../layers/TextLayer'
import { transcribeAudio } from '../../utils/transcribeAudio'
import { generateSubtitleTracks } from '../../utils/generateSubtitles'
import { getEffectById } from '../../text-effects'
import ScrubbableInput from '../ScrubbableInput'
import EffectPreviewCanvas from './EffectPreviewCanvas'
import { ensureFontLoaded } from '../../utils/fontLoader'
import {
    Sparkles, Loader2, AlertTriangle, Sliders, AudioLines,
    Cpu, Wand2,
    FileText, Activity, Keyboard, Zap, Eye, Maximize2, Waves, Gauge
} from 'lucide-react'
import { WHISPER_MODELS, FONT_FAMILIES } from '../../constants/captionStudio'

/**
 * Builds a fresh text layer to use as the subtitle template when the user
 * chose "Custom Style" instead of an existing timeline text layer.
 */
function buildCustomTemplateTrack(activeComp, customStyle) {
    const compW = activeComp?.width || 1920
    const compH = activeComp?.height || 1080
    const baseTrack = createTextLayer(
        { width: compW, height: compH, duration: activeComp?.duration || 10 },
        'Caption',
        {
            fontFamily: customStyle.fontFamily,
            fontSize: customStyle.fontSize,
            fillColor: customStyle.fillColor,
        }
    )

    baseTrack.transform.position = {
        value: [Math.round(compW / 2), Math.round(compH * 0.88)],
        keyframes: []
    }
    baseTrack.textOptions = {
        ...baseTrack.textOptions,
        fontFamily: customStyle.fontFamily,
        fontSize: customStyle.fontSize,
        fontWeight: customStyle.fontWeight,
        fillColor: customStyle.fillColor,
        align: customStyle.align,
        strokeEnabled: customStyle.strokeEnabled,
        strokeWidth: customStyle.strokeWidth,
        strokeColor: customStyle.strokeColor,
        shadowEnabled: customStyle.shadowEnabled,
        shadowColor: customStyle.shadowColor,
        shadowBlur: customStyle.shadowBlur,
        shadowOffsetX: customStyle.shadowOffsetX,
        shadowOffsetY: customStyle.shadowOffsetY,
    }

    if (customStyle.animationPreset && customStyle.animationPreset !== 'none') {
        const presetObj = ANIMATION_PRESETS.find(p => p.id === customStyle.animationPreset)
        if (presetObj && presetObj.effectIds.length > 0) {
            const spd = customStyle.animationSpeed || 1.2
            baseTrack.effects = presetObj.effectIds.map(effId => {
                const fx = getEffectById(effId)
                const customControls = fx.controls ? fx.controls.map(ctrl => {
                    let val = ctrl.default
                    if (ctrl.id === 'duration') val = Math.max(0.1, ctrl.default / spd)
                    if (ctrl.id === 'frequency') val = ctrl.default * spd
                    if (ctrl.id === 'stagger') val = Math.max(0.01, ctrl.default / spd)
                    return { ...ctrl, default: val }
                }) : []
                return {
                    id: fx.id,
                    name: fx.name,
                    category: fx.category,
                    instanceId: 'inst_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
                    controls: customControls
                }
            })
            baseTrack.captionMeta = {
                animationPresetId: presetObj.id
            }
        }
    }

    return baseTrack
}

/**
 * Finds the clips on the source track that overlap the current Work Area range,
 * and computes the audio slice (start offset + duration) to transcribe for each.
 */
function computeOverlappingClips(sourceTrack, workArea, activeComp, assets) {
    const workAreaStart = workArea ? workArea[0] : 0
    const workAreaEnd = workArea && workArea[1] > 0 ? workArea[1] : (activeComp?.duration || 10)

    const overlappingItems = []
    for (const clip of sourceTrack.clips) {
        const clipStart = clip.start || 0
        const clipDuration = clip.duration || 10
        const clipEnd = clipStart + clipDuration
        const sourceOffset = clip.sourceOffset || 0

        const effectiveStartComp = Math.max(workAreaStart, clipStart)
        const effectiveEndComp = Math.min(workAreaEnd, clipEnd)

        if (effectiveStartComp < effectiveEndComp) {
            const asset = assets.find(a => a.id === clip.assetId)
            if (asset && asset.url) {
                const audioStartSec = (effectiveStartComp - clipStart) + sourceOffset
                const audioDurationSec = effectiveEndComp - effectiveStartComp
                overlappingItems.push({
                    clip,
                    asset,
                    effectiveStartComp,
                    effectiveEndComp,
                    audioStartSec,
                    audioDurationSec
                })
            }
        }
    }
    return overlappingItems
}

const ANIMATION_PRESETS = [
    { id: 'none', label: 'Static', effectIds: [], icon: <FileText size={14} /> },
    { id: 'whole-text-bounce', label: 'Whole 0-100', effectIds: ['whole-text-bounce'], icon: <Maximize2 size={14} /> },
    { id: 'scale-bounce', label: 'Char Bounce', effectIds: ['scale-bounce'], icon: <Zap size={14} /> },
    { id: 'bounce', label: 'Drop Bounce', effectIds: ['bounce-effect'], icon: <Activity size={14} /> },
    { id: 'scale-pop', label: 'Pop In', effectIds: ['scale-pop-in'], icon: <Zap size={14} /> },
    { id: 'fade-combo', label: 'Fade In/Out', effectIds: ['fade-in-char', 'fade-out-char'], icon: <Sparkles size={14} /> },
    { id: 'wavy', label: 'Wavy Ripple', effectIds: ['wavy-text'], icon: <Waves size={14} /> },
    { id: 'typewriter', label: 'Typewriter', effectIds: ['typewriter'], icon: <Keyboard size={14} /> },
]

export default function GenerateTab() {
    const sourceTrackId = useStore(s => s.captionStudioSourceTrackId)
    const workArea = useStore(s => s.workArea)
    const activeCompId = useStore(s => s.activeCompositionId)
    const assets = useStore(s => s.assets)
    const activeComp = assets.find(a => a.id === activeCompId)
    const whisperModel = useStore(s => s.whisperModel) || 'Xenova/whisper-tiny.en'
    const setWhisperModel = useStore(s => s.setWhisperModel)

    const updateActiveComposition = useStore(s => s.updateActiveComposition)
    const commitHistory = useStore(s => s.commitHistory)
    const addToast = useStore(s => s.addToast)

    const [selectedSourceTrackId, setSelectedSourceTrackId] = useState(sourceTrackId || '')
    const [templateMode, setTemplateMode] = useState('custom')
    const [selectedTemplateTrackId, setSelectedTemplateTrackId] = useState('')
    const [maxWordsPerSegment, setMaxWordsPerSegment] = useState(4)
    const [isProcessing, setIsProcessing] = useState(false)
    const [progressInfo, setProgressInfo] = useState({ status: 'idle', progress: 0, message: '' })
    const [warningMessage, setWarningMessage] = useState('')
    const [previewSampleText, setPreviewSampleText] = useState('Viral Caption Animation')

    const isMountedRef = useRef(true)
    useEffect(() => () => { isMountedRef.current = false }, [])

    const cancelTokenRef = useRef(null)
    useEffect(() => () => { if (cancelTokenRef.current) cancelTokenRef.current.cancelled = true }, [])

    const handleCancelGeneration = () => {
        if (cancelTokenRef.current) cancelTokenRef.current.cancelled = true
        setIsProcessing(false)
        setProgressInfo({ status: 'idle', progress: 0, message: '' })
        addToast('Subtitle generation cancelled.', 'info', 'Cancelled')
    }

    const [customStyle, setCustomStyle] = useState({
        fontFamily: 'Montserrat',
        fontSize: 68,
        fontWeight: 'bold',
        fillColor: '#ffffff',
        align: 'center',
        strokeEnabled: true,
        strokeWidth: 4,
        strokeColor: '#000000',
        shadowEnabled: true,
        shadowColor: '#000000',
        shadowBlur: 10,
        shadowOffsetX: 0,
        shadowOffsetY: 4,
        animationPreset: 'whole-text-bounce',
        animationSpeed: 1.2,
    })

    const audioVideoTracks = activeComp?.tracks?.filter(t => 
        t.type === 'audio' || t.type === 'video' || t.type === 'composition' || t.type === LAYER_TYPES.AUDIO || t.type === LAYER_TYPES.VIDEO
    ) || []

    const textTracks = activeComp?.tracks?.filter(t => t.type === LAYER_TYPES.TEXT || t.type === 'text') || []

    useEffect(() => {
        if (sourceTrackId) {
            setSelectedSourceTrackId(sourceTrackId)
        } else if (audioVideoTracks.length > 0 && !selectedSourceTrackId) {
            setSelectedSourceTrackId(audioVideoTracks[0].id)
        }
    }, [sourceTrackId, audioVideoTracks.length])

    useEffect(() => {
        if (textTracks.length > 0 && !selectedTemplateTrackId) {
            setSelectedTemplateTrackId(textTracks[0].id)
        }
    }, [textTracks.length])

    const sourceTrack = activeComp?.tracks?.find(t => t.id === selectedSourceTrackId)
    const selectedTemplateTrack = textTracks.find(t => t.id === selectedTemplateTrackId)

    const handleCustomStyleChange = (prop, val) => {
        if (prop === 'fontFamily') {
            ensureFontLoaded(val)
        }
        setCustomStyle(prev => ({ ...prev, [prop]: val }))
    }

    const previewEffectIds = React.useMemo(() => {
        if (templateMode === 'custom') {
            const presetObj = ANIMATION_PRESETS.find(p => p.id === customStyle.animationPreset)
            return presetObj ? presetObj.effectIds : []
        } else if (selectedTemplateTrack) {
            return selectedTemplateTrack.effects?.map(e => e.id) || []
        }
        return []
    }, [templateMode, customStyle.animationPreset, selectedTemplateTrack])

    const previewTextOpts = React.useMemo(() => {
        if (templateMode === 'custom') {
            return {
                fontFamily: customStyle.fontFamily,
                fontSize: 32,
                fontWeight: customStyle.fontWeight,
                fillColor: customStyle.fillColor,
                strokeEnabled: customStyle.strokeEnabled,
                strokeWidth: customStyle.strokeWidth,
                strokeColor: customStyle.strokeColor,
                shadowEnabled: customStyle.shadowEnabled,
                shadowBlur: customStyle.shadowBlur,
                shadowColor: customStyle.shadowColor,
            }
        } else if (selectedTemplateTrack?.textOptions) {
            const opts = selectedTemplateTrack.textOptions
            return {
                fontFamily: opts.fontFamily || 'Arial',
                fontSize: 32,
                fontWeight: opts.fontWeight || 'bold',
                fillColor: opts.fillColor || '#ffffff',
                strokeEnabled: opts.strokeEnabled,
                strokeWidth: opts.strokeWidth,
                strokeColor: opts.strokeColor,
                shadowEnabled: opts.shadowEnabled,
                shadowBlur: opts.shadowBlur,
                shadowColor: opts.shadowColor,
            }
        }
        return {
            fontFamily: 'Montserrat',
            fontSize: 32,
            fontWeight: 'bold',
            fillColor: '#ffffff'
        }
    }, [templateMode, customStyle, selectedTemplateTrack])

    const handleGenerate = async (e) => {
        if (e) e.preventDefault()
        if (!sourceTrack || !sourceTrack.clips || sourceTrack.clips.length === 0) {
            addToast('Selected source track contains no audio or video clips to transcribe.', 'error', 'No Clips')
            return
        }

        let templateTrackToUse = null
        if (templateMode === 'timeline') {
            templateTrackToUse = textTracks.find(t => t.id === selectedTemplateTrackId)
            if (!templateTrackToUse) {
                addToast('Please select a valid text template layer from the timeline.', 'error', 'No Template')
                return
            }
        } else {
            templateTrackToUse = buildCustomTemplateTrack(activeComp, customStyle)
        }

        const overlappingItems = computeOverlappingClips(sourceTrack, workArea, activeComp, assets)

        if (overlappingItems.length === 0) {
            addToast('No clips on the selected track overlap the current Work Area range.', 'warning', 'No Overlap')
            return
        }

        const cancelToken = { cancelled: false }
        cancelTokenRef.current = cancelToken

        setIsProcessing(true)
        setWarningMessage('')
        setProgressInfo({ status: 'transcribing', progress: 5, message: 'Extracting audio channels...' })

        // One shared group id so every clip generated from this single "Generate" click
        // is recognized as the same batch (timeline highlight, default Segments-tab view).
        const captionGroupId = 'cap_grp_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7)

        try {
            let allGeneratedTracks = []
            const totalClips = overlappingItems.length

            for (let i = 0; i < totalClips; i++) {
                if (cancelToken.cancelled) return
                const item = overlappingItems[i]
                const clipProgressBase = (i / totalClips) * 80 + 10

                const segments = await transcribeAudio(
                    item.asset.url,
                    (progressData) => {
                        if (progressData.status === 'initiate' || progressData.status === 'download') {
                            setProgressInfo({
                                status: 'downloading',
                                progress: Math.round(clipProgressBase + (progressData.progress || 0) * 0.1),
                                message: `Downloading AI Whisper model (${progressData.file || ''})...`
                            })
                        } else if (progressData.status === 'transcribing') {
                            setProgressInfo({
                                status: 'transcribing',
                                progress: Math.round(clipProgressBase + (progressData.progress || 0) * 0.7),
                                message: `Transcribing speech with ${whisperModel.split('/')[1] || 'Whisper'} (${i + 1}/${totalClips})...`
                            })
                        }
                    },
                    item.audioStartSec,
                    item.audioDurationSec,
                    maxWordsPerSegment,
                    whisperModel,
                    cancelToken
                )

                // Caption Studio may have been closed or switched away from this tab
                // (which unmounts GenerateTab) while transcription was in flight.
                if (!isMountedRef.current) return

                if (segments && segments.length > 0) {
                    const tracksForClip = generateSubtitleTracks(
                        segments,
                        templateTrackToUse,
                        item.effectiveStartComp,
                        200,
                        captionGroupId
                    )

                    if (templateMode === 'custom' && customStyle.animationPreset !== 'none') {
                        tracksForClip.forEach(t => {
                            t.captionMeta = {
                                ...(t.captionMeta || {}),
                                animationPresetId: customStyle.animationPreset
                            }
                        })
                    }

                    allGeneratedTracks = [...allGeneratedTracks, ...tracksForClip]
                }
            }

            if (cancelToken.cancelled) return

            if (allGeneratedTracks.length === 0) {
                setIsProcessing(false)
                setProgressInfo({ status: 'error', progress: 0, message: 'No speech detected in selected range.' })
                addToast('No speech was detected in the specified audio range.', 'info', 'No Speech')
                return
            }

            const finalSubtitleTracks = allGeneratedTracks.slice(0, 200)
            if (allGeneratedTracks.length > 200) {
                setWarningMessage('Over 200 speech segments were detected. Subtitles have been capped at 200 tracks.')
            }

            commitHistory(`Generate ${finalSubtitleTracks.length} Subtitle Tracks`)
            updateActiveComposition(comp => ({
                ...comp,
                tracks: [...comp.tracks, ...finalSubtitleTracks]
            }))

            setProgressInfo({ status: 'done', progress: 100, message: 'Subtitles generated successfully!' })
            addToast(`Generated ${finalSubtitleTracks.length} subtitle tracks!`, 'success', 'Captions Ready')

            useStore.setState({ captionStudioLastGroupId: captionGroupId })
            useStore.getState().setCaptionStudioSelection(finalSubtitleTracks.map(t => t.id))
            useStore.getState().setCaptionStudioTab('segments')
        } catch (err) {
            if (cancelToken.cancelled) {
                console.log('[CaptionStudio] Caption generation cancelled by user.')
                return
            }
            console.error('[CaptionStudio] Caption generation failed:', err)
            if (!isMountedRef.current) return
            setIsProcessing(false)
            setProgressInfo({ status: 'error', progress: 0, message: 'Speech recognition error: ' + (err.message || 'Unknown error') })
            addToast('Subtitle generation failed: ' + (err.message || 'Unknown error'), 'error', 'Generation Error')
        }
    }

    return (
        <div className="h-full flex flex-col p-6 space-y-4 overflow-y-auto custom-scrollbar select-none text-ae-text">
            <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-ae-text mb-1">
                    <Sparkles className="w-4 h-4 text-ae-accent" />
                    <span>Auto-Transcribe & Generate Subtitles</span>
                </div>
                <p className="text-xs text-ae-muted">
                    Transcribe speech into kinetic animated subtitles using local browser AI Whisper models.
                </p>
            </div>

            {/* Top row: Model Selector & Source Track */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-black/30 border border-ae-border rounded-lg p-3 space-y-2">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-2xs font-semibold text-ae-muted uppercase tracking-wider">
                            <Cpu size={13} className="text-ae-accent" />
                            <span>Speech Recognition Model</span>
                        </div>
                        <span className="text-[10px] font-mono text-ae-accent bg-ae-accent/10 px-1.5 py-0.2 rounded">
                            Local AI
                        </span>
                    </div>

                    <select
                        className="w-full bg-ae-surface text-ae-text border border-ae-border rounded px-2.5 py-1.5 text-xs outline-none focus:border-ae-accent font-medium"
                        value={whisperModel}
                        onChange={(e) => setWhisperModel(e.target.value)}
                        disabled={isProcessing}
                    >
                        {WHISPER_MODELS.map(m => (
                            <option key={m.id} value={m.id}>
                                {m.label} ({m.size})
                            </option>
                        ))}
                    </select>
                </div>

                <div className="bg-black/30 border border-ae-border rounded-lg p-3 space-y-2">
                    <div className="flex items-center gap-1.5 text-2xs font-semibold text-ae-muted uppercase tracking-wider">
                        <AudioLines size={13} className="text-ae-accent" />
                        <span>Source Track to Transcribe</span>
                    </div>

                    {audioVideoTracks.length === 0 ? (
                        <div className="text-2xs text-amber-400 p-2 bg-amber-500/10 rounded border border-amber-500/20">
                            No audio/video tracks found. Add media to timeline first.
                        </div>
                    ) : (
                        <select
                            className="w-full bg-ae-surface text-ae-text border border-ae-border rounded px-2.5 py-1.5 text-xs outline-none focus:border-ae-accent"
                            value={selectedSourceTrackId}
                            onChange={(e) => setSelectedSourceTrackId(e.target.value)}
                            disabled={isProcessing}
                        >
                            {audioVideoTracks.map(t => (
                                <option key={t.id} value={t.id}>
                                    {t.name} ({t.type})
                                </option>
                            ))}
                        </select>
                    )}
                </div>
            </div>

            {/* Split Row: Template & Style Controls (Left) + Live Animation Preview (Right) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left (7 cols): Template Style & Controls */}
                <div className="lg:col-span-7 bg-black/30 border border-ae-border rounded-lg p-4 space-y-3">
                    <div className="flex items-center justify-between">
                        <span className="text-2xs font-semibold text-ae-muted uppercase tracking-wider block">
                            Subtitle Style & Preset
                        </span>
                        <div className="flex items-center gap-1 bg-black/40 p-0.5 rounded border border-ae-border">
                            <button
                                type="button"
                                onClick={() => setTemplateMode('custom')}
                                disabled={isProcessing}
                                className={`px-2.5 py-1 rounded text-2xs font-medium transition-colors ${
                                    templateMode === 'custom'
                                        ? 'bg-ae-accent text-white shadow-sm'
                                        : 'text-ae-muted hover:text-ae-text'
                                }`}
                            >
                                Custom Style
                            </button>
                            <button
                                type="button"
                                onClick={() => setTemplateMode('timeline')}
                                disabled={isProcessing}
                                className={`px-2.5 py-1 rounded text-2xs font-medium transition-colors ${
                                    templateMode === 'timeline'
                                        ? 'bg-ae-accent text-white shadow-sm'
                                        : 'text-ae-muted hover:text-ae-text'
                                }`}
                            >
                                Timeline Layer
                            </button>
                        </div>
                    </div>

                    {templateMode === 'timeline' ? (
                        <div className="pt-1">
                            <div className="text-2xs text-ae-muted mb-1.5">Select existing text layer from timeline:</div>
                            {textTracks.length === 0 ? (
                                <div className="text-2xs text-amber-400 p-2.5 bg-amber-500/10 rounded border border-amber-500/20">
                                    No text layers on timeline. Switch to "Custom Style" above.
                                </div>
                            ) : (
                                <select
                                    className="w-full bg-ae-surface text-ae-text border border-ae-border rounded px-3 py-2 text-xs outline-none focus:border-ae-accent"
                                    value={selectedTemplateTrackId}
                                    onChange={(e) => setSelectedTemplateTrackId(e.target.value)}
                                    disabled={isProcessing}
                                >
                                    {textTracks.map(t => (
                                        <option key={t.id} value={t.id}>
                                            {t.name} ({t.textOptions?.fontFamily || 'Arial'}, {t.textOptions?.fontSize || 60}px)
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>
                    ) : (
                        <div className="space-y-3 pt-1">
                            {/* Animation Preset Selector */}
                            <div className="space-y-1.5">
                                <span className="text-2xs text-ae-muted font-medium flex items-center gap-1">
                                    <Wand2 size={12} className="text-ae-accent" />
                                    <span>Animation Preset</span>
                                </span>
                                <div className="grid grid-cols-4 sm:grid-cols-7 gap-1">
                                    {ANIMATION_PRESETS.map(preset => (
                                        <button
                                            key={preset.id}
                                            type="button"
                                            onClick={() => handleCustomStyleChange('animationPreset', preset.id)}
                                            className={`px-1 py-1.5 rounded border text-2xs font-medium flex flex-col items-center gap-0.5 transition-all ${
                                                customStyle.animationPreset === preset.id
                                                    ? 'bg-ae-accent/20 border-ae-accent text-white shadow-sm'
                                                    : 'bg-ae-surface/60 border-ae-border text-ae-muted hover:text-ae-text hover:bg-ae-hover'
                                            }`}
                                        >
                                            <div className="text-ae-accent">{preset.icon}</div>
                                            <span className="truncate text-[9px]">{preset.label}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Animation Speed Chips */}
                            <div className="flex items-center justify-between pt-0.5">
                                <span className="text-[10px] text-ae-muted font-medium flex items-center gap-1">
                                    <Gauge size={11} className="text-ae-accent" />
                                    <span>Motion Speed</span>
                                </span>
                                <div className="flex items-center gap-1">
                                    {[
                                        { label: '0.5x (Slow)', val: 0.5 },
                                        { label: '1.0x', val: 1.0 },
                                        { label: '1.5x (Fast)', val: 1.5 },
                                        { label: '2.0x (Kinetic)', val: 2.0 },
                                    ].map(spd => (
                                        <button
                                            key={spd.val}
                                            type="button"
                                            onClick={() => handleCustomStyleChange('animationSpeed', spd.val)}
                                            className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                                                customStyle.animationSpeed === spd.val
                                                    ? 'bg-ae-accent text-white border-ae-accent'
                                                    : 'bg-ae-surface border-ae-border text-ae-muted hover:text-ae-text'
                                            }`}
                                        >
                                            {spd.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Typography & Color controls */}
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                <div>
                                    <span className="text-[10px] text-ae-muted mb-1 block font-medium">Font Family</span>
                                    <select
                                        className="w-full bg-ae-surface text-ae-text border border-ae-border rounded px-2 py-1 text-2xs outline-none focus:border-ae-accent"
                                        value={customStyle.fontFamily}
                                        onChange={(e) => handleCustomStyleChange('fontFamily', e.target.value)}
                                    >
                                        {FONT_FAMILIES.map(f => <option key={f} value={f}>{f}</option>)}
                                    </select>
                                </div>

                                <div>
                                    <span className="text-[10px] text-ae-muted mb-1 block font-medium">Font Size (px)</span>
                                    <div className="bg-ae-surface border border-ae-border rounded px-2 py-1 flex items-center justify-between">
                                        <ScrubbableInput
                                            className="font-mono text-2xs text-ae-accent text-right w-full"
                                            value={customStyle.fontSize}
                                            onChange={(val) => handleCustomStyleChange('fontSize', val)}
                                        />
                                    </div>
                                </div>

                                <div>
                                    <span className="text-[10px] text-ae-muted mb-1 block font-medium">Fill Color</span>
                                    <div className="bg-ae-surface border border-ae-border rounded px-2 py-0.5 flex items-center gap-1.5">
                                        <input
                                            type="color"
                                            value={customStyle.fillColor}
                                            onChange={(e) => handleCustomStyleChange('fillColor', e.target.value)}
                                            className="w-5 h-5 rounded border-0 cursor-pointer bg-transparent"
                                        />
                                        <span className="font-mono text-[9px] uppercase text-ae-muted">{customStyle.fillColor}</span>
                                    </div>
                                </div>
                            </div>

                            {/* Stroke & Shadow checkboxes */}
                            <div className="grid grid-cols-2 gap-2 pt-0.5">
                                <div className="bg-ae-surface/50 border border-ae-border rounded p-2 flex items-center justify-between">
                                    <label className="flex items-center gap-1.5 cursor-pointer text-2xs font-medium text-ae-text">
                                        <input
                                            type="checkbox"
                                            checked={customStyle.strokeEnabled}
                                            onChange={(e) => handleCustomStyleChange('strokeEnabled', e.target.checked)}
                                            className="accent-ae-accent"
                                        />
                                        <span>Stroke</span>
                                    </label>
                                    {customStyle.strokeEnabled && (
                                        <input
                                            type="color"
                                            value={customStyle.strokeColor}
                                            onChange={(e) => handleCustomStyleChange('strokeColor', e.target.value)}
                                            className="w-4 h-4 rounded cursor-pointer bg-transparent"
                                        />
                                    )}
                                </div>

                                <div className="bg-ae-surface/50 border border-ae-border rounded p-2 flex items-center justify-between">
                                    <label className="flex items-center gap-1.5 cursor-pointer text-2xs font-medium text-ae-text">
                                        <input
                                            type="checkbox"
                                            checked={customStyle.shadowEnabled}
                                            onChange={(e) => handleCustomStyleChange('shadowEnabled', e.target.checked)}
                                            className="accent-ae-accent"
                                        />
                                        <span>Shadow</span>
                                    </label>
                                    {customStyle.shadowEnabled && (
                                        <input
                                            type="color"
                                            value={customStyle.shadowColor}
                                            onChange={(e) => handleCustomStyleChange('shadowColor', e.target.value)}
                                            className="w-4 h-4 rounded cursor-pointer bg-transparent"
                                        />
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Right (5 cols): Live Subtitle Animation Preview */}
                <div className="lg:col-span-5 bg-black/30 border border-ae-border rounded-lg p-3.5 flex flex-col justify-between space-y-2.5">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-2xs font-semibold text-ae-muted uppercase tracking-wider">
                            <Eye size={13} className="text-ae-accent" />
                            <span>Live Subtitle Preview</span>
                        </div>
                        <span className="text-[10px] font-mono text-ae-accent font-medium">
                            {templateMode === 'custom' ? `${customStyle.animationPreset} (${customStyle.animationSpeed || 1}x)` : 'Timeline Style'}
                        </span>
                    </div>

                    <div className="h-36 rounded border border-ae-border overflow-hidden">
                        <EffectPreviewCanvas
                            effectIds={previewEffectIds}
                            sampleText={previewSampleText}
                            textOptions={previewTextOpts}
                            speedMultiplier={templateMode === 'custom' ? (customStyle.animationSpeed || 1.2) : 1}
                        />
                    </div>

                    <div>
                        <input
                            type="text"
                            value={previewSampleText}
                            onChange={(e) => setPreviewSampleText(e.target.value)}
                            placeholder="Type preview caption text..."
                            className="w-full bg-ae-surface text-ae-text border border-ae-border rounded px-2 py-1 text-2xs outline-none focus:border-ae-accent"
                        />
                    </div>
                </div>
            </div>

            {/* Words per segment slider & presets */}
            <div className="bg-black/30 border border-ae-border rounded-lg p-3 space-y-2">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-2xs font-semibold text-ae-muted uppercase tracking-wider">
                        <Sliders size={13} className="text-ae-accent" />
                        <span>Words Per Caption Layer</span>
                    </div>
                    <span className="font-mono text-xs font-semibold text-ae-accent bg-ae-accent/10 px-2 py-0.5 rounded">
                        {maxWordsPerSegment} words
                    </span>
                </div>

                <div className="flex items-center gap-3">
                    <input
                        type="range"
                        min="1"
                        max="12"
                        value={maxWordsPerSegment}
                        onChange={(e) => setMaxWordsPerSegment(parseInt(e.target.value))}
                        disabled={isProcessing}
                        className="flex-1 accent-ae-accent cursor-pointer"
                    />

                    <div className="flex items-center gap-1.5 shrink-0">
                        {[
                            { label: '1 (Viral)', count: 1 },
                            { label: '3-4 (Standard)', count: 4 },
                            { label: '8 (Long)', count: 8 },
                        ].map(preset => (
                            <button
                                key={preset.count}
                                type="button"
                                onClick={() => setMaxWordsPerSegment(preset.count)}
                                disabled={isProcessing}
                                className={`px-2 py-0.5 text-2xs rounded border transition-colors ${
                                    maxWordsPerSegment === preset.count
                                        ? 'bg-ae-accent text-white border-ae-accent font-medium'
                                        : 'bg-ae-surface border-ae-border text-ae-muted hover:text-ae-text'
                                }`}
                            >
                                {preset.label}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Warning Message */}
            {warningMessage && (
                <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded-lg flex items-center gap-2 text-xs text-amber-300">
                    <AlertTriangle size={15} className="shrink-0 text-amber-400" />
                    <span>{warningMessage}</span>
                </div>
            )}

            {/* Progress Display */}
            {isProcessing && (
                <div className="bg-black/40 border border-ae-border rounded-lg p-3 space-y-2">
                    <div className="flex items-center justify-between text-2xs font-medium">
                        <div className="flex items-center gap-2 text-ae-text">
                            <Loader2 size={13} className="animate-spin text-ae-accent" />
                            <span>{progressInfo.message}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="font-mono text-ae-accent">{progressInfo.progress}%</span>
                            <button
                                type="button"
                                onClick={handleCancelGeneration}
                                className="text-2xs font-medium text-ae-muted hover:text-red-400 underline"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                    <div className="w-full h-1.5 bg-ae-surface rounded-full overflow-hidden">
                        <div
                            className="h-full bg-ae-accent transition-all duration-200 ease-out"
                            style={{ width: `${progressInfo.progress}%` }}
                        />
                    </div>
                </div>
            )}

            {/* Generate Action Button */}
            <div className="pt-1">
                <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={isProcessing || audioVideoTracks.length === 0 || (templateMode === 'timeline' && textTracks.length === 0)}
                    className="w-full py-2.5 bg-ae-accent hover:bg-ae-accent/90 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg shadow-lg flex items-center justify-center gap-2 transition-all"
                >
                    {isProcessing ? (
                        <>
                            <Loader2 size={15} className="animate-spin" />
                            <span>Transcribing Audio with Whisper AI...</span>
                        </>
                    ) : (
                        <>
                            <Sparkles size={15} />
                            <span>Generate Subtitles with Local AI</span>
                        </>
                    )}
                </button>
            </div>
        </div>
    )
}
