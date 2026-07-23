import React, { useState, useRef } from 'react'
import useStore from '../store/useStore'
import { getMediaMetadata } from '../utils'

export default function Modals() {
  const showImportModal = useStore(state => state.showImportModal)
  const setShowImportModal = useStore(state => state.setShowImportModal)
  
  const showCompModal = useStore(state => state.showCompModal)
  const setShowCompModal = useStore(state => state.setShowCompModal)
  const addAsset = useStore(state => state.addAsset)
  const setStatusMessage = useStore(state => state.setStatusMessage)
  
  const [compSettings, setCompSettings] = useState({ name: 'Comp 1', width: 1920, height: 1080, fps: 30, duration: 60 })
  const [isDragging, setIsDragging] = useState(false)
  
  const fileInputRef = useRef(null)

  const handleCreateComp = () => {
      addAsset({
          id: 'comp_' + Date.now(),
          type: 'composition',
          name: compSettings.name,
          width: compSettings.width,
          height: compSettings.height,
          fps: compSettings.fps,
          duration: 7200, // Infinite timeline
          workArea: [0, 10],
          tracks: []
      })
      setShowCompModal(false)
      setStatusMessage(`Created Composition: ${compSettings.name}`)
  }

  const processFiles = async (files) => {
      if (!files || !files.length) return;

      for (const file of Array.from(files)) {
          const type = file.type.startsWith('video/') ? 'video'
              : file.type.startsWith('audio/') ? 'audio'
                  : file.type.startsWith('image/') ? 'image'
                      : 'unknown';

          if (type === 'unknown') continue;

          const metadata = await getMediaMetadata(file, type);

          addAsset({
              id: 'a_' + Date.now() + Math.random().toString(36).slice(2, 6),
              name: file.name,
              type: type,
              duration: metadata.duration,
              width: metadata.width,
              height: metadata.height,
              url: metadata.url, // object URL for preview/canvas
              file: metadata.file
          });
      }

      setShowImportModal(false)
      setStatusMessage(`Imported ${files.length} file(s)`);
  }

  const handleDrop = (e) => {
      e.preventDefault();
      setIsDragging(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length) {
          processFiles(e.dataTransfer.files);
      }
  }

  const handleDragOver = (e) => {
      e.preventDefault();
      setIsDragging(true);
  }

  const handleDragLeave = (e) => {
      e.preventDefault();
      setIsDragging(false);
  }

  return (
    <>
      {showImportModal && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4">
            <div className="bg-ae-panel border border-ae-border rounded-lg p-6 max-w-md w-full">
                <h3 className="text-sm font-semibold text-ae-text mb-4">Import Assets</h3>
                <div 
                  className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors cursor-pointer ${isDragging ? 'border-ae-accent bg-ae-active/20' : 'border-ae-border hover:border-ae-accent'}`}
                  onDrop={handleDrop}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onClick={() => fileInputRef.current?.click()}
                >
                    <div className="text-3xl mb-2">📁</div>
                    <p className="text-2xs text-ae-muted mb-2">Drag & drop files here</p>
                    <p className="text-2xs text-ae-muted">or</p>
                    <button className="mt-2 px-4 py-1.5 bg-ae-accent text-white rounded text-2xs hover:bg-ae-blue transition-colors">Browse Files</button>
                    <input 
                      type="file" 
                      className="hidden" 
                      ref={fileInputRef} 
                      multiple 
                      accept="video/*,audio/*,image/*" 
                      onChange={(e) => processFiles(e.target.files)}
                    />
                </div>
                <div className="mt-4 flex justify-end">
                    <button onClick={() => setShowImportModal(false)} className="px-3 py-1 bg-ae-surface border border-ae-border rounded text-2xs text-ae-muted hover:text-ae-text">Cancel</button>
                </div>
            </div>
        </div>
      )}

      {showCompModal && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4">
            <div className="bg-ae-panel border border-ae-border rounded-lg p-6 max-w-md w-full mx-4">
                <h3 className="text-sm font-semibold text-ae-text mb-4">Composition Settings</h3>
                <div className="space-y-4">
                    <div>
                        <label className="block text-2xs text-ae-muted mb-1">Composition Name</label>
                        <input type="text" value={compSettings.name} onChange={e => setCompSettings({...compSettings, name: e.target.value})} className="w-full bg-ae-dark border border-ae-border rounded px-2 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent" />
                    </div>
                    <div className="flex gap-4">
                        <div className="flex-1">
                            <label className="block text-2xs text-ae-muted mb-1">Width</label>
                            <input type="number" value={compSettings.width} onChange={e => setCompSettings({...compSettings, width: +e.target.value})} className="w-full bg-ae-dark border border-ae-border rounded px-2 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent" />
                        </div>
                        <div className="flex-1">
                            <label className="block text-2xs text-ae-muted mb-1">Height</label>
                            <input type="number" value={compSettings.height} onChange={e => setCompSettings({...compSettings, height: +e.target.value})} className="w-full bg-ae-dark border border-ae-border rounded px-2 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent" />
                        </div>
                    </div>
                    <div className="flex gap-4">
                        <div className="flex-1">
                            <label className="block text-2xs text-ae-muted mb-1">Frame Rate</label>
                            <input type="number" value={compSettings.fps} onChange={e => setCompSettings({...compSettings, fps: +e.target.value})} className="w-full bg-ae-dark border border-ae-border rounded px-2 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent" />
                        </div>
                    </div>
                </div>
                <div className="mt-6 flex justify-end gap-2">
                    <button onClick={() => setShowCompModal(false)} className="px-4 py-1.5 bg-ae-surface border border-ae-border rounded text-xs text-ae-muted hover:text-ae-text transition-colors">Cancel</button>
                    <button onClick={handleCreateComp} className="px-4 py-1.5 bg-ae-accent text-white rounded text-xs hover:bg-ae-blue transition-colors">OK</button>
                </div>
            </div>
        </div>
      )}
    </>
  )
}
