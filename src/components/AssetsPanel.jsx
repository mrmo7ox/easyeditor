import React, { useState, useEffect, useRef } from 'react'
import useStore from '../store/useStore'
import { getMediaMetadata, revokeMediaUrl } from '../utils'
import { isPsdFile } from '../psd/importPsdFile'
import { prepareModelImport, reportModelImport } from '../models/importModelFiles'
import { Film, Music, Image as ImageIcon, Layers, FileText, Plus, Trash2, Edit3, Settings, Box } from 'lucide-react'

const ASSET_FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'video', label: 'Video' },
    { id: 'audio', label: 'Audio' },
    { id: 'image', label: 'Images' },
    { id: 'model', label: '3D' },
]

export default function AssetsPanel() {
    const assets = useStore(state => state.assets)
    const selectedAsset = useStore(state => state.selectedAsset)
    const setSelectedAsset = useStore(state => state.setSelectedAsset)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const setActiveCompositionId = useStore(state => state.setActiveCompositionId)
    const setShowImportModal = useStore(state => state.setShowImportModal)
    const setShowCompModal = useStore(state => state.setShowCompModal)
    const deleteAsset = useStore(state => state.deleteAsset)
    const addAsset = useStore(state => state.addAsset)
    const updateAsset = useStore(state => state.updateAsset)
    const commitHistory = useStore(state => state.commitHistory)
    const setStatusMessage = useStore(state => state.setStatusMessage)
    const addToast = useStore(state => state.addToast)
    const setPsdImportFile = useStore(state => state.setPsdImportFile)

    const [filter, setFilter] = useState('all')
    const [search, setSearch] = useState('')
    const [contextMenu, setContextMenu] = useState(null)
    const [renamingAssetId, setRenamingAssetId] = useState(null)
    const [renameValue, setRenameValue] = useState('')
    const fileInputRef = useRef(null)
    const renameInputRef = useRef(null)

    const processFiles = async (files) => {
        if (!files || !files.length) return;
        let successCount = 0;
        const fileList = Array.from(files);
        const psdFile = fileList.find(isPsdFile);
        if (psdFile) setPsdImportFile(psdFile);
        const models = await prepareModelImport(fileList);
        if (models.assets.length > 0) {
            commitHistory(files.length > 1 ? 'Import Assets' : 'Import 3D Model');
            useStore.getState().addAssets(models.assets, { skipHistory: true });
            successCount += models.summaries.length;
        }
        reportModelImport(models);
        for (const file of fileList.filter(file => !isPsdFile(file) && !models.consumed.has(file))) {
            const type = file.type.startsWith('video/') ? 'video'
                : file.type.startsWith('audio/') ? 'audio'
                    : file.type.startsWith('image/') ? 'image'
                        : 'unknown';
            if (type === 'unknown') continue;

            const metadata = await getMediaMetadata(file, type);

            const isFailed = !metadata.width && !metadata.height && !metadata.duration && type !== 'audio';
            if (isFailed) {
                revokeMediaUrl(metadata.url);
                addToast?.(`Failed to import: ${file.name}`, 'error', 'Import Failed');
                continue;
            }

            if (successCount === 0) commitHistory(files.length > 1 ? 'Import Assets' : 'Add Asset');
            addAsset({
                id: 'a_' + Date.now() + Math.random().toString(36).slice(2, 6),
                name: file.name,
                type: type,
                duration: metadata.duration,
                width: metadata.width,
                height: metadata.height,
                url: metadata.url,
                thumbnailUrl: metadata.thumbnailUrl || (type === 'image' ? metadata.url : null),
                file: metadata.file
            }, { skipHistory: true });
            successCount++;
        }
        if (successCount > 0) setStatusMessage(`Imported ${successCount} file(s)`);
    }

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

    useEffect(() => {
        if (renamingAssetId && renameInputRef.current) {
            renameInputRef.current.focus();
            renameInputRef.current.select();
        }
    }, [renamingAssetId]);

    const handleContextMenu = (e, assetId = null) => {
        e.preventDefault()
        if (assetId) setSelectedAsset(assetId)
        setContextMenu({ x: e.clientX, y: e.clientY, targetAssetId: assetId })
    }

    const startRename = (assetId) => {
        const asset = assets.find(a => a.id === assetId);
        if (!asset) return;
        setRenamingAssetId(assetId);
        setRenameValue(asset.name);
        setContextMenu(null);
    };

    const commitRename = () => {
        if (!renamingAssetId) return;
        const trimmed = renameValue.trim();
        const asset = assets.find(a => a.id === renamingAssetId);
        if (trimmed && asset && trimmed !== asset.name) {
            updateAsset(renamingAssetId, { name: trimmed });
        }
        setRenamingAssetId(null);
    };

    const cancelRename = () => {
        setRenamingAssetId(null);
    };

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
                        <input
                            type="file"
                            className="hidden"
                            ref={fileInputRef}
                            multiple
                            accept="video/*,audio/*,image/*,.psd,.psb,.obj,.mtl"
                            onChange={(e) => { processFiles(e.target.files); e.target.value = ''; }}
                        />
                        <button onClick={() => fileInputRef.current?.click()} className="text-ae-muted hover:text-ae-text text-xs px-1.5 py-0.5 hover:bg-ae-hover rounded" title="Import Files (Ctrl+I)">+ Import</button>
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
                        {ASSET_FILTERS.map(({ id, label }) => (
                            <button
                                key={id}
                                onClick={() => setFilter(id)}
                                className={`asset-filter flex-1 h-5 bg-ae-surface border border-ae-border rounded text-2xs transition-colors ${filter === id ? 'text-white bg-ae-active border-ae-active' : 'text-ae-muted hover:text-ae-text hover:border-ae-muted'
                                    }`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                </div>

                <div
                    className="flex-1 overflow-y-auto px-1 drop-zone h-full pb-4"
                    onDoubleClick={() => fileInputRef.current?.click()}
                >
                    {filteredAssets.length === 0 && (
                        <div className="text-center text-ae-muted text-2xs mt-4">Right-click to import or create a composition</div>
                    )}
                    {filteredAssets.map(asset => (
                        <div
                            key={asset.id}
                            className={`asset-item group flex items-center gap-2 px-2 py-1.5 rounded relative cursor-pointer ${selectedAsset === asset.id ? 'bg-ae-active' : 'hover:bg-ae-hover'}`}
                            onClick={() => {
                                setSelectedAsset(asset.id)
                                if (asset.type === 'composition') setActiveCompositionId(asset.id)
                            }}
                            onContextMenu={(e) => {
                                e.stopPropagation()
                                handleContextMenu(e, asset.id)
                            }}
                            onDoubleClick={(e) => {
                                e.stopPropagation()
                            }}
                            onDragStart={(e) => {
                                e.dataTransfer.setData('application/json', JSON.stringify({ type: 'asset', assetId: asset.id }))
                                e.dataTransfer.effectAllowed = 'copy'
                            }}
                            draggable
                        >
                            <div className="w-9 h-7 bg-ae-surface rounded flex items-center justify-center text-xs shrink-0 overflow-hidden border border-white/5 relative">
                                {asset.thumbnailUrl ? (
                                    <img src={asset.thumbnailUrl} alt={asset.name} className="w-full h-full object-cover" />
                                ) : asset.type === 'image' && asset.url ? (
                                    <img src={asset.url} alt={asset.name} className="w-full h-full object-cover" />
                                ) : asset.type === 'video' && asset.url ? (
                                    <video src={asset.url} className="w-full h-full object-cover pointer-events-none" muted preload="metadata" />
                                ) : asset.type === 'video' ? (
                                    <Film size={14} className="text-sky-400" />
                                ) : asset.type === 'audio' ? (
                                    <Music size={14} className="text-amber-400" />
                                ) : asset.type === 'composition' ? (
                                    <Layers size={14} className="text-purple-400" />
                                ) : asset.type === 'model' ? (
                                    <Box size={14} className="text-cyan-300" />
                                ) : (
                                    <FileText size={14} className="text-ae-muted" />
                                )}
                            </div>
                            <div className="flex-1 min-w-0">
                                {renamingAssetId === asset.id ? (
                                    <input
                                        ref={renameInputRef}
                                        type="text"
                                        className="text-2xs bg-ae-active text-white rounded px-1 w-full outline-none border border-ae-accent"
                                        value={renameValue}
                                        onChange={(e) => setRenameValue(e.target.value)}
                                        onBlur={commitRename}
                                        onKeyDown={(e) => {
                                            e.stopPropagation();
                                            if (e.key === 'Enter') commitRename();
                                            if (e.key === 'Escape') cancelRename();
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                    />
                                ) : (
                                    <div className="text-2xs text-ae-text truncate font-medium">{asset.name}</div>
                                )}
                                <div className="text-[10px] text-ae-muted flex justify-between font-mono">
                                    <span className="capitalize">{asset.type === 'composition' ? 'Composition' : asset.type === 'model' ? '3D Model' : asset.type}</span>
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
                            {assets.find(a => a.id === contextMenu.targetAssetId)?.type === 'composition' && (
                                <>
                                    <button
                                        className="w-full text-left px-3 py-1.5 hover:bg-ae-active transition-colors flex items-center gap-2"
                                        onClick={() => {
                                            useStore.getState().setEditingCompId(contextMenu.targetAssetId)
                                            setContextMenu(null)
                                        }}
                                    >
                                        <Settings size={12} className="opacity-70" /> Composition Settings...
                                    </button>
                                    <div className="h-px bg-ae-border my-1" />
                                </>
                            )}
                            <button
                                className="w-full text-left px-3 py-1.5 hover:bg-ae-active transition-colors"
                                onClick={() => {
                                    deleteAsset(contextMenu.targetAssetId)
                                    setContextMenu(null)
                                }}
                            >
                                Delete Asset
                            </button>
                            <button
                                className="w-full text-left px-3 py-1.5 hover:bg-ae-active transition-colors"
                                onClick={() => startRename(contextMenu.targetAssetId)}
                            >
                                Rename...
                            </button>
                        </>
                    ) : (
                        <>
                            <button
                                className="w-full text-left px-3 py-1.5 hover:bg-ae-active transition-colors flex items-center gap-2"
                                onClick={() => {
                                    fileInputRef.current?.click()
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