import React, { useState } from 'react';
import useStore from '../store/useStore';
import { getAllEffects } from '../text-effects';
import { ChevronRight, ChevronDown, Sparkles, Folder, FolderOpen, Clock } from 'lucide-react';

export default function EffectsBrowser() {
    const activeCompositionId = useStore(state => state.activeCompositionId);
    const assets = useStore(state => state.assets);
    const activeComp = assets.find(a => a.id === activeCompositionId);
    const selectedTrackId = useStore(state => state.selectedTrack);
    const addTrackEffect = useStore(state => state.addTrackEffect);
    const setStatusMessage = useStore(state => state.setStatusMessage);
    const recentEffectIds = useStore(state => state.recentEffectIds || []);

    const [searchQuery, setSearchQuery] = useState('');
    const [expanded, setExpanded] = useState({});

    let selectedTrack = null;
    if (activeComp && selectedTrackId) {
        selectedTrack = activeComp.tracks?.find(t => t.id === selectedTrackId);
    }

    const allEffects = getAllEffects();
    const recentEffects = recentEffectIds
        .map(id => allEffects.find(fx => fx.id === id))
        .filter(Boolean);

    const effects = searchQuery.trim() 
        ? allEffects.filter(fx => fx.name.toLowerCase().includes(searchQuery.toLowerCase()) || fx.category.toLowerCase().includes(searchQuery.toLowerCase()))
        : allEffects;

    // Group into Parent -> Subcategory hierarchy
    const tree = {};
    effects.forEach(fx => {
        const parts = (fx.category || 'Other').split(' > ');
        const parent = parts[0];
        const sub = parts[1] || 'General';

        if (!tree[parent]) tree[parent] = {};
        if (!tree[parent][sub]) tree[parent][sub] = [];
        tree[parent][sub].push(fx);
    });

    const toggle = (key) => {
        setExpanded(prev => ({ ...prev, [key]: !prev[key] }));
    };

    const addToast = useStore(state => state.addToast);

    const handleAddEffect = (fx) => {
        if (!selectedTrack) {
            addToast('Select a layer in the timeline first to apply an effect.', 'warning', 'No Layer Selected');
            return;
        }
        const newEffect = { ...fx, instanceId: Date.now() };
        addTrackEffect(selectedTrack.id, newEffect);
        setStatusMessage(`Applied effect '${fx.name}' to ${selectedTrack.name}`);
    };

    return (
        <aside className="w-full h-full bg-ae-panel flex flex-col select-none text-ae-text">
            <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-3 shrink-0 panel-header">
                <Sparkles className="w-3.5 h-3.5 mr-1.5 text-ae-accent" />
                <span className="text-2xs font-semibold">Effects & Presets</span>
            </div>

            <div className="p-1.5 border-b border-ae-border/60">
                <input
                    type="text"
                    placeholder="Search effects..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-ae-app border border-ae-border rounded px-2 py-1 text-2xs text-ae-text placeholder-ae-muted outline-none focus:border-ae-accent"
                />
            </div>

            <div className="flex-1 overflow-y-auto p-2 text-2xs space-y-1 custom-scrollbar">
                {/* Recently Used Section */}
                {recentEffects.length > 0 && !searchQuery.trim() && (
                    <div className="space-y-0.5 mb-2 pb-2 border-b border-ae-border/60">
                        <div
                            className="flex items-center gap-1.5 py-1 px-1.5 rounded hover:bg-ae-hover cursor-pointer font-semibold text-ae-text transition-colors"
                            onClick={() => toggle('Recently Used')}
                        >
                            {expanded['Recently Used'] === true ? (
                                <ChevronDown className="w-3.5 h-3.5 text-amber-400" />
                            ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-ae-muted" />
                            )}
                            <Clock className="w-3.5 h-3.5 text-amber-400" />
                            <span className="uppercase tracking-wider text-amber-400">Recently Used</span>
                        </div>

                        {expanded['Recently Used'] === true && (
                            <div className="pl-4 space-y-0.5 my-0.5">
                                {recentEffects.map(fx => (
                                    <div
                                        key={fx.id}
                                        onClick={() => handleAddEffect(fx)}
                                        className={`px-2 py-1 rounded text-2xs transition-colors flex items-center justify-between group ${
                                            selectedTrack
                                                ? 'cursor-pointer hover:bg-ae-accent hover:text-white text-ae-muted hover:text-white'
                                                : 'opacity-50 cursor-not-allowed text-ae-muted'
                                        }`}
                                        title={`Click to add '${fx.name}' to selected layer`}
                                    >
                                        <span className="truncate">{fx.name}</span>
                                        <span className="text-[9px] opacity-0 group-hover:opacity-100 font-mono">+ ADD</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
                {Object.keys(tree).map(parentCat => {
                    const isParentOpen = expanded[parentCat] === true;
                    const subCats = tree[parentCat];

                    return (
                        <div key={parentCat} className="space-y-0.5">
                            {/* Parent Category Header (Text Effects) */}
                            <div
                                className="flex items-center gap-1.5 py-1 px-1.5 rounded hover:bg-ae-hover cursor-pointer font-semibold text-ae-text transition-colors"
                                onClick={() => toggle(parentCat)}
                            >
                                {isParentOpen ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-ae-accent" />
                                ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-ae-muted" />
                                )}
                                <FolderOpen className="w-3.5 h-3.5 text-ae-accent/80" />
                                <span className="uppercase tracking-wider">{parentCat}</span>
                            </div>

                            {/* Subcategories (Text [In] / Text [Out]) */}
                            {isParentOpen && (
                                <div className="pl-4 space-y-1 border-l border-ae-border/40 ml-2.5 my-1">
                                    {Object.keys(subCats).map(subCat => {
                                        const subKey = `${parentCat} > ${subCat}`;
                                        const isSubOpen = expanded[subKey] === true;
                                        const items = subCats[subCat];

                                        return (
                                            <div key={subCat} className="space-y-0.5">
                                                <div
                                                    className="flex items-center gap-1.5 py-1 px-1.5 rounded hover:bg-ae-hover cursor-pointer font-medium text-ae-text/90 transition-colors"
                                                    onClick={() => toggle(subKey)}
                                                >
                                                    {isSubOpen ? (
                                                        <ChevronDown className="w-3 h-3 text-ae-accent" />
                                                    ) : (
                                                        <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                    )}
                                                    <Folder className="w-3 h-3 text-ae-muted" />
                                                    <span>{subCat}</span>
                                                </div>

                                                {/* Individual Effects */}
                                                {isSubOpen && (
                                                    <div className="pl-4 space-y-0.5 my-0.5">
                                                        {items.map(fx => (
                                                            <div
                                                                key={fx.id}
                                                                onClick={() => handleAddEffect(fx)}
                                                                className={`px-2 py-1 rounded text-2xs transition-colors flex items-center justify-between group ${
                                                                    selectedTrack
                                                                        ? 'cursor-pointer hover:bg-ae-accent hover:text-white text-ae-muted hover:text-white'
                                                                        : 'opacity-50 cursor-not-allowed text-ae-muted'
                                                                }`}
                                                                title={`Click to add '${fx.name}' to selected layer`}
                                                            >
                                                                <span className="truncate">{fx.name}</span>
                                                                <span className="text-[9px] opacity-0 group-hover:opacity-100 font-mono">+ ADD</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </aside>
    );
}
