import React, { useState, useEffect } from 'react'
import useStore from '../store/useStore'
import { getMediaMetadata } from '../utils'
import { Search, Clapperboard, Plus, Loader2, TrendingUp } from 'lucide-react'

export default function GifsPanel() {
    const addAsset = useStore(state => state.addAsset)
    const addAssetToTimelineAtPlayhead = useStore(state => state.addAssetToTimelineAtPlayhead)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const addToast = useStore(state => state.addToast)

    const [query, setQuery] = useState('')
    const [results, setResults] = useState([])
    const [isSearching, setIsSearching] = useState(false)
    const [searched, setSearched] = useState(false)
    const [addingId, setAddingId] = useState(null)

    const fetchResults = async (q, markSearched) => {
        setIsSearching(true)
        if (markSearched) setSearched(true)
        try {
            const res = await fetch(`/api/giphy/search?q=${encodeURIComponent(q)}`)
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
        fetchResults(query.trim(), true)
    }

    const addToTimeline = async (gif) => {
        if (!activeCompositionId) {
            addToast('Open a composition before adding a GIF.', 'warning', 'No Composition')
            return
        }
        setAddingId(gif.id)
        try {
            const proxied = `/api/proxy-media?url=${encodeURIComponent(gif.mp4Url)}`
            const res = await fetch(proxied)
            if (!res.ok) throw new Error('Download failed')
            const blob = await res.blob()
            const fileName = gif.title.replace(/[\\/:*?"<>|]/g, '') + '.mp4'
            const file = new File([blob], fileName, { type: 'video/mp4' })
            const metadata = await getMediaMetadata(file, 'video')

            const assetId = 'a_' + Date.now() + Math.random().toString(36).slice(2, 6)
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
            })
            addAssetToTimelineAtPlayhead(assetId)
            addToast(`Added "${gif.title}" to timeline`, 'success', 'GIF Added')
        } catch (err) {
            addToast('Failed to add GIF: ' + (err.message || 'Unknown error'), 'error', 'Add Failed')
        } finally {
            setAddingId(null)
        }
    }

    return (
        <aside className="w-full h-full bg-ae-panel flex flex-col text-ae-text select-none">
            <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-3 shrink-0">
                <Clapperboard className="w-3.5 h-3.5 mr-1.5 text-ae-accent" />
                <span className="text-2xs font-semibold">GIFs</span>
            </div>

            <form onSubmit={runSearch} className="p-2 border-b border-ae-border shrink-0 flex gap-1.5">
                <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-ae-muted" />
                    <input
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search GIFs..."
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
                    <span>Trending on Giphy</span>
                </div>
            )}

            <div className="flex-1 overflow-y-auto custom-scrollbar p-2">
                {isSearching && (
                    <div className="flex items-center justify-center gap-2 text-ae-muted text-2xs py-6">
                        <Loader2 className="w-4 h-4 animate-spin" /> Loading...
                    </div>
                )}
                {!isSearching && searched && results.length === 0 && (
                    <div className="text-center text-ae-muted text-2xs py-6">No GIFs found.</div>
                )}
                <div className="grid grid-cols-2 gap-1.5">
                    {results.map((gif) => (
                        <button
                            key={gif.id}
                            type="button"
                            onClick={() => addToTimeline(gif)}
                            disabled={addingId === gif.id}
                            className="relative group rounded overflow-hidden border border-ae-border/60 hover:border-ae-accent disabled:opacity-60"
                        >
                            <img
                                src={gif.thumbnailUrl}
                                alt={gif.title}
                                className="w-full h-20 object-cover bg-black/40"
                            />
                            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                {addingId === gif.id ? (
                                    <Loader2 className="w-5 h-5 animate-spin text-white" />
                                ) : (
                                    <Plus className="w-5 h-5 text-white" />
                                )}
                            </div>
                        </button>
                    ))}
                </div>
            </div>

            <div className="px-2 py-1.5 border-t border-ae-border text-[10px] text-ae-muted/70 shrink-0">
                Sourced from Giphy.com. Dev-only feature — requires the local dev server.
            </div>
        </aside>
    )
}
