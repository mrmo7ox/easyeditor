import React from 'react'
import useStore from '../store/useStore'
import { LAYER_TYPES } from '../layers/LayerTypes'
import { MousePointer2, Hand, Search, Type, PenTool, Square, Circle } from 'lucide-react'

export default function ToolBar() {
    const activeTool = useStore(state => state.activeTool)
    const setActiveTool = useStore(state => state.setActiveTool)
    return (
        <nav className="h-9 bg-ae-surface border-b border-ae-border flex items-center px-1 gap-0.5 shrink-0">
            <button 
                className={`tool-btn w-7 h-7 rounded flex items-center justify-center text-sm ${activeTool === 'selection' ? 'bg-ae-active text-white' : 'text-ae-muted hover:text-white hover:bg-ae-hover'}`}
                title="Selection"
                onClick={() => setActiveTool('selection')}
            >
                <MousePointer2 size={14} />
            </button>
            <button 
                className={`tool-btn w-7 h-7 rounded flex items-center justify-center text-sm ${activeTool === 'hand' ? 'bg-ae-active text-white' : 'text-ae-muted hover:text-white hover:bg-ae-hover'}`}
                title="Hand"
                onClick={() => setActiveTool('hand')}
            >
                <Hand size={14} />
            </button>
            <button 
                className={`tool-btn w-7 h-7 rounded flex items-center justify-center text-sm ${activeTool === 'zoom' ? 'bg-ae-active text-white' : 'text-ae-muted hover:text-white hover:bg-ae-hover'}`}
                title="Zoom"
                onClick={() => setActiveTool('zoom')}
            >
                <Search size={14} />
            </button>
            <div className="w-px h-5 bg-ae-border mx-1"></div>
            <button 
                className={`tool-btn w-7 h-7 rounded flex items-center justify-center text-sm ${activeTool === 'text' ? 'bg-ae-active text-white' : 'text-ae-muted hover:text-white hover:bg-ae-hover'}`}
                title="Text"
                onClick={() => setActiveTool('text')}
            >
                <Type size={14} />
            </button>
            <div className="w-px h-5 bg-ae-border mx-1"></div>
            <button 
                className={`tool-btn w-7 h-7 rounded flex items-center justify-center text-sm ${activeTool === 'pen' ? 'bg-ae-active text-white' : 'text-ae-muted hover:text-white hover:bg-ae-hover'}`}
                title="Pen Tool (Draw Shape/Mask)"
                onClick={() => setActiveTool('pen')}
            >
                <PenTool size={14} />
            </button>
            <button 
                className={`tool-btn w-7 h-7 rounded flex items-center justify-center text-sm ${activeTool === 'rect' ? 'bg-ae-active text-white' : 'text-ae-muted hover:text-white hover:bg-ae-hover'}`}
                title="Rectangle Tool"
                onClick={() => setActiveTool('rect')}
            >
                <Square size={14} />
            </button>
            <button 
                className={`tool-btn w-7 h-7 rounded flex items-center justify-center text-sm ${activeTool === 'ellipse' ? 'bg-ae-active text-white' : 'text-ae-muted hover:text-white hover:bg-ae-hover'}`}
                title="Ellipse Tool"
                onClick={() => setActiveTool('ellipse')}
            >
                <Circle size={14} />
            </button>
            <div className="flex-1"></div>
            <button className="tool-btn px-2 h-7 rounded flex items-center gap-1 text-2xs hover:bg-ae-hover">
                <span>Snapping</span>
                <svg width="8" height="5" viewBox="0 0 8 5">
                    <path d="M0 0l4 5 4-5z" fill="currentColor" />
                </svg>
            </button>
            <button className="tool-btn px-2 h-7 rounded flex items-center gap-1 text-2xs text-ae-accent hover:bg-ae-hover">
                <span>Standard</span>
                <svg width="8" height="5" viewBox="0 0 8 5">
                    <path d="M0 0l4 5 4-5z" fill="currentColor" />
                </svg>
            </button>
        </nav>
    )
}
