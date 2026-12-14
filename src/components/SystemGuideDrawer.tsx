import { useEffect, useState } from 'react'
import type { Role } from '../App'
import { apiRequest } from '../lib/api'

interface SystemStatusPayload {
  connected: boolean
  database: string
  uptimeSeconds: number
  totalRecords: number
  tables: { table: string; count: number }[]
  activeTerm: { term_label: string; term_status: string } | null
  rbac: {
    currentUser: string
    role: Role
    department: string
    enforced: boolean
  }
  scopeRules: {
    included: string[]
    excludedPerScope12: string[]
    authorityNote: string
  }
}

export default function SystemGuideDrawer({
  open,
  onClose,
  role,
}: {
  open: boolean
  onClose: () => void
  role: Role
}) {
  const [tab, setTab] = useState<'status' | 'scope' | 'guide'>('status')
  const [status, setStatus] = useState<SystemStatusPayload | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    apiRequest<SystemStatusPayload>('/system/status')
      .then(setStatus)
      .catch(() => setStatus(null))
      .finally(() => setLoading(false))
  }, [open])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[120] flex justify-end bg-slate-900/45" onClick={onClose}>
      <div
        className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 chmsu-gradient text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <img src="/chmsu-logo.png" alt="CHMSU" className="w-9 h-9 rounded-full bg-white p-0.5 object-contain" />
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                CHMSU FacultyMatrix
              </div>
              <h2 className="text-sm font-extrabold">System Guide, Scope &amp; Live Status</h2>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-white/15 text-white text-lg cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 py-2.5 bg-[#F3F7F4] border-b border-[#DCE7E0] flex gap-1.5 shrink-0">
          {(
            [
              ['status', 'Live DB Status'],
              ['scope', 'Scope 1.2 & Rules'],
              ['guide', 'Quick Guide'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex-1 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                tab === id
                  ? 'bg-emerald-800 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-[#DCE7E0] hover:bg-emerald-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'status' && (
            <>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-emerald-950 flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                    {status ? status.database : 'Checking Supabase connection...'}
                  </span>
                  {status && (
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-white text-emerald-900 border border-emerald-200">
                      {status.totalRecords.toLocaleString()} live rows
                    </span>
                  )}
                </div>
                {status && (
                  <div className="text-[11px] text-emerald-900">
                    Active Term: <strong>{status.activeTerm?.term_label || '—'}</strong> · RBAC:{' '}
                    <strong>{status.rbac.enforced ? 'Enforced' : 'Off'}</strong> ({status.rbac.role})
                  </div>
                )}
              </div>

              {loading && !status ? (
                <div className="py-10 text-center text-xs text-slate-400">Querying live table counts...</div>
              ) : (
                <div className="rounded-2xl border border-[#DCE7E0] overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#F3F7F4] border-b border-[#DCE7E0] text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    Live Supabase Normalized Tables (13)
                  </div>
                  <div className="divide-y divide-slate-100">
                    {(status?.tables || []).map((t) => (
                      <div key={t.table} className="px-4 py-2 flex items-center justify-between text-xs">
                        <span className="font-mono text-slate-700">{t.table}</span>
                        <span className="font-mono font-bold text-emerald-800">{t.count.toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'scope' && (
            <div className="space-y-4 text-xs">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4">
                <div className="text-xs font-extrabold text-emerald-950 mb-2">
                  ✓ Active Conflict &amp; Validation Rules (Scope 1.2)
                </div>
                <ul className="space-y-1.5 text-slate-700">
                  {(status?.scopeRules.included || []).map((rule, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-emerald-700 font-bold">✓</span>
                      <span>{rule}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
                <div className="text-xs font-extrabold text-amber-950 mb-2">
                  Excluded from System Processing (Per Study Limitation 1.2)
                </div>
                <ul className="space-y-1.5 text-amber-900">
                  {(status?.scopeRules.excludedPerScope12 || []).map((item, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="font-bold">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl bg-[#F3F7F4] border border-[#DCE7E0] p-3.5 text-[11px] text-slate-600">
                <strong>Decision Authority:</strong>{' '}
                {status?.scopeRules.authorityNote ||
                  "Final scheduling decisions remain under the Department Chairperson's responsibility."}
              </div>
            </div>
          )}

          {tab === 'guide' && (
            <div className="space-y-3 text-xs">
              {role === 'chair' ? (
                <>
                  <GuideStep n="1" title="Manage College Directory" desc="Add or bulk-import Faculty, Courses, Rooms, and Classes scoped strictly to your CHMSU college." />
                  <GuideStep n="2" title="Plot, Auto-Plot, or Copy Previous Sem" desc="Drag classes onto the timetable, click Auto-Plot Drafts, or Copy Previous Semester schedules into Drafts." />
                  <GuideStep n="3" title="Save Snapshots & Auto-Resolve Conflicts" desc="Save a Snapshot checkpoint anytime, review ranked Auto-Resolve reasoning, and apply fixes in one click." />
                  <GuideStep n="4" title="Publish, Edit & Print Official CHMSU Forms" desc="Publish confirmed blocks, add/edit published schedules directly, print Room Door & Section Grids, or generate Dean/VPAA reports." />
                </>
              ) : (
                <>
                  <GuideStep n="1" title="Switch Semesters Anytime" desc="Use the top-bar semester dropdown to view your assigned courses, rooms, and schedules across terms." />
                  <GuideStep n="2" title="Set Teaching Availability" desc="Keep your AM/PM preferences and available days updated so Conflict Checking respects your schedule." />
                  <GuideStep n="3" title="Use the Scheduling Assistant" desc="Export your semester schedule to Google Calendar (.ics), print your CHMSU Teaching Load Slip, or request conflict-free slot adjustments." />
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function GuideStep({ n, title, desc }: { n: string; title: string; desc: string }) {
  return (
    <div className="rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] p-3.5 flex items-start gap-3">
      <span className="w-6 h-6 rounded-full bg-emerald-800 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
        {n}
      </span>
      <div>
        <div className="font-bold text-slate-900">{title}</div>
        <div className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">{desc}</div>
      </div>
    </div>
  )
}
