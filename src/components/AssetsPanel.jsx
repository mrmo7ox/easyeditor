import React, { useState, useEffect } from 'react'
import useStore from '../store/useStore'

export default function AssetsPanel() {
    const assets = useStore(state => state.assets)
    const selectedAsset = useStore(state => state.selectedAsset)
    const setSelectedAsset = useStore(state => state.setSelectedAsset)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const setActiveCompositionId = useStore(state => state.setActiveCompositionId)
    const setShowImportModal = useStore(state => state.setShowImportModal)
    const setShowCompModal = useStore(state => state.setShowCompModal)
    const removeAsset = useStore(state => state.removeAsset)

    const [filter, setFilter] = useState('all')
    const [search, setSearch] = useState('')
    const [contextMenu, setContextMenu] = useState(null)

    const filteredAssets = assets.filter(a => {
        if (filter !== 'all' && a.type !== filter) return false
        if (search && !a.name.toLowerCase().includes(search.toLowerCase())) return false
        return true
    })

    useEffect(() => {
        const handleClick = () => setContextMenu(null)
        document.addEventListener('click', handleClick)
        return () => document.removeEventListener('click', handleClick)
    }, [])

    const handleContextMenu = (e, assetId = null) => {
        e.preventDefault()
        if (assetId) setSelectedAsset(assetId)
        setContextMenu({ x: e.clientX, y: e.clientY, targetAssetId: assetId })
    }

    return (
        <aside
            className="flex flex-col border-r border-ae-border bg-ae-panel w-full h-full relative"
            onContextMenu={(e) => {
                if (e.target === e.currentTarget || e.target.classList.contains('drop-zone')) {
                    handleContextMenu(e)
                }
            }}
        >
            <div className="flex-1 flex flex-col min-h-0">
                <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center justify-between px-2 shrink-0 cursor-grab active:cursor-grabbing panel-header">
                    <span className="text-2xs font-semibold text-ae-text">Assets</span>
                    <div className="flex items-center gap-1">
                        <button onClick={() => setShowImportModal(true)} className="text-ae-muted hover:text-ae-text text-xs px-1.5 py-0.5 hover:bg-ae-hover rounded" title="Import Files (Ctrl+I)">+ Import</button>
                        <button className="text-ae-muted hover:text-ae-text text-xs"> </button>
                    </div>
                </div>

                <div className="p-2">
                    <div className="flex items-center bg-ae-dark rounded px-2 h-6 mb-2">
                        <svg className="w-3 h-3 text-ae-muted mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                        </svg>
                        <input
                            type="text"
                            placeholder="Search assets..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="bg-transparent text-2xs text-ae-text outline-none w-full placeholder-ae-muted"
                        />
                    </div>
                    <div className="flex gap-1 mb-2">
                        {['all', 'video', 'audio', 'image'].map(type => (
                            <button
                                key={type}
                                onClick={() => setFilter(type)}
                                className={`asset-filter flex-1 h-5 bg-ae-surface border border-ae-border rounded text-2xs transition-colors ${filter === type ? 'text-white bg-ae-active border-ae-active' : 'text-ae-muted hover:text-ae-text hover:border-ae-muted'
                                    }`}
                            >
                                {type === 'all' ? 'All' : type === 'image' ? 'Images' : type.charAt(0).toUpperCase() + type.slice(1)}
                            </button>
                        ))}
                    </div>
                </div>

                <div
                    className="flex-1 overflow-y-auto px-1 drop-zone h-full pb-4"
                    onDoubleClick={() => setShowImportModal(true)}
                >
                    {filteredAssets.length === 0 && (
                        <div className="text-center text-ae-muted text-2xs mt-4">Right-click to import or create a composition</div>
                    )}
                    {filteredAssets.map(asset => (
                        <div
                            key={asset.id}
                            className={`asset-item group flex items-center gap-2 px-2 py-1.5 rounded relative cursor-pointer ${selectedAsset === asset.id ? 'bg-ae-active' : 'hover:bg-ae-hover'}`}
                            onClick={() => setSelectedAsset(asset.id)}
                            onContextMenu={(e) => {
                                e.stopPropagation()
                                handleContextMenu(e, asset.id)
                            }}
                            onDoubleClick={(e) => {
                                e.stopPropagation()
                                if (asset.type === 'composition') setActiveCompositionId(asset.id)
                            }}
                            onDragStart={(e) => {
                                e.dataTransfer.setData('application/json', JSON.stringify({ type: 'asset', assetId: asset.id }))
                                e.dataTransfer.effectAllowed = 'copy'
                            }}
                            draggable
                        >
                            <div className="w-8 h-6 bg-ae-surface rounded flex items-center justify-center text-xs shrink-0 overflow-hidden">
                                {asset.type === 'image' && asset.url ? (
                                    <img src={asset.url} className="w-full h-full object-cover" />
                                ) : asset.type === 'video' ? ' ' : asset.type === 'audio' ? ' ' : ' '}
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="text-2xs text-ae-text truncate">{asset.name}</div>
                                <div className="text-2xs text-ae-muted flex justify-between">
                                    <span>{asset.type === 'composition' ? 'Composition' : asset.type}</span>
                                    {asset.duration && <span>{Math.round(asset.duration)}s</span>}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {contextMenu && (
                <div
                    className="fixed bg-ae-panel border border-ae-border rounded shadow-xl py-1 z-[100] text-2xs w-48 text-ae-text"
                    style={{ top: contextMenu.y, left: contextMenu.x }}
                >
                    {contextMenu.targetAssetId ? (
                        <>
                            <button
                                className="w-full text-left px-3 py-1.5 hover:bg-ae-active transition-colors"
                                onClick={() => {
                                    removeAsset(contextMenu.targetAssetId)
                                    setContextMenu(null)
                                }}
                            >
                                Delete Asset
                            </button>
                            <button className="w-full text-left px-3 py-1.5 hover:bg-ae-active transition-colors">
                                Rename...
                            </button>
                        </>
                    ) : (
                        <>
                            <button
                                className="w-full text-left px-3 py-1.5 hover:bg-ae-active transition-colors flex items-center gap-2"
                                onClick={() => {
                                    setShowImportModal(true)
                                    setContextMenu(null)
                                }}
                            >
                                <span className="w-4"> </span> Import File...
                            </button>
                            <button
                                className="w-full text-left px-3 py-1.5 hover:bg-ae-active transition-colors flex items-center gap-2"
                                onClick={() => {
                                    setShowCompModal(true)
                                    setContextMenu(null)
                                }}
                            >
                                <span className="w-4"> </span> New Composition...
                            </button>
                        </>
                    )}
                </div>
            )}
        </aside>
    )
}