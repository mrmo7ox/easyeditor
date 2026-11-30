import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CircleStop, Download, Film, Link, Loader2, Music, Scissors, Search, Youtube } from 'lucide-react'
import useStore from '../store/useStore'
import { youtubeBridge } from '../store/storage'
import { importMediaFile } from '../hooks/importMediaFile'
import { generateId } from '../utils'

const VIDEO_FORMATS = [
    { id: 'mp4', label: 'MP4 (H.264)' },
    { id: 'webm', label: 'WebM (VP9)' }
]
const AUDIO_FORMATS = [
    { id: 'mp3', label: 'MP3' },
    { id: 'm4a', label: 'M4A (AAC)' },
    { id: 'wav', label: 'WAV (lossless)' },
    { id: 'opus', label: 'Opus' }
]
const AUDIO_BITRATES = [320, 256, 192, 128, 96]
const PHASE_LABELS = { starting: 'Starting...', downloading: 'Downloading', processing: 'Processing...', done: 'Finishing...' }

function formatClock(seconds) {
    if (!Number.isFinite(seconds)) return '--:--'
    const total = Math.max(0, seconds)
    const h = Math.floor(total / 3600)
    const m = Math.floor((total % 3600) / 60)
    const s = total % 60
    const sText = s.toFixed(s % 1 ? 1 : 0).padStart(s % 1 ? 4 : 2, '0')
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sText}` : `${m}:${sText}`
}

function parseClock(text) {
    const parts = String(text).trim().split(':')
    if (parts.length === 0 || parts.length > 3 || parts.some(p => p.trim() === '' || !/^\d+(\.\d+)?$/.test(p.trim()))) return null
    return parts.reduce((total, part) => total * 60 + Number(part), 0)
}

const fieldClass = 'w-full bg-ae-dark border border-ae-border rounded px-2 py-1 text-2xs text-ae-text focus:border-ae-accent outline-none'
const labelClass = 'text-[10px] uppercase tracking-wide text-ae-muted mb-1 block'

function SegmentedButton({ active, onClick, icon: Icon, children, disabled }) {
    return (
        <button
            type="button"
            disabled={disabled}
            onClick={onClick}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1 rounded text-2xs transition-colors ${active ? 'bg-ae-accent text-white' : 'bg-ae-dark text-ae-muted hover:text-ae-text'} disabled:opacity-50`}
        >
            <Icon size={12} /> {children}
        </button>
    )
}

function ToolWarning({ status }) {
    if (!status || (status.ytDlp.available && status.ffmpeg.available)) return null
    return (
        <div className="flex gap-2 p-2 rounded border border-ae-orange/50 bg-ae-orange/10 text-2xs text-ae-text">
            <AlertTriangle size={14} className="text-ae-orange shrink-0 mt-0.5" />
            <div className="space-y-1">
                {!status.ytDlp.available && <p>{status.ytDlp.error}</p>}
                {!status.ffmpeg.available && <p>{status.ffmpeg.error}</p>}
            </div>
        </div>
    )
}

function RangeEditor({ duration, start, end, onChange, disabled }) {
    const [startText, setStartText] = useState(formatClock(start))
    const [endText, setEndText] = useState(formatClock(end))

    useEffect(() => { setStartText(formatClock(start)) }, [start])
    useEffect(() => { setEndText(formatClock(end)) }, [end])

    const commit = (which, text) => {
        const value = parseClock(text)
        if (value === null) {
            setStartText(formatClock(start))
            setEndText(formatClock(end))
            return
        }
        const clamped = Math.min(Math.max(0, value), duration)
        if (which === 'start') onChange(Math.min(clamped, end - 0.5), end)
        else onChange(start, Math.max(clamped, start + 0.5))
    }

    return (
        <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
                <div>
                    <span className={labelClass}>Start</span>
                    <input className={fieldClass} value={startText} disabled={disabled}
                        onChange={(e) => setStartText(e.target.value)}
                        onBlur={(e) => commit('start', e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') commit('start', e.currentTarget.value) }} />
                </div>
                <div>
                    <span className={labelClass}>End</span>
                    <input className={fieldClass} value={endText} disabled={disabled}
                        onChange={(e) => setEndText(e.target.value)}
                        onBlur={(e) => commit('end', e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') commit('end', e.currentTarget.value) }} />
                </div>
            </div>
            <input type="range" min={0} max={duration} step={0.1} value={start} disabled={disabled}
                aria-label="Clip start" className="w-full accent-ae-accent"
                onChange={(e) => onChange(Math.min(Number(e.target.value), end - 0.5), end)} />
            <input type="range" min={0} max={duration} step={0.1} value={end} disabled={disabled}
                aria-label="Clip end" className="w-full accent-ae-accent"
                onChange={(e) => onChange(start, Math.max(Number(e.target.value), start + 0.5))} />
            <p className="text-2xs text-ae-muted">Clip length: <span className="text-ae-text">{formatClock(end - start)}</span></p>
        </div>
    )
}

export default function YouTubeClipperPanel() {
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const addToast = useStore(state => state.addToast)

    const [toolStatus, setToolStatus] = useState(null)
    const [url, setUrl] = useState('')
    const [info, setInfo] = useState(null)
    const [isProbing, setIsProbing] = useState(false)
    const [mode, setMode] = useState('video')
    const [videoFormat, setVideoFormat] = useState('mp4')
    const [audioFormat, setAudioFormat] = useState('mp3')
    const [videoQuality, setVideoQuality] = useState(1080)
    const [audioBitrate, setAudioBitrate] = useState(320)
    const [clipEnabled, setClipEnabled] = useState(false)
    const [range, setRange] = useState({ start: 0, end: 0 })
    const [addToProject, setAddToProject] = useState(true)
    const [placeOnTimeline, setPlaceOnTimeline] = useState(true)
    const [saveToDisk, setSaveToDisk] = useState(false)
    const [job, setJob] = useState(null)
    const jobIdRef = useRef(null)

    useEffect(() => {
        if (!youtubeBridge) return undefined
        let cancelled = false
        youtubeBridge.status().then(status => { if (!cancelled) setToolStatus(status) }).catch(() => {})
        const stop = youtubeBridge.onProgress((progress) => {
            if (progress?.jobId === jobIdRef.current) setJob(current => current ? { ...current, ...progress } : current)
        })
        return () => {
            cancelled = true
            stop()
        }
    }, [])

    const qualityOptions = useMemo(() => info?.videoQualities?.length ? info.videoQualities : [1080, 720, 480, 360], [info])

    if (!youtubeBridge) {
        return (
            <div className="h-full flex flex-col items-center justify-center gap-2 p-4 text-center text-2xs text-ae-muted">
                <Youtube size={22} />
                <p>The YouTube Clipper needs the EasyEditor desktop app, because it uses yt-dlp and ffmpeg on your computer.</p>
            </div>
        )
    }

    const isBusy = isProbing || !!job
    const canPlace = addToProject && !!activeCompositionId

    const probe = async (e) => {
        e?.preventDefault()
        if (!url.trim() || isBusy) return
        setIsProbing(true)
        setInfo(null)
        try {
            const result = await youtubeBridge.probe(url.trim())
            if (!result.ok) {
                addToast(result.error, 'error', 'YouTube Lookup Failed')
                return
            }
            setInfo(result.info)
            setRange({ start: 0, end: result.info.duration || 0 })
            setClipEnabled(false)
            if (result.info.videoQualities?.length) setVideoQuality(Math.min(1080, result.info.videoQualities[0]))
        } catch {
            addToast('Could not look up that video.', 'error', 'YouTube Lookup Failed')
        } finally {
            setIsProbing(false)
        }
    }

    const download = async () => {
        if (!info || isBusy) return
        if (!addToProject && !saveToDisk) {
            addToast('Choose "Add to project" or "Save a copy" first.', 'warning', 'Nothing To Do')
            return
        }
        const jobId = generateId('yt')
        jobIdRef.current = jobId
        setJob({ jobId, phase: 'starting' })
        const useRange = clipEnabled && info.duration
        try {
            const result = await youtubeBridge.download(jobId, {
                url: info.url,
                title: info.title,
                mode,
                format: mode === 'audio' ? audioFormat : videoFormat,
                quality: mode === 'audio' ? audioBitrate : videoQuality,
                start: useRange ? range.start : undefined,
                end: useRange ? range.end : undefined,
                addToProject,
                saveToDisk
            })
            if (!result.ok) {
                addToast(result.error, result.cancelled ? 'info' : 'error', result.cancelled ? 'Download Cancelled' : 'Download Failed')
                return
            }
            if (addToProject && result.data) {
                const file = new File([result.data], result.fileName, { type: result.mime })
                await importMediaFile(file, mode === 'audio' ? 'audio' : 'video', {
                    thumbnailUrl: mode === 'video' ? info.thumbnail : null,
                    placeOnTimeline: placeOnTimeline && canPlace,
                    historyLabel: 'Add YouTube Clip'
                })
            }
            const where = [
                addToProject ? (placeOnTimeline && canPlace ? 'added to the timeline' : 'added to assets') : null,
                result.savedPath ? `saved to ${result.savedPath}` : null
            ].filter(Boolean).join(' and ')
            addToast(`${result.fileName} ${where || 'downloaded'}.`, 'success', 'YouTube Download Complete')
        } catch {
            addToast('The download failed unexpectedly.', 'error', 'Download Failed')
        } finally {
            jobIdRef.current = null
            setJob(null)
        }
    }

    const cancel = () => {
        if (job) youtubeBridge.cancel(job.jobId)
    }

    const progressPercent = Number.isFinite(job?.percent) ? job.percent : null

    return (
        <div className="h-full overflow-y-auto p-3 space-y-3 text-2xs text-ae-text">
            <div className="flex items-center gap-2 text-ae-text font-semibold">
                <Youtube size={14} className="text-ae-red" /> YouTube Clipper
            </div>

            <ToolWarning status={toolStatus} />

            <form onSubmit={probe} className="flex gap-1.5">
                <div className="relative flex-1">
                    <Link size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-ae-muted" />
                    <input className={`${fieldClass} pl-6`} placeholder="Paste a YouTube link" value={url} disabled={isBusy}
                        onChange={(e) => setUrl(e.target.value)} />
                </div>
                <button type="submit" disabled={isBusy || !url.trim()} title="Look up video"
                    className="px-2 rounded bg-ae-surface border border-ae-border hover:border-ae-accent disabled:opacity-50 flex items-center">
                    {isProbing ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
                </button>
            </form>

            {info && (
                <>
                    <div className="rounded overflow-hidden border border-ae-border bg-ae-dark">
                        <img src={info.thumbnail} alt="" className="w-full aspect-video object-cover" draggable={false} />
                        <div className="p-2 space-y-0.5">
                            <p className="font-medium leading-snug line-clamp-2" title={info.title}>{info.title}</p>
                            <p className="text-ae-muted">{info.uploader ? `${info.uploader} - ` : ''}{formatClock(info.duration)}</p>
                        </div>
                    </div>

                    <div className="flex gap-1">
                        <SegmentedButton active={mode === 'video'} onClick={() => setMode('video')} icon={Film} disabled={isBusy}>Video</SegmentedButton>
                        <SegmentedButton active={mode === 'audio'} onClick={() => setMode('audio')} icon={Music} disabled={isBusy}>Audio only</SegmentedButton>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                            <span className={labelClass}>Format</span>
                            <select className={fieldClass} disabled={isBusy}
                                value={mode === 'audio' ? audioFormat : videoFormat}
                                onChange={(e) => (mode === 'audio' ? setAudioFormat : setVideoFormat)(e.target.value)}>
                                {(mode === 'audio' ? AUDIO_FORMATS : VIDEO_FORMATS).map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
                            </select>
                        </label>
                        <label className="block">
                            <span className={labelClass}>Quality</span>
                            {mode === 'audio' ? (
                                <select className={fieldClass} disabled={isBusy || audioFormat === 'wav'} value={audioBitrate}
                                    onChange={(e) => setAudioBitrate(Number(e.target.value))}>
                                    {AUDIO_BITRATES.map(b => <option key={b} value={b}>{b} kbps</option>)}
                                </select>
                            ) : (
                                <select className={fieldClass} disabled={isBusy} value={videoQuality}
                                    onChange={(e) => setVideoQuality(Number(e.target.value))}>
                                    {qualityOptions.map(h => <option key={h} value={h}>{h}p</option>)}
                                </select>
                            )}
                        </label>
                    </div>

                    <div className="space-y-2 border border-ae-border rounded p-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" checked={clipEnabled} disabled={isBusy || !info.duration}
                                onChange={(e) => setClipEnabled(e.target.checked)} className="accent-ae-accent" />
                            <Scissors size={12} className="text-ae-muted" />
                            Only download a portion
                        </label>
                        {clipEnabled && info.duration > 0 && (
                            <RangeEditor duration={info.duration} start={range.start} end={range.end} disabled={isBusy}
                                onChange={(start, end) => setRange({ start, end })} />
                        )}
                    </div>

                    <div className="space-y-1.5">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" checked={addToProject} disabled={isBusy} onChange={(e) => setAddToProject(e.target.checked)} className="accent-ae-accent" />
                            Add to project assets
                        </label>
                        <label className={`flex items-center gap-2 pl-5 ${canPlace ? 'cursor-pointer' : 'opacity-50'}`}>
                            <input type="checkbox" checked={placeOnTimeline && canPlace} disabled={isBusy || !canPlace} onChange={(e) => setPlaceOnTimeline(e.target.checked)} className="accent-ae-accent" />
                            Place on timeline at playhead
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" checked={saveToDisk} disabled={isBusy} onChange={(e) => setSaveToDisk(e.target.checked)} className="accent-ae-accent" />
                            Save a copy to disk...
                        </label>
                    </div>

                    {job ? (
                        <div className="space-y-1.5">
                            <div className="flex justify-between text-ae-muted">
                                <span>{PHASE_LABELS[job.phase] || 'Working...'}</span>
                                {progressPercent !== null && job.phase === 'downloading' && <span>{Math.round(progressPercent)}%</span>}
                            </div>
                            <div className="h-1.5 rounded bg-ae-dark overflow-hidden">
                                <div className={`h-full bg-ae-accent transition-all ${progressPercent === null || job.phase !== 'downloading' ? 'w-1/3 animate-pulse' : ''}`}
                                    style={progressPercent !== null && job.phase === 'downloading' ? { width: `${progressPercent}%` } : undefined} />
                            </div>
                            <button type="button" onClick={cancel}
                                className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded border border-ae-border hover:border-ae-red text-ae-muted hover:text-ae-text">
                                <CircleStop size={12} /> Cancel
                            </button>
                        </div>
                    ) : (
                        <button type="button" onClick={download} disabled={!addToProject && !saveToDisk}
                            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded bg-ae-accent hover:brightness-110 text-white font-medium disabled:opacity-50">
                            <Download size={12} /> {clipEnabled ? 'Download clip' : (mode === 'audio' ? 'Download audio' : 'Download video')}
                        </button>
                    )}
                </>
            )}

            <p className="text-[10px] text-ae-muted leading-snug">Only download videos you own or have permission to use. Uses yt-dlp and ffmpeg installed on this computer.</p>
        </div>
    )
}
