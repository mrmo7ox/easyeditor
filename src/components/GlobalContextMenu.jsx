import React, { useEffect, useRef } from 'react'
import useStore from '../store/useStore'

export default function GlobalContextMenu() {
    const contextMenu = useStore(state => state.contextMenu)
    const setContextMenu = useStore(state => state.setContextMenu)
    const menuRef = useRef(null)

    useEffect(() => {
        if (!contextMenu) return;

        const handleClickOutside = (e) => {
            // Only close on left-click outside (button 0). Right-click (button 2) opens the menu, don't close it.
            if (e.button !== 0) return;
            if (menuRef.current && !menuRef.current.contains(e.target)) {
                setContextMenu(null);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [contextMenu, setContextMenu]);

    if (!contextMenu) return null;

    return (
        <div 
            ref={menuRef}
            className="fixed z-[9999] bg-ae-panel border border-ae-border rounded shadow-xl py-1 min-w-[160px]"
            style={{ 
                left: Math.min(contextMenu.x, window.innerWidth - 160), 
                top: Math.min(contextMenu.y, window.innerHeight - (contextMenu.options.length * 30 + 10)) 
            }}
        >
            {contextMenu.options.map((opt, i) => (
                <div 
                    key={i}
                    className="px-4 py-1.5 text-xs text-ae-text hover:bg-ae-accent hover:text-white cursor-pointer transition-colors"
                    onClick={() => {
                        opt.onClick();
                        setContextMenu(null);
                    }}
                >
                    {opt.label}
                </div>
            ))}
        </div>
    )
}
