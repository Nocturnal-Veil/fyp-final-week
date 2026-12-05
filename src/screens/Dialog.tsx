"use client"

import { useEffect, type ReactNode } from 'react'

// Navy app-styled modal; omit onClose to make it non-dismissable while busy.
export default function Dialog({ title, onClose, children }: { title: string; onClose?: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!onClose) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onClick={onClose}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" className="w-full max-w-md rounded-3xl p-6" style={{ background: '#11358B', boxShadow: '0 20px 60px rgba(17,53,139,0.35)' }} onClick={(event) => event.stopPropagation()}>
        <h2 id="dialog-title" className="text-xl font-bold mb-3" style={{ color: '#EFF0F4' }}>{title}</h2>
        {children}
      </section>
    </div>
  )
}
