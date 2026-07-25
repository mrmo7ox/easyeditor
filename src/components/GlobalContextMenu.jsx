import React, { useEffect, useRef } from 'react'
import useStore from '../store/useStore'

export default function GlobalContextMenu() {
    const contextMenu = useStore(state => state.contextMenu)
    const setContextMenu = useStore(state => state.setContextMenu)
    const menuRef = useRef(null)

    useEffect(() => {
        if (!contextMenu) return;

        const handleClickOutside = (e) => {
            // Close on any click outside (left or right). Right-click (button 2) will then be able to open a new menu.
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
                    className="px-4 py-1.5 text-xs text-ae-text hover:bg-ae-accent hover:text-white cursor-pointer transition-colors flex items-center gap-2"
                    onClick={() => {
                        opt.onClick();
                        setContextMenu(null);
                    }}
                >
                    {opt.icon && <span className="opacity-70 flex-shrink-0">{opt.icon}</span>}
                    <span>{opt.label}</span>
                </div>
            ))}
        </div>
    )
}