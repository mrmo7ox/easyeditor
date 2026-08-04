import React, { useState, useEffect } from 'react'
import useStore from '../store/useStore'
import { LAYER_TYPES } from '../layers/LayerTypes'
import { transcribeAudio } from '../utils/transcribeAudio'
import { generateSubtitleTracks } from '../utils/generateSubtitles'
import { X, Sparkles, Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react'

export default function GenerateSubtitlesModal() {
    const showSubtitlesModal = useStore(s => s.showSubtitlesModal)
    const setShowSubtitlesModal = useStore(s => s.setShowSubtitlesModal)
    const subtitlesSourceTrackId = useStore(s => s.subtitlesSourceTrackId)
    const workArea = useStore(s => s.workArea)
    
    const activeCompId = useStore(s => s.activeCompositionId)
    const assets = useStore(s => s.assets)
    const activeComp = assets.find(a => a.id === activeCompId)

    const updateActiveComposition = useStore(s => s.updateActiveComposition)
    const commitHistory = useStore(s => s.commitHistory)
    const addToast = useStore(s => s.addToast)

    const [selectedTemplateTrackId, setSelectedTemplateTrackId] = useState('')
    const [maxWordsPerSegment, setMaxWordsPerSegment] = useState(4)
    const [isProcessing, setIsProcessing] = useState(false)
    const [progressInfo, setProgressInfo] = useState({ status: 'idle', progress: 0, message: '' })
    const [warningMessage, setWarningMessage] = useState('')

    // Find all text tracks in the active composition
    const textTracks = activeComp?.tracks?.filter(t => t.type === LAYER_TYPES.TEXT || t.type === 'text') || []
    
    // Find the source audio/video track
    const sourceTrack = activeComp?.tracks?.find(t => t.id === subtitlesSourceTrackId)

    useEffect(() => {
        if (showSubtitlesModal) {
            setIsProcessing(false)
            setProgressInfo({ status: 'idle', progress: 0, message: '' })
            setWarningMessage('')
            if (textTracks.length > 0 && !selectedTemplateTrackId) {
                setSelectedTemplateTrackId(textTracks[0].id)
            }
        }
    }, [showSubtitlesModal, activeCompId])

    if (!showSubtitlesModal) return null

    const handleClose = () => {
        if (isProcessing) return
        setShowSubtitlesModal(false)
    }

    const handleGenerate = async (e) => {
        e.preventDefault()
        console.log('[GenerateSubtitlesModal] 🎬 Generate Subtitles button clicked');
        if (!sourceTrack || !sourceTrack.clips || sourceTrack.clips.length === 0) {
            console.error('[GenerateSubtitlesModal] ❌ Source track has no clips');
            addToast('Selected track does not contain any clips to transcribe.', 'error')
            return
        }

        const templateTrack = textTracks.find(t => t.id === selectedTemplateTrackId)
        if (!templateTrack) {
            console.error('[GenerateSubtitlesModal] ❌ No valid text template track selected');
            addToast('Please select a valid text template track.', 'error')
            return
        }

        // Compute Work Area range bounds
        const workAreaStart = workArea ? workArea[0] : 0
        const workAreaEnd = workArea && workArea[1] > 0 ? workArea[1] : (activeComp?.duration || 10)

        // Find all clips on sourceTrack that overlap the Work Area range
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

        if (overlappingItems.length === 0) {
            console.error('[GenerateSubtitlesModal] ❌ Work Area range does not overlap with any clips on selected track');
            addToast('Work Area selection does not overlap with any clips on the selected audio track.', 'error')
            return
        }

        console.log(`[GenerateSubtitlesModal] 🎙️ Starting subtitle generation for track "${sourceTrack.name}" using template "${templateTrack.name}"`);
        console.log(`[GenerateSubtitlesModal] 🎯 Work Area selection: [${workAreaStart.toFixed(2)}s, ${workAreaEnd.toFixed(2)}s]`);
        console.log(`[GenerateSubtitlesModal] 🧩 Found ${overlappingItems.length} overlapping clip(s) on track`);
        console.log(`[GenerateSubtitlesModal] 🔢 Max words per caption layer: ${maxWordsPerSegment}`);

        setIsProcessing(true)
        setWarningMessage('')
        
        try {
            const allSubtitleTracks = []
            const totalClips = overlappingItems.length

            for (let i = 0; i < totalClips; i++) {
                const item = overlappingItems[i]
                const clipPrefix = totalClips > 1 ? `[Clip ${i + 1}/${totalClips}] ` : ''

                console.log(`[GenerateSubtitlesModal] ✂️ Processing clip ${i + 1}/${totalClips}: Audio start = ${item.audioStartSec.toFixed(2)}s, Duration = ${item.audioDurationSec.toFixed(2)}s (Comp range: ${item.effectiveStartComp.toFixed(2)}s ➔ ${item.effectiveEndComp.toFixed(2)}s)`);

                const whisperModel = useStore.getState().whisperModel || 'Xenova/whisper-tiny.en'
                const segments = await transcribeAudio(
                    item.asset.url,
                    (p) => {
                        const baseProgress = (i / totalClips) * 100
                        const weightedProgress = (p.progress || 0) / totalClips
                        setProgressInfo({
                            ...p,
                            progress: baseProgress + weightedProgress,
                            message: `${clipPrefix}${p.message}`
                        })
                    },
                    item.audioStartSec,
                    item.audioDurationSec,
                    maxWordsPerSegment,
                    whisperModel
                )

                if (segments && segments.length > 0) {
                    const tracksForClip = generateSubtitleTracks(segments, templateTrack, item.effectiveStartComp, 200)
                    allSubtitleTracks.push(...tracksForClip)
                }
            }

            if (allSubtitleTracks.length === 0) {
                console.warn('[GenerateSubtitlesModal] ⚠️ No speech detected in selected Work Area range');
                setWarningMessage('No speech was detected in the selected Work Area section.')
                setIsProcessing(false)
                return
            }

            let finalSubtitleTracks = allSubtitleTracks
            if (allSubtitleTracks.length > 200) {
                console.warn('[GenerateSubtitlesModal] ⚠️ Capping 200+ segments to 200 subtitle tracks for performance');
                setWarningMessage('Over 200 speech segments were detected. Subtitles have been capped at 200 tracks for optimal performance.')
                finalSubtitleTracks = allSubtitleTracks.slice(0, 200)
            }

            commitHistory()
            updateActiveComposition(comp => ({
                ...comp,
                tracks: [...finalSubtitleTracks, ...(comp.tracks || [])]
            }))

            console.log(`[GenerateSubtitlesModal] ✅ Added ${finalSubtitleTracks.length} subtitle tracks from ${totalClips} clip(s) to composition successfully.`);
            addToast(`Successfully generated ${finalSubtitleTracks.length} subtitle tracks!`, 'success')
            setShowSubtitlesModal(false)
        } catch (err) {
            console.error('[GenerateSubtitlesModal] ❌ Subtitle generation failed:', err)
            addToast(`Subtitle generation failed: ${err.message || 'Transcription error'}`, 'error')
        } finally {
            setIsProcessing(false)
        }
    }

    return (
        <div className="fixed inset-0 z-[9999] bg-black/80 flex items-center justify-center pointer-events-auto p-4 select-none">
            <div className="bg-ae-bg border border-ae-border rounded-lg shadow-2xl w-[480px] max-w-full overflow-hidden flex flex-col">
                {/* Header */}
                <div className="h-11 px-4 bg-ae-surface border-b border-ae-border flex items-center justify-between">
                    <div className="flex items-center gap-2 font-semibold text-sm text-white">
                        <Sparkles className="w-4 h-4 text-ae-accent" />
                        <span>Auto-Generate Subtitles</span>
                    </div>
                    <button 
                        onClick={handleClose}
                        disabled={isProcessing}
                        className="text-ae-muted hover:text-white disabled:opacity-50 transition-colors"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Form Body */}
                <form onSubmit={handleGenerate} className="p-5 space-y-4">
                    {/* Source Audio Track Info */}
                    <div>
                        <label className="block text-xs font-medium text-ae-muted mb-1">Source Audio Track</label>
                        <div className="bg-black/30 border border-ae-border rounded px-3 py-2 text-xs text-white flex items-center justify-between">
                            <span className="font-semibold">{sourceTrack?.name || 'Selected Track'}</span>
                            <span className="text-ae-muted text-[11px] font-mono">Work Area: {workArea ? `${workArea[0].toFixed(2)}s – ${workArea[1].toFixed(2)}s` : 'Full'}</span>
                        </div>
                    </div>

                    {/* Template Text Track Dropdown */}
                    <div>
                        <label className="block text-xs font-medium text-ae-muted mb-1">
                            Style & Animation Template Text Track
                        </label>
                        {textTracks.length > 0 ? (
                            <select
                                value={selectedTemplateTrackId}
                                onChange={(e) => setSelectedTemplateTrackId(e.target.value)}
                                disabled={isProcessing}
                                className="w-full bg-[#1a1a1a] text-white border border-ae-border rounded px-3 py-2 text-xs focus:border-ae-accent outline-none"
                            >
                                {textTracks.map(t => (
                                    <option key={t.id} value={t.id}>
                                        {t.name} ({t.textOptions?.text || 'Text Layer'})
                                    </option>
                                ))}
                            </select>
                        ) : (
                            <div className="p-3 bg-yellow-500/10 border border-yellow-500/30 rounded text-xs text-yellow-300 flex items-start gap-2">
                                <AlertTriangle className="w-4 h-4 shrink-0 text-yellow-400 mt-0.5" />
                                <span>No text tracks exist in this composition. Please create a styled text layer first to use as a subtitle template.</span>
                            </div>
                        )}
                    </div>

                    {/* Words Per Subtitle Caption Control */}
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-medium text-ae-muted">
                                Max Words Per Caption Layer
                            </label>
                            <span className="text-xs font-semibold text-ae-accent font-mono">
                                {maxWordsPerSegment} {maxWordsPerSegment === 1 ? 'word' : 'words'}
                            </span>
                        </div>
                        <div className="flex items-center gap-3">
                            <input
                                type="range"
                                min="1"
                                max="12"
                                step="1"
                                value={maxWordsPerSegment}
                                onChange={(e) => setMaxWordsPerSegment(parseInt(e.target.value))}
                                disabled={isProcessing}
                                className="flex-1 accent-ae-accent cursor-pointer h-1.5 bg-black/40 rounded-lg"
                            />
                            <div className="flex gap-1 shrink-0">
                                {[1, 3, 5, 8].map((preset) => (
                                    <button
                                        key={preset}
                                        type="button"
                                        onClick={() => setMaxWordsPerSegment(preset)}
                                        disabled={isProcessing}
                                        className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                                            maxWordsPerSegment === preset
                                                ? 'bg-ae-accent text-white border-ae-accent'
                                                : 'bg-black/20 text-ae-muted border-ae-border hover:text-white'
                                        }`}
                                    >
                                        {preset === 1 ? '1 (TikTok)' : `${preset}w`}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Progress Bar & Status */}
                    {isProcessing && (
                        <div className="space-y-2 pt-2 border-t border-ae-border">
                            <div className="flex items-center justify-between text-xs text-ae-muted">
                                <span className="flex items-center gap-1.5 font-medium text-white">
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-ae-accent" />
                                    {progressInfo.message || 'Processing...'}
                                </span>
                                <span className="font-mono">{Math.round(progressInfo.progress || 0)}%</span>
                            </div>
                            <div className="w-full h-2 bg-black/50 rounded-full overflow-hidden">
                                <div 
                                    className="h-full bg-ae-accent transition-all duration-200"
                                    style={{ width: `${Math.min(100, Math.max(0, progressInfo.progress))}%` }}
                                />
                            </div>
                        </div>
                    )}

                    {/* Warning Message */}
                    {warningMessage && !isProcessing && (
                        <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded text-xs text-amber-300 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                            <span>{warningMessage}</span>
                        </div>
                    )}

                    {/* Action Buttons */}
                    <div className="flex items-center justify-end gap-3 pt-3 border-t border-ae-border">
                        <button
                            type="button"
                            onClick={handleClose}
                            disabled={isProcessing}
                            className="px-4 py-1.5 rounded text-xs text-ae-muted hover:text-white transition-colors disabled:opacity-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isProcessing || textTracks.length === 0 || !sourceTrack}
                            className="px-4 py-1.5 rounded bg-ae-accent hover:bg-ae-accent/80 text-white font-medium text-xs flex items-center gap-2 transition-colors disabled:opacity-50"
                        >
                            {isProcessing ? (
                                <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    Transcribing...
                                </>
                            ) : (
                                <>
                                    <Sparkles className="w-3.5 h-3.5" />
                                    Generate Subtitles
                                </>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}
