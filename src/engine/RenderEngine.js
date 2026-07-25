import { getInterpolatedTransform } from '../utils/interpolation';
import { getAllEffects } from '../text-effects';

export default class RenderEngine {
  constructor(canvas, getState) {
    this.canvas = canvas;
    this.getState = getState;
    this.animationFrameId = null;
    this.mediaElements = new Map();
    this.isRunning = false;

    // Track previous state for dirty checking
    this.prevTime = null;
    this.prevAssets = null;
    this.prevCompId = null;
    this.prevIsPlaying = null;
    this.prevShowAlpha = null;

    // Attach to window as requested by RenderModal
    window.__mediaElements = this.mediaElements;

    this.render = this.render.bind(this);
  }

  start() {
    if (!this.isRunning) {
      this.isRunning = true;
      this.render();
    }
  }

  stop() {
    this.isRunning = false;
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    // Pause all media elements
    this.mediaElements.forEach((mediaEl) => {
      if (typeof mediaEl.pause === 'function' && !mediaEl.paused) {
        mediaEl.pause();
      }
    });
  }

  forceRender() {
    this.prevTime = null; // Bypass dirty check
    this.drawFrame();
  }

  render() {
    if (!this.isRunning) return;

    const state = this.getState();

    // Dirty check: only render if something meaningful changed
    const isDirty =
      state.currentTime !== this.prevTime ||
      state.assets !== this.prevAssets ||
      state.activeCompositionId !== this.prevCompId ||
      state.isPlaying !== this.prevIsPlaying ||
      state.showAlpha !== this.prevShowAlpha;

    if (isDirty) {
      this.drawFrame(state);

      this.prevTime = state.currentTime;
      this.prevAssets = state.assets;
      this.prevCompId = state.activeCompositionId;
      this.prevIsPlaying = state.isPlaying;
      this.prevShowAlpha = state.showAlpha;
    }

    this.animationFrameId = requestAnimationFrame(this.render);
  }

  drawFrame(state = this.getState()) {
    const { assets, activeCompositionId, currentTime, isPlaying, showAlpha } = state;
    if (!activeCompositionId) return;

    const currentComp = assets.find((a) => a.id === activeCompositionId);
    if (!currentComp) return;

    // Engine is responsible for matching canvas dimensions to the active comp
    const compW = currentComp.width || 1920;
    const compH = currentComp.height || 1080;
    if (this.canvas.width !== compW) this.canvas.width = compW;
    if (this.canvas.height !== compH) this.canvas.height = compH;

    const ctx = this.canvas.getContext('2d');
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    if (!showAlpha) {
      ctx.fillStyle = currentComp.bgColor || '#000000';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    let renderDepth = 0;
    const usedMediaIds = new Set();

    const drawComposition = (compId, timeOffset) => {
      if (renderDepth > 10) return;
      renderDepth++;
      const comp = assets.find((a) => a.id === compId);
      if (!comp || comp.type !== 'composition') {
        renderDepth--;
        return;
      }

      const tracks = comp.tracks || [];

      // Helper to recursively resolve parent transforms
      const resolveAbsoluteTransform = (trackId, localTimeOffset, visited = new Set()) => {
        const track = tracks.find((t) => t.id === trackId);
        if (!track) return getInterpolatedTransform({}, localTimeOffset);
        const local = getInterpolatedTransform(track.transform, localTimeOffset);

        if (!track.parentId || visited.has(track.parentId)) return local;
        visited.add(track.id);

        const parentAbsolute = resolveAbsoluteTransform(track.parentId, localTimeOffset, visited);

        let pScale = parentAbsolute.scale ?? [100, 100];
        if (typeof pScale === 'number') pScale = [pScale, pScale];
        let lScale = local.scale ?? [100, 100];
        if (typeof lScale === 'number') lScale = [lScale, lScale];

        return {
          ...local,
          position: [
            (parentAbsolute.position?.[0] ?? 0) + (local.position?.[0] ?? 0) - (comp.width / 2 || 960),
            (parentAbsolute.position?.[1] ?? 0) + (local.position?.[1] ?? 0) - (comp.height / 2 || 540),
          ],
          rotation: (parentAbsolute.rotation ?? 0) + (local.rotation ?? 0),
          scale: [(pScale[0] / 100) * lScale[0], (pScale[1] / 100) * lScale[1]],
          opacity: ((parentAbsolute.opacity ?? 100) / 100) * (local.opacity ?? 100),
        };
      };

      for (let i = tracks.length - 1; i >= 0; i--) {
        const track = tracks[i];
        const clip = track.clips?.find(
          (c) => timeOffset >= c.start && timeOffset < c.start + c.duration
        );
        if (!clip) continue;

        const asset = assets.find((a) => a.id === clip.assetId);
        const transform = resolveAbsoluteTransform(track.id, timeOffset);
        const opacity = (transform.opacity ?? 100) / 100;

        let mediaEl = null;
        let w = track.width || comp.width || 400;
        let h = track.height || comp.height || 300;
        let isVideoReady = false;
        let isImageReady = false;

        if (asset && asset.type === 'solid') {
          w = asset.width || comp.width || 1920;
          h = asset.height || comp.height || 1080;
        } else if (clip.isSolid) {
          w = clip.solidWidth || comp.width || 1920;
          h = clip.solidHeight || comp.height || 1080;
        } else if (asset && asset.type === 'composition') {
          w = asset.width || 1920;
          h = asset.height || 1080;
        }

        if (asset) {
          mediaEl = this.mediaElements.get(asset.id);
          if (!mediaEl) {
            if (asset.type === 'video') {
              mediaEl = document.createElement('video');
              mediaEl.src = asset.url;
              mediaEl.muted = track.audioEnabled === false;
              mediaEl.playsInline = true;
              mediaEl.preload = 'auto';
              mediaEl.load();
            } else if (asset.type === 'audio') {
              mediaEl = new Audio();
              mediaEl.src = asset.url;
              mediaEl.muted = track.audioEnabled === false;
              mediaEl.preload = 'auto';
              mediaEl.load();
            } else if (asset.type === 'image') {
              mediaEl = new Image();
              mediaEl.src = asset.url;
            }
            if (mediaEl) this.mediaElements.set(asset.id, mediaEl);
          }

          if (asset.type === 'video' && mediaEl && mediaEl.readyState >= 2) isVideoReady = true;
          if (asset.type === 'image' && mediaEl && mediaEl.complete && mediaEl.naturalWidth > 0)
            isImageReady = true;

          if (asset.type === 'solid' || clip?.isSolid) {
            w = clip?.solidWidth || w;
            h = clip?.solidHeight || h;
          } else if (asset.type === 'composition') {
            w = asset.width || w;
            h = asset.height || h;
          } else {
            w = mediaEl?.naturalWidth || mediaEl?.videoWidth || asset.width || w;
            h = mediaEl?.naturalHeight || mediaEl?.videoHeight || asset.height || h;
          }

          if (mediaEl && (asset.type === 'video' || asset.type === 'audio')) {
            usedMediaIds.add(asset.id);
            mediaEl.muted = track.audioEnabled === false;
            // Audio volume from transform, default 100
            const vol =
              transform.volume !== undefined
                ? Math.max(0, Math.min(100, transform.volume)) / 100
                : 1;
            if (mediaEl.volume !== vol) mediaEl.volume = vol;

            const targetTime = timeOffset - clip.start + (clip.sourceOffset || 0);
            const drift = Math.abs(mediaEl.currentTime - targetTime);
            // Only seek if drift is large (during playback) or if paused and the target time changed
            if (drift > (isPlaying ? 0.25 : 0.01)) {
              if (mediaEl._lastTargetTime !== targetTime) {
                mediaEl.currentTime = targetTime;
                mediaEl._lastTargetTime = targetTime;
              }
            }
            if (isPlaying && mediaEl.paused) mediaEl.play().catch(() => {});
            else if (!isPlaying && !mediaEl.paused) mediaEl.pause();
          }
        }

        ctx.save();
        const blendMode = track.blendMode || 'source-over';
        ctx.globalCompositeOperation = blendMode;

        let renderedWithBlur = false;
        if (track.motionBlur && isPlaying) {
          const blurDuration = 1 / (comp.fps || 30);
          const shutterSamples = 8;

          // Only blur if the layer is actually moving
          if (timeOffset > 0) {
            const tA = resolveAbsoluteTransform(
              track.id,
              Math.max(0, timeOffset - blurDuration / 2)
            );
            const tB = resolveAbsoluteTransform(track.id, timeOffset + blurDuration / 2);
            let sA = tA.scale ?? [100, 100];
            if (typeof sA === 'number') sA = [sA, sA];
            let sB = tB.scale ?? [100, 100];
            if (typeof sB === 'number') sB = [sB, sB];
            const isMoving =
              Math.abs((tA.position?.[0] ?? 0) - (tB.position?.[0] ?? 0)) > 0.1 ||
              Math.abs((tA.position?.[1] ?? 0) - (tB.position?.[1] ?? 0)) > 0.1 ||
              Math.abs(sA[0] - sB[0]) > 0.1 ||
              Math.abs(sA[1] - sB[1]) > 0.1 ||
              Math.abs((tA.rotation ?? 0) - (tB.rotation ?? 0)) > 0.1;

            if (isMoving) {
              renderedWithBlur = true;
              for (let s = 1; s <= shutterSamples; s++) {
                const phaseOffset = s / shutterSamples - 0.5;
                const blurTime = Math.max(0, timeOffset + phaseOffset * blurDuration);

                const bTrans = resolveAbsoluteTransform(track.id, blurTime);
                const bx = bTrans.position?.[0] ?? comp.width / 2;
                const by = bTrans.position?.[1] ?? comp.height / 2;

                let bSc = bTrans.scale ?? [100, 100];
                if (typeof bSc === 'number') bSc = [bSc, bSc];
                const bScaleX = bSc[0] / 100;
                const bScaleY = bSc[1] / 100;

                const bRot = ((bTrans.rotation ?? 0) * Math.PI) / 180;

                ctx.save();
                ctx.globalAlpha = opacity * (2.5 / shutterSamples);
                ctx.translate(bx, by);
                ctx.rotate(bRot);
                ctx.scale(bScaleX, bScaleY);

                try {
                  if (clip.isSolid || track.type === 'solid') {
                    ctx.fillStyle = clip.solidColor || track.color || '#2D8CFF';
                    ctx.fillRect(-w / 2, -h / 2, w, h);
                  } else if (!asset) {
                    ctx.fillStyle = track.color || '#2D8CFF';
                    ctx.fillRect(-w / 2, -h / 2, w, h);
                  } else if (asset.type === 'composition') {
                    ctx.translate(-w / 2, -h / 2);
                    drawComposition(asset.id, blurTime - clip.start);
                  } else if (isVideoReady || isImageReady) {
                    ctx.drawImage(mediaEl, -w / 2, -h / 2, w, h);
                  }
                } catch (e) {}
                ctx.restore();
              }
            }
          }
        }

        if (!renderedWithBlur) {
          const x = transform.position?.[0] ?? comp.width / 2;
          const y = transform.position?.[1] ?? comp.height / 2;

          let sc = transform.scale ?? [100, 100];
          if (typeof sc === 'number') sc = [sc, sc];
          const scaleX = sc[0] / 100;
          const scaleY = sc[1] / 100;

          const rotation = ((transform.rotation ?? 0) * Math.PI) / 180;

          ctx.globalAlpha = opacity;
          ctx.translate(x, y);
          ctx.rotate(rotation);
          ctx.scale(scaleX, scaleY);

          if (track.type === 'adjustment' || clip.isAdjustment) {
            // Adjustment layers are invisible
          } else if (track.type === 'null' || clip.isNull) {
            // Null layers are invisible
          } else if (track.type === 'camera' || clip.isCamera) {
            // Cameras are invisible
          } else if (track.visible !== false) {
            let drawn = false;
            try {
              if (asset && (asset.type === 'video' || asset.type === 'image')) {
                ctx.save(); // Isolate clip() region
                ctx.beginPath();
                ctx.rect(-w / 2, -h / 2, w, h);
                ctx.clip();
                if (asset.type === 'video' && isVideoReady) {
                  ctx.drawImage(mediaEl, -w / 2, -h / 2, w, h);
                  drawn = true;
                } else if (asset.type === 'image' && isImageReady) {
                  ctx.drawImage(mediaEl, -w / 2, -h / 2, w, h);
                  drawn = true;
                }
                ctx.restore(); // Release clip() region
              } else if (clip.isSolid || track.type === 'solid') {
                ctx.fillStyle = clip.solidColor || track.color || '#ffffff';
                ctx.fillRect(-w / 2, -h / 2, w, h);
                drawn = true;
              } else if (track.type === 'text') {
                const opts = track.textOptions;
                if (opts && opts.text) {
                  ctx.font = `${opts.fontSize}px ${opts.fontFamily}`;
                  ctx.fillStyle = opts.fillColor;
                  ctx.textAlign = 'center';
                  ctx.textBaseline = 'middle';

                  const text = opts.text;
                  const chars = text.split('');

                  let totalWidth = 0;
                  const charWidths = [];
                  chars.forEach((char) => {
                    const m = ctx.measureText(char).width;
                    charWidths.push(m);
                    totalWidth += m + (opts.tracking || 0);
                  });
                  if (chars.length > 0) totalWidth -= opts.tracking || 0;

                  let startX = -totalWidth / 2;

                  chars.forEach((char, i) => {
                    ctx.save();
                    let cx = startX + charWidths[i] / 2;
                    let cy = 0;
                    let copacity = 1;

                    if (track.effects) {
                      track.effects.forEach((effect) => {
                        const plugin = getAllEffects().find((fx) => fx.id === effect.id);
                        if (plugin && plugin.applyEffect) {
                          const controls = {};
                          effect.controls.forEach((ctrl) => {
                            const key = `effect_${effect.instanceId}_${ctrl.id}`;
                            controls[ctrl.id] = transform[key] ?? ctrl.default;
                          });
                          const res = plugin.applyEffect({
                            charIndex: i,
                            time: timeOffset,
                            controls,
                          });
                          if (res.yOffset) cy += res.yOffset;
                          if (res.xOffset) cx += res.xOffset;
                          if (res.opacity !== undefined) {
                            copacity *= res.opacity > 1 ? res.opacity / 100 : res.opacity;
                          }
                        }
                      });
                    }

                    ctx.translate(cx, cy);
                    ctx.globalAlpha *= copacity;
                    ctx.fillText(char, 0, 0);
                    ctx.restore();

                    startX += charWidths[i] + (opts.tracking || 0);
                  });
                }
                drawn = true;
              } else if (!asset) {
                ctx.fillStyle = track.color || '#2D8CFF';
                ctx.fillRect(-w / 2, -h / 2, w, h);
                drawn = true;
              } else if (asset?.type === 'composition') {
                ctx.translate(-w / 2, -h / 2);
                drawComposition(asset.id, timeOffset - clip.start);
                drawn = true;
              }
            } catch (e) {
              drawn = false;
            }

            if (!drawn && asset && asset.type !== 'audio' && asset.type !== 'composition') {
              ctx.fillStyle = 'rgba(80, 80, 80, 0.8)';
              ctx.fillRect(-w / 2, -h / 2, w, h);
              ctx.strokeStyle = '#fff';
              ctx.strokeRect(-w / 2, -h / 2, w, h);
              ctx.fillStyle = '#fff';
              ctx.font = '14px Arial';
              ctx.textAlign = 'center';
              ctx.fillText(asset.name + ' (Loading...)', 0, 0);
            }
          }
        }
        ctx.restore();
      }
      renderDepth--;
    };

    drawComposition(currentComp.id, currentTime);

    // Pause any media elements that weren't drawn in this frame (e.g. clip ended or cut)
    this.mediaElements.forEach((mediaEl, assetId) => {
      if (!usedMediaIds.has(assetId) && typeof mediaEl.pause === 'function' && !mediaEl.paused) {
        mediaEl.pause();
      }
    });
  }
}
