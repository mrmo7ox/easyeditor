import React, { useState, useEffect } from 'react'
import useStore from '../store/useStore'
import { LAYER_TYPES } from '../layers/LayerTypes'

export default function SolidModal() {
    const showSolidModal = useStore(s => s.showSolidModal)
    const setShowSolidModal = useStore(s => s.setShowSolidModal)
    const addSpecialLayer = useStore(s => s.addSpecialLayer)
    const activeCompId = useStore(s => s.activeCompositionId)
    const activeComp = useStore(s => s.assets.find(a => a.id === activeCompId))

    const [name, setName] = useState('Solid 1')
    const [color, setColor] = useState('#ffffff')
    const [width, setWidth] = useState(1920)
    const [height, setHeight] = useState(1080)

    useEffect(() => {
        if (showSolidModal && activeComp) {
            setWidth(activeComp.width || 1920)
            setHeight(activeComp.height || 1080)
            setName('Solid ' + Math.floor(Math.random() * 1000))
        }
    }, [showSolidModal, activeComp])

    if (!showSolidModal) return null

    const handleCreate = (e) => {
        e.preventDefault()
        addSpecialLayer(LAYER_TYPES.SOLID, {
            name: name,
            color: color,
            width: parseInt(width) || 100,
            height: parseInt(height) || 100
        })
        setShowSolidModal(false)
    }

    return (
        <div className="fixed inset-0 z-[9999] bg-black/80 flex items-center justify-center pointer-events-auto">
            <div className="bg-ae-bg p-6 rounded shadow-2xl w-[400px] border border-ae-border">
                <h2 className="text-xl font-semibold mb-4 text-white">Solid Settings</h2>
                
                <form onSubmit={handleCreate}>
                    <div className="space-y-4">
                        <div>
                            <label className="block text-xs text-ae-muted mb-1">Name</label>
                            <input 
                                type="text" 
                                value={name} 
                                onChange={e => setName(e.target.value)}
                                className="w-full bg-[#1a1a1a] text-white border border-[#333] rounded px-3 py-2 text-sm focus:border-ae-accent outline-none"
                                autoFocus
                            />
                        </div>

                        <div className="flex gap-4">
                            <div className="flex-1">
                                <label className="block text-xs text-ae-muted mb-1">Width (px)</label>
                                <input 
                                    type="number" 
                                    value={width} 
                                    onChange={e => setWidth(e.target.value)}
                                    className="w-full bg-[#1a1a1a] text-white border border-[#333] rounded px-3 py-2 text-sm focus:border-ae-accent outline-none"
                                    min="1"
                                />
                            </div>
                            <div className="flex-1">
                                <label className="block text-xs text-ae-muted mb-1">Height (px)</label>
                                <input 
                                    type="number" 
                                    value={height} 
                                    onChange={e => setHeight(e.target.value)}
                                    className="w-full bg-[#1a1a1a] text-white border border-[#333] rounded px-3 py-2 text-sm focus:border-ae-accent outline-none"
                                    min="1"
                                />
                            </div>
                        </div>

                        <div className="flex justify-end mb-2">
                            <button 
                                type="button"
                                onClick={() => {
                                    setWidth(activeComp?.width || 1920)
                                    setHeight(activeComp?.height || 1080)
                                }}
                                className="text-xs text-ae-accent hover:text-white transition-colors"
                            >
                                Make Comp Size
                            </button>
                        </div>

                        <div>
                            <label className="block text-xs text-ae-muted mb-1">Color</label>
                            <div className="flex items-center gap-3">
                                <input 
                                    type="color" 
                                    value={color} 
                                    onChange={e => setColor(e.target.value)}
                                    className="w-12 h-10 rounded cursor-pointer bg-transparent border-none p-0"
                                />
                                <span className="text-white text-sm font-mono">{color.toUpperCase()}</span>
                            </div>
                        </div>
                    </div>

                    <div className="mt-8 flex justify-end gap-3">
                        <button 
                            type="button"
                            className="px-4 py-2 bg-transparent text-ae-muted hover:text-white border border-ae-border hover:border-ae-muted rounded transition-colors text-sm"
                            onClick={() => setShowSolidModal(false)}
                        >
                            Cancel
                        </button>
                        <button 
                            type="submit"
                            className="px-4 py-2 bg-ae-accent text-white hover:bg-ae-blue rounded transition-colors text-sm"
                        >
                            Create Solid
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}
