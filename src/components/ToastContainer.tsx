import { useEffect, useState } from 'react'
import { toast, type ToastItem, type ToastVariant } from '../lib/toast'

const STYLES: Record<ToastVariant, { border: string; bg: string; badge: string; icon: string; text: string }> = {
  success: {
    border: '#A7F3D0',
    bg: '#ECFDF5',
    badge: '#0B5D36',
    icon: '✓',
    text: '#064E3B',
  },
  error: {
    border: '#FECACA',
    bg: '#FEF2F2',
    badge: '#DC2626',
    icon: '!',
    text: '#7F1D1D',
  },
  warning: {
    border: '#FDE68A',
    bg: '#FFFBEB',
    badge: '#D97706',
    icon: '⚠',
    text: '#78350F',
  },
  info: {
    border: '#CBD5E1',
    bg: '#F8FAFC',
    badge: '#0F172A',
    icon: 'i',
    text: '#1E293B',
  },
}

export default function ToastContainer() {
  const [items, setItems] = useState<ToastItem[]>([])

  useEffect(() => {
    return toast.subscribe((item) => {
      setItems((prev) => [...prev.slice(-4), item])
      window.setTimeout(() => {
        setItems((prev) => prev.filter((t) => t.id !== item.id))
      }, 4600)
    })
  }, [])

  if (items.length === 0) return null

  return (
    <div
      aria-live="polite"
      className="fixed bottom-5 right-5 z-[200] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none"
    >
      {items.map((item) => {
        const st = STYLES[item.variant]
        return (
          <div
            key={item.id}
            className="pointer-events-auto rounded-2xl shadow-2xl p-3.5 flex items-start gap-3 transition-all"
            style={{
              background: st.bg,
              border: `1.5px solid ${st.border}`,
              color: st.text,
            }}
          >
            <span
              className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-extrabold text-white shrink-0 mt-0.5"
              style={{ background: st.badge }}
            >
              {st.icon}
            </span>
            <div className="flex-1 min-w-0">
              {item.title && <div className="text-xs font-extrabold leading-tight">{item.title}</div>}
              <div className="text-xs font-medium leading-relaxed mt-0.5 break-words">{item.message}</div>
            </div>
            <button
              onClick={() => setItems((prev) => prev.filter((t) => t.id !== item.id))}
              className="text-xs font-bold opacity-60 hover:opacity-100 cursor-pointer shrink-0"
              aria-label="Dismiss notification"
            >
              ✕
            </button>
          </div>
        )
      })}
    </div>
  )
}
