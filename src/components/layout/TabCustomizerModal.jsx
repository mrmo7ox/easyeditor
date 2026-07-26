import React from 'react'
import useStore from '../../store/useStore'
import { X, RotateCcw, Palette, LayoutGrid, Check } from 'lucide-react'

const COLOR_PRESETS = [
    '#007acc', // AE Classic Blue
    '#00e5ff', // Cyber Cyan
    '#10b981', // Emerald Green
    '#f59e0b', // Amber
    '#ec4899', // Vivid Pink
    '#8b5cf6', // Violet
    '#ff4757', // Coral Red
];

export default function TabCustomizerModal() {
    const showTabCustomizerModal = useStore(state => state.showTabCustomizerModal)
    const setShowTabCustomizerModal = useStore(state => state.setShowTabCustomizerModal)
    const workspaceLayout = useStore(state => state.workspaceLayout)
    const updateTabStyleSettings = useStore(state => state.updateTabStyleSettings)
    const resetWorkspaceLayout = useStore(state => state.resetWorkspaceLayout)
    const setStatusMessage = useStore(state => state.setStatusMessage)

    if (!showTabCustomizerModal) return null;

    const tabStyle = workspaceLayout?.tabStyle || {
        preset: 'ae-dark',
        density: 'normal',
        showIcons: true,
        accentColor: '#007acc'
    }

    const showConfirm = useStore(state => state.showConfirm)
    const addToast = useStore(state => state.addToast)

    const handleReset = () => {
        showConfirm({
            title: 'Reset Workspace Layout',
            message: 'Are you sure you want to reset all workspace panels, tabs, and styling preferences back to defaults?',
            confirmText: 'Reset Layout',
            cancelText: 'Keep Current',
            variant: 'warning',
            onConfirm: () => {
                resetWorkspaceLayout()
                addToast('Workspace layout reset to default.', 'info', 'Layout Reset')
                setStatusMessage('Workspace layout reset to default.')
            }
        })
    }

    return (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-ae-panel border border-ae-border rounded-lg shadow-2xl w-full max-w-md flex flex-col overflow-hidden text-ae-text animate-in fade-in zoom-in-95 duration-150">
                {/* MODAL HEADER */}
                <div className="h-10 px-4 bg-ae-surface border-b border-ae-border flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2 font-semibold text-xs text-ae-text">
                        <Palette className="w-4 h-4 text-ae-accent" />
                        <span>Workspace Tab Style & Layout Settings</span>
                    </div>
                    <button
                        onClick={() => setShowTabCustomizerModal(false)}
                        className="text-ae-muted hover:text-ae-text p-1 rounded hover:bg-ae-hover transition-colors"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* MODAL BODY */}
                <div className="p-4 space-y-5 text-2xs overflow-y-auto max-h-[75vh]">
                    {/* TAB STYLE PRESETS */}
                    <div className="space-y-2">
                        <label className="font-semibold text-ae-text flex items-center gap-1.5">
                            <LayoutGrid className="w-3.5 h-3.5 text-ae-accent" />
                            <span>Tab Style Preset</span>
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                            {[
                                { id: 'ae-dark', label: 'Adobe Dark', desc: 'Classic AE tab headers' },
                                { id: 'modern-pill', label: 'Modern Pill', desc: 'Rounded active capsule tabs' },
                                { id: 'clean-line', label: 'Minimal Line', desc: 'Underlined accent line' },
                            ].map(preset => (
                                <button
                                    key={preset.id}
                                    onClick={() => updateTabStyleSettings({ preset: preset.id })}
                                    className={`p-2.5 rounded border text-left flex flex-col justify-between transition-all ${
                                        tabStyle.preset === preset.id
                                            ? 'border-ae-accent bg-ae-accent/15 text-ae-text shadow-sm'
                                            : 'border-ae-border bg-black/20 text-ae-muted hover:text-ae-text hover:border-ae-muted'
                                    }`}
                                >
                                    <div className="flex items-center justify-between font-semibold text-xs mb-1">
                                        <span>{preset.label}</span>
                                        {tabStyle.preset === preset.id && (
                                            <Check className="w-3.5 h-3.5 text-ae-accent" />
                                        )}
                                    </div>
                                    <span className="text-[10px] opacity-75">{preset.desc}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* ACCENT COLOR */}
                    <div className="space-y-2">
                        <label className="font-semibold text-ae-text">Tab Active Accent Color</label>
                        <div className="flex items-center gap-2 flex-wrap">
                            {COLOR_PRESETS.map(hex => (
                                <button
                                    key={hex}
                                    onClick={() => updateTabStyleSettings({ accentColor: hex })}
                                    className={`w-6 h-6 rounded-full border-2 transition-transform ${
                                        tabStyle.accentColor === hex ? 'scale-110 border-white shadow-md' : 'border-transparent opacity-80 hover:opacity-100'
                                    }`}
                                    style={{ backgroundColor: hex }}
                                />
                            ))}
                            <input
                                type="color"
                                value={tabStyle.accentColor || '#007acc'}
                                onChange={(e) => updateTabStyleSettings({ accentColor: e.target.value })}
                                className="w-7 h-7 rounded bg-transparent border border-ae-border cursor-pointer"
                                title="Custom Hex Color"
                            />
                        </div>
                    </div>

                    {/* TAB DENSITY */}
                    <div className="space-y-2">
                        <label className="font-semibold text-ae-text">Tab Size & Padding</label>
                        <div className="grid grid-cols-3 gap-2">
                            {[
                                { id: 'compact', label: 'Compact' },
                                { id: 'normal', label: 'Normal' },
                                { id: 'spacious', label: 'Spacious' },
                            ].map(density => (
                                <button
                                    key={density.id}
                                    onClick={() => updateTabStyleSettings({ density: density.id })}
                                    className={`py-1.5 px-3 rounded border text-center font-medium transition-all ${
                                        tabStyle.density === density.id
                                            ? 'border-ae-accent bg-ae-accent/20 text-ae-text'
                                            : 'border-ae-border bg-black/20 text-ae-muted hover:text-ae-text'
                                    }`}
                                >
                                    {density.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* SHOW ICONS TOGGLE */}
                    <div className="flex items-center justify-between pt-1 border-t border-ae-border/50">
                        <span className="font-semibold text-ae-text">Show Tab Icons</span>
                        <input
                            type="checkbox"
                            checked={tabStyle.showIcons !== false}
                            onChange={(e) => updateTabStyleSettings({ showIcons: e.target.checked })}
                            className="w-4 h-4 accent-ae-accent cursor-pointer"
                        />
                    </div>
                </div>

                {/* MODAL FOOTER */}
                <div className="h-12 px-4 bg-ae-surface border-t border-ae-border flex items-center justify-between shrink-0">
                    <button
                        onClick={handleReset}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-red-500/30 text-red-400 hover:bg-red-500/10 transition-colors"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset Layout</span>
                    </button>
                    <button
                        onClick={() => setShowTabCustomizerModal(false)}
                        className="px-4 py-1 rounded bg-ae-accent hover:bg-ae-accent/80 text-white font-semibold transition-colors"
                    >
                        Done
                    </button>
                </div>
            </div>
        </div>
    )
}
