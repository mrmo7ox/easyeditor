import React, { useState } from 'react'
import useStore from '../store/useStore'
import { X, FileImage, Layers, Image as ImageIcon, Type, Shapes, Sparkles, EyeOff, Loader2 } from 'lucide-react'
import { importPsdFile } from '../psd/importPsdFile'
import { PSD_IMPORT_DEFAULTS } from '../psd/psdComposition'

const MODES = [
    { id: 'composition', label: 'Composition', hint: 'Every layer stays editable. Groups become nested compositions.', icon: Layers },
    { id: 'merged', label: 'Merged image', hint: 'One flattened image of the whole file.', icon: ImageIcon },
]

const LAYER_OPTIONS = [
    { id: 'editableText', label: 'Editable text', hint: 'Text layers become text you can retype and animate', icon: Type },
    { id: 'vectorShapes', label: 'Vector shapes', hint: 'Solid-color shape layers stay sharp vector shapes', icon: Shapes },
    { id: 'layerStyles', label: 'Layer styles', hint: 'Drop shadow, outer glow, color overlay and stroke become effects', icon: Sparkles },
    { id: 'includeHidden', label: 'Hidden layers', hint: 'Import hidden layers switched off', icon: EyeOff },
]

const MAX_LISTED_WARNINGS = 3

function describeSummary(summary) {
    const parts = [
        [summary.images, 'image'],
        [summary.text, 'text'],
        [summary.shapes, 'shape'],
        [summary.groups, 'group'],
    ].filter(([count]) => count > 0).map(([count, label]) => `${count} ${label}${count === 1 ? '' : 's'}`)
    const fonts = summary.fonts.length > 0 ? ` Fonts: ${summary.fonts.join(', ')}.` : ''
    return `${parts.join(', ') || 'No layers'} imported.${fonts}`
}

function describeWarnings(warnings) {
    const listed = warnings.slice(0, MAX_LISTED_WARNINGS).join(' ')
    const more = warnings.length - MAX_LISTED_WARNINGS
    return more > 0 ? `${listed} (${more} more)` : listed
}

export default function PsdImportModal() {
    const file = useStore(s => s.psdImportFile)
    const setPsdImportFile = useStore(s => s.setPsdImportFile)
    const addToast = useStore(s => s.addToast)
    const setStatusMessage = useStore(s => s.setStatusMessage)

    const [mode, setMode] = useState(PSD_IMPORT_DEFAULTS.mode)
    const [layerOptions, setLayerOptions] = useState(PSD_IMPORT_DEFAULTS)
    const [busy, setBusy] = useState(false)

    if (!file) return null

    const handleClose = () => {
        if (!busy) setPsdImportFile(null)
    }

    const toggleOption = (id) => setLayerOptions(prev => ({ ...prev, [id]: !prev[id] }))

    const handleSubmit = async (e) => {
        e.preventDefault()
        setBusy(true)
        try {
            const result = await importPsdFile(file, { ...layerOptions, mode })
            if (result.summary) {
                addToast(describeSummary(result.summary), 'success', `Imported ${file.name}`)
                if (result.summary.warnings.length > 0) addToast(describeWarnings(result.summary.warnings), 'info', 'Some Photoshop features were simplified', 8000)
            } else {
                addToast(`Added ${result.asset.name} to the project`, 'success', 'Photoshop File Imported')
            }
            setStatusMessage(`Imported ${file.name}`)
            setPsdImportFile(null)
        } catch (err) {
            console.error('[PsdImport] Import failed', err)
            addToast(err?.message || 'The file could not be read.', 'error', 'Photoshop Import Failed')
        } finally {
            setBusy(false)
        }
    }

    const handleKeyDown = (e) => {
        if (e.key === 'Escape') handleClose()
    }

    return (
        <div
            className="fixed inset-0 z-[9999] bg-black/75 flex items-center justify-center p-4 select-none"
            onKeyDown={handleKeyDown}
            role="dialog"
            aria-modal="true"
        >
            <div className="bg-ae-bg border border-ae-border rounded-lg shadow-2xl w-[440px] max-w-full overflow-hidden flex flex-col">
                <div className="h-11 px-4 bg-ae-surface border-b border-ae-border flex items-center justify-between">
                    <div className="flex items-center gap-2 font-semibold text-sm text-white min-w-0">
                        <FileImage className="w-4 h-4 text-sky-400 shrink-0" />
                        <span className="truncate">Import {file.name}</span>
                    </div>
                    <button type="button" onClick={handleClose} disabled={busy} className="text-ae-muted hover:text-white transition-colors disabled:opacity-40">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-5 space-y-4">
                    <div>
                        <label className="block text-xs font-medium text-ae-muted mb-1.5">Import as</label>
                        <div className="grid grid-cols-2 gap-2">
                            {MODES.map(({ id, label, hint, icon: Icon }) => (
                                <button
                                    key={id}
                                    type="button"
                                    onClick={() => setMode(id)}
                                    className={`text-left rounded border px-3 py-2 transition-colors ${mode === id ? 'border-ae-accent bg-ae-accent/10' : 'border-ae-border hover:border-ae-muted'}`}
                                >
                                    <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                                        <Icon className="w-3.5 h-3.5" />
                                        {label}
                                    </div>
                                    <p className="text-[10px] text-ae-muted leading-tight mt-1">{hint}</p>
                                </button>
                            ))}
                        </div>
                    </div>

                    {mode === 'composition' && (
                        <div className="space-y-1.5">
                            <label className="block text-xs font-medium text-ae-muted">Layers</label>
                            {LAYER_OPTIONS.map(({ id, label, hint, icon: Icon }) => (
                                <label key={id} className="flex items-start gap-2 rounded px-2 py-1.5 hover:bg-white/5 cursor-pointer">
                                    <input type="checkbox" checked={!!layerOptions[id]} onChange={() => toggleOption(id)} className="mt-0.5 accent-ae-accent" />
                                    <Icon className="w-3.5 h-3.5 mt-0.5 text-ae-muted shrink-0" />
                                    <span className="min-w-0">
                                        <span className="block text-xs text-white">{label}</span>
                                        <span className="block text-[10px] text-ae-muted leading-tight">{hint}</span>
                                    </span>
                                </label>
                            ))}
                            <p className="text-[10px] text-ae-muted/80 leading-tight pt-1">
                                Layer masks and clipping masks are baked into the pixels. Anything that cannot be converted is listed after import.
                            </p>
                        </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-ae-border">
                        <button type="button" onClick={handleClose} disabled={busy} className="px-4 py-1.5 rounded text-xs text-ae-muted hover:text-white transition-colors disabled:opacity-40">
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={busy}
                            className="px-4 py-1.5 rounded bg-ae-accent hover:bg-ae-accent/80 text-white font-medium text-xs flex items-center gap-1.5 transition-colors shadow-sm disabled:opacity-60"
                        >
                            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileImage className="w-3.5 h-3.5" />}
                            {busy ? 'Importing...' : 'Import'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}
