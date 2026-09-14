import React, { useState, useRef, useEffect } from 'react'
import useStore from '../store/useStore'
import { getMediaMetadata } from '../utils'
import { Search, Music, Play, Pause, Plus, Loader2, TrendingUp } from 'lucide-react'

export default function SoundEffectsPanel() {
    const addAsset = useStore(state => state.addAsset)
    const addAssetToTimelineAtPlayhead = useStore(state => state.addAssetToTimelineAtPlayhead)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const addToast = useStore(state => state.addToast)

    const [query, setQuery] = useState('')
    const [results, setResults] = useState([])
    const [isSearching, setIsSearching] = useState(false)
    const [searched, setSearched] = useState(false)
    const [playingUrl, setPlayingUrl] = useState(null)
    const [addingUrl, setAddingUrl] = useState(null)
    const audioRef = useRef(null)

    const fetchResults = async (q, markSearched) => {
        setIsSearching(true)
        if (markSearched) setSearched(true)
        try {
            const res = await fetch(`/api/myinstants/search?q=${encodeURIComponent(q)}`)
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
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const runSearch = (e) => {
        e?.preventDefault()
        const q = query.trim()
        fetchResults(q, true)
    }

    const togglePreview = (mp3Url) => {
        if (playingUrl === mp3Url) {
            audioRef.current?.pause()
            setPlayingUrl(null)
            return
        }
        if (audioRef.current) audioRef.current.pause()
        const audio = new Audio(mp3Url)
        audio.onended = () => setPlayingUrl(null)
        audio.play().catch(() => addToast('Could not play preview.', 'error', 'Playback Error'))
        audioRef.current = audio
        setPlayingUrl(mp3Url)
    }

    const addToTimeline = async (result) => {
        if (!activeCompositionId) {
            addToast('Open a composition before adding a sound effect.', 'warning', 'No Composition')
            return
        }
        setAddingUrl(result.mp3Url)
        try {
            const proxied = `/api/proxy-media?url=${encodeURIComponent(result.mp3Url)}`
            const res = await fetch(proxied)
            if (!res.ok) throw new Error('Download failed')
            const blob = await res.blob()
            const fileName = (result.name || 'sound-effect').replace(/[\\/:*?"<>|]/g, '') + '.mp3'
            const file = new File([blob], fileName, { type: 'audio/mpeg' })
            const metadata = await getMediaMetadata(file, 'audio')

            const assetId = 'a_' + Date.now() + Math.random().toString(36).slice(2, 6)
            addAsset({
                id: assetId,
                name: fileName,
                type: 'audio',
                duration: metadata.duration,
                width: null,
                height: null,
                url: metadata.url,
                thumbnailUrl: null,
                file: metadata.file
            })
            addAssetToTimelineAtPlayhead(assetId)
            addToast(`Added "${result.name}" to timeline`, 'success', 'Sound Effect Added')
        } catch (err) {
            addToast('Failed to add sound effect: ' + (err.message || 'Unknown error'), 'error', 'Add Failed')
        } finally {
            setAddingUrl(null)
        }
    }

    return (
        <aside className="w-full h-full bg-ae-panel flex flex-col text-ae-text select-none">
            <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-3 shrink-0">
                <Music className="w-3.5 h-3.5 mr-1.5 text-ae-accent" />
                <span className="text-2xs font-semibold">Sound Effects</span>
            </div>

            <form onSubmit={runSearch} className="p-2 border-b border-ae-border shrink-0 flex gap-1.5">
                <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-ae-muted" />
                    <input
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search sound effects..."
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
                    <span>Trending on MyInstants</span>
                </div>
            )}

            <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-1.5">
                {isSearching && (
                    <div className="flex items-center justify-center gap-2 text-ae-muted text-2xs py-6">
                        <Loader2 className="w-4 h-4 animate-spin" /> Loading...
                    </div>
                )}
                {!isSearching && searched && results.length === 0 && (
                    <div className="text-center text-ae-muted text-2xs py-6">No sounds found.</div>
                )}
                {results.map((r) => (
                    <div key={r.mp3Url} className="flex items-center gap-2 bg-black/30 border border-ae-border/60 rounded p-2">
                        <button
                            type="button"
                            onClick={() => togglePreview(r.mp3Url)}
                            className="w-7 h-7 shrink-0 rounded-full bg-ae-accent/20 text-ae-accent flex items-center justify-center hover:bg-ae-accent/30"
                        >
                            {playingUrl === r.mp3Url ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        </button>
                        <span className="flex-1 text-2xs truncate">{r.name}</span>
                        <button
                            type="button"
                            onClick={() => addToTimeline(r)}
                            disabled={addingUrl === r.mp3Url}
                            title="Add to Timeline"
                            className="w-7 h-7 shrink-0 rounded bg-ae-surface hover:bg-ae-hover border border-ae-border flex items-center justify-center disabled:opacity-50"
                        >
                            {addingUrl === r.mp3Url ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                        </button>
                    </div>
                ))}
            </div>

            <div className="px-2 py-1.5 border-t border-ae-border text-[10px] text-ae-muted/70 shrink-0">
                Sourced from MyInstants.com. Dev-only feature — requires the local dev server.
            </div>
        </aside>
    )
}
