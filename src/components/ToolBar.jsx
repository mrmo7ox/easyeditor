import React from 'react'

export default function ToolBar() {
    return (
        <nav className="h-9 bg-ae-surface border-b border-ae-border flex items-center px-1 gap-0.5 shrink-0">
            <button className="tool-btn active w-7 h-7 rounded flex items-center justify-center text-sm bg-ae-active" title="Selection">🏠</button>
            <button className="tool-btn w-7 h-7 rounded flex items-center justify-center text-sm hover:bg-ae-hover" title="Hand">✋</button>
            <button className="tool-btn w-7 h-7 rounded flex items-center justify-center text-sm hover:bg-ae-hover" title="Zoom">🔍</button>
            <div className="w-px h-5 bg-ae-border mx-1"></div>
            <button className="tool-btn w-7 h-7 rounded flex items-center justify-center text-sm hover:bg-ae-hover" title="Rectangle">⬜</button>
            <button className="tool-btn w-7 h-7 rounded flex items-center justify-center text-sm hover:bg-ae-hover" title="Text">T</button>
            <button className="tool-btn w-7 h-7 rounded flex items-center justify-center text-sm hover:bg-ae-hover" title="Pen">✏</button>
            <button className="tool-btn w-7 h-7 rounded flex items-center justify-center text-sm hover:bg-ae-hover" title="Brush">🖊</button>
            <div className="w-px h-5 bg-ae-border mx-1"></div>
            <button className="tool-btn w-7 h-7 rounded flex items-center justify-center text-sm hover:bg-ae-hover" title="Pan">↔</button>
            <button className="tool-btn w-7 h-7 rounded flex items-center justify-center text-sm hover:bg-ae-hover" title="Anchor">↕</button>
            <button className="tool-btn w-7 h-7 rounded flex items-center justify-center text-sm hover:bg-ae-hover" title="Camera">⤡</button>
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
