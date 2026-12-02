import React, { useState } from 'react'
import { Layers, Check, ChevronDown, ChevronRight } from 'lucide-react'
import { formatLayerIds, parseLayerIds } from '../engine/particleSources'

export default function LayerSourcePicker({ value, layers, onChange }) {
    const [open, setOpen] = useState(false)
    const selectedIds = parseLayerIds(value)
    const availableIds = new Set(layers.map(layer => layer.id))
    const selectedCount = selectedIds.filter(id => availableIds.has(id)).length

    const toggleLayer = (layerId) => {
        const next = selectedIds.includes(layerId)
            ? selectedIds.filter(id => id !== layerId)
            : [...selectedIds, layerId]
        onChange(formatLayerIds(next.filter(id => availableIds.has(id))))
    }

    return (
        <div className="flex flex-col items-end">
            <button
                type="button"
                onClick={() => setOpen(prev => !prev)}
                className="flex items-center gap-1 bg-black/40 border border-ae-border rounded px-1.5 py-0.5 text-ae-accent font-mono text-2xs hover:border-ae-accent"
                title="Choose which layers become particles"
            >
                <Layers className="w-3 h-3" />
                <span>{selectedCount ? `${selectedCount} layer${selectedCount > 1 ? 's' : ''}` : 'This layer'}</span>
                {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            </button>
            {open && (
                <div className="mt-1 w-44 max-h-48 overflow-y-auto bg-black/60 border border-ae-border rounded py-0.5">
                    {layers.length === 0 && (
                        <div className="px-2 py-1 text-ae-muted text-2xs">No other layers in this composition</div>
                    )}
                    {layers.map(layer => {
                        const isSelected = selectedIds.includes(layer.id)
                        return (
                            <button
                                key={layer.id}
                                type="button"
                                onClick={() => toggleLayer(layer.id)}
                                className={`w-full flex items-center gap-1.5 px-2 py-0.5 text-left text-2xs hover:bg-white/10 ${isSelected ? 'text-ae-accent' : 'text-ae-text'}`}
                            >
                                <span className="w-3 h-3 flex items-center justify-center border border-ae-border rounded-sm shrink-0">
                                    {isSelected && <Check className="w-2.5 h-2.5" />}
                                </span>
                                <span className="truncate">{layer.name}</span>
                            </button>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
