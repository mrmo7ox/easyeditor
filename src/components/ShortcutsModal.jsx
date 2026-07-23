import React, { useState, useEffect } from 'react'
import useStore from '../store/useStore'

export default function ShortcutsModal() {
    const showShortcutsModal = useStore(state => state.showShortcutsModal)
    const setShowShortcutsModal = useStore(state => state.setShowShortcutsModal)
    const shortcuts = useStore(state => state.shortcuts)
    const updateShortcut = useStore(state => state.updateShortcut)

    const [listeningTo, setListeningTo] = useState(null)

    useEffect(() => {
        if (!listeningTo) return;

        const handleKeyDown = (e) => {
            e.preventDefault();
            e.stopPropagation();
            updateShortcut(listeningTo, e.code);
            setListeningTo(null);
        };

        window.addEventListener('keydown', handleKeyDown, { capture: true });
        return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
    }, [listeningTo, updateShortcut]);

    if (!showShortcutsModal) return null;

    const shortcutLabels = {
        playPause: 'Play / Pause',
        nextKeyframe: 'Jump to Next Keyframe',
        prevKeyframe: 'Jump to Previous Keyframe',
        easyEase: 'Easy Ease (Bezier)',
        deleteKeyframes: 'Delete Selected Keyframes',
        revealPosition: 'Reveal Position',
        revealScale: 'Reveal Scale',
        revealRotation: 'Reveal Rotation',
        revealOpacity: 'Reveal Opacity',
        revealAnimated: 'Reveal Animated Properties (U)'
    };

    return (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center">
            <div className="bg-ae-panel border border-ae-border rounded-lg w-[400px] shadow-2xl flex flex-col">
                <div className="h-10 border-b border-ae-border flex items-center justify-between px-4">
                    <h2 className="text-sm font-semibold text-ae-text">Keyboard Shortcuts</h2>
                    <button 
                        onClick={() => setShowShortcutsModal(false)}
                        className="text-ae-muted hover:text-white"
                    >×</button>
                </div>
                
                <div className="p-4 flex flex-col gap-3">
                    <p className="text-2xs text-ae-muted mb-2">Click a shortcut to rebind it, then press the desired key.</p>
                    
                    {Object.keys(shortcuts).map(action => (
                        <div key={action} className="flex justify-between items-center text-xs">
                            <span className="text-ae-text">{shortcutLabels[action]}</span>
                            <button 
                                onClick={() => setListeningTo(action)}
                                className={`px-3 py-1.5 rounded border transition-colors w-32 text-center font-mono text-2xs ${listeningTo === action ? 'bg-ae-accent border-ae-blue text-white' : 'bg-ae-surface border-ae-border text-ae-muted hover:text-white hover:border-ae-muted'}`}
                            >
                                {listeningTo === action ? 'Listening...' : shortcuts[action]}
                            </button>
                        </div>
                    ))}
                </div>

                <div className="h-12 border-t border-ae-border flex items-center justify-end px-4">
                    <button 
                        onClick={() => setShowShortcutsModal(false)}
                        className="px-4 py-1.5 bg-ae-accent text-white text-xs rounded hover:brightness-110"
                    >Done</button>
                </div>
            </div>
        </div>
    )
}
