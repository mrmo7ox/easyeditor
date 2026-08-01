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
      state.showAlpha !== this.prevShowAlpha ||
      state.exportAlpha !== this.prevExportAlpha ||
      state.isExporting !== this.prevIsExporting;

    if (isDirty) {
      this.drawFrame(state);

      this.prevTime = state.currentTime;
      this.prevAssets = state.assets;
      this.prevCompId = state.activeCompositionId;
      this.prevIsPlaying = state.isPlaying;
      this.prevShowAlpha = state.showAlpha;
      this.prevExportAlpha = state.exportAlpha;
      this.prevIsExporting = state.isExporting;
    }

    this.animationFrameId = requestAnimationFrame(this.render);
  }

  drawFrame(state = this.getState()) {
    const { assets, activeCompositionId, currentTime, isPlaying, showAlpha, isExporting, exportAlpha } = state;
    if (!activeCompositionId) return;

    const currentComp = assets.find((a) => a.id === activeCompositionId);
    if (!currentComp) return;

    // Engine is responsible for matching canvas dimensions to the active comp
    const compW = currentComp.width || 1920;
    const compH = currentComp.height || 1080;
    const dpr = Math.max(2, window.devicePixelRatio || 1);
    const targetW = compW * dpr;
    const targetH = compH * dpr;

    if (this.canvas.width !== targetW) this.canvas.width = targetW;
    if (this.canvas.height !== targetH) this.canvas.height = targetH;

    const ctx = this.canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.clearRect(0, 0, compW, compH);

    const isTransparent = showAlpha || (isExporting && exportAlpha !== false);
    if (!isTransparent) {
      ctx.fillStyle = currentComp.bgColor || '#000000';
      ctx.fillRect(0, 0, compW, compH);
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

        // Skip hidden layers entirely — no rendering, no audio
        if (track.visible === false) continue;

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
            
            // Apply layer masks
            if (track.masks && track.masks.length > 0) {
              ctx.beginPath();
              track.masks.forEach(mask => {
                 if (mask.type === 'rect') {
                     if (mask.roundness) {
                         ctx.roundRect(mask.x - mask.width/2, mask.y - mask.height/2, mask.width, mask.height, mask.roundness);
                     } else {
                         ctx.rect(mask.x - mask.width/2, mask.y - mask.height/2, mask.width, mask.height);
                     }
                 } else if (mask.type === 'ellipse') {
                     ctx.ellipse(mask.x, mask.y, mask.rx, mask.ry, 0, 0, Math.PI * 2);
                 } else if (mask.type === 'path' && mask.points && mask.points.length > 0) {
                     ctx.moveTo(mask.points[0].x, mask.points[0].y);
                     for (let j = 1; j < mask.points.length; j++) {
                         const pt = mask.points[j];
                         const prev = mask.points[j-1];
                         if (pt.handleIn && prev.handleOut) {
                             ctx.bezierCurveTo(prev.x + prev.handleOut.x, prev.y + prev.handleOut.y, pt.x + pt.handleIn.x, pt.y + pt.handleIn.y, pt.x, pt.y);
                         } else {
                             ctx.lineTo(pt.x, pt.y);
                         }
                     }
                     if (mask.closed) {
                         const pt = mask.points[0];
                         const prev = mask.points[mask.points.length - 1];
                         if (pt.handleIn && prev.handleOut) {
                             ctx.bezierCurveTo(prev.x + prev.handleOut.x, prev.y + prev.handleOut.y, pt.x + pt.handleIn.x, pt.y + pt.handleIn.y, pt.x, pt.y);
                         } else {
                             ctx.closePath();
                         }
                     }
                 }
              });
              ctx.clip();
            }

            let drawn = false;
            try {
              if (asset && (asset.type === 'video' || asset.type === 'image')) {
                ctx.save(); // Isolate clip() region for video/image boundaries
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
              } else if (clip.isShape || track.type === 'shape') {
                const paths = clip.paths || [];
                if (paths.length > 0) {
                    ctx.beginPath();
                    paths.forEach(path => {
                        if (path.type === 'rect') {
                            if (path.roundness) {
                                ctx.roundRect(path.x - path.width/2, path.y - path.height/2, path.width, path.height, path.roundness);
                            } else {
                                ctx.rect(path.x - path.width/2, path.y - path.height/2, path.width, path.height);
                            }
                        } else if (path.type === 'ellipse') {
                            ctx.ellipse(path.x, path.y, path.rx, path.ry, 0, 0, Math.PI * 2);
                        } else if (path.type === 'path' && path.points && path.points.length > 0) {
                            ctx.moveTo(path.points[0].x, path.points[0].y);
                            for (let j = 1; j < path.points.length; j++) {
                                const pt = path.points[j];
                                const prev = path.points[j-1];
                                if (pt.handleIn && prev.handleOut) {
                                    ctx.bezierCurveTo(prev.x + prev.handleOut.x, prev.y + prev.handleOut.y, pt.x + pt.handleIn.x, pt.y + pt.handleIn.y, pt.x, pt.y);
                                } else {
                                    ctx.lineTo(pt.x, pt.y);
                                }
                            }
                            if (path.closed) {
                                const pt = path.points[0];
                                const prev = path.points[path.points.length - 1];
                                if (pt.handleIn && prev.handleOut) {
                                    ctx.bezierCurveTo(prev.x + prev.handleOut.x, prev.y + prev.handleOut.y, pt.x + pt.handleIn.x, pt.y + pt.handleIn.y, pt.x, pt.y);
                                } else {
                                    ctx.closePath();
                                }
                            }
                        }
                    });
                    
                    if (clip.fill) {
                        ctx.fillStyle = clip.fill;
                        ctx.fill();
                    }
                    if (clip.strokeWidth > 0 && clip.stroke) {
                        ctx.strokeStyle = clip.stroke;
                        ctx.lineWidth = clip.strokeWidth;
                        ctx.stroke();
                    }
                }
                drawn = true;
              } else if (track.type === 'text') {
                const opts = track.textOptions;
                if (opts && opts.text) {
                  const currentFontSize = transform.fontSize !== undefined ? transform.fontSize : (opts.fontSize || 100);
                  const currentTracking = transform.tracking !== undefined ? transform.tracking : (opts.tracking || 0);
                  const currentStrokeWidth = transform.strokeWidth !== undefined ? transform.strokeWidth : (opts.strokeWidth || 0);

                  // After Effects Range Selector Parameters
                  const rangeStart = transform.rangeStart ?? 0;
                  const rangeEnd = transform.rangeEnd ?? 100;
                  const rangeOffset = transform.rangeOffset ?? 0;
                  const rangeSmoothness = Math.max(1, transform.rangeSmoothness ?? 100);

                  const rStart = Math.min(rangeStart, rangeEnd) + rangeOffset;
                  const rEnd = Math.max(rangeStart, rangeEnd) + rangeOffset;

                  const animCharOffsetX = transform.charOffsetX ?? 0;
                  const animCharOffsetY = transform.charOffsetY ?? 0;
                  const animCharScaleX = transform.charScaleX ?? (transform.charScale ?? 1);
                  const animCharScaleY = transform.charScaleY ?? (transform.charScale ?? 1);
                  const animCharRotation = transform.charRotation ?? 0;
                  const animCharOpacity = transform.charOpacity ?? 100;

                  const textSkew = transform.textSkew ?? 0;
                  const textBlur = transform.textBlur ?? 0;

                  const fontWeight = opts.fontWeight || 'normal';
                  ctx.font = `${fontWeight} ${currentFontSize}px ${opts.fontFamily}`;
                  ctx.fillStyle = opts.fillColor;
                  ctx.textAlign = 'center';
                  ctx.textBaseline = 'middle';

                  if (textBlur > 0) {
                    ctx.filter = `blur(${textBlur}px)`;
                  }

                  if (opts.shadowEnabled) {
                    ctx.shadowColor = opts.shadowColor || 'rgba(0, 0, 0, 0.8)';
                    ctx.shadowBlur = opts.shadowBlur ?? 8;
                    ctx.shadowOffsetX = opts.shadowOffsetX ?? 2;
                    ctx.shadowOffsetY = opts.shadowOffsetY ?? 2;
                  } else {
                    ctx.shadowColor = 'transparent';
                    ctx.shadowBlur = 0;
                    ctx.shadowOffsetX = 0;
                    ctx.shadowOffsetY = 0;
                  }

                  let text = opts.text;
                  if (opts.textTransform === 'uppercase') text = text.toUpperCase();
                  else if (opts.textTransform === 'lowercase') text = text.toLowerCase();
                  else if (opts.textTransform === 'capitalize') text = text.replace(/\b\w/g, l => l.toUpperCase());

                  const chars = text.split('');

                  let totalWidth = 0;
                  const charWidths = [];
                  chars.forEach((char) => {
                    const m = ctx.measureText(char).width;
                    charWidths.push(m);
                    totalWidth += m + currentTracking;
                  });
                  if (chars.length > 0) totalWidth -= currentTracking;

                  let startX = -totalWidth / 2;

                  chars.forEach((char, i) => {
                    ctx.save();
                    let cx = startX + charWidths[i] / 2;
                    let cy = 0;
                    let copacity = 1;
                    let cscaleX = 1;
                    let cscaleY = 1;
                    let crotation = 0;

                    // Calculate character position in string (0 to 100%)
                    const charPos = chars.length > 1 ? (i / (chars.length - 1)) * 100 : 0;

                    // After Effects Range Selector weight calculation
                    let rangeWeight = 0;
                    if (rStart === rEnd) {
                      rangeWeight = charPos <= rStart ? 1 : 0;
                    } else if (charPos >= rStart && charPos <= rEnd) {
                      rangeWeight = 1;
                    } else if (charPos < rStart) {
                      const dist = rStart - charPos;
                      rangeWeight = Math.max(0, 1 - dist / rangeSmoothness);
                    } else if (charPos > rEnd) {
                      const dist = charPos - rEnd;
                      rangeWeight = Math.max(0, 1 - dist / rangeSmoothness);
                    }

                    // Apply character animators modulated by Range Selector weight
                    if (animCharOffsetX) cx += Number(animCharOffsetX) * rangeWeight;
                    if (animCharOffsetY) cy += Number(animCharOffsetY) * rangeWeight;
                    if (animCharScaleX !== 1) cscaleX *= 1 + (Number(animCharScaleX) - 1) * rangeWeight;
                    if (animCharScaleY !== 1) cscaleY *= 1 + (Number(animCharScaleY) - 1) * rangeWeight;
                    if (animCharRotation) crotation += ((Number(animCharRotation) * Math.PI) / 180) * rangeWeight;
                    if (animCharOpacity !== 100) {
                      const targetOp = Math.max(0, Math.min(100, Number(animCharOpacity))) / 100;
                      copacity *= 1 - (1 - targetOp) * rangeWeight;
                    }

                    if (textSkew !== 0) {
                      ctx.transform(1, 0, Math.tan((textSkew * Math.PI) / 180), 1, 0, 0);
                    }

                    if (track.effects) {
                      const clipTime = timeOffset - clip.start;
                      const clipDuration = clip.duration;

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
                            totalChars: chars.length,
                            time: clipTime,
                            clipDuration: clipDuration,
                            controls,
                          }) || {};
                          if (res.yOffset) cy += res.yOffset;
                          if (res.xOffset) cx += res.xOffset;
                          if (res.opacity !== undefined) {
                            copacity *= res.opacity > 1 ? res.opacity / 100 : res.opacity;
                          }
                          if (res.scale !== undefined) {
                            cscaleX *= res.scale;
                            cscaleY *= res.scale;
                          }
                          if (res.scaleX !== undefined) cscaleX *= res.scaleX;
                          if (res.scaleY !== undefined) cscaleY *= res.scaleY;
                          if (res.rotation !== undefined) crotation += (res.rotation * Math.PI) / 180;
                        }
                      });
                    }

                    // Per-character overrides from Character Panel
                    if (opts.charOverrides && opts.charOverrides[i]) {
                      const ov = opts.charOverrides[i];
                      if (ov.xOffset) cx += Number(ov.xOffset);
                      if (ov.yOffset) cy += Number(ov.yOffset);
                      if (ov.opacity !== undefined) copacity *= ov.opacity > 1 ? ov.opacity / 100 : ov.opacity;
                      if (ov.scale !== undefined) {
                        cscaleX *= Number(ov.scale);
                        cscaleY *= Number(ov.scale);
                      }
                      if (ov.rotation !== undefined) crotation += (Number(ov.rotation) * Math.PI) / 180;
                      if (ov.fillColor) ctx.fillStyle = ov.fillColor;
                    }

                    ctx.translate(cx, cy);
                    if (crotation) ctx.rotate(crotation);
                    if (cscaleX !== 1 || cscaleY !== 1) ctx.scale(cscaleX, cscaleY);
                    ctx.globalAlpha *= Math.max(0, Math.min(1, copacity));

                    const drawStrokeWidth = currentStrokeWidth || opts.strokeWidth;
                    if (opts.strokeEnabled && drawStrokeWidth) {
                      ctx.strokeStyle = opts.strokeColor || '#000000';
                      ctx.lineWidth = drawStrokeWidth;
                      ctx.strokeText(char, 0, 0);
                    }

                    ctx.fillText(char, 0, 0);
                    ctx.restore();

                    startX += charWidths[i] + currentTracking;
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
    ctx.restore();

    // Pause any media elements that weren't drawn in this frame (e.g. clip ended or cut)
    this.mediaElements.forEach((mediaEl, assetId) => {
      if (!usedMediaIds.has(assetId) && typeof mediaEl.pause === 'function' && !mediaEl.paused) {
        mediaEl.pause();
      }
    });
  }
}
