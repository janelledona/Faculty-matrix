export type ToastVariant = 'success' | 'error' | 'warning' | 'info'

export interface ToastItem {
  id: string
  variant: ToastVariant
  title?: string
  message: string
}

type Listener = (toast: ToastItem) => void
const listeners = new Set<Listener>()

function emit(variant: ToastVariant, message: string, title?: string) {
  const item: ToastItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    variant,
    title,
    message,
  }
  listeners.forEach((fn) => fn(item))
}

export const toast = {
  success: (message: string, title?: string) => emit('success', message, title),
  error: (message: string, title?: string) => emit('error', message, title),
  warning: (message: string, title?: string) => emit('warning', message, title),
  info: (message: string, title?: string) => emit('info', message, title),
  subscribe(listener: Listener) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}
