import { toast } from '../lib/toast'
import { useCallback, useEffect, useState } from 'react'
import type { Role } from '../App'
import { apiRequest, createRecord, deleteRecord, emitDataChanged, listRecords, updateRecord } from '../lib/api'

type NotificationType = 'schedule' | 'conflict' | 'announcement' | 'system'

type NotificationItem = {
  id: number
  recipient_faculty_id?: string | null
  type: NotificationType
  title: string
  message: string
  date: string
  time: string
  unread: boolean
}

function getIcon(type: NotificationType) {
  if (type === 'schedule') return '📅'
  if (type === 'conflict') return '⚠️'
  if (type === 'announcement') return '📢'
  return 'ℹ️'
}

function getColors(type: NotificationType) {
  if (type === 'conflict') return { background: '#FEF2F2', text: '#DC2626' }
  if (type === 'announcement') return { background: '#FFF7ED', text: '#EA580C' }
  if (type === 'system') return { background: '#F1F5F9', text: '#475569' }
  return { background: '#ECFDF5', text: '#15803D' }
}

export default function Notifications({
  role = 'faculty',
  facultyId,
}: {
  role?: Role
  facultyId?: string
}) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [facultyList, setFacultyList] = useState<{ id: string; name: string }[]>([])
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'unread'>('all')

  const [showCompose, setShowCompose] = useState(false)
  const [composeForm, setComposeForm] = useState({
    recipient_faculty_id: '',
    type: 'announcement' as NotificationType,
    title: '',
    message: '',
  })

  const reload = useCallback(async () => {
    try {
      const q = facultyId ? `faculty_id=${encodeURIComponent(facultyId)}` : undefined
      const rows = await listRecords<NotificationItem>('notifications', q)
      setNotifications(rows)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications.')
    }
  }, [facultyId])

  useEffect(() => {
    void reload()
    if (role === 'chair') {
      listRecords<{ id: string; name: string }>('faculty').then(setFacultyList).catch(() => {})
    }
  }, [reload, role])

  const unreadCount = notifications.filter((n) => n.unread).length
  const visibleNotifications =
    filter === 'unread' ? notifications.filter((n) => n.unread) : notifications

  async function markAsRead(item: NotificationItem) {
    if (!item.unread) return
    try {
      await updateRecord('notifications', item.id, { unread: false })
      await reload()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update notification.')
    }
  }

  async function markAllAsRead() {
    try {
      await apiRequest('/notifications/mark-all-read', {
        method: 'POST',
        body: JSON.stringify({ faculty_id: facultyId }),
      })
      emitDataChanged()
      await reload()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to mark notifications read.')
    }
  }

  async function removeItem(id: number) {
    try {
      await deleteRecord('notifications', id)
      await reload()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete notification.')
    }
  }

  async function sendAnnouncement() {
    if (!composeForm.title.trim() || !composeForm.message.trim()) {
      toast.error('Please enter a title and message.')
      return
    }
    try {
      await createRecord('notifications', {
        recipient_faculty_id: composeForm.recipient_faculty_id || null,
        type: composeForm.type,
        title: composeForm.title.trim(),
        message: composeForm.message.trim(),
      })
      setShowCompose(false)
      setComposeForm({ recipient_faculty_id: '', type: 'announcement', title: '', message: '' })
      await reload()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to post announcement.')
    }
  }

  return (
    <div className="flex-1 overflow-y-auto bg-[#F3F7F4]">
      <div className="max-w-4xl mx-auto px-6 py-7">
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Database sync error: {error}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900">Notifications</h1>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-600 text-[10px] font-bold">
                  {unreadCount} New
                </span>
              )}
            </div>
            <p className="text-sm text-slate-500 mt-1">
              Schedule changes, conflict alerts, department announcements, and system updates.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {unreadCount > 0 && (
              <button onClick={() => void markAllAsRead()} className="text-xs font-semibold text-emerald-800 hover:text-blue-900">
                Mark all as read
              </button>
            )}
            {role === 'chair' && (
              <button
                onClick={() => setShowCompose(true)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white"
                style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
              >
                + Post Announcement
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 mb-4">
          <button
            onClick={() => setFilter('all')}
            className="px-4 py-2 rounded-xl text-xs font-semibold transition-all"
            style={filter === 'all' ? { background: '#0B5D36', color: 'white' } : { background: 'white', color: '#64748B', border: '1px solid #DCE7E0' }}
          >
            All Notifications ({notifications.length})
          </button>
          <button
            onClick={() => setFilter('unread')}
            className="px-4 py-2 rounded-xl text-xs font-semibold transition-all"
            style={filter === 'unread' ? { background: '#0B5D36', color: 'white' } : { background: 'white', color: '#64748B', border: '1px solid #DCE7E0' }}
          >
            Unread ({unreadCount})
          </button>
        </div>

        <div className="space-y-3">
          {visibleNotifications.map((notification) => {
            const colors = getColors(notification.type)
            return (
              <div
                key={notification.id}
                className="bg-white rounded-2xl border p-5 transition-all hover:shadow-sm"
                style={{ borderColor: notification.unread ? '#A7F3D0' : '#DCE7E0' }}
              >
                <div className="flex items-start gap-4">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-lg" style={{ background: colors.background, color: colors.text }}>
                    {getIcon(notification.type)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-bold text-slate-800">{notification.title}</h2>
                        {notification.unread && <span className="w-2 h-2 rounded-full bg-emerald-700 shrink-0" />}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {notification.date} · {notification.time}
                      </div>
                    </div>
                    <p className="text-xs text-slate-500 leading-relaxed mt-1.5">{notification.message}</p>
                    <div className="flex items-center gap-4 mt-3">
                      {notification.unread && (
                        <button onClick={() => void markAsRead(notification)} className="text-[10px] font-semibold text-emerald-800 hover:text-blue-900">
                          Mark as read
                        </button>
                      )}
                      {role === 'chair' && (
                        <button onClick={() => void removeItem(notification.id)} className="text-[10px] font-semibold text-red-500 hover:text-red-700">
                          Dismiss
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {visibleNotifications.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
            <h2 className="text-sm font-semibold text-slate-700">No notifications to display</h2>
            <p className="text-xs text-slate-400 mt-1">You&apos;re all caught up.</p>
          </div>
        )}
      </div>

      {/* POST ANNOUNCEMENT MODAL (Chairperson) */}
      {showCompose && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40" onClick={() => setShowCompose(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-bold text-slate-900 mb-4">Post Department Notice</h2>
            <div className="space-y-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Recipient</label>
                <select
                  value={composeForm.recipient_faculty_id}
                  onChange={(e) => setComposeForm({ ...composeForm, recipient_faculty_id: e.target.value })}
                  className="w-full px-3 py-2 border rounded-xl text-xs"
                >
                  <option value="">All Faculty (Broadcast)</option>
                  {facultyList.map((f) => (
                    <option key={f.id} value={f.id}>{f.name} ({f.id})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Category</label>
                <select
                  value={composeForm.type}
                  onChange={(e) => setComposeForm({ ...composeForm, type: e.target.value as NotificationType })}
                  className="w-full px-3 py-2 border rounded-xl text-xs"
                >
                  <option value="announcement">Faculty Announcement</option>
                  <option value="schedule">Schedule Update</option>
                  <option value="conflict">Conflict Notice</option>
                  <option value="system">System Notice</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Title</label>
                <input
                  value={composeForm.title}
                  onChange={(e) => setComposeForm({ ...composeForm, title: e.target.value })}
                  placeholder="e.g. Finalize Schedule Preferences"
                  className="w-full px-3 py-2 border rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Message</label>
                <textarea
                  rows={3}
                  value={composeForm.message}
                  onChange={(e) => setComposeForm({ ...composeForm, message: e.target.value })}
                  placeholder="Write your notice for faculty..."
                  className="w-full px-3 py-2 border rounded-xl text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setShowCompose(false)} className="px-4 py-2 rounded-xl border text-xs font-semibold text-slate-600">Cancel</button>
              <button onClick={() => void sendAnnouncement()} className="px-4 py-2 rounded-xl text-xs font-bold text-white" style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}>
                Send Notice
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
