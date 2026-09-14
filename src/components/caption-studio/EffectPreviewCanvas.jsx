import React, { useRef, useEffect, useState } from 'react'
import { getEffectById } from '../../text-effects'
import { getVisualCharClusters } from '../../utils/arabicShaper'
import { Play, Pause, RotateCcw } from 'lucide-react'

export default function EffectPreviewCanvas({ 
    effectIds = [], 
    sampleText = 'Caption Animation', 
    textOptions = {},
    speedMultiplier = 1,
    controlsOverride = {}
}) {
    const canvasRef = useRef(null)
    const [isPlaying, setIsPlaying] = useState(true)
    const [previewTime, setPreviewTime] = useState(0)
    const baseDuration = 2.5
    const duration = Math.max(0.5, baseDuration / (speedMultiplier || 1))

    useEffect(() => {
        let animationFrameId
        let lastTimestamp = performance.now()

        const loop = (now) => {
            const dt = (now - lastTimestamp) / 1000
            lastTimestamp = now

            if (isPlaying) {
                setPreviewTime(prev => {
                    const next = prev + dt
                    return next >= duration ? 0 : next
                })
            }

            animationFrameId = requestAnimationFrame(loop)
        }

        animationFrameId = requestAnimationFrame(loop)
        return () => cancelAnimationFrame(animationFrameId)
    }, [isPlaying, duration])

    useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext('2d')
        if (!ctx) return

        const dpr = window.devicePixelRatio || 1
        const width = canvas.clientWidth
        const height = canvas.clientHeight
        canvas.width = width * dpr
        canvas.height = height * dpr
        ctx.scale(dpr, dpr)

        ctx.clearRect(0, 0, width, height)

        const fontSize = textOptions.fontSize || 32
        const fontFamily = textOptions.fontFamily || 'Montserrat, Arial, sans-serif'
        const fontWeight = textOptions.fontWeight || 'bold'
        const fillColor = textOptions.fillColor || '#ffffff'
        const strokeColor = textOptions.strokeColor || '#000000'
        const strokeWidth = textOptions.strokeWidth || 3
        const strokeEnabled = textOptions.strokeEnabled !== false
        const shadowEnabled = textOptions.shadowEnabled !== false
        const shadowBlur = textOptions.shadowBlur || 8
        const shadowColor = textOptions.shadowColor || 'rgba(0,0,0,0.8)'

        ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'

        const chars = getVisualCharClusters(sampleText || 'Caption Animation')
        const totalChars = chars.length
        const letterSpacing = 2
        const charMetrics = []
        let totalTextWidth = 0

        for (let i = 0; i < totalChars; i++) {
            const w = ctx.measureText(chars[i]).width
            charMetrics.push(w)
            totalTextWidth += w + (i < totalChars - 1 ? letterSpacing : 0)
        }

        const startX = (width - totalTextWidth) / 2
        const centerY = height / 2

        const plugins = effectIds.map(id => getEffectById(id)).filter(Boolean)
        const effectiveTime = previewTime * (speedMultiplier || 1)

        let runningX = startX
        for (let i = 0; i < totalChars; i++) {
            const char = chars[i]
            const charWidth = charMetrics[i]
            const charCenterX = runningX + charWidth / 2

            let cx = charCenterX
            let cy = centerY
            let cscaleX = 1
            let cscaleY = 1
            let crotation = 0
            let copacity = 1

            plugins.forEach(plugin => {
                if (plugin && plugin.applyEffect) {
                    const controls = {}
                    if (plugin.controls) {
                        plugin.controls.forEach(ctrl => {
                            controls[ctrl.id] = controlsOverride[ctrl.id] ?? ctrl.default
                        })
                    }
                    const res = plugin.applyEffect({
                        charIndex: i,
                        totalChars: totalChars,
                        time: effectiveTime,
                        clipDuration: baseDuration,
                        controls
                    }) || {}

                    if (res.yOffset) cy += res.yOffset
                    if (res.xOffset) cx += res.xOffset
                    if (res.opacity !== undefined) {
                        copacity *= res.opacity > 1 ? res.opacity / 100 : res.opacity
                    }
                    if (res.scale !== undefined) {
                        cscaleX *= res.scale
                        cscaleY *= res.scale
                    }
                    if (res.scaleX !== undefined) cscaleX *= res.scaleX
                    if (res.scaleY !== undefined) cscaleY *= res.scaleY
                    if (res.rotation !== undefined) crotation += (res.rotation * Math.PI) / 180
                }
            })

            ctx.save()
            ctx.translate(cx, cy)
            if (crotation) ctx.rotate(crotation)
            if (cscaleX !== 1 || cscaleY !== 1) ctx.scale(cscaleX, cscaleY)
            ctx.globalAlpha = Math.max(0, Math.min(1, copacity))

            if (shadowEnabled) {
                ctx.shadowColor = shadowColor
                ctx.shadowBlur = shadowBlur
                ctx.shadowOffsetX = 0
                ctx.shadowOffsetY = 2
            }

            if (strokeEnabled && strokeWidth > 0) {
                ctx.strokeStyle = strokeColor
                ctx.lineWidth = strokeWidth
                ctx.strokeText(char, 0, 0)
            }

            ctx.fillStyle = fillColor
            ctx.fillText(char, 0, 0)

            ctx.restore()

            runningX += charWidth + letterSpacing
        }
    }, [previewTime, effectIds, sampleText, textOptions, speedMultiplier, controlsOverride])

    return (
        <div className="flex flex-col bg-black/40 border border-ae-border rounded-lg overflow-hidden h-full">
            <div className="relative flex-1 min-h-[140px] bg-gradient-to-b from-[#18181b] to-[#09090b] flex items-center justify-center p-4">
                <canvas ref={canvasRef} className="w-full h-full block" />
                <div className="absolute top-2 right-2 flex items-center gap-1">
                    <span className="font-mono text-[10px] text-ae-muted bg-black/60 px-1.5 py-0.5 rounded border border-white/5">
                        {previewTime.toFixed(2)}s / {duration.toFixed(1)}s ({speedMultiplier}x)
                    </span>
                </div>
            </div>

            <div className="h-9 px-3 bg-ae-surface/80 border-t border-ae-border flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setIsPlaying(!isPlaying)}
                        className="w-6 h-6 rounded flex items-center justify-center text-ae-muted hover:text-white hover:bg-ae-hover transition-colors"
                    >
                        {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                    </button>
                    <button
                        type="button"
                        onClick={() => { setPreviewTime(0); setIsPlaying(true); }}
                        className="w-6 h-6 rounded flex items-center justify-center text-ae-muted hover:text-white hover:bg-ae-hover transition-colors"
                    >
                        <RotateCcw size={12} />
                    </button>
                </div>

                <div className="flex-1 max-w-xs">
                    <input
                        type="range"
                        min="0"
                        max={duration}
                        step="0.01"
                        value={previewTime}
                        onChange={(e) => {
                            setIsPlaying(false)
                            setPreviewTime(parseFloat(e.target.value))
                        }}
                        className="w-full accent-ae-accent h-1"
                    />
                </div>
            </div>
        </div>
    )
}
