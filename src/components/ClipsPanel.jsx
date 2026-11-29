import React, { useState, useEffect, useRef } from 'react'
import useStore from '../store/useStore'
import { getMediaMetadata } from '../utils'
import { Video, Search, Plus, Play, Pause, Volume2, VolumeX, Loader2, TrendingUp } from 'lucide-react'

function formatDuration(sec) {
    if (!sec || isNaN(sec)) return '0:00'
    const total = Math.round(sec)
    const m = Math.floor(total / 60)
    const s = total % 60
    return `${m}:${s < 10 ? '0' : ''}${s}`
}

export default function ClipsPanel() {
    const addAsset = useStore(state => state.addAsset)
    const addAssetToTimelineAtPlayhead = useStore(state => state.addAssetToTimelineAtPlayhead)
    const commitHistory = useStore(state => state.commitHistory)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const addToast = useStore(state => state.addToast)

    const [query, setQuery] = useState('')
    const [results, setResults] = useState([])
    const [isSearching, setIsSearching] = useState(false)
    const [searched, setSearched] = useState(false)
    const [playingId, setPlayingId] = useState(null)
    const [isMuted, setIsMuted] = useState(false)
    const [addingId, setAddingId] = useState(null)
    const videoRef = useRef(null)

    const fetchResults = async (q, markSearched) => {
        setIsSearching(true)
        if (markSearched) setSearched(true)
        try {
            const res = await fetch(`/api/vlipsy/search?q=${encodeURIComponent(q)}`)
            const data = await res.json()
            setResults(data.results || [])
        } catch (err) {
            addToast('Search failed. Is the dev server running?', 'error', 'Search Error')
            setResults([])
        } finally {
            setIsSearching(false)
        }
    }

    useEffect(() => {
        fetchResults('', false)
    }, [])

    const runSearch = (e) => {
        e?.preventDefault()
        fetchResults(query.trim(), true)
    }

    const togglePlay = (clip) => {
        if (playingId === clip.id) {
            setPlayingId(null)
        } else {
            setPlayingId(clip.id)
        }
    }

    const addToTimeline = async (clip) => {
        if (!activeCompositionId) {
            addToast('Open a composition before adding a clip.', 'warning', 'No Composition')
            return
        }
        setAddingId(clip.id)
        try {
            const proxied = `/api/proxy-media?url=${encodeURIComponent(clip.mp4Url)}`
            const res = await fetch(proxied)
            if (!res.ok) throw new Error('Download failed')
            const blob = await res.blob()
            const sanitizedTitle = (clip.title || 'vlipsy-clip').replace(/[\\/:*?"<>|]/g, '').trim() || 'clip'
            const fileName = sanitizedTitle + '.mp4'
            const file = new File([blob], fileName, { type: 'video/mp4' })
            const metadata = await getMediaMetadata(file, 'video')

            const assetId = 'a_' + Date.now() + Math.random().toString(36).slice(2, 6)
            commitHistory('Add Clip')
            addAsset({
                id: assetId,
                name: fileName,
                type: 'video',
                duration: metadata.duration,
                width: metadata.width,
                height: metadata.height,
                url: metadata.url,
                thumbnailUrl: metadata.thumbnailUrl,
                file: metadata.file
            }, { skipHistory: true })
            addAssetToTimelineAtPlayhead(assetId, { skipHistory: true })
            addToast(`Added "${clip.title}" to timeline`, 'success', 'Clip Added')
        } catch (err) {
            addToast('Failed to add clip: ' + (err.message || 'Unknown error'), 'error', 'Add Failed')
        } finally {
            setAddingId(null)
        }
    }

    return (
        <aside className="w-full h-full bg-ae-panel flex flex-col text-ae-text select-none">
            <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-3 shrink-0">
                <Video className="w-3.5 h-3.5 mr-1.5 text-ae-accent" />
                <span className="text-2xs font-semibold">Video Clips</span>
            </div>

            <form onSubmit={runSearch} className="p-2 border-b border-ae-border shrink-0 flex gap-1.5">
                <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-ae-muted" />
                    <input
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search clips on Vlipsy..."
                        className="w-full bg-black/40 border border-ae-border rounded pl-7 pr-2 py-1.5 text-xs outline-none focus:border-ae-accent"
                    />
                </div>
                <button
                    type="submit"
                    className="px-3 rounded bg-ae-accent hover:bg-ae-accent/90 text-white text-xs font-semibold"
                >
                    Search
                </button>
            </form>

            {!searched && !isSearching && results.length > 0 && (
                <div className="px-2.5 pt-2 flex items-center gap-1.5 text-2xs font-semibold text-ae-muted shrink-0">
                    <TrendingUp className="w-3.5 h-3.5 text-ae-accent" />
                    <span>Trending on Vlipsy</span>
                </div>
            )}

            <div className="flex-1 overflow-y-auto custom-scrollbar p-2">
                {isSearching && (
                    <div className="flex items-center justify-center gap-2 text-ae-muted text-2xs py-6">
                        <Loader2 className="w-4 h-4 animate-spin" /> Loading...
                    </div>
                )}
                {!isSearching && searched && results.length === 0 && (
                    <div className="text-center text-ae-muted text-2xs py-6">No clips found.</div>
                )}
                <div className="grid grid-cols-2 gap-2">
                    {results.map((clip) => {
                        const isPlaying = playingId === clip.id
                        const isAdding = addingId === clip.id
                        return (
                            <div
                                key={clip.id}
                                className={`flex flex-col bg-black/30 border rounded overflow-hidden transition-colors ${
                                    isPlaying ? 'border-ae-accent ring-1 ring-ae-accent/50' : 'border-ae-border/60 hover:border-ae-border'
                                }`}
                            >
                                <div className="relative w-full h-24 bg-black/60 overflow-hidden group">
                                    {isPlaying ? (
                                        <div className="relative w-full h-full">
                                            <video
                                                ref={videoRef}
                                                src={clip.mp4Url}
                                                autoPlay
                                                loop
                                                playsInline
                                                muted={isMuted}
                                                className="w-full h-full object-cover"
                                            />
                                            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => togglePlay(clip)}
                                                    className="w-7 h-7 rounded-full bg-black/70 hover:bg-black/90 text-white flex items-center justify-center"
                                                    title="Pause preview"
                                                >
                                                    <Pause className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setIsMuted(!isMuted)}
                                                    className="w-7 h-7 rounded-full bg-black/70 hover:bg-black/90 text-white flex items-center justify-center"
                                                    title={isMuted ? 'Unmute' : 'Mute'}
                                                >
                                                    {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => togglePlay(clip)}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                    e.preventDefault()
                                                    togglePlay(clip)
                                                }
                                            }}
                                            className="w-full h-full relative cursor-pointer"
                                            title="Click to play video"
                                        >
                                            <img
                                                src={clip.thumbnailUrl}
                                                alt={clip.title}
                                                className="w-full h-full object-cover"
                                                loading="lazy"
                                            />
                                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                <div className="w-8 h-8 rounded-full bg-ae-accent/90 text-white flex items-center justify-center shadow-lg">
                                                    <Play className="w-4 h-4 ml-0.5" />
                                                </div>
                                            </div>
                                            <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/70 text-[9px] font-mono text-white pointer-events-none">
                                                {formatDuration(clip.duration)}
                                            </span>
                                        </div>
                                    )}
                                </div>

                                <div className="p-1.5 flex flex-col justify-between flex-1 gap-1">
                                    <span className="text-[11px] font-medium leading-tight line-clamp-1 text-ae-text" title={clip.title}>
                                        {clip.title}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => addToTimeline(clip)}
                                        disabled={isAdding}
                                        title="Add to timeline"
                                        className="w-full py-1 px-2 rounded bg-ae-surface hover:bg-ae-hover border border-ae-border text-ae-text hover:text-white text-2xs font-semibold flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
                                    >
                                        {isAdding ? (
                                            <>
                                                <Loader2 className="w-3 h-3 animate-spin" />
                                                <span>Adding...</span>
                                            </>
                                        ) : (
                                            <>
                                                <Plus className="w-3 h-3 text-ae-accent" />
                                                <span>Timeline</span>
                                            </>
                                        )}
                                    </button>
                                </div>
                            </div>
                        )
                    })}
                </div>
            </div>

            <div className="px-2 py-1.5 border-t border-ae-border text-[10px] text-ae-muted/70 shrink-0">
                Sourced from Vlipsy.com. Dev-only feature — requires the local dev server.
            </div>
        </aside>
    )
}
