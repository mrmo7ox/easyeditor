import React, { useState } from 'react'
import { Tags, ChevronDown, ChevronRight, Smartphone, MapPin, CalendarClock, Eraser } from 'lucide-react'
import { DEFAULT_PHONE_DEVICE_ID, METADATA_PROFILES, METADATA_TEXT_FIELDS, PHONE_DEVICES } from '../engine/exportMetadata'

const INPUT_CLASS = 'bg-black/40 border border-ae-border rounded px-2 py-1 outline-none text-white text-xs w-full focus:border-ae-accent disabled:opacity-50'

function describeMetadata(metadata) {
    if (!metadata) return 'None'
    const parts = []
    if (metadata.profile === 'phone') {
        const device = PHONE_DEVICES.find(d => d.id === metadata.deviceId)
        parts.push(device ? device.model : (metadata.model || 'Phone camera'))
    }
    if (metadata.title) parts.push(`"${metadata.title}"`)
    if (metadata.latitude !== undefined && metadata.latitude !== '' && metadata.latitude !== null) parts.push('location')
    return parts.join(', ') || 'Standard tags'
}

export default function RenderMetadataPanel({ item, disabled, onChange }) {
    const [open, setOpen] = useState(false)
    const metadata = item.metadata || null
    const canWritePhoneTags = item.format === 'mp4' || item.format === 'mov'

    const update = (changes) => onChange({ profile: 'standard', ...(metadata || {}), ...changes })

    const setProfile = (profile) => update(profile === 'phone'
        ? { profile, deviceId: metadata?.deviceId || DEFAULT_PHONE_DEVICE_ID }
        : { profile })

    return (
        <div className="border-t border-ae-border">
            <button
                type="button"
                onClick={() => setOpen(!open)}
                className="w-full px-3 py-1.5 flex items-center gap-2 text-xs text-ae-muted hover:text-white hover:bg-white/5 transition-colors"
            >
                {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                <Tags className="w-3 h-3 text-sky-400" />
                <span className="font-semibold">Metadata</span>
                <span className="truncate text-ae-muted/80">{describeMetadata(metadata)}</span>
            </button>

            {open && (
                <div className="px-3 pb-3 pt-1 space-y-3 text-xs">
                    <div className="flex items-center gap-2">
                        <span className="text-ae-muted w-16 shrink-0">Style</span>
                        <select
                            value={metadata?.profile || 'standard'}
                            onChange={(e) => setProfile(e.target.value)}
                            disabled={disabled}
                            className={INPUT_CLASS}
                        >
                            {METADATA_PROFILES.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                        </select>
                        {metadata && (
                            <button
                                type="button"
                                onClick={() => onChange(null)}
                                disabled={disabled}
                                className="shrink-0 p-1 rounded text-ae-muted hover:text-white hover:bg-white/10 disabled:opacity-50"
                                title="Clear all metadata"
                            >
                                <Eraser className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    {metadata?.profile === 'phone' && (
                        <div className="space-y-2 rounded border border-ae-border/70 bg-black/20 p-2">
                            <div className="flex items-center gap-1.5 text-ae-muted font-semibold">
                                <Smartphone className="w-3.5 h-3.5 text-sky-400" />
                                Camera
                            </div>
                            {!canWritePhoneTags && (
                                <p className="text-[10px] text-amber-400">Phone camera tags need MP4 or MOV. WebM gets standard tags instead.</p>
                            )}
                            <select
                                value={metadata.deviceId || DEFAULT_PHONE_DEVICE_ID}
                                onChange={(e) => update({ deviceId: e.target.value })}
                                disabled={disabled}
                                className={INPUT_CLASS}
                            >
                                {PHONE_DEVICES.map(d => <option key={d.id} value={d.id}>{d.make} {d.model}</option>)}
                                <option value="custom">Custom device...</option>
                            </select>
                            {metadata.deviceId === 'custom' && (
                                <div className="grid grid-cols-2 gap-2">
                                    <input value={metadata.make || ''} onChange={(e) => update({ make: e.target.value })} disabled={disabled} placeholder="Make (e.g. Apple)" className={INPUT_CLASS} maxLength={100} />
                                    <input value={metadata.model || ''} onChange={(e) => update({ model: e.target.value })} disabled={disabled} placeholder="Model" className={INPUT_CLASS} maxLength={100} />
                                </div>
                            )}
                            <input
                                value={metadata.software || ''}
                                onChange={(e) => update({ software: e.target.value })}
                                disabled={disabled}
                                placeholder={`Software version (default ${PHONE_DEVICES.find(d => d.id === metadata.deviceId)?.software || 'empty'})`}
                                className={INPUT_CLASS}
                                maxLength={100}
                            />
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={!!metadata.cameraFileName}
                                    onChange={(e) => update({ cameraFileName: e.target.checked })}
                                    disabled={disabled}
                                    className="accent-ae-accent cursor-pointer"
                                />
                                <span className="text-ae-text">Camera-style file name (IMG_1234.{item.format === 'mp4' ? 'MP4' : 'MOV'})</span>
                            </label>
                        </div>
                    )}

                    <div className="space-y-2">
                        {METADATA_TEXT_FIELDS.map(({ id, label, maxLength, multiline, placeholder }) => (
                            <label key={id} className="flex items-start gap-2">
                                <span className="text-ae-muted w-16 shrink-0 pt-1">{label}</span>
                                {multiline ? (
                                    <textarea
                                        value={metadata?.[id] || ''}
                                        onChange={(e) => update({ [id]: e.target.value })}
                                        disabled={disabled}
                                        rows={3}
                                        maxLength={maxLength}
                                        className={`${INPUT_CLASS} resize-y`}
                                    />
                                ) : (
                                    <input
                                        value={metadata?.[id] || ''}
                                        onChange={(e) => update({ [id]: e.target.value })}
                                        disabled={disabled}
                                        maxLength={maxLength}
                                        placeholder={placeholder}
                                        className={INPUT_CLASS}
                                    />
                                )}
                            </label>
                        ))}
                    </div>

                    <label className="flex items-center gap-2">
                        <span className="text-ae-muted w-16 shrink-0 flex items-center gap-1"><CalendarClock className="w-3 h-3" />Recorded</span>
                        <input
                            type="datetime-local"
                            value={metadata?.creationDate || ''}
                            onChange={(e) => update({ creationDate: e.target.value })}
                            disabled={disabled}
                            className={INPUT_CLASS}
                            title="Leave empty to use the time of the render"
                        />
                    </label>

                    <div className="flex items-center gap-2">
                        <span className="text-ae-muted w-16 shrink-0 flex items-center gap-1"><MapPin className="w-3 h-3" />Location</span>
                        <input type="number" step="0.0001" min="-90" max="90" value={metadata?.latitude ?? ''} onChange={(e) => update({ latitude: e.target.value })} disabled={disabled} placeholder="Latitude" className={INPUT_CLASS} />
                        <input type="number" step="0.0001" min="-180" max="180" value={metadata?.longitude ?? ''} onChange={(e) => update({ longitude: e.target.value })} disabled={disabled} placeholder="Longitude" className={INPUT_CLASS} />
                        <input type="number" step="1" value={metadata?.altitude ?? ''} onChange={(e) => update({ altitude: e.target.value })} disabled={disabled} placeholder="Alt (m)" className={INPUT_CLASS} />
                    </div>
                </div>
            )}
        </div>
    )
}
