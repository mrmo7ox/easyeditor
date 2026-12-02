import React, { useState } from 'react'
import useStore, { TAB_DEFINITIONS } from '../../store/useStore'
import { Folder, Sliders, Monitor, Sparkles, Film, GripVertical, Layers, Type, AlignCenter, Crosshair, Music, Clapperboard, Video, Youtube } from 'lucide-react'
import AssetsPanel from '../AssetsPanel'
import EffectControls from '../EffectControls'
import CharacterPanel from '../CharacterPanel'
import AlignPanel from '../AlignPanel'
import AnchorPointPanel from '../AnchorPointPanel'
import Viewport from '../Viewport'
import EffectsBrowser from '../EffectsBrowser'
import Timeline from '../Timeline'
import RenderQueue from '../RenderQueue'
import MediaLibraryPanel from '../MediaLibraryPanel'
import YouTubeClipperPanel from '../YouTubeClipperPanel'

const ICON_MAP = {
    Folder,
    Sliders,
    Type,
    AlignCenter,
    Crosshair,
    Monitor,
    Sparkles,
    Film,
    Layers,
    Music,
    Clapperboard,
    Video,
    Youtube,
};

export default function DockPanel({ slotKey }) {
    const workspaceLayout = useStore(state => state.workspaceLayout)
    const setActiveTabInSlot = useStore(state => state.setActiveTabInSlot)
    const moveTabToSlot = useStore(state => state.moveTabToSlot)
    const accentColor = useStore(state => state.accentColor)

    const [dragOverTabId, setDragOverTabId] = useState(null)
    const [isDragOverPanel, setIsDragOverPanel] = useState(false)

    const slotData = workspaceLayout?.slots?.[slotKey] || { tabs: [], activeTab: null }
    const tabs = slotData.tabs || []
    const activeTabId = slotData.activeTab || tabs[0] || null

    const tabStyle = workspaceLayout?.tabStyle || {
        preset: 'ae-dark',
        density: 'normal',
        showIcons: true,
        accentColor: '#007acc'
    }

    const densityClasses = {
        compact: 'px-2 py-0.5 text-[11px] gap-1',
        normal: 'px-3 py-1 text-2xs gap-1.5',
        spacious: 'px-4 py-1.5 text-xs gap-2',
    }[tabStyle.density || 'normal']

    const handleDragStart = (e, tabId) => {
        e.dataTransfer.setData('application/json', JSON.stringify({ tabId, sourceSlot: slotKey }))
        e.dataTransfer.effectAllowed = 'move'
    }

    const handleDragOverTab = (e, tabId) => {
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'move'
        if (dragOverTabId !== tabId) {
            setDragOverTabId(tabId)
        }
    }

    const handleDragOverHeader = (e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        if (!isDragOverPanel) setIsDragOverPanel(true)
    }

    const handleDragLeave = () => {
        setDragOverTabId(null)
        setIsDragOverPanel(false)
    }

    const handleDropOnTab = (e, targetTabId) => {
        e.preventDefault()
        e.stopPropagation()
        setDragOverTabId(null)
        setIsDragOverPanel(false)
        try {
            const data = JSON.parse(e.dataTransfer.getData('application/json'))
            if (data?.tabId) {
                const targetIndex = tabs.indexOf(targetTabId)
                moveTabToSlot(data.tabId, slotKey, targetIndex >= 0 ? targetIndex : null)
            }
        } catch (err) { }
    }

    const handleDropOnHeader = (e) => {
        e.preventDefault()
        e.stopPropagation()
        setDragOverTabId(null)
        setIsDragOverPanel(false)
        try {
            const data = JSON.parse(e.dataTransfer.getData('application/json'))
            if (data?.tabId) {
                moveTabToSlot(data.tabId, slotKey, tabs.length)
            }
        } catch (err) { }
    }

    const renderTabComponent = (tabId) => {
        switch (tabId) {
            case 'assets': return <AssetsPanel />
            case 'effectControls': return <EffectControls />
            case 'character': return <CharacterPanel />
            case 'align': return <AlignPanel />
            case 'anchorPoint': return <AnchorPointPanel />
            case 'viewport': return <Viewport />
            case 'effectsBrowser': return <EffectsBrowser />
            case 'timeline': return <Timeline />
            case 'renderQueue': return <RenderQueue />
            case 'mediaLibrary': return <MediaLibraryPanel />
            case 'soundEffects': return <MediaLibraryPanel initialFilter="sfx" />
            case 'gifs': return <MediaLibraryPanel initialFilter="gifs" />
            case 'clips': return <MediaLibraryPanel initialFilter="videos" />
            case 'youtube': return <YouTubeClipperPanel />
            default:
                return (
                    <div className="p-4 text-center text-ae-muted text-2xs">
                        Empty Tab Area
                    </div>
                )
        }
    }

    const getTabClasses = (tabId) => {
        const isActive = tabId === activeTabId
        const isHoveredTarget = tabId === dragOverTabId
        const preset = tabStyle.preset || 'ae-dark'

        let base = `flex items-center font-medium transition-all duration-150 cursor-pointer select-none ${densityClasses} `

        if (isHoveredTarget) {
            base += ' ring-2 ring-ae-accent/70 scale-95 '
        }

        if (preset === 'modern-pill') {
            return base + (isActive
                ? ' bg-ae-accent text-white rounded-full shadow-sm font-semibold '
                : ' hover:bg-ae-hover text-ae-muted hover:text-ae-text rounded-full ')
        } else if (preset === 'clean-line') {
            return base + (isActive
                ? ' text-ae-text border-b-2 font-semibold bg-ae-panel/50 '
                : ' text-ae-muted hover:text-ae-text border-b-2 border-transparent hover:bg-ae-hover/40 ')
        } else {
            return base + (isActive
                ? ' bg-ae-panel text-ae-text border-t-2 border-x border-ae-border rounded-t-sm font-semibold shadow-inner -mb-px z-10 '
                : ' bg-ae-surface/70 text-ae-muted hover:text-ae-text hover:bg-ae-hover border-t border-x border-transparent rounded-t-sm ')
        }
    }

    const getActiveStyle = (tabId) => {
        const isActive = tabId === activeTabId
        const preset = tabStyle.preset || 'ae-dark'
        const color = tabStyle.accentColor || accentColor || '#007acc'

        if (!isActive) return {}
        if (preset === 'clean-line') {
            return { borderColor: color, color: color }
        }
        if (preset === 'ae-dark') {
            return { borderTopColor: color }
        }
        if (preset === 'modern-pill') {
            return { backgroundColor: color }
        }
        return {}
    }

    return (
        <div className="w-full h-full flex flex-col bg-ae-bg overflow-hidden relative">
            <div
                className={`flex items-center px-1 bg-ae-surface border-b border-ae-border shrink-0 overflow-x-auto custom-scrollbar transition-colors ${
                    isDragOverPanel ? 'bg-ae-accent/20 border-ae-accent' : ''
                }`}
                style={{ minHeight: tabStyle.density === 'compact' ? '28px' : '34px' }}
                onDragOver={handleDragOverHeader}
                onDragLeave={handleDragLeave}
                onDrop={handleDropOnHeader}
            >
                <div className="flex items-center gap-0.5 min-w-0 flex-1">
                    {tabs.map((tabId) => {
                        const def = TAB_DEFINITIONS[tabId] || { label: tabId, iconName: 'Layers' }
                        const IconComponent = ICON_MAP[def.iconName] || Layers

                        return (
                            <div
                                key={tabId}
                                draggable
                                onDragStart={(e) => handleDragStart(e, tabId)}
                                onDragOver={(e) => handleDragOverTab(e, tabId)}
                                onDrop={(e) => handleDropOnTab(e, tabId)}
                                onClick={() => setActiveTabInSlot(slotKey, tabId)}
                                className={getTabClasses(tabId)}
                                style={getActiveStyle(tabId)}
                                title={`Drag to move tab '${def.label}'`}
                            >
                                <GripVertical className="w-3 h-3 opacity-40 hover:opacity-100 cursor-grab shrink-0 -ml-0.5" />
                                {tabStyle.showIcons !== false && (
                                    <IconComponent className="w-3.5 h-3.5 shrink-0 opacity-85" />
                                )}
                                <span className="truncate">{def.label}</span>
                            </div>
                        )
                    })}

                    {tabs.length === 0 && (
                        <div className="px-3 py-1 text-2xs text-ae-muted/60 italic flex items-center gap-1">
                            <span>Drop panel tab here</span>
                        </div>
                    )}
                </div>
            </div>

            <div className="flex-1 min-h-0 min-w-0 overflow-hidden relative">
                {activeTabId ? (
                    renderTabComponent(activeTabId)
                ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center border-2 border-dashed border-ae-border/40 m-2 rounded text-ae-muted text-2xs p-4">
                        <Layers className="w-8 h-8 opacity-30 mb-2" />
                        <span>No tabs docked in this panel</span>
                        <span className="text-[10px] opacity-60 mt-1">Drag a tab header into the bar above to dock it here</span>
                    </div>
                )}
            </div>
        </div>
    )
}
