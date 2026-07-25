import React from 'react';
import useStore from '../store/useStore';
import { getAllEffects } from '../text-effects';

import { ChevronRight, ChevronDown } from 'lucide-react';

export default function EffectsBrowser() {
    const activeCompositionId = useStore(state => state.activeCompositionId);
    const assets = useStore(state => state.assets);
    const activeComp = assets.find(a => a.id === activeCompositionId);
    const selectedTrackId = useStore(state => state.selectedTrack);
    const addTrackEffect = useStore(state => state.addTrackEffect);
    
    const [expanded, setExpanded] = React.useState({ 'Text Effects [In]': true, 'Text Effects [Out]': true, 'Stylize': true });

    let selectedTrack = null;
    if (activeComp && selectedTrackId) {
        selectedTrack = activeComp.tracks?.find(t => t.id === selectedTrackId);
    }

    const effects = getAllEffects();
    const categories = effects.reduce((acc, fx) => {
        const cat = fx.category || 'Uncategorized';
        if (!acc[cat]) acc[cat] = [];
        acc[cat].push(fx);
        return acc;
    }, {});

    const toggleCategory = (cat) => {
        setExpanded(prev => ({ ...prev, [cat]: !prev[cat] }));
    };

    const handleAddEffect = (fx) => {
        if (!selectedTrack) return;
        const newEffect = { ...fx, instanceId: Date.now() };
        addTrackEffect(selectedTrack.id, newEffect);
    };

    return (
        <aside className="w-full h-full border-l border-ae-border bg-ae-panel flex flex-col">
            <div className="p-2 border-b border-ae-border">
                <span className="font-semibold text-ae-text text-sm">Effects & Presets</span>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
                {Object.keys(categories).map(category => (
                    <div key={category} className="mb-1">
                        <div 
                            className="flex items-center gap-1 text-2xs font-semibold text-ae-text uppercase tracking-wider cursor-pointer select-none py-1 hover:bg-white/5 rounded"
                            onClick={() => toggleCategory(category)}
                        >
                            {expanded[category] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            {category}
                        </div>
                        {expanded[category] && (
                            <div className="space-y-1 pl-4 mt-1">
                                {categories[category].map(fx => (
                                    <div 
                                    key={fx.id}
                                    onClick={() => handleAddEffect(fx)}
                                    className={`px-2 py-1 text-xs rounded transition-colors ${selectedTrack ? 'cursor-pointer hover:bg-ae-hover text-ae-text' : 'opacity-50 cursor-not-allowed text-ae-muted'}`}
                                >
                                    {fx.name}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </aside>
    );
}
