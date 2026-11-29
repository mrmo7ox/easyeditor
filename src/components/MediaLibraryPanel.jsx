import React, { useState, useEffect, useRef } from 'react'
import useStore from '../store/useStore'
import { getMediaMetadata } from '../utils'
import {
    Video,
    Clapperboard,
    Volume2,
    Music,
    Search,
    Plus,
    Play,
    Pause,
    VolumeX,
    Loader2,
    TrendingUp,
    Disc,
    Zap
} from 'lucide-react'

function formatDuration(sec) {
    if (!sec || isNaN(sec)) return '0:00'
    const total = Math.round(sec)
    const m = Math.floor(total / 60)
    const s = total % 60
    return `${m}:${s < 10 ? '0' : ''}${s}`
}

const FILTERS = [
    { id: 'videos', label: 'Videos', icon: Video },
    { id: 'gifs', label: 'GIFs', icon: Clapperboard },
    { id: 'sfx', label: 'Sound FX', icon: Volume2 },
    { id: 'myinstants', label: 'MyInstants', icon: Zap },
    { id: 'music', label: 'Music', icon: Music },
]

export default function MediaLibraryPanel({ initialFilter = 'videos' }) {
    const addAsset = useStore(state => state.addAsset)
    const addAssetToTimelineAtPlayhead = useStore(state => state.addAssetToTimelineAtPlayhead)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const addToast = useStore(state => state.addToast)
    const commitHistory = useStore(state => state.commitHistory)

    const [activeFilter, setActiveFilter] = useState(initialFilter)
    const [query, setQuery] = useState('')
    const [results, setResults] = useState([])
    const [isSearching, setIsSearching] = useState(false)
    const [searched, setSearched] = useState(false)
    const [addingId, setAddingId] = useState(null)

    const [playingVideoId, setPlayingVideoId] = useState(null)
    const [isVideoMuted, setIsVideoMuted] = useState(false)

    const [playingAudioUrl, setPlayingAudioUrl] = useState(null)
    const audioRef = useRef(null)
    const latestRequestRef = useRef(0)

    const stopAllPreviews = () => {
        setPlayingVideoId(null)
        if (audioRef.current) {
            audioRef.current.pause()
            audioRef.current = null
        }
        setPlayingAudioUrl(null)
    }

    const fetchResults = async (filterType, searchQuery, markSearched) => {
        stopAllPreviews()
        setIsSearching(true)
        if (markSearched) setSearched(true)

        let endpoint = ''
        const encoded = encodeURIComponent(searchQuery)

        switch (filterType) {
            case 'videos':
                endpoint = `/api/vlipsy/search?q=${encoded}`
                break
            case 'gifs':
                endpoint = `/api/giphy/search?q=${encoded}`
                break
            case 'sfx':
                endpoint = `/api/epidemic/sfx?q=${encoded}`
                break
            case 'myinstants':
                endpoint = `/api/myinstants/search?q=${encoded}`
                break
            case 'music':
                endpoint = `/api/epidemic/music?q=${encoded}`
                break
            default:
                endpoint = `/api/vlipsy/search?q=${encoded}`
        }

        const requestId = ++latestRequestRef.current
        const isStale = () => requestId !== latestRequestRef.current

        try {
            const res = await fetch(endpoint)
            if (!res.ok) throw new Error(`Search failed (${res.status})`)
            const data = await res.json()
            if (isStale()) return

            if (filterType === 'myinstants') {
                const normalized = (data.results || []).map((r, idx) => ({
                    id: r.mp3Url || `myinstants_${idx}`,
                    title: r.name,
                    audioUrl: r.mp3Url,
                    type: 'audio'
                }))
                setResults(normalized)
            } else {
                setResults(data.results || [])
            }
        } catch {
            if (isStale()) return
            addToast('Failed to fetch media. Check your server connection.', 'error', 'Search Error')
            setResults([])
        } finally {
            if (!isStale()) setIsSearching(false)
        }
    }

    useEffect(() => {
        setQuery('')
        setSearched(false)
        fetchResults(activeFilter, '', false)
        return () => {
            stopAllPreviews()
        }
    }, [activeFilter])

    const handleFilterChange = (filterId) => {
        if (activeFilter === filterId) return
        setActiveFilter(filterId)
    }

    const handleSearchSubmit = (e) => {
        e?.preventDefault()
        fetchResults(activeFilter, query.trim(), true)
    }

    const toggleVideoPlay = (id) => {
        if (playingVideoId === id) {
            setPlayingVideoId(null)
        } else {
            if (audioRef.current) {
                audioRef.current.pause()
                setPlayingAudioUrl(null)
            }
            setPlayingVideoId(id)
        }
    }

    const toggleAudioPreview = (audioUrl) => {
        if (playingAudioUrl === audioUrl) {
            audioRef.current?.pause()
            setPlayingAudioUrl(null)
            return
        }
        if (audioRef.current) {
            audioRef.current.pause()
        }
        setPlayingVideoId(null)

        const audio = new Audio(audioUrl)
        audio.onended = () => setPlayingAudioUrl(null)
        audio.play().catch(() => {
            addToast('Unable to play audio preview.', 'error', 'Audio Playback Error')
        })
        audioRef.current = audio
        setPlayingAudioUrl(audioUrl)
    }

    const addToTimeline = async (item, type) => {
        if (!activeCompositionId) {
            addToast('Open a composition before adding media to timeline.', 'warning', 'No Composition')
            return
        }

        const downloadUrl = item.mp4Url || item.audioUrl
        if (!downloadUrl) {
            addToast('Media source unavailable.', 'error', 'Add Failed')
            return
        }

        setAddingId(item.id)
        try {
            const proxied = `/api/proxy-media?url=${encodeURIComponent(downloadUrl)}`
            const res = await fetch(proxied)
            if (!res.ok) throw new Error('Download failed')
            const blob = await res.blob()

            const ext = type === 'video' ? '.mp4' : '.mp3'
            const sanitizedTitle = (item.title || 'media').replace(/[\\/:*?"<>|]/g, '').trim() || 'media'
            const fileName = `${sanitizedTitle}${ext}`
            const mimeType = type === 'video' ? 'video/mp4' : 'audio/mpeg'
            const file = new File([blob], fileName, { type: mimeType })

            const metadata = await getMediaMetadata(file, type)
            const assetId = 'a_' + Date.now() + Math.random().toString(36).slice(2, 6)

            commitHistory('Add Media')
            addAsset({
                id: assetId,
                name: fileName,
                type,
                duration: metadata.duration,
                width: metadata.width || null,
                height: metadata.height || null,
                url: metadata.url,
                thumbnailUrl: metadata.thumbnailUrl || item.thumbnailUrl || item.imageUrl || null,
                file: metadata.file
            }, { skipHistory: true })
            addAssetToTimelineAtPlayhead(assetId, { skipHistory: true })
            addToast(`Added "${item.title}" to timeline`, 'success', 'Added to Timeline')
        } catch (err) {
            addToast('Failed to add to timeline: ' + (err.message || 'Unknown error'), 'error', 'Add Failed')
        } finally {
            setAddingId(null)
        }
    }

    const getSearchPlaceholder = () => {
        switch (activeFilter) {
            case 'videos': return 'Search video clips on Vlipsy...'
            case 'gifs': return 'Search GIFs on Giphy...'
            case 'sfx': return 'Search Epidemic sound effects...'
            case 'myinstants': return 'Search MyInstants sounds...'
            case 'music': return 'Search Epidemic music & songs...'
            default: return 'Search media...'
        }
    }

    const getTrendingTitle = () => {
        switch (activeFilter) {
            case 'videos': return 'Trending Videos on Vlipsy'
            case 'gifs': return 'Trending GIFs on Giphy'
            case 'sfx': return 'Trending SFX on Epidemic'
            case 'myinstants': return 'Trending on MyInstants'
            case 'music': return 'Trending Music on Epidemic'
            default: return 'Trending'
        }
    }

    return (
        <aside className="w-full h-full bg-ae-panel flex flex-col text-ae-text select-none">
            <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-3 shrink-0">
                <Disc className="w-3.5 h-3.5 mr-1.5 text-ae-accent" />
                <span className="text-2xs font-semibold">Media Library</span>
            </div>

            <div className="p-2 border-b border-ae-border shrink-0 space-y-2">
                <div className="flex items-center gap-1 bg-black/40 p-1 rounded border border-ae-border/60 overflow-x-auto custom-scrollbar">
                    {FILTERS.map((f) => {
                        const IconComponent = f.icon
                        const isActive = activeFilter === f.id
                        return (
                            <button
                                key={f.id}
                                type="button"
                                onClick={() => handleFilterChange(f.id)}
                                className={`shrink-0 py-1 px-2 rounded text-2xs font-medium flex items-center justify-center gap-1 transition-all ${
                                    isActive
                                        ? 'bg-ae-accent text-white shadow-sm font-semibold'
                                        : 'text-ae-muted hover:text-white hover:bg-ae-surface/50'
                                }`}
                            >
                                <IconComponent className="w-3 h-3 shrink-0" />
                                <span>{f.label}</span>
                            </button>
                        )
                    })}
                </div>

                <form onSubmit={handleSearchSubmit} className="flex gap-1.5">
                    <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-ae-muted" />
                        <input
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={getSearchPlaceholder()}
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
            </div>

            {!searched && !isSearching && results.length > 0 && (
                <div className="px-2.5 pt-2 flex items-center gap-1.5 text-2xs font-semibold text-ae-muted shrink-0">
                    <TrendingUp className="w-3.5 h-3.5 text-ae-accent" />
                    <span>{getTrendingTitle()}</span>
                </div>
            )}

            <div className="flex-1 overflow-y-auto custom-scrollbar p-2">
                {isSearching && (
                    <div className="flex items-center justify-center gap-2 text-ae-muted text-2xs py-6">
                        <Loader2 className="w-4 h-4 animate-spin" /> Loading...
                    </div>
                )}

                {!isSearching && searched && results.length === 0 && (
                    <div className="text-center text-ae-muted text-2xs py-6">No results found.</div>
                )}

                {activeFilter === 'videos' && (
                    <div className="grid grid-cols-2 gap-2">
                        {results.map((clip) => {
                            const isPlaying = playingVideoId === clip.id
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
                                                    src={clip.mp4Url}
                                                    autoPlay
                                                    loop
                                                    playsInline
                                                    muted={isVideoMuted}
                                                    className="w-full h-full object-cover"
                                                />
                                                <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleVideoPlay(clip.id)}
                                                        className="w-7 h-7 rounded-full bg-black/70 hover:bg-black/90 text-white flex items-center justify-center"
                                                        title="Pause preview"
                                                    >
                                                        <Pause className="w-3.5 h-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setIsVideoMuted(!isVideoMuted)}
                                                        className="w-7 h-7 rounded-full bg-black/70 hover:bg-black/90 text-white flex items-center justify-center"
                                                        title={isVideoMuted ? 'Unmute' : 'Mute'}
                                                    >
                                                        {isVideoMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div
                                                role="button"
                                                tabIndex={0}
                                                onClick={() => toggleVideoPlay(clip.id)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter' || e.key === ' ') {
                                                        e.preventDefault()
                                                        toggleVideoPlay(clip.id)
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
                                            onClick={() => addToTimeline(clip, 'video')}
                                            disabled={isAdding}
                                            title="Add clip to timeline"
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
                )}

                {activeFilter === 'gifs' && (
                    <div className="grid grid-cols-2 gap-2">
                        {results.map((gif) => {
                            const isAdding = addingId === gif.id
                            return (
                                <div
                                    key={gif.id}
                                    className="flex flex-col bg-black/30 border border-ae-border/60 hover:border-ae-border rounded overflow-hidden"
                                >
                                    <div className="relative w-full h-24 bg-black/40 overflow-hidden">
                                        <img
                                            src={gif.thumbnailUrl}
                                            alt={gif.title}
                                            className="w-full h-full object-cover"
                                            loading="lazy"
                                        />
                                    </div>
                                    <div className="p-1.5 flex flex-col justify-between flex-1 gap-1">
                                        <span className="text-[11px] font-medium leading-tight line-clamp-1 text-ae-text" title={gif.title}>
                                            {gif.title}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => addToTimeline(gif, 'video')}
                                            disabled={isAdding}
                                            title="Add GIF to timeline"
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
                )}

                {activeFilter === 'sfx' && (
                    <div className="space-y-1.5">
                        {results.map((sfx) => {
                            const isPlaying = playingAudioUrl === sfx.audioUrl
                            const isAdding = addingId === sfx.id
                            return (
                                <div
                                    key={sfx.id}
                                    className="flex items-center gap-2 bg-black/30 border border-ae-border/60 hover:border-ae-border rounded p-2 transition-colors"
                                >
                                    <button
                                        type="button"
                                        onClick={() => toggleAudioPreview(sfx.audioUrl)}
                                        title={isPlaying ? 'Pause sound' : 'Play sound'}
                                        className="w-7 h-7 shrink-0 rounded-full bg-ae-accent/20 text-ae-accent flex items-center justify-center hover:bg-ae-accent/30 transition-colors"
                                    >
                                        {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                                    </button>
                                    <div className="flex-1 min-w-0">
                                        <div className="text-2xs font-medium truncate text-ae-text" title={sfx.title}>
                                            {sfx.title}
                                        </div>
                                        <div className="flex items-center gap-2 text-[10px] text-ae-muted">
                                            {sfx.category && <span>{sfx.category}</span>}
                                            <span>{formatDuration(sfx.duration)}</span>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => addToTimeline(sfx, 'audio')}
                                        disabled={isAdding}
                                        title="Add sound to timeline"
                                        className="w-7 h-7 shrink-0 rounded bg-ae-surface hover:bg-ae-hover border border-ae-border flex items-center justify-center text-ae-text hover:text-white disabled:opacity-50 transition-colors"
                                    >
                                        {isAdding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                                    </button>
                                </div>
                            )
                        })}
                    </div>
                )}

                {activeFilter === 'myinstants' && (
                    <div className="space-y-1.5">
                        {results.map((item) => {
                            const isPlaying = playingAudioUrl === item.audioUrl
                            const isAdding = addingId === item.id
                            return (
                                <div
                                    key={item.id}
                                    className="flex items-center gap-2 bg-black/30 border border-ae-border/60 hover:border-ae-border rounded p-2 transition-colors"
                                >
                                    <button
                                        type="button"
                                        onClick={() => toggleAudioPreview(item.audioUrl)}
                                        title={isPlaying ? 'Pause sound' : 'Play sound'}
                                        className="w-7 h-7 shrink-0 rounded-full bg-ae-accent/20 text-ae-accent flex items-center justify-center hover:bg-ae-accent/30 transition-colors"
                                    >
                                        {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                                    </button>
                                    <div className="flex-1 min-w-0">
                                        <div className="text-2xs font-medium truncate text-ae-text" title={item.title}>
                                            {item.title}
                                        </div>
                                        <div className="text-[10px] text-ae-muted">
                                            MyInstants
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => addToTimeline(item, 'audio')}
                                        disabled={isAdding}
                                        title="Add sound to timeline"
                                        className="w-7 h-7 shrink-0 rounded bg-ae-surface hover:bg-ae-hover border border-ae-border flex items-center justify-center text-ae-text hover:text-white disabled:opacity-50 transition-colors"
                                    >
                                        {isAdding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                                    </button>
                                </div>
                            )
                        })}
                    </div>
                )}

                {activeFilter === 'music' && (
                    <div className="space-y-1.5">
                        {results.map((track) => {
                            const isPlaying = playingAudioUrl === track.audioUrl
                            const isAdding = addingId === track.id
                            return (
                                <div
                                    key={track.id}
                                    className="flex items-center gap-2 bg-black/30 border border-ae-border/60 hover:border-ae-border rounded p-2 transition-colors"
                                >
                                    <div className="relative w-9 h-9 shrink-0 rounded overflow-hidden bg-black/60 group">
                                        {track.imageUrl ? (
                                            <img
                                                src={track.imageUrl}
                                                alt={track.title}
                                                className="w-full h-full object-cover"
                                                loading="lazy"
                                            />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center bg-ae-surface text-ae-muted">
                                                <Music className="w-4 h-4" />
                                            </div>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => toggleAudioPreview(track.audioUrl)}
                                            title={isPlaying ? 'Pause music' : 'Play music'}
                                            className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity"
                                        >
                                            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                                        </button>
                                    </div>

                                    <div className="flex-1 min-w-0">
                                        <div className="text-2xs font-semibold truncate text-ae-text" title={track.title}>
                                            {track.title}
                                        </div>
                                        <div className="text-[10px] text-ae-muted truncate" title={track.artist}>
                                            {track.artist || 'Epidemic Sound'}
                                        </div>
                                        <div className="flex items-center gap-2 text-[9px] text-ae-muted/80">
                                            {track.bpm && <span>{track.bpm} BPM</span>}
                                            {track.category && <span>{track.category}</span>}
                                            <span>{formatDuration(track.duration)}</span>
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => addToTimeline(track, 'audio')}
                                        disabled={isAdding}
                                        title="Add music to timeline"
                                        className="w-7 h-7 shrink-0 rounded bg-ae-surface hover:bg-ae-hover border border-ae-border flex items-center justify-center text-ae-text hover:text-white disabled:opacity-50 transition-colors"
                                    >
                                        {isAdding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                                    </button>
                                </div>
                            )
                        })}
                    </div>
                )}
            </div>

            <div className="px-2 py-1.5 border-t border-ae-border text-[10px] text-ae-muted/70 shrink-0">
                Media sourced from Epidemic Sound, MyInstants, Vlipsy, and Giphy.
            </div>
        </aside>
    )
}
