import React from 'react'
import useStore from '../store/useStore'
import { AlertTriangle, CheckCircle2, Info, XCircle, X, HelpCircle } from 'lucide-react'

const ICON_MAP = {
    info: <Info className="w-4 h-4 text-cyan-400 shrink-0" />,
    success: <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />,
    warning: <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />,
    error: <XCircle className="w-4 h-4 text-red-400 shrink-0" />,
}

const BORDER_MAP = {
    info: 'border-cyan-500/40 bg-cyan-950/30',
    success: 'border-emerald-500/40 bg-emerald-950/30',
    warning: 'border-amber-500/40 bg-amber-950/30',
    error: 'border-red-500/40 bg-red-950/30',
}

export default function CustomAlertDialog() {
    const toastNotifications = useStore(state => state.toastNotifications || [])
    const removeToast = useStore(state => state.removeToast)
    const confirmDialog = useStore(state => state.confirmDialog)
    const closeConfirmDialog = useStore(state => state.closeConfirmDialog)

    const handleConfirm = () => {
        if (confirmDialog?.onConfirm) {
            confirmDialog.onConfirm()
        }
        closeConfirmDialog()
    }

    return (
        <>
            {/* FLOATING TOAST NOTIFICATIONS (Top-Right) */}
            <div className="fixed top-10 right-4 z-[9999] flex flex-col gap-2 max-w-sm w-full pointer-events-none">
                {toastNotifications.map(toast => (
                    <div
                        key={toast.id}
                        className={`pointer-events-auto flex items-start gap-2.5 p-3 rounded-lg border backdrop-blur-md shadow-2xl text-ae-text animate-in slide-in-from-right duration-200 ${
                            BORDER_MAP[toast.type] || BORDER_MAP.info
                        }`}
                    >
                        {ICON_MAP[toast.type] || ICON_MAP.info}
                        <div className="flex-1 min-w-0 text-2xs space-y-0.5">
                            {toast.title && (
                                <div className="font-semibold text-xs text-ae-text leading-snug">
                                    {toast.title}
                                </div>
                            )}
                            <div className="text-ae-text/90 leading-relaxed break-words">
                                {toast.message}
                            </div>
                        </div>
                        <button
                            onClick={() => removeToast(toast.id)}
                            className="text-ae-muted hover:text-ae-text p-0.5 rounded hover:bg-white/10 transition-colors shrink-0"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </div>
                ))}
            </div>

            {/* CUSTOM CONFIRMATION MODAL */}
            {confirmDialog && (
                <div className="fixed inset-0 z-[9999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-ae-panel border border-ae-border rounded-lg shadow-2xl max-w-md w-full flex flex-col overflow-hidden text-ae-text animate-in zoom-in-95 duration-150">
                        {/* HEADER */}
                        <div className="h-10 px-4 bg-ae-surface border-b border-ae-border flex items-center justify-between shrink-0">
                            <div className="flex items-center gap-2 font-semibold text-xs">
                                {confirmDialog.variant === 'danger' ? (
                                    <AlertTriangle className="w-4 h-4 text-red-400" />
                                ) : (
                                    <HelpCircle className="w-4 h-4 text-ae-accent" />
                                )}
                                <span>{confirmDialog.title || 'Confirmation'}</span>
                            </div>
                            <button
                                onClick={closeConfirmDialog}
                                className="text-ae-muted hover:text-ae-text p-1 rounded hover:bg-ae-hover transition-colors"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {/* BODY */}
                        <div className="p-5 text-xs text-ae-text/90 space-y-2 leading-relaxed">
                            <p>{confirmDialog.message}</p>
                        </div>

                        {/* FOOTER */}
                        <div className="h-12 px-4 bg-ae-surface border-t border-ae-border flex items-center justify-end gap-2 shrink-0 text-2xs">
                            <button
                                onClick={closeConfirmDialog}
                                className="px-3 py-1.5 rounded border border-ae-border hover:bg-ae-hover text-ae-muted hover:text-ae-text transition-colors font-medium"
                            >
                                {confirmDialog.cancelText || 'Cancel'}
                            </button>
                            <button
                                onClick={handleConfirm}
                                className={`px-4 py-1.5 rounded font-semibold text-white transition-colors shadow-sm ${
                                    confirmDialog.variant === 'danger'
                                        ? 'bg-red-600 hover:bg-red-500'
                                        : 'bg-ae-accent hover:bg-ae-accent/80'
                                }`}
                            >
                                {confirmDialog.confirmText || 'Confirm'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    )
}
