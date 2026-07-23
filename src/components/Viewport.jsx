import React, { useEffect, useRef } from 'react'
import useStore from '../store/useStore'
import { getInterpolatedTransform } from '../utils/interpolation'

export default function Viewport() {
  const activeCompositionId = useStore(state => state.activeCompositionId)
  const activeComp = useStore(state => state.assets.find(a => a.id === activeCompositionId))
  const setIsPlaying = useStore(state => state.setIsPlaying)
  const isPlaying = useStore(state => state.isPlaying)
  const setShowCompModal = useStore(state => state.setShowCompModal)
  
  const canvasRef = useRef(null)
  const mediaElementsRef = useRef(new Map())

  useEffect(() => {
    if (!activeComp || !canvasRef.current) return;

    let animationFrameId;
    let renderDepth = 0;

    const render = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        
        const state = useStore.getState();
        const currentAssets = state.assets;
        const currentComp = currentAssets.find(a => a.id === activeComp.id);
        const currentTime = state.currentTime;
        const isPlaying = state.isPlaying;

        if (!currentComp) return;

        const ctx = canvas.getContext('2d');
        ctx.fillStyle = currentComp.bgColor || '#000000';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        renderDepth = 0;

        const drawComposition = (compId, timeOffset) => {
            if (renderDepth > 10) {
                console.warn("Max render depth exceeded. Cyclic composition detected?");
                return;
            }

            const comp = currentAssets.find(a => a.id === compId);
            if (!comp || comp.type !== 'composition') return;

            const tracks = comp.tracks || [];
            for (let i = tracks.length - 1; i >= 0; i--) {
                const track = tracks[i];
                if (!track.visible) continue;

                const clip = track.clips?.find(c => timeOffset >= c.start && timeOffset < c.start + c.duration);
                if (!clip) continue;

                const asset = currentAssets.find(a => a.id === clip.assetId);
                if (!asset) continue;

                const transform = getInterpolatedTransform(track.transform, timeOffset);

                ctx.save();

                const x = transform.position[0] ?? comp.width / 2;
                const y = transform.position[1] ?? comp.height / 2;
                const scale = (transform.scale ?? 100) / 100;
                const rotation = ((transform.rotation ?? 0) * Math.PI) / 180;
                const opacity = (transform.opacity ?? 100) / 100;

                ctx.translate(x, y);
                ctx.rotate(rotation);
                ctx.scale(scale, scale);
                ctx.globalAlpha *= opacity;

                const w = asset.width || (asset.type === 'composition' ? 1920 : 0);
                const h = asset.height || (asset.type === 'composition' ? 1080 : 0);

                if (asset.type === 'composition') {
                    ctx.translate(-w/2, -h/2);
                    renderDepth++;
                    drawComposition(asset.id, timeOffset - clip.start);
                    renderDepth--;
                } else {
                    let mediaEl = mediaElementsRef.current.get(asset.id);
                    if (!mediaEl) {
                        if (asset.type === 'video') {
                            mediaEl = document.createElement('video');
                            mediaEl.src = asset.url;
                            mediaEl.muted = true;
                            mediaEl.playsInline = true;
                            mediaEl.loop = false; // Add explicit loop/play handling later if needed
                        } else if (asset.type === 'image') {
                            mediaEl = new Image();
                            mediaEl.src = asset.url;
                        }
                        if (mediaEl) {
                            mediaElementsRef.current.set(asset.id, mediaEl);
                        }
                    }

                    if (mediaEl) {
                        if (asset.type === 'video') {
                            const targetTime = timeOffset - clip.start;
                            if (Math.abs(mediaEl.currentTime - targetTime) > 0.1 || !isPlaying) {
                                mediaEl.currentTime = targetTime;
                            }
                            if (isPlaying && mediaEl.paused) mediaEl.play().catch(e => console.error(e));
                            else if (!isPlaying && !mediaEl.paused) mediaEl.pause();
                        }

                        try {
                            if (asset.type === 'video' && mediaEl.readyState >= 2) {
                                ctx.drawImage(mediaEl, -w/2, -h/2, w, h);
                            } else if (asset.type === 'image') {
                                ctx.drawImage(mediaEl, -w/2, -h/2, w, h);
                            }
                        } catch (e) {
                            // Ignored
                        }
                    }
                }
                ctx.restore();
            }
        }

        drawComposition(currentComp.id, currentTime);
        
        animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
        if (animationFrameId) {
            cancelAnimationFrame(animationFrameId);
        }
    };
  }, [activeComp?.id]);

  return (
    <div className="flex-1 flex flex-col min-w-0">
        <div className="flex-1 bg-ae-dark relative flex items-center justify-center overflow-hidden">
            
            {!activeComp ? (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="text-center pointer-events-auto">
                      <div className="text-4xl font-bold text-white/80 mb-2">MOTION STUDIO</div>
                      <div className="text-sm text-ae-muted mb-4">No Composition</div>
                      <button 
                        onClick={() => setShowCompModal(true)}
                        className="px-4 py-2 bg-ae-accent hover:bg-ae-blue text-white rounded text-xs transition-colors cursor-pointer"
                      >
                        New Composition
                      </button>
                  </div>
              </div>
            ) : (
              <div className="relative bg-black/50 border border-ae-border shadow-lg flex items-center justify-center overflow-hidden"
                  style={{ width: '100%', height: '100%' }}>
                  
                  {/* Checkerboard background */}
                  <div className="absolute inset-0 opacity-10"
                      style={{ backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)', backgroundSize: '40px 40px' }}>
                  </div>
                  
                  {/* Actual Canvas */}
                  <div className="relative" style={{ 
                      width: '100%', 
                      height: '100%', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center' 
                  }}>
                      <div style={{ 
                          position: 'relative',
                          width: '100%',
                          height: '100%',
                          maxHeight: '100%',
                          maxWidth: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                      }}>
                         <canvas 
                            ref={canvasRef}
                            width={activeComp.width || 1920}
                            height={activeComp.height || 1080}
                            className="bg-black shadow-2xl"
                            style={{
                                maxHeight: '90%',
                                maxWidth: '90%',
                                objectFit: 'contain'
                            }}
                         />
                      </div>
                  </div>
                  
                  {/* Play controls overlay */}
                  <div className="absolute bottom-3 right-3 flex items-center gap-2">
                      <button 
                        className="w-8 h-8 bg-ae-surface/80 rounded flex items-center justify-center text-ae-text hover:bg-ae-hover cursor-pointer"
                        onClick={() => setIsPlaying(!isPlaying)}
                      >
                          {isPlaying ? (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                                  <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                              </svg>
                          ) : (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                                  <path d="M8 5v14l11-7z" />
                              </svg>
                          )}
                      </button>
                  </div>
              </div>
            )}
        </div>
    </div>
  )
}
