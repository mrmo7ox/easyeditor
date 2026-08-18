import React, { useState, useEffect } from 'react'
import useStore from '../store/useStore'
import { ArrowLeftRight, Save, Trash2, Monitor, Smartphone, Square, Film, Sparkles, Check } from 'lucide-react'

const PRESET_OPTIONS = [
    { id: 'custom', label: 'Custom Settings...', width: null, height: null, fps: null, category: 'Custom' },
    { id: 'yt-1080p', label: 'YouTube / HDTV 1080p (1920 × 1080, 16:9)', width: 1920, height: 1080, fps: 30, category: 'Video / Landscape' },
    { id: 'yt-4k', label: 'YouTube 4K Ultra HD (3840 × 2160, 16:9)', width: 3840, height: 2160, fps: 30, category: 'Video / Landscape' },
    { id: 'yt-720p', label: 'HD Ready 720p (1280 × 720, 16:9)', width: 1280, height: 720, fps: 30, category: 'Video / Landscape' },
    { id: 'shorts-1080p', label: 'TikTok / YouTube Shorts / Reels (1080 × 1920, 9:16)', width: 1080, height: 1920, fps: 30, category: 'Phone / Vertical' },
    { id: 'shorts-720p', label: 'Phone Vertical 720p (720 × 1280, 9:16)', width: 720, height: 1280, fps: 30, category: 'Phone / Vertical' },
    { id: 'insta-square', label: 'Instagram Square (1080 × 1080, 1:1)', width: 1080, height: 1080, fps: 30, category: 'Instagram / Square' },
    { id: 'insta-portrait', label: 'Instagram Feed / Portrait (1080 × 1350, 4:5)', width: 1080, height: 1350, fps: 30, category: 'Instagram / Square' },
    { id: 'cinema-4k', label: 'Cinematic 4K (3840 × 1600, 21:9)', width: 3840, height: 1600, fps: 24, category: 'Cinema' },
    { id: 'square-4k', label: '4K Square (2160 × 2160, 1:1)', width: 2160, height: 2160, fps: 30, category: 'Instagram / Square' },
];

function getAspectRatioLabel(w, h) {
    if (!w || !h) return '';
    const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
    const divisor = gcd(w, h);
    const rw = w / divisor;
    const rh = h / divisor;

    if (rw === 16 && rh === 9) return '16:9 (Widescreen Landscape)';
    if (rw === 9 && rh === 16) return '9:16 (Phone Vertical / Shorts)';
    if (rw === 1 && rh === 1) return '1:1 (Square)';
    if (rw === 4 && rh === 5) return '4:5 (Instagram Portrait)';
    if (rw === 21 && rh === 9) return '21:9 (Cinematic Ultra-wide)';
    return `${(w / h).toFixed(2)}:1 Aspect Ratio`;
}

export default function Modals() {
    const showCompModal = useStore(state => state.showCompModal)
    const setShowCompModal = useStore(state => state.setShowCompModal)

    const editingCompId = useStore(state => state.editingCompId)
    const setEditingCompId = useStore(state => state.setEditingCompId)
    const setActiveCompositionId = useStore(state => state.setActiveCompositionId)

    const assets = useStore(state => state.assets)
    const addAsset = useStore(state => state.addAsset)
    const updateAsset = useStore(state => state.updateAsset)
    const setStatusMessage = useStore(state => state.setStatusMessage)

    const [compSettings, setCompSettings] = useState({
        name: 'Comp 1', width: 1920, height: 1080, fps: 30, duration: 60,
        bgColor: '#000000', shutterAngle: 180, shutterSamples: 8, motionBlurEnabled: false
    });

    const [selectedPresetId, setSelectedPresetId] = useState('yt-1080p');
    const [savedCustomPresets, setSavedCustomPresets] = useState([]);
    const [isSavingCustomPreset, setIsSavingCustomPreset] = useState(false);
    const [newPresetName, setNewPresetName] = useState('');

    // Load saved custom presets from localStorage on mount
    useEffect(() => {
        try {
            const raw = localStorage.getItem('easyeditor_saved_comp_presets');
            if (raw) {
                setSavedCustomPresets(JSON.parse(raw));
            }
        } catch (e) {
            console.error('Failed to load custom comp presets:', e);
        }
    }, []);

    // Sync Modal inputs if we are in "Edit Mode"
    useEffect(() => {
        if (showCompModal) {
            if (editingCompId) {
                const comp = assets.find(a => a.id === editingCompId);
                if (comp) {
                    const newSettings = {
                        name: comp.name,
                        width: comp.width,
                        height: comp.height,
                        fps: comp.fps,
                        duration: comp.duration,
                        bgColor: comp.bgColor || '#000000',
                        shutterAngle: comp.shutterAngle ?? 180,
                        shutterSamples: comp.shutterSamples ?? 8,
                        motionBlurEnabled: !!comp.motionBlurEnabled
                    };
                    setCompSettings(newSettings);
                    detectMatchingPreset(newSettings.width, newSettings.height, newSettings.fps);
                }
            } else {
                const defaultSettings = {
                    name: 'Comp 1',
                    width: 1920,
                    height: 1080,
                    fps: 30,
                    duration: 60,
                    bgColor: '#000000',
                    shutterAngle: 180,
                    shutterSamples: 8,
                    motionBlurEnabled: false
                };
                setCompSettings(defaultSettings);
                setSelectedPresetId('yt-1080p');
            }
        }
    }, [showCompModal, editingCompId, assets]);

    const detectMatchingPreset = (w, h, fps) => {
        const all = [...PRESET_OPTIONS, ...savedCustomPresets];
        const match = all.find(p => p.width === w && p.height === h && (p.fps === undefined || p.fps === null || p.fps === fps));
        if (match) {
            setSelectedPresetId(match.id);
        } else {
            setSelectedPresetId('custom');
        }
    };

    const handleSelectPreset = (presetId) => {
        setSelectedPresetId(presetId);
        if (presetId === 'custom') return;

        const all = [...PRESET_OPTIONS, ...savedCustomPresets];
        const target = all.find(p => p.id === presetId);
        if (target && target.width && target.height) {
            setCompSettings(prev => ({
                ...prev,
                width: target.width,
                height: target.height,
                fps: target.fps || prev.fps
            }));
        }
    };

    const updateDimensionSetting = (field, val) => {
        const numVal = Math.max(1, +val);
        const updated = { ...compSettings, [field]: numVal };
        setCompSettings(updated);
        detectMatchingPreset(updated.width, updated.height, updated.fps);
    };

    const handleSwapDimensions = () => {
        const updated = {
            ...compSettings,
            width: compSettings.height,
            height: compSettings.width
        };
        setCompSettings(updated);
        detectMatchingPreset(updated.width, updated.height, updated.fps);
    };

    const handleSaveNewCustomPreset = () => {
        if (!newPresetName.trim()) return;
        const newPreset = {
            id: 'custom_' + Date.now(),
            label: `${newPresetName.trim()} (${compSettings.width} × ${compSettings.height}, ${compSettings.fps}fps)`,
            width: compSettings.width,
            height: compSettings.height,
            fps: compSettings.fps,
            isCustomSaved: true
        };
        const updatedPresets = [...savedCustomPresets, newPreset];
        setSavedCustomPresets(updatedPresets);
        try {
            localStorage.setItem('easyeditor_saved_comp_presets', JSON.stringify(updatedPresets));
        } catch (e) {}

        setSelectedPresetId(newPreset.id);
        setNewPresetName('');
        setIsSavingCustomPreset(false);
        setStatusMessage(`Saved preset: "${newPresetName.trim()}"`);
    };

    const handleDeleteCustomPreset = (presetId, e) => {
        e.stopPropagation();
        const updatedPresets = savedCustomPresets.filter(p => p.id !== presetId);
        setSavedCustomPresets(updatedPresets);
        try {
            localStorage.setItem('easyeditor_saved_comp_presets', JSON.stringify(updatedPresets));
        } catch (err) {}
        if (selectedPresetId === presetId) {
            setSelectedPresetId('custom');
        }
        setStatusMessage('Deleted custom preset');
    };

    const handleSaveComp = () => {
        if (editingCompId) {
            updateAsset(editingCompId, {
                name: compSettings.name,
                width: compSettings.width,
                height: compSettings.height,
                fps: compSettings.fps,
                duration: compSettings.duration,
                bgColor: compSettings.bgColor,
                shutterAngle: compSettings.shutterAngle,
                shutterSamples: compSettings.shutterSamples,
                motionBlurEnabled: compSettings.motionBlurEnabled
            });
            setStatusMessage(`Updated Composition: ${compSettings.name}`);
        } else {
            const newId = 'comp_' + Date.now();
            addAsset({
                id: newId,
                type: 'composition',
                name: compSettings.name,
                width: compSettings.width,
                height: compSettings.height,
                fps: compSettings.fps,
                duration: compSettings.duration,
                bgColor: compSettings.bgColor,
                shutterAngle: compSettings.shutterAngle,
                shutterSamples: compSettings.shutterSamples,
                motionBlurEnabled: compSettings.motionBlurEnabled,
                workArea: [0, Math.min(10, compSettings.duration)],
                tracks: []
            });
            setActiveCompositionId(newId);
            setStatusMessage(`Created Composition: ${compSettings.name}`);
        }
        setShowCompModal(false);
        setEditingCompId(null);
    };

    const closeComp = () => {
        setShowCompModal(false);
        setEditingCompId(null);
    };

    if (!showCompModal) return null;

    const isCurrentCustomSaved = savedCustomPresets.some(p => p.id === selectedPresetId);

    return (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
            <div className="bg-ae-panel border border-ae-border rounded-lg p-6 max-w-lg w-full mx-4 shadow-2xl space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-ae-border">
                    <div className="flex items-center gap-2">
                        <Monitor className="w-4 h-4 text-ae-accent" />
                        <h3 className="text-sm font-bold text-ae-text">{editingCompId ? 'Composition Settings' : 'New Composition'}</h3>
                    </div>
                    <span className="text-2xs font-mono px-2 py-0.5 rounded bg-ae-accent/20 text-ae-accent border border-ae-accent/30 font-semibold">
                        {getAspectRatioLabel(compSettings.width, compSettings.height)}
                    </span>
                </div>

                <div className="space-y-4">
                    {/* Composition Name */}
                    <div>
                        <label className="block text-2xs font-semibold text-ae-muted mb-1">Composition Name</label>
                        <input
                            type="text"
                            value={compSettings.name}
                            onChange={e => setCompSettings({ ...compSettings, name: e.target.value })}
                            className="w-full bg-ae-dark border border-ae-border rounded px-2.5 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent transition-colors"
                        />
                    </div>

                    {/* Preset Layout Selection */}
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="block text-2xs font-semibold text-ae-muted">Preset Layout & Resolution</label>
                            {isCurrentCustomSaved && (
                                <button
                                    type="button"
                                    onClick={(e) => handleDeleteCustomPreset(selectedPresetId, e)}
                                    className="text-red-400 hover:text-red-300 text-2xs flex items-center gap-1 transition-colors"
                                >
                                    <Trash2 className="w-3 h-3" /> Delete Saved Preset
                                </button>
                            )}
                        </div>
                        <select
                            value={selectedPresetId}
                            onChange={e => handleSelectPreset(e.target.value)}
                            className="w-full bg-ae-dark border border-ae-border rounded px-2.5 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent cursor-pointer transition-colors"
                        >
                            <optgroup label="Standard Presets">
                                {PRESET_OPTIONS.map(p => (
                                    <option key={p.id} value={p.id}>
                                        {p.label}
                                    </option>
                                ))}
                            </optgroup>
                            {savedCustomPresets.length > 0 && (
                                <optgroup label="My Saved Presets">
                                    {savedCustomPresets.map(p => (
                                        <option key={p.id} value={p.id}>
                                            ★ {p.label}
                                        </option>
                                    ))}
                                </optgroup>
                            )}
                        </select>
                    </div>

                    {/* Quick Layout Badges */}
                    <div>
                        <span className="block text-[10px] text-ae-muted mb-1 font-medium">Quick Layout Shortcuts</span>
                        <div className="grid grid-cols-4 gap-1.5">
                            <button
                                type="button"
                                onClick={() => handleSelectPreset('yt-1080p')}
                                className={`flex items-center justify-center gap-1.5 p-1.5 rounded border text-2xs font-medium transition-all ${
                                    selectedPresetId === 'yt-1080p'
                                        ? 'bg-ae-accent/20 border-ae-accent text-white'
                                        : 'bg-black/20 border-ae-border text-ae-muted hover:border-ae-text hover:text-white'
                                }`}
                            >
                                <Monitor className="w-3.5 h-3.5" /> 16:9 HD
                            </button>

                            <button
                                type="button"
                                onClick={() => handleSelectPreset('shorts-1080p')}
                                className={`flex items-center justify-center gap-1.5 p-1.5 rounded border text-2xs font-medium transition-all ${
                                    selectedPresetId === 'shorts-1080p'
                                        ? 'bg-ae-accent/20 border-ae-accent text-white'
                                        : 'bg-black/20 border-ae-border text-ae-muted hover:border-ae-text hover:text-white'
                                }`}
                            >
                                <Smartphone className="w-3.5 h-3.5" /> 9:16 Phone
                            </button>

                            <button
                                type="button"
                                onClick={() => handleSelectPreset('insta-square')}
                                className={`flex items-center justify-center gap-1.5 p-1.5 rounded border text-2xs font-medium transition-all ${
                                    selectedPresetId === 'insta-square'
                                        ? 'bg-ae-accent/20 border-ae-accent text-white'
                                        : 'bg-black/20 border-ae-border text-ae-muted hover:border-ae-text hover:text-white'
                                }`}
                            >
                                <Square className="w-3.5 h-3.5" /> 1:1 Square
                            </button>

                            <button
                                type="button"
                                onClick={() => handleSelectPreset('cinema-4k')}
                                className={`flex items-center justify-center gap-1.5 p-1.5 rounded border text-2xs font-medium transition-all ${
                                    selectedPresetId === 'cinema-4k'
                                        ? 'bg-ae-accent/20 border-ae-accent text-white'
                                        : 'bg-black/20 border-ae-border text-ae-muted hover:border-ae-text hover:text-white'
                                }`}
                            >
                                <Film className="w-3.5 h-3.5" /> 21:9 Cinema
                            </button>
                        </div>
                    </div>

                    {/* Width, Height, Swap & Save Preset */}
                    <div className="space-y-2">
                        <div className="flex items-center gap-2">
                            <div className="flex-1">
                                <label className="block text-2xs text-ae-muted mb-1 font-semibold">Width (px)</label>
                                <input
                                    type="number"
                                    value={compSettings.width}
                                    onChange={e => updateDimensionSetting('width', e.target.value)}
                                    className="w-full bg-ae-dark border border-ae-border rounded px-2.5 py-1.5 text-xs text-ae-text font-mono outline-none focus:border-ae-accent"
                                />
                            </div>

                            <button
                                type="button"
                                onClick={handleSwapDimensions}
                                title="Swap Width & Height (Flip Orientation)"
                                className="mt-5 p-2 rounded bg-black/40 border border-ae-border hover:border-ae-accent text-ae-muted hover:text-white transition-colors flex items-center justify-center"
                            >
                                <ArrowLeftRight className="w-4 h-4 text-ae-accent" />
                            </button>

                            <div className="flex-1">
                                <label className="block text-2xs text-ae-muted mb-1 font-semibold">Height (px)</label>
                                <input
                                    type="number"
                                    value={compSettings.height}
                                    onChange={e => updateDimensionSetting('height', e.target.value)}
                                    className="w-full bg-ae-dark border border-ae-border rounded px-2.5 py-1.5 text-xs text-ae-text font-mono outline-none focus:border-ae-accent"
                                />
                            </div>
                        </div>

                        {/* Save Current as Custom Preset */}
                        {!isSavingCustomPreset ? (
                            <div className="flex justify-end">
                                <button
                                    type="button"
                                    onClick={() => setIsSavingCustomPreset(true)}
                                    className="text-2xs text-ae-accent hover:underline flex items-center gap-1 pt-1"
                                >
                                    <Save className="w-3 h-3" /> Save current numbers as custom preset...
                                </button>
                            </div>
                        ) : (
                            <div className="flex gap-2 items-center bg-black/30 border border-ae-accent/40 rounded p-2 mt-1">
                                <input
                                    type="text"
                                    placeholder="Preset Name (e.g. My Phone Video)..."
                                    value={newPresetName}
                                    onChange={e => setNewPresetName(e.target.value)}
                                    className="flex-1 bg-ae-dark border border-ae-border rounded px-2 py-1 text-xs text-ae-text outline-none focus:border-ae-accent"
                                />
                                <button
                                    type="button"
                                    onClick={handleSaveNewCustomPreset}
                                    className="px-2.5 py-1 bg-ae-accent hover:bg-ae-blue text-white rounded text-2xs font-semibold flex items-center gap-1 transition-colors"
                                >
                                    <Check className="w-3 h-3" /> Save
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsSavingCustomPreset(false)}
                                    className="px-2 py-1 bg-ae-surface text-ae-muted hover:text-white rounded text-2xs transition-colors"
                                >
                                    Cancel
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Frame Rate & Duration */}
                    <div className="flex gap-4">
                        <div className="flex-1">
                            <label className="block text-2xs font-semibold text-ae-muted mb-1">Frame Rate (FPS)</label>
                            <input
                                type="number"
                                value={compSettings.fps}
                                onChange={e => {
                                    const fpsVal = Math.max(1, +e.target.value);
                                    const updated = { ...compSettings, fps: fpsVal };
                                    setCompSettings(updated);
                                    detectMatchingPreset(updated.width, updated.height, updated.fps);
                                }}
                                className="w-full bg-ae-dark border border-ae-border rounded px-2.5 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent"
                            />
                        </div>
                        <div className="flex-1">
                            <label className="block text-2xs font-semibold text-ae-muted mb-1">Duration (Seconds)</label>
                            <input
                                type="number"
                                value={compSettings.duration}
                                onChange={e => setCompSettings({ ...compSettings, duration: Math.max(1, +e.target.value) })}
                                className="w-full bg-ae-dark border border-ae-border rounded px-2.5 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent"
                            />
                        </div>
                    </div>

                    {/* Advanced Settings */}
                    <div className="pt-2 border-t border-ae-border">
                        <h4 className="text-xs font-semibold text-ae-text mb-3 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-ae-accent" /> Advanced Settings
                        </h4>

                        <div className="flex items-center gap-4 mb-3">
                            <div className="flex-1">
                                <label className="block text-2xs text-ae-muted mb-1 font-semibold">Background Color</label>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="color"
                                        value={compSettings.bgColor}
                                        onChange={e => setCompSettings({ ...compSettings, bgColor: e.target.value })}
                                        className="w-8 h-8 rounded cursor-pointer border-none bg-transparent"
                                    />
                                    <span className="text-xs font-mono text-ae-muted uppercase">{compSettings.bgColor}</span>
                                </div>
                            </div>
                            <div className="flex-1 flex items-center mt-4">
                                <label className="flex items-center gap-2 cursor-pointer text-xs text-ae-text">
                                    <input
                                        type="checkbox"
                                        checked={compSettings.motionBlurEnabled}
                                        onChange={e => setCompSettings({ ...compSettings, motionBlurEnabled: e.target.checked })}
                                        className="accent-ae-accent w-4 h-4 rounded border-ae-border bg-ae-dark"
                                    />
                                    Enable Motion Blur
                                </label>
                            </div>
                        </div>

                        <div className="flex gap-4">
                            <div className="flex-1">
                                <label className="block text-2xs text-ae-muted mb-1 font-semibold">Shutter Angle (Motion Blur)</label>
                                <input
                                    type="number"
                                    min="0"
                                    max="720"
                                    value={compSettings.shutterAngle}
                                    onChange={e => setCompSettings({ ...compSettings, shutterAngle: +e.target.value })}
                                    className="w-full bg-ae-dark border border-ae-border rounded px-2.5 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent"
                                />
                            </div>
                            <div className="flex-1">
                                <label className="block text-2xs text-ae-muted mb-1 font-semibold">Shutter Samples (Quality)</label>
                                <input
                                    type="number"
                                    min="2"
                                    max="32"
                                    value={compSettings.shutterSamples}
                                    onChange={e => setCompSettings({ ...compSettings, shutterSamples: +e.target.value })}
                                    className="w-full bg-ae-dark border border-ae-border rounded px-2.5 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent"
                                />
                            </div>
                        </div>
                    </div>
                </div>

                <div className="mt-6 flex justify-end gap-2 pt-2 border-t border-ae-border">
                    <button
                        onClick={closeComp}
                        className="px-4 py-1.5 bg-ae-surface border border-ae-border rounded text-xs text-ae-muted hover:text-ae-text transition-colors"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleSaveComp}
                        className="px-5 py-1.5 bg-ae-accent hover:bg-ae-blue text-white rounded text-xs font-bold transition-colors shadow-lg"
                    >
                        OK
                    </button>
                </div>
            </div>
        </div>
    );
}