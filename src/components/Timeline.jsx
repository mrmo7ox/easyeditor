import React, { useEffect, useRef, useState } from 'react'
import useStore from '../store/useStore'
import ScrubbableInput from './ScrubbableInput'
import { getInterpolatedValue } from '../utils/interpolation'

import InlineGraphEditor from './GraphEditor'

export default function Timeline() {
  const activeCompositionId = useStore(state => state.activeCompositionId)
  const assets = useStore(state => state.assets)
  const activeComp = assets.find(a => a.id === activeCompositionId)
  
  const updateActiveComposition = useStore(state => state.updateActiveComposition)
  const openCompositions = useStore(state => state.openCompositions)
  const setActiveCompositionId = useStore(state => state.setActiveCompositionId)
  const closeComposition = useStore(state => state.closeComposition)
  const zoom = useStore(state => state.zoom)
  const setZoom = useStore(state => state.setZoom)
  const currentTime = useStore(state => state.currentTime)
  const setCurrentTime = useStore(state => state.setCurrentTime)
  const isPlaying = useStore(state => state.isPlaying)
  const setIsPlaying = useStore(state => state.setIsPlaying)
  const tickTime = useStore(state => state.tickTime)
  const setStatusMessage = useStore(state => state.setStatusMessage)
  const selectedClip = useStore(state => state.selectedClip)
  const setSelectedClip = useStore(state => state.setSelectedClip)
  const selectedTrack = useStore(state => state.selectedTrack)
  const setSelectedTrack = useStore(state => state.setSelectedTrack)
  const selectedKeyframes = useStore(state => state.selectedKeyframes)
  const setSelectedKeyframes = useStore(state => state.setSelectedKeyframes)
  const setContextMenu = useStore(state => state.setContextMenu)
  const expandedGraphProps = useStore(state => state.expandedGraphProps)
  const toggleGraphProp = useStore(state => state.toggleGraphProp)
  const setKeyframeEasing = useStore(state => state.setKeyframeEasing)
  const workArea = useStore(state => state.workArea)
  const setWorkArea = useStore(state => state.setWorkArea)
  
  const [marquee, setMarquee] = useState(null)
  const [scrollLeft, setScrollLeft] = useState(0)
  
  const trackAreaRef = useRef(null)
  const rulerRef = useRef(null)
  const headersRef = useRef(null)
  const playheadRef = useRef(null)

  useEffect(() => {
      let req;
      if (isPlaying) {
          const loop = () => {
              tickTime();
              req = requestAnimationFrame(loop);
          }
          req = requestAnimationFrame(loop);
      }
      return () => cancelAnimationFrame(req);
  }, [isPlaying, tickTime])

  const handleWheel = (e) => {
      if (e.altKey) {
          const zoomDelta = e.deltaY < 0 ? 50 : -50;
          setZoom(Math.max(10, Math.min(3000, zoom + zoomDelta)));
      }
  };

  const handleScroll = (e) => {
      const sl = e.target.scrollLeft;
      if (rulerRef.current) rulerRef.current.scrollLeft = sl;
      if (headersRef.current) headersRef.current.scrollTop = e.target.scrollTop;
      if (playheadRef.current) playheadRef.current.style.transform = `translateX(-${sl}px)`;
      setScrollLeft(sl);
  }

  const handleRulerMouseDown = (e) => {
      if (!activeComp) return;
      const rect = rulerRef.current.getBoundingClientRect();
      
      const calculateTime = (evt) => {
          const x = evt.clientX - rect.left + rulerRef.current.scrollLeft;
          const time = Math.min(activeComp.duration, Math.max(0, x / zoom));
          setCurrentTime(time);
      };
      
      calculateTime(e);

      const onMouseMove = (evt) => calculateTime(evt);
      const onMouseUp = () => {
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
      };
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
  }

  const handleWorkAreaInteraction = (e, side) => {
      e.stopPropagation();
      if (!activeComp) return;
      
      const startX = e.clientX;
      const initialStart = workArea[0];
      const initialEnd = workArea[1] > activeComp.duration ? activeComp.duration : workArea[1];
      
      const onMouseMove = (evt) => {
          const dx = evt.clientX - startX;
          const deltaSeconds = dx / zoom;
          
          if (side === 'start') {
              const newStart = Math.min(initialEnd - 0.1, Math.max(0, initialStart + deltaSeconds));
              setWorkArea(newStart, initialEnd);
          } else if (side === 'end') {
              const newEnd = Math.min(activeComp.duration, Math.max(initialStart + 0.1, initialEnd + deltaSeconds));
              setWorkArea(initialStart, newEnd);
          } else if (side === 'move') {
              const duration = initialEnd - initialStart;
              let newStart = initialStart + deltaSeconds;
              let newEnd = initialEnd + deltaSeconds;
              
              if (newStart < 0) {
                  newStart = 0;
                  newEnd = duration;
              }
              if (newEnd > activeComp.duration) {
                  newEnd = activeComp.duration;
                  newStart = activeComp.duration - duration;
              }
              setWorkArea(newStart, newEnd);
          }
      };
      
      const onMouseUp = () => {
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
      };
      
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
  };

  const isCyclic = (targetCompId, droppingAssetId) => {
      if (targetCompId === droppingAssetId) return true;
      const droppingComp = assets.find(a => a.id === droppingAssetId);
      if (!droppingComp || droppingComp.type !== 'composition') return false;
      const checkChildren = (compId) => {
          const comp = assets.find(a => a.id === compId);
          if (!comp || !comp.tracks) return false;
          for (const track of comp.tracks) {
              for (const clip of track.clips || []) {
                  if (clip.assetId === targetCompId) return true;
                  if (checkChildren(clip.assetId)) return true;
              }
          }
          return false;
      }
      return checkChildren(droppingAssetId);
  }

  const handleDrop = (e) => {
      e.preventDefault();
      if (!activeComp) return;
      
      try {
          const data = JSON.parse(e.dataTransfer.getData('application/json'));
          if (data.type === 'asset') {
              const asset = assets.find(a => a.id === data.assetId);
              if (asset && !isCyclic(activeComp.id, asset.id)) {
                  const rect = trackAreaRef.current.getBoundingClientRect();
                  const x = e.clientX - rect.left + trackAreaRef.current.scrollLeft;
                  const startTime = x / zoom;
                  
                  // Smart duration logic
                  let duration = asset.duration || 5;
                  if (asset.type === 'composition' && asset.workArea) {
                      duration = asset.workArea[1] - asset.workArea[0];
                  } else if (asset.type === 'image') {
                      duration = 5; // Default 5 seconds for images on infinite timeline
                  }

                  const newTrack = {
                      id: 't' + Date.now(),
                      name: asset.name,
                      type: asset.type,
                      visible: true,
                      locked: false,
                      expanded: false,
                      transform: { 
                          position: { value: [activeComp.width/2 || 960, activeComp.height/2 || 540], keyframes: [] }, 
                          scale: { value: 100, keyframes: [] }, 
                          rotation: { value: 0, keyframes: [] }, 
                          opacity: { value: 100, keyframes: [] } 
                      },
                      clips: [{
                          id: 'c' + Date.now(),
                          assetId: asset.id,
                          start: Math.max(0, startTime),
                          duration: Math.max(0.1, duration),
                      }]
                  };
                  
                  updateActiveComposition(comp => ({
                      ...comp,
                      tracks: [...(comp.tracks || []), newTrack]
                  }));
                  setStatusMessage(`Added new layer: ${asset.name}`);
              }
          }
      } catch (err) {
          console.error(err);
      }
  }

  const toggleTrackProperty = (trackId, prop) => {
      updateActiveComposition(comp => ({
          ...comp,
          tracks: comp.tracks.map(t => t.id === trackId ? { ...t, [prop]: !t[prop] } : t)
      }));
  }

  const toggleKeyframe = (trackId, propKey) => {
      updateActiveComposition(comp => ({
          ...comp,
          tracks: comp.tracks.map(t => {
              if (t.id === trackId) {
                  const oldProp = t.transform[propKey];
                  const newProp = typeof oldProp === 'number' || Array.isArray(oldProp) 
                                  ? { value: oldProp, keyframes: [] } 
                                  : { ...oldProp };
                  
                  newProp.keyframes = newProp.keyframes || [];
                  const time = currentTime; 
                  const existingIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - time) < 0.01);
                  
                  if (existingIdx >= 0) {
                      newProp.keyframes = newProp.keyframes.filter((_, i) => i !== existingIdx);
                  } else {
                      const valAtTime = getInterpolatedValue(newProp, time);
                      newProp.keyframes = [...newProp.keyframes, {
                          id: 'k' + Date.now(),
                          time: time,
                          value: Array.isArray(valAtTime) ? [...valAtTime] : valAtTime,
                          easing: 'linear'
                      }].sort((a,b) => a.time - b.time);
                  }
                  
                  return { ...t, transform: { ...t.transform, [propKey]: newProp } };
              }
              return t;
          })
      }));
  };

  const updateTrackTransform = (trackId, key, value, idx = null) => {
      updateActiveComposition(comp => ({
          ...comp,
          tracks: comp.tracks.map(t => {
              if (t.id === trackId) {
                  const oldProp = t.transform[key];
                  const newProp = typeof oldProp === 'number' || Array.isArray(oldProp) 
                                  ? { value: oldProp, keyframes: [] } 
                                  : { ...oldProp };
                  
                  newProp.keyframes = newProp.keyframes || [];
                  const time = currentTime;
                  const existingIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - time) < 0.01);

                  let targetObj = newProp;
                  if (existingIdx >= 0) {
                      targetObj = newProp.keyframes[existingIdx];
                  } else if (newProp.keyframes.length > 0) {
                      // Auto-keyframe! Stopwatch is active, but no keyframe here.
                      const interpolated = getInterpolatedValue(newProp, time);
                      const newKf = {
                          id: 'k' + Date.now(),
                          time: time,
                          value: Array.isArray(interpolated) ? [...interpolated] : interpolated,
                          easing: 'linear'
                      };
                      newProp.keyframes.push(newKf);
                      newProp.keyframes.sort((a,b) => a.time - b.time);
                      targetObj = newKf;
                  }

                  if (idx !== null) {
                      targetObj.value = [...(targetObj.value || [0,0])];
                      targetObj.value[idx] = Number(value);
                  } else {
                      targetObj.value = Number(value);
                  }
                  
                  return { ...t, transform: { ...t.transform, [key]: newProp } };
              }
              return t;
          })
      }));
  }

  const handleClipInteraction = (e, track, clip, interactionType) => {
      e.stopPropagation();
      if (track.locked) return;
      setSelectedClip({ trackId: track.id, clipId: clip.id });

      const startX = e.clientX;
      const initialStart = clip.start;
      const initialDuration = clip.duration;
      const secondsPerPixel = 1 / zoom;

      const onMouseMove = (evt) => {
          const deltaX = evt.clientX - startX;
          const deltaSeconds = deltaX * secondsPerPixel;

          updateActiveComposition(comp => ({
              ...comp,
              tracks: comp.tracks.map(t => {
                  if (t.id === track.id) {
                      return {
                          ...t,
                          clips: t.clips.map(c => {
                              if (c.id === clip.id) {
                                  let newStart = c.start;
                                  let newDuration = c.duration;
                                  
                                  if (interactionType === 'move') {
                                      newStart = Math.max(0, initialStart + deltaSeconds);
                                  } else if (interactionType === 'resizeLeft') {
                                      const maxDelta = initialDuration - 0.1; // min duration 0.1s
                                      const appliedDelta = Math.min(deltaSeconds, maxDelta);
                                      newStart = Math.max(0, initialStart + appliedDelta);
                                      newDuration = initialDuration - (newStart - initialStart);
                                  } else if (interactionType === 'resizeRight') {
                                      newDuration = Math.max(0.1, initialDuration + deltaSeconds);
                                  }
                                  
                                  return { ...c, start: newStart, duration: newDuration };
                              }
                              return c;
                          })
                      }
                  }
                  return t;
              })
          }));
      };

      const onMouseUp = () => {
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
  }

  const handleKeyframeInteraction = (e, track, propKey, kf) => {
      e.stopPropagation();
      if (track.locked) return;
      
      // Selection logic
      if (e.shiftKey) {
          const isSelected = selectedKeyframes.some(sk => sk.keyframeId === kf.id);
          if (isSelected) {
              setSelectedKeyframes(selectedKeyframes.filter(sk => sk.keyframeId !== kf.id));
          } else {
              setSelectedKeyframes([...selectedKeyframes, { trackId: track.id, propKey, keyframeId: kf.id }]);
          }
      } else {
          const isAlreadySelected = selectedKeyframes.some(sk => sk.keyframeId === kf.id);
          if (!isAlreadySelected) {
              setSelectedKeyframes([{ trackId: track.id, propKey, keyframeId: kf.id }]);
          }
      }
      
      const startX = e.clientX;
      const initialTime = kf.time;

      const onMouseMove = (evt) => {
          const dx = evt.clientX - startX;
          const newTime = Math.max(0, initialTime + (dx / zoom));
          
          // update keyframe time
          updateActiveComposition(comp => ({
              ...comp,
              tracks: comp.tracks.map(t => {
                  if (t.id === track.id) {
                      const prop = t.transform[propKey];
                      if (prop && prop.keyframes) {
                          const newKeyframes = prop.keyframes.map(k => k.id === kf.id ? { ...k, time: newTime } : k);
                          return {
                              ...t,
                              transform: {
                                  ...t.transform,
                                  [propKey]: { ...prop, keyframes: newKeyframes.sort((a,b) => a.time - b.time) }
                              }
                          };
                      }
                  }
                  return t;
              })
          }));
      };

      const onMouseUp = () => {
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
  }

  const handlePropertyClick = (trackId, propKey, propData) => {
      if (!propData || !propData.keyframes) return;
      const kfs = propData.keyframes.map(k => ({ trackId, propKey, keyframeId: k.id }));
  }

  const handleMarqueeStart = (e) => {
      if (e.button !== 0) return;
      const rect = trackAreaRef.current.getBoundingClientRect();
      const startX = e.clientX - rect.left + trackAreaRef.current.scrollLeft;
      const startY = e.clientY - rect.top + trackAreaRef.current.scrollTop;
      
      const screenStartX = e.clientX;
      const screenStartY = e.clientY;
      
      setMarquee({ left: startX, top: startY, width: 0, height: 0 });

      const onMouseMove = (evt) => {
          const currentX = evt.clientX - rect.left + trackAreaRef.current.scrollLeft;
          const currentY = evt.clientY - rect.top + trackAreaRef.current.scrollTop;
          
          setMarquee({ 
              left: Math.min(startX, currentX), 
              top: Math.min(startY, currentY), 
              width: Math.abs(currentX - startX), 
              height: Math.abs(currentY - startY) 
          });
      };

      const onMouseUp = (evt) => {
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
          
          setMarquee(prev => {
              if (prev && prev.width > 5 && prev.height > 5) {
                  const selectionBox = {
                      left: Math.min(screenStartX, evt.clientX),
                      right: Math.max(screenStartX, evt.clientX),
                      top: Math.min(screenStartY, evt.clientY),
                      bottom: Math.max(screenStartY, evt.clientY)
                  };
                  
                  const diamonds = document.querySelectorAll('.kf-diamond');
                  const newSelection = [];
                  diamonds.forEach(el => {
                      const r = el.getBoundingClientRect();
                      if (!(r.left > selectionBox.right || r.right < selectionBox.left || r.top > selectionBox.bottom || r.bottom < selectionBox.top)) {
                          newSelection.push({
                              trackId: el.getAttribute('data-track'),
                              propKey: el.getAttribute('data-prop'),
                              keyframeId: el.getAttribute('data-id')
                          });
                      }
                  });
                  
                  if (evt.shiftKey) {
                      const existing = [...selectedKeyframes];
                      newSelection.forEach(ns => {
                          if (!existing.some(e => e.keyframeId === ns.keyframeId)) {
                              existing.push(ns);
                          }
                      });
                      setSelectedKeyframes(existing);
                  } else {
                      setSelectedKeyframes(newSelection);
                  }
              }
              return null;
          });
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
  }

  const formatTime = (t) => {
      const h = Math.floor(t / 3600).toString().padStart(2, '0');
      const m = Math.floor((t % 3600) / 60).toString().padStart(2, '0');
      const s = Math.floor(t % 60).toString().padStart(2, '0');
      const f = Math.floor((t % 1) * 30).toString().padStart(2, '0');
      return `${h}:${m}:${s}:${f}`;
  }

  const formatRulerLabel = (t, showFrames) => {
      const EPSILON = 0.001;
      if (Math.abs(t) < EPSILON) return '0s';
      
      if (showFrames && Math.abs(t % 1) > EPSILON) {
          const s = Math.floor(t);
          const f = Math.round((t % 1) * 30).toString().padStart(2, '0');
          if (s > 0) return `${s}s ${f}f`;
          return `${f}f`;
      }
      
      if (t >= 60 && Math.abs(t % 60) < EPSILON) {
          return `${Math.floor(t / 60).toString().padStart(2, '0')}m`;
      }
      
      const m = Math.floor(t / 60);
      const s = Math.floor(t % 60).toString().padStart(2, '0');
      
      if (m > 0) {
          if (s === '00') return `${m.toString().padStart(2, '0')}m`;
          return `${m.toString().padStart(2, '0')}m ${s}s`;
      }
      
      return `${s}s`;
  }

  const renderRuler = () => {
      if (!activeComp) return null;
      const duration = activeComp.duration;
      
      let majorInterval = 1; 
      let minorInterval = 0.5;
      let showFrames = false;
      
      if (zoom < 10) {
          majorInterval = 60;
          minorInterval = 10;
      } else if (zoom < 25) {
          majorInterval = 30;
          minorInterval = 5;
      } else if (zoom < 150) {
          majorInterval = 5;
          minorInterval = 1;
      } else if (zoom < 300) {
          majorInterval = 1;
          minorInterval = 0.5;
      } else if (zoom < 500) {
          majorInterval = 1;
          minorInterval = 1/30;
          showFrames = true;
      } else {
          majorInterval = 0.5;
          minorInterval = 1/30;
          showFrames = true;
      }

      const ticks = [];
      const EPSILON = 0.001;
      
      const visibleStart = scrollLeft / zoom;
      const visibleEnd = visibleStart + ((trackAreaRef.current?.clientWidth || 2000) / zoom);
      
      // Render slightly beyond visible area for smooth scrolling
      const startT = Math.max(0, Math.floor(visibleStart / majorInterval) * majorInterval);
      const endT = Math.min(duration, Math.ceil(visibleEnd / majorInterval) * majorInterval);

      for (let t = startT; t <= endT + EPSILON; t += minorInterval) {
          const isMajor = (t % majorInterval) < EPSILON || (majorInterval - (t % majorInterval)) < EPSILON;
          const leftPct = (t / duration) * 100;
          
          if (isMajor) {
              const label = formatRulerLabel(t, showFrames);
              ticks.push(
                  <React.Fragment key={t}>
                      <span className="absolute -translate-x-1/2 bottom-2 text-[#5c95c8]" style={{ left: `${leftPct}%` }}>{label}</span>
                      <div className="absolute bottom-0 w-px bg-ae-muted" style={{ left: `${leftPct}%`, height: '8px' }}></div>
                  </React.Fragment>
              );
          } else {
              ticks.push(
                  <div key={t} className="absolute bottom-0 w-px bg-ae-muted/50" style={{ left: `${leftPct}%`, height: '4px' }}></div>
              );
          }
      }
      return ticks;
  }

  const renderInlineProperty = (trackId, transform, propName, propKey, isArray = false, idx = null, suffix = '') => {
      const propData = transform[propKey];
      const currentValue = getInterpolatedValue(propData, currentTime);
      const displayValue = isArray ? (currentValue?.[idx] ?? 0) : (currentValue ?? 0);
      const hasKeyframes = propData?.keyframes?.length > 0;
      
      return (
          <div className="h-6 flex items-center pl-10 pr-2 border-b border-white/5 text-2xs text-ae-muted group">
              <button 
                className={`mr-1 text-[8px] hover:text-ae-accent ${hasKeyframes ? 'text-ae-accent opacity-100' : 'opacity-50 group-hover:opacity-100'}`}
                onClick={() => toggleKeyframe(trackId, propKey)}
              >⏱</button>
              <button
                className={`mr-1 text-xs hover:text-ae-accent ${expandedGraphProps.includes(`${trackId}-${propKey}-${idx}`) ? 'text-ae-accent' : 'opacity-50 group-hover:opacity-100'}`}
                onClick={() => toggleGraphProp(trackId, propKey, idx)}
                title="Toggle Graph Mode"
              >📈</button>
              <span 
                className="w-16 cursor-pointer hover:text-white transition-colors"
                onClick={() => handlePropertyClick(trackId, propKey, propData)}
              >{propName}</span>
              <div className="flex-1 flex gap-1 items-center justify-end mr-2">
                  <ScrubbableInput 
                      className={`font-mono min-w-[32px] text-right ${hasKeyframes ? 'text-red-400' : 'text-ae-accent'}`}
                      value={displayValue}
                      onChange={(val) => updateTrackTransform(trackId, propKey, val, idx)}
                  />
                  <span className="text-ae-muted/50 w-3 text-left">{suffix}</span>
              </div>
          </div>
      );
  };

  return (
    <div className="flex flex-col shrink-0 relative border-t border-ae-border bg-ae-panel" style={{ height: '224px', minHeight: '100px', maxHeight: '800px' }}>
        {/* Composition Tabs */}
        <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center shrink-0 overflow-x-auto panel-header">
            {openCompositions.map(compId => {
                const comp = assets.find(a => a.id === compId);
                if (!comp) return null;
                const isActive = activeComp?.id === compId;
                return (
                    <div 
                        key={compId} 
                        onClick={() => setActiveCompositionId(compId)}
                        className={`flex items-center gap-1.5 px-3 h-full border-r border-ae-border cursor-pointer transition-colors ${isActive ? 'bg-ae-active text-white' : 'bg-ae-surface text-ae-muted hover:text-ae-text'}`}
                    >
                        <span>🎬</span>
                        <span className="text-2xs truncate max-w-[120px]">{comp.name}</span>
                        <button 
                          className="hover:text-red-400 ml-1 text-xs"
                          onClick={(e) => {
                              e.stopPropagation();
                              closeComposition(compId);
                          }}
                        >×</button>
                    </div>
                )
            })}
            {openCompositions.length === 0 && (
                <div className="px-3 text-2xs text-ae-muted italic cursor-default">No open timeline</div>
            )}
        </div>



        {/* Ruler Row */}
        <div className="h-8 bg-ae-ruler border-b border-ae-border relative flex items-end overflow-hidden shrink-0">
            <div className="w-64 bg-ae-panel border-r border-ae-border h-full shrink-0"></div>
            <div className="flex-1 overflow-hidden" ref={rulerRef}>
                <div 
                    className="h-full relative min-w-full flex flex-col"
                    style={{ width: `${activeComp ? activeComp.duration * zoom : 0}px` }}
                >
                    <div className="flex-1 w-full relative flex text-2xs text-ae-muted cursor-ew-resize" style={{ fontSize: '9px' }} onMouseDown={handleRulerMouseDown}>
                        {renderRuler()}
                    </div>
                    {/* Work Area Bar */}
                    {activeComp && (() => {
                        const wStart = Math.min(workArea[0], activeComp.duration);
                        const wEnd = Math.max(wStart + 0.1, Math.min(workArea[1] > 0 ? workArea[1] : activeComp.duration, activeComp.duration));
                        return (
                            <div className="h-2 w-full relative border-t border-ae-border/50 bg-black/20">
                                <div 
                                    className="absolute top-0 bottom-0 bg-[#555555] border-x border-[#333333] cursor-grab active:cursor-grabbing hover:bg-[#666666] transition-colors"
                                    style={{ 
                                        left: `${wStart * zoom}px`, 
                                        width: `${(wEnd - wStart) * zoom}px` 
                                    }}
                                    onMouseDown={(e) => handleWorkAreaInteraction(e, 'move')}
                                >
                                    <div 
                                        className="absolute top-0 bottom-0 left-0 w-2 cursor-ew-resize hover:brightness-125" 
                                        style={{ transform: 'translateX(-100%)' }}
                                        onMouseDown={(e) => handleWorkAreaInteraction(e, 'start')}
                                    >
                                        <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                                            <path d="M0 0H8V2H2V8H0V0Z" fill="#2D8CFF"/>
                                        </svg>
                                    </div>
                                    <div 
                                        className="absolute top-0 bottom-0 right-0 w-2 cursor-ew-resize hover:brightness-125" 
                                        style={{ transform: 'translateX(100%)' }}
                                        onMouseDown={(e) => handleWorkAreaInteraction(e, 'end')}
                                    >
                                        <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                                            <path d="M8 0H0V2H6V8H8V0Z" fill="#2D8CFF"/>
                                        </svg>
                                    </div>
                                </div>
                            </div>
                        );
                    })()}
                </div>
            </div>
        </div>

        {/* Tracks Area */}
        <div className="flex-1 flex relative">
            {/* Playhead Overlay */}
            {activeComp && (
                <div className="absolute top-0 bottom-0 pointer-events-none z-40 flex" style={{ left: 0, right: 0 }}>
                    <div className="w-64 shrink-0 h-full border-r border-transparent"></div>
                    <div className="flex-1 relative h-full">
                        <div 
                            ref={playheadRef}
                            className="absolute top-0 bottom-0 w-px bg-ae-accent" 
                            style={{ 
                                left: `${currentTime * zoom}px`,
                                transform: `translateX(-${trackAreaRef.current?.scrollLeft || 0}px)` 
                            }}
                        >
                            <div 
                                className="absolute -top-[22px] -translate-x-1/2 cursor-ew-resize pointer-events-auto flex flex-col items-center drop-shadow-md z-50 group"
                                onMouseDown={handleRulerMouseDown}
                            >
                                <div className="bg-[#007ACC] text-white text-[9px] font-mono px-1.5 py-0.5 rounded-sm shadow-sm whitespace-nowrap select-none">
                                    {formatTime(currentTime)}
                                </div>
                                <div className="w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-t-[4px] border-t-[#007ACC]"></div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Left Headers */}
            <div 
                ref={headersRef}
                className="w-64 bg-ae-panel border-r border-ae-border overflow-hidden shrink-0 pb-10 z-50 relative"
            >
                {!activeComp && <div className="p-2 text-2xs text-ae-muted text-center mt-8">No Composition</div>}
                
                {activeComp?.tracks?.map((track, i) => (
                    <div key={track.id} className="flex flex-col">
                        <div 
                            className={`h-7 border-b border-ae-border flex items-center px-2 text-2xs cursor-pointer select-none group ${selectedTrack === track.id ? 'bg-ae-accent' : (i % 2 === 0 ? 'bg-ae-track' : 'bg-ae-trackAlt')} hover:bg-white/10 transition-colors`}
                            onClick={() => setSelectedTrack(track.id)}
                        >
                            <div className="w-4 text-center mr-1 text-ae-muted">
                                <button className="hover:text-white" onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'visible'); }}>
                                    {track.visible !== false ? '👁️' : '—'}
                                </button>
                            </div>
                            <div className="w-4 text-center mr-1 text-ae-muted">
                                <button className="hover:text-white" onClick={(e) => { e.stopPropagation(); /* Audio toggle logic */ }}>
                                    🔊
                                </button>
                            </div>
                            <div className="w-4 text-center mr-1.5">
                                <button 
                                    className={`text-xs hover:text-white ${track.locked ? 'text-ae-text' : 'text-ae-muted opacity-30'}`}
                                    onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'locked'); }}
                                >🔒</button>
                            </div>
                            <div className="w-3 h-3 bg-ae-blue rounded-sm mr-1.5 shrink-0"></div>
                            <span className="truncate flex-1">{track.name}</span>
                            
                            <button 
                                className={`w-4 text-center ml-1 text-ae-muted hover:text-white transition-transform ${track.expanded ? 'rotate-90' : ''}`}
                                onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'expanded'); }}
                            >
                                ▶
                            </button>
                        </div>
                        
                        {track.expanded && (
                            <div className="flex flex-col bg-ae-surface/30 border-b border-ae-border">
                                {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('position')) && renderInlineProperty(track.id, track.transform, 'Position X', 'position', true, 0, 'px')}
                                {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('position')) && renderInlineProperty(track.id, track.transform, 'Position Y', 'position', true, 1, 'px')}
                                {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('scale')) && renderInlineProperty(track.id, track.transform, 'Scale', 'scale', false, null, '%')}
                                {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('rotation')) && renderInlineProperty(track.id, track.transform, 'Rotation', 'rotation', false, null, '°')}
                                {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('opacity')) && renderInlineProperty(track.id, track.transform, 'Opacity', 'opacity', false, null, '%')}
                            </div>
                        )}
                    </div>
                ))}
            </div>
            
            {/* Right Timelines */}
            <div 
              ref={trackAreaRef}
              className="flex-1 bg-ae-timeline relative overflow-x-auto overflow-y-auto pb-10 custom-scrollbar"
              onDragOver={e => e.preventDefault()}
              onDrop={handleDrop}
              onScroll={handleScroll}
              onWheel={handleWheel}
              onMouseDown={handleMarqueeStart}
            >
                {marquee && (
                    <div 
                        className="absolute border border-ae-blue bg-ae-blue/20 z-50 pointer-events-none"
                        style={{
                            left: marquee.left,
                            top: marquee.top,
                            width: marquee.width,
                            height: marquee.height
                        }}
                    ></div>
                )}
                
                {activeComp?.tracks?.map((track, i) => (
                    <div key={track.id} className="flex flex-col min-w-full">
                        <div className={`h-7 border-b border-ae-border relative min-w-full ${i % 2 === 0 ? 'bg-ae-track' : 'bg-ae-trackAlt'}`} style={{ width: `${activeComp.duration * zoom}px` }}>
                            {track.clips?.map(clip => {
                                const isSelected = selectedClip?.clipId === clip.id;
                                return (
                                    <div key={clip.id} 
                                        className={`absolute h-5 top-1 rounded text-2xs text-white shadow-sm flex group ${isSelected ? 'bg-ae-accent border border-white' : 'bg-ae-blue hover:brightness-110'} ${track.locked ? 'opacity-50 pointer-events-none' : ''}`} 
                                        style={{ left: `${(clip.start / activeComp.duration) * 100}%`, width: `${(clip.duration / activeComp.duration) * 100}%` }}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if (!track.locked) setSelectedClip({ trackId: track.id, clipId: clip.id })
                                        }}>
                                        
                                        {/* Left Trim Handle */}
                                        <div 
                                          className="w-1.5 h-full cursor-w-resize shrink-0 hover:bg-white/20 transition-colors"
                                          onMouseDown={(e) => handleClipInteraction(e, track, clip, 'resizeLeft')}
                                        ></div>
                                        
                                        {/* Clip Body (Move Handle) */}
                                        <div 
                                          className="flex-1 h-full px-1 truncate cursor-grab active:cursor-grabbing flex items-center"
                                          onMouseDown={(e) => handleClipInteraction(e, track, clip, 'move')}
                                        >
                                            {clip.name || track.name}
                                        </div>

                                        {/* Right Trim Handle */}
                                        <div 
                                          className="w-1.5 h-full cursor-e-resize shrink-0 hover:bg-white/20 transition-colors"
                                          onMouseDown={(e) => handleClipInteraction(e, track, clip, 'resizeRight')}
                                        ></div>
                                    </div>
                                )
                            })}
                        </div>

                        {track.expanded && (
                            <div className="flex flex-col bg-black/10 border-b border-ae-border min-w-full" style={{ width: `${activeComp.duration * zoom}px` }}>
                                {
                                    [
                                        { key: 'position', idx: 0 },
                                        { key: 'position', idx: 1 },
                                        { key: 'scale', idx: null },
                                        { key: 'rotation', idx: null },
                                        { key: 'opacity', idx: null }
                                    ].filter(p => !track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes(p.key)).map((propInfo, renderIndex) => {
                                    const { key: propKey, idx } = propInfo;
                                    const isGraphExpanded = expandedGraphProps.includes(`${track.id}-${propKey}-${idx}`);
                                    return (
                                    <div key={`${propKey}-${renderIndex}`} className={`${isGraphExpanded ? 'h-32' : 'h-6'} border-b border-white/5 relative`}>
                                        <div className="absolute inset-y-0 w-full hover:bg-white/5 transition-colors"></div>
                                        
                                        {isGraphExpanded ? (
                                            <InlineGraphEditor track={track} propKey={propKey} idx={idx} activeComp={activeComp} />
                                        ) : (
                                            track.transform[propKey]?.keyframes?.map(kf => {
                                                const isSelected = selectedKeyframes.some(sk => sk.keyframeId === kf.id);
                                                return (
                                                    <div 
                                                        key={kf.id}
                                                        data-track={track.id}
                                                        data-prop={propKey}
                                                        data-id={kf.id}
                                                        className={`kf-diamond absolute top-2 w-2 h-2 rotate-45 border cursor-pointer transition-colors ${isSelected ? 'bg-white border-ae-blue scale-125 z-10' : 'bg-ae-blue border-ae-surface hover:bg-white z-0'}`}
                                                        style={{ left: `calc(${(kf.time / activeComp.duration) * 100}% - 4px)` }}
                                                        onMouseDown={(e) => handleKeyframeInteraction(e, track, propKey, kf)}
                                                        onContextMenu={(e) => {
                                                            e.preventDefault();
                                                            e.stopPropagation();
                                                            if (!isSelected) {
                                                                setSelectedKeyframes([{ trackId: track.id, propKey, keyframeId: kf.id }]);
                                                            }
                                                            setContextMenu({
                                                                x: e.clientX,
                                                                y: e.clientY,
                                                                options: [
                                                                    {
                                                                        label: '〰️ Easy Ease (Bezier)',
                                                                        onClick: () => setKeyframeEasing('bezier')
                                                                    },
                                                                    {
                                                                        label: '📏 Linear',
                                                                        onClick: () => setKeyframeEasing('linear')
                                                                    },
                                                                    {
                                                                        label: '⏹ Hold',
                                                                        onClick: () => setKeyframeEasing('hold')
                                                                    }
                                                                ]
                                                            });
                                                        }}
                                                    ></div>
                                                )
                                            })
                                        )}
                                    </div>
                                )})}
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>

        {/* Footer */}
        <div className="h-7 bg-ae-surface border-t border-ae-border flex items-center px-2 gap-2 shrink-0 relative z-20">
            <button className="text-ae-muted hover:text-ae-text text-xs" title="Go to Start" onClick={() => setCurrentTime(0)}>⏮</button>
            <button className="text-ae-muted hover:text-ae-text text-xs" title="Previous Frame" onClick={() => activeComp && setCurrentTime(Math.max(0, currentTime - (1/30)))}>◀</button>
            <button className="text-ae-accent hover:text-ae-blue text-xs" title="Play/Pause" onClick={() => setIsPlaying(!isPlaying)}>
                {isPlaying ? '⏸' : '▶'}
            </button>
            <button className="text-ae-muted hover:text-ae-text text-xs" title="Next Frame" onClick={() => activeComp && setCurrentTime(Math.min(activeComp.duration, currentTime + (1/30)))}>▶</button>
            <button className="text-ae-muted hover:text-ae-text text-xs" title="Go to End" onClick={() => activeComp && setCurrentTime(activeComp.duration)}>⏭</button>
            <div className="w-px h-4 bg-ae-border mx-1"></div>
            <span className="text-2xs text-ae-muted font-mono">{formatTime(currentTime)}</span>
            <span className="text-2xs text-ae-muted">/</span>
            <span className="text-2xs text-ae-muted font-mono">{activeComp ? formatTime(activeComp.duration) : '00:00:00:00'}</span>
            <div className="flex-1"></div>
            <button className="text-ae-muted hover:text-ae-text text-2xs" onClick={() => setZoom(Math.max(10, zoom - 50))}>-</button>
            <input 
                type="range" 
                min="10" max="3000" 
                value={zoom} 
                onChange={(e) => setZoom(Number(e.target.value))}
                className="w-24 accent-ae-accent"
            />
            <button className="text-ae-muted hover:text-ae-text text-2xs" onClick={() => setZoom(Math.min(3000, zoom + 50))}>+</button>
        </div>
    </div>
  )
}
