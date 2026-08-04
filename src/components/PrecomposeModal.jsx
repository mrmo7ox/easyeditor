/**
 * PrecomposeModal.jsx
 * Custom modal dialog component for pre-composing selected timeline layers into a new nested composition.
 */
import React, { useState, useEffect, useRef } from 'react'
import useStore from '../store/useStore'
import { X, Layers } from 'lucide-react'

export default function PrecomposeModal() {
    const showPrecomposeModal = useStore(s => s.showPrecomposeModal)
    const setShowPrecomposeModal = useStore(s => s.setShowPrecomposeModal)
    const precomposeTrackIds = useStore(s => s.precomposeTrackIds || [])
    const precomposeTracks = useStore(s => s.precomposeTracks)

    const [name, setName] = useState('Precomp 1')
    const inputRef = useRef(null)

    useEffect(() => {
        if (showPrecomposeModal) {
            setName('Precomp 1')
            setTimeout(() => {
                if (inputRef.current) {
                    inputRef.current.focus()
                    inputRef.current.select()
                }
            }, 50)
        }
    }, [showPrecomposeModal])

    if (!showPrecomposeModal) return null

    const handleClose = () => {
        setShowPrecomposeModal(false)
    }

    const handleSubmit = (e) => {
        e.preventDefault()
        const finalName = name.trim() || 'Precomp 1'
        precomposeTracks(precomposeTrackIds, finalName)
        setShowPrecomposeModal(false)
    }

    const handleKeyDown = (e) => {
        if (e.key === 'Escape') {
            handleClose()
        }
    }

    return (
        <div 
            className="fixed inset-0 z-[9999] bg-black/75 flex items-center justify-center p-4 select-none"
            onKeyDown={handleKeyDown}
        >
            <div className="bg-ae-bg border border-ae-border rounded-lg shadow-2xl w-[420px] max-w-full overflow-hidden flex flex-col">
                {/* Header */}
                <div className="h-11 px-4 bg-ae-surface border-b border-ae-border flex items-center justify-between">
                    <div className="flex items-center gap-2 font-semibold text-sm text-white">
                        <Layers className="w-4 h-4 text-purple-400" />
                        <span>Pre-compose</span>
                    </div>
                    <button
                        type="button"
                        onClick={handleClose}
                        className="text-ae-muted hover:text-white transition-colors"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Form Body */}
                <form onSubmit={handleSubmit} className="p-5 space-y-4">
                    <div>
                        <label className="block text-xs font-medium text-ae-muted mb-1.5">
                            New Composition Name
                        </label>
                        <input
                            ref={inputRef}
                            type="text"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className="w-full bg-[#1a1a1a] text-white border border-ae-border rounded px-3 py-2 text-xs focus:border-ae-accent outline-none font-sans"
                            placeholder="Precomp 1"
                        />
                    </div>

                    <div className="text-[11px] text-ae-muted/80 bg-black/30 border border-ae-border/60 rounded p-2.5 space-y-1">
                        <p className="font-semibold text-white/90">
                            Pre-composing {precomposeTrackIds.length} {precomposeTrackIds.length === 1 ? 'layer' : 'layers'}
                        </p>
                        <p className="text-[10px] text-ae-muted leading-tight">
                            Moves the selected layer(s) into a new nested composition, replacing them with a single composition track.
                        </p>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-ae-border">
                        <button
                            type="button"
                            onClick={handleClose}
                            className="px-4 py-1.5 rounded text-xs text-ae-muted hover:text-white transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            className="px-4 py-1.5 rounded bg-ae-accent hover:bg-ae-accent/80 text-white font-medium text-xs flex items-center gap-1.5 transition-colors shadow-sm"
                        >
                            <Layers className="w-3.5 h-3.5" />
                            Pre-compose
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}
