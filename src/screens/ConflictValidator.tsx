import { toast } from '../lib/toast'
import { useCallback, useEffect, useState } from 'react'
import {
  apiRequest,
  emitDataChanged,
  listRecords,
  type AcademicTerm,
} from '../lib/api'

interface ConflictScheduleSummary {
  schedule_id: number
  id: string
  course_code: string
  section: string
  instructor: string
  room: string
  day: string
  start_hour: number
  end_hour: number
}

interface ConflictRecommendation {
  strategy: string
  confidence: number
  canAutoApply: boolean
  targetScheduleCode: string | null
  targetScheduleId: number | null
  summary: string
  before: {
    day: string
    start_hour: number
    end_hour: number
    room: string
    instructor: string
  } | null
  after: {
    day: string
    start_hour: number
    end_hour: number
    room: string
    instructor: string
  } | null
  reasons: string[]
}

interface Conflict {
  id: string
  conflict_id: number
  type: 'hard' | 'soft'
  category: string
  title: string
  detail: string
  resolved: boolean
  resolution_note?: string
  department?: string | null
  schedule?: ConflictScheduleSummary | null
  relatedSchedule?: ConflictScheduleSummary | null
  recommendation?: ConflictRecommendation | null
}

type FacultyWorkload = {
  id: string
  name: string
  initials: string
  units: number
  max_units: number
  rank: string
  department: string
  hue: number
  subjects: string[]
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const HOURS = Array.from({ length: 14 }, (_, i) => i + 7)

function fmtH(h: number) {
  return `${h > 12 ? h - 12 : h}:00 ${h >= 12 ? 'PM' : 'AM'}`
}

function loadState(u: number, maxUnits: number) {
  const target = maxUnits <= 12 ? maxUnits : 21
  if (u > target) return { color: '#DC2626', label: 'Overloaded', bg: '#FFF1F2', badge: 'Dean Approval Req.' }
  if (u < Math.min(18, target)) return { color: '#15803D', label: 'Underloaded', bg: '#ECFDF5', badge: '' }
  return { color: '#059669', label: 'Full Load', bg: '#F0FDF4', badge: '' }
}

export default function ConflictValidator({
  activeTerm,
  userDepartment,
  onLocateSchedule,
}: {
  activeTerm?: AcademicTerm | null
  userDepartment?: string
  onLocateSchedule?: (scheduleCode: string) => void
}) {
  const [conflicts, setConflicts] = useState<Conflict[]>([])
  const [workload, setWorkload] = useState<FacultyWorkload[]>([])
  const [rooms, setRooms] = useState<{ id: string; name: string }[]>([])
  const [facultyList, setFacultyList] = useState<{ id: string; name: string }[]>([])

  const [expanded, setExpanded] = useState<string | null>(null)
  const [auditing, setAuditing] = useState(false)
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const [resolvingAll, setResolvingAll] = useState(false)
  const [banner, setBanner] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Swap / Reschedule modal state
  const [swapTarget, setSwapTarget] = useState<ConflictScheduleSummary | null>(null)
  const [swapForm, setSwapForm] = useState({
    day: 'Mon',
    start_hour: 8,
    end_hour: 10,
    room: '',
    instructor: '',
  })

  const scopedQuery = (() => {
    const params = new URLSearchParams()
    if (activeTerm?.term_id) params.set('term_id', String(activeTerm.term_id))
    if (userDepartment) params.set('department', userDepartment)
    return params.toString() || undefined
  })()

  const deptOnlyQuery = userDepartment
    ? `department=${encodeURIComponent(userDepartment)}`
    : undefined

  const reloadAll = useCallback(async () => {
    try {
      const [cRows, wRows, rRows, fRows] = await Promise.all([
        listRecords<Conflict>('conflicts', scopedQuery),
        listRecords<FacultyWorkload>('faculty_workloads', scopedQuery),
        listRecords<{ id: string; name: string }>('rooms', deptOnlyQuery),
        listRecords<{ id: string; name: string }>('faculty', deptOnlyQuery),
      ])
      setConflicts(cRows)
      setWorkload(wRows)
      setRooms(rRows)
      setFacultyList(fRows)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load conflict audit data.')
    }
  }, [scopedQuery, deptOnlyQuery])

  useEffect(() => {
    void reloadAll()
  }, [reloadAll])

  async function runFullAudit() {
    setAuditing(true)
    try {
      await apiRequest('/conflicts/audit', {
        method: 'POST',
        body: JSON.stringify({ term_id: activeTerm?.term_id }),
      })
      emitDataChanged()
      await reloadAll()
      setBanner('Full conflict & workload audit completed against live Supabase schedules and faculty preferences.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Audit failed.')
    } finally {
      setAuditing(false)
    }
  }

  async function autoResolve(conflict: Conflict) {
    setResolvingId(conflict.id)
    try {
      const res = await apiRequest<{ message: string }>(`/conflicts/${conflict.id}/auto-resolve`, {
        method: 'POST',
      })
      emitDataChanged()
      await reloadAll()
      setBanner(`Recommended Solution Applied: ${res.message}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to auto-resolve conflict.')
    } finally {
      setResolvingId(null)
    }
  }

  async function autoResolveAll() {
    setResolvingAll(true)
    try {
      const res = await apiRequest<{
        resolvedCount: number
        resolutions: { conflict_id: number; category: string; message: string }[]
      }>('/conflicts/auto-resolve-all', {
        method: 'POST',
        body: JSON.stringify({
          term_id: activeTerm?.term_id,
          ...(userDepartment ? { department: userDepartment } : {}),
        }),
      })
      emitDataChanged()
      await reloadAll()
      setBanner(
        res.resolvedCount > 0
          ? `Auto-resolved ${res.resolvedCount} conflict${res.resolvedCount === 1 ? '' : 's'} using the highest-ranked recommended solutions.`
          : 'No unresolved conflicts to auto-resolve.',
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to auto-resolve all conflicts.')
    } finally {
      setResolvingAll(false)
    }
  }

  async function toggleManualOverride(conflict: Conflict) {
    try {
      await apiRequest(`/conflicts/${conflict.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          resolved: !conflict.resolved,
          resolution_note: !conflict.resolved ? 'Approved via Department Chairperson override' : '',
        }),
      })
      emitDataChanged()
      await reloadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update conflict status.')
    }
  }

  function openSwapModal(conflict: Conflict) {
    const target = conflict.relatedSchedule || conflict.schedule
    if (!target) {
      toast.error('No specific schedule block is linked to this warning.')
      return
    }
    setSwapTarget(target)
    setSwapForm({
      day: target.day,
      start_hour: target.start_hour,
      end_hour: target.end_hour,
      room: target.room,
      instructor: target.instructor,
    })
  }

  async function submitSwap() {
    if (!swapTarget) return
    if (swapForm.end_hour <= swapForm.start_hour) {
      toast.error('End hour must be after start hour.')
      return
    }
    try {
      await apiRequest('/conflicts/swap', {
        method: 'POST',
        body: JSON.stringify({
          schedule_code: swapTarget.id,
          ...swapForm,
        }),
      })
      setSwapTarget(null)
      emitDataChanged()
      await reloadAll()
      setBanner(`Rescheduled ${swapTarget.course_code} (${swapTarget.section}) and re-ran live conflict check.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to reschedule slot.')
    }
  }

  const active = conflicts.filter((c) => !c.resolved)
  const hard = active.filter((c) => c.type === 'hard')
  const soft = active.filter((c) => c.type === 'soft')

  const stats = [
    { label: 'Total Assigned Units', value: String(workload.reduce((total, f) => total + f.units, 0)), sub: `across ${workload.length} faculty`, icon: '📊', color: '#ECFDF5', accent: '#0B5D36' },
    { label: 'Underloaded Faculty', value: String(workload.filter((f) => f.units < Math.min(18, f.max_units)).length), sub: 'below regular load', icon: '📉', color: '#ECFDF5', accent: '#15803D' },
    { label: 'Overloaded Faculty', value: String(workload.filter((f) => f.units > (f.max_units <= 12 ? f.max_units : 21)).length), sub: 'Needs Dean approval', icon: '📈', color: '#FFF1F2', accent: '#DC2626' },
    { label: 'Active Hard Conflicts', value: String(hard.length), sub: `${soft.length} soft warnings`, icon: '🚨', color: hard.length > 0 ? '#FFF1F2' : '#F0FDF4', accent: hard.length > 0 ? '#DC2626' : '#059669' },
  ]

  return (
    <div className="flex flex-col flex-1 overflow-y-auto" style={{ background: '#F3F7F4' }}>
      {error && (
        <div role="alert" className="m-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Database sync error: {error}
        </div>
      )}

      {/* Page Header */}
      <div className="shrink-0 px-6 pt-5 pb-4 bg-white border-b" style={{ borderColor: '#DCE7E0' }}>
        <div className="flex items-start justify-between mb-4 gap-4 flex-wrap">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold text-slate-900">Conflict Checking &amp; Auto-Resolver</h1>
              {userDepartment && (
                <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                  {userDepartment}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time conflict audit with ranked Auto-Resolve recommendations and reasoning · {activeTerm?.term_label || 'Active Term'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {active.length > 0 && (
              <button
                onClick={() => void autoResolveAll()}
                disabled={resolvingAll}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 cursor-pointer"
                style={{ background: 'linear-gradient(135deg,#B45309,#D97706)' }}
              >
                {resolvingAll ? 'Applying Fixes...' : `✨ Auto-Resolve All (${active.length})`}
              </button>
            )}
            <button
              onClick={() => void runFullAudit()}
              disabled={auditing}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60 cursor-pointer"
              style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
            >
              {auditing ? 'Auditing...' : 'Run Full Audit'}
            </button>
          </div>
        </div>

        {banner && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between">
            <span>{banner}</span>
            <button onClick={() => setBanner(null)} className="font-bold text-emerald-700 cursor-pointer">✕</button>
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {stats.map((s) => (
            <div key={s.label} className="rounded-2xl p-4 flex items-center gap-3" style={{ background: s.color, border: `1.5px solid ${s.accent}22` }}>
              <span className="text-2xl shrink-0">{s.icon}</span>
              <div>
                <div className="text-2xl font-bold leading-none" style={{ color: s.accent }}>{s.value}</div>
                <div className="text-[10px] font-semibold mt-1" style={{ color: s.accent }}>{s.label}</div>
                <div className="text-[10px] text-slate-400 mt-0.5">{s.sub}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Split Body */}
      <div className="flex flex-1 overflow-hidden min-h-[560px]">
        {/* Left: Real-Time Conflict Feed */}
        <div className="flex-1 overflow-y-auto border-r p-5" style={{ borderColor: '#DCE7E0' }}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-slate-900 text-sm">Real-Time Conflict Feed</h2>
            <div className="flex gap-2 text-[10px]">
              <span className="px-2.5 py-1 rounded-full font-bold" style={{ background: '#FEE2E2', color: '#DC2626' }}>{hard.length} Hard</span>
              <span className="px-2.5 py-1 rounded-full font-bold" style={{ background: '#FEF3C7', color: '#D97706' }}>{soft.length} Soft</span>
            </div>
          </div>

          <div className="space-y-3">
            {conflicts.map((c) => (
              <div
                key={c.id}
                className="bg-white rounded-2xl overflow-hidden transition-all"
                style={{
                  border: c.resolved ? '1px solid #DCE7E0' : c.type === 'hard' ? '1.5px solid #FECACA' : '1.5px solid #FDE68A',
                  opacity: c.resolved ? 0.65 : 1,
                }}
              >
                <div className="px-4 py-3.5 cursor-pointer flex gap-3.5" onClick={() => setExpanded(expanded === c.id ? null : c.id)}>
                  <div className={`shrink-0 w-9 h-9 rounded-xl flex items-center justify-center text-base ${c.resolved ? 'bg-green-100' : c.type === 'hard' ? 'bg-red-100' : 'bg-amber-100'}`}>
                    {c.resolved ? '✓' : c.type === 'hard' ? '🚨' : '⚠️'}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${c.resolved ? 'bg-green-100 text-green-700' : c.type === 'hard' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                        {c.resolved ? 'Resolved' : c.type === 'hard' ? 'Hard Conflict' : 'Soft Warning'}
                      </span>
                      <span className="text-[10px] text-slate-400">{c.category}</span>
                    </div>
                    <p className="text-xs font-semibold text-slate-800 leading-snug">{c.title}</p>
                    {expanded === c.id && (
                      <div className="mt-2 space-y-1">
                        <p className="text-[11px] text-slate-600 leading-relaxed">{c.detail}</p>
                        {c.resolution_note && (
                          <p className="text-[10px] text-emerald-700 font-semibold">Note: {c.resolution_note}</p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0 flex flex-col items-end gap-1.5 ml-2">
                    {!c.resolved ? (
                      <div className="flex gap-1.5 flex-wrap justify-end">
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            void autoResolve(c)
                          }}
                          disabled={resolvingId === c.id}
                          className="text-[10px] px-3 py-1.5 rounded-lg font-bold text-white shadow-xs hover:opacity-95 disabled:opacity-60 cursor-pointer"
                          style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 60%,#15803D)' }}
                        >
                          {resolvingId === c.id ? 'Applying...' : '✨ Apply Recommended Fix'}
                        </button>
                        {(c.schedule || c.relatedSchedule) && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              openSwapModal(c)
                            }}
                            className="text-[10px] px-2.5 py-1.5 rounded-lg font-bold border text-slate-600 hover:bg-[#F3F7F4] cursor-pointer"
                            style={{ borderColor: '#DCE7E0' }}
                          >
                            Swap Slot
                          </button>
                        )}
                        {c.schedule && onLocateSchedule && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              onLocateSchedule(c.schedule!.id)
                            }}
                            className="text-[10px] px-2.5 py-1.5 rounded-lg font-bold border text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                            style={{ borderColor: '#A7F3D0' }}
                          >
                            Locate
                          </button>
                        )}
                      </div>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          void toggleManualOverride(c)
                        }}
                        className="text-[10px] px-2.5 py-1 rounded-lg border text-slate-500 hover:bg-[#F3F7F4] cursor-pointer"
                        style={{ borderColor: '#DCE7E0' }}
                      >
                        Reopen
                      </button>
                    )}
                  </div>
                </div>

                {/* RECOMMENDED AUTO-RESOLVE OVERVIEW */}
                {!c.resolved && c.recommendation && (
                  <div className="mx-4 mb-4 rounded-xl bg-emerald-50/75 border border-emerald-200 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-800 text-white">
                          Recommended Solution
                        </span>
                        <span className="text-xs font-bold text-emerald-950">
                          {c.recommendation.strategy}
                        </span>
                      </div>
                      <span className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-white text-emerald-800 border border-emerald-200">
                        {c.recommendation.confidence}% Match
                      </span>
                    </div>

                    <p className="text-[11px] font-medium text-slate-700 leading-relaxed">
                      {c.recommendation.summary}
                    </p>

                    {c.recommendation.before && c.recommendation.after && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-lg bg-white border border-red-100 px-3 py-2">
                          <div className="text-[9px] font-bold uppercase text-red-600">Current (Conflicting)</div>
                          <div className="font-mono font-semibold text-slate-800 mt-0.5">
                            {c.recommendation.before.day} {fmtH(c.recommendation.before.start_hour)}–{fmtH(c.recommendation.before.end_hour)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {c.recommendation.before.room} · {c.recommendation.before.instructor}
                          </div>
                        </div>
                        <div className="rounded-lg bg-white border border-emerald-200 px-3 py-2">
                          <div className="text-[9px] font-bold uppercase text-emerald-700">Proposed (Conflict-Free)</div>
                          <div className="font-mono font-bold text-emerald-900 mt-0.5">
                            {c.recommendation.after.day} {fmtH(c.recommendation.after.start_hour)}–{fmtH(c.recommendation.after.end_hour)}
                          </div>
                          <div className="text-[10px] text-emerald-800 font-medium">
                            {c.recommendation.after.room} · {c.recommendation.after.instructor}
                          </div>
                        </div>
                      </div>
                    )}

                    {c.recommendation.reasons && c.recommendation.reasons.length > 0 && (
                      <div>
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 mb-1">
                          Why This Is the Most Recommended Solution
                        </div>
                        <ul className="space-y-1">
                          {c.recommendation.reasons.map((reason, idx) => (
                            <li key={idx} className="text-[11px] text-slate-700 flex items-start gap-1.5 leading-snug">
                              <span className="text-emerald-700 font-bold shrink-0">✓</span>
                              <span>{reason}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {conflicts.length === 0 && (
              <div className="bg-white rounded-2xl border border-emerald-200 p-10 text-center">
                <div className="text-3xl mb-2">✅</div>
                <div className="text-sm font-bold text-emerald-800">No Scheduling Conflicts Detected</div>
                <p className="text-xs text-slate-500 mt-1">
                  All plotted classes for {activeTerm?.term_label || 'the active term'} pass room, faculty, section, lunch break, and availability checks.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Right: Faculty Workload Audit */}
        <div className="w-80 xl:w-96 shrink-0 overflow-y-auto p-5" style={{ background: '#FAFAFA' }}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-slate-900 text-sm">Faculty Workload Audit</h2>
            <div className="flex items-center gap-2.5 text-[10px] font-semibold">
              {[['#15803D', 'Under'], ['#059669', 'Full'], ['#DC2626', 'Over']].map(([c, l]) => (
                <span key={l} className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ background: c }} />{l}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {workload.map((f) => {
              const st = loadState(f.units, f.max_units)
              const pct = Math.min((f.units / f.max_units) * 100, 100)
              return (
                <div key={f.id} className="bg-white rounded-2xl p-4" style={{ border: st.label === 'Overloaded' ? '1.5px solid #FECACA' : '1px solid #DCE7E0' }}>
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-9 h-9 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0" style={{ background: `hsl(${f.hue},58%,43%)` }}>
                      {f.initials}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-slate-800 truncate">{f.name}</div>
                      <div className="text-[10px] text-slate-400">{f.rank} · {f.department}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-base font-bold leading-none" style={{ color: st.color }}>{f.units}</div>
                      <div className="text-[9px] text-slate-400">/ {f.max_units}u</div>
                    </div>
                  </div>

                  <div className="h-3 rounded-full overflow-hidden mb-2 relative" style={{ background: '#F1F5F9' }}>
                    <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: st.color }} />
                  </div>

                  <div className="flex items-center justify-between mb-1">
                    <div className="flex gap-1.5 flex-wrap">
                      {f.subjects.length > 0 ? (
                        f.subjects.map((s) => (
                          <span key={s} className="text-[9px] font-mono font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">{s}</span>
                        ))
                      ) : (
                        <span className="text-[9px] text-slate-400">No classes assigned</span>
                      )}
                    </div>
                    <span className="text-[9px] font-bold px-2 py-0.5 rounded-full ml-1 shrink-0" style={{ background: st.bg, color: st.color }}>
                      {st.label}
                    </span>
                  </div>

                  {st.badge && (
                    <div className="mt-1.5 px-2.5 py-1 rounded-lg text-[9px] font-bold text-red-700" style={{ background: '#FFF1F2', border: '1px solid #FECACA' }}>
                      ⚠ {st.badge}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* SWAP / RESCHEDULE MODAL */}
      {swapTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50" onClick={() => setSwapTarget(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-bold text-slate-900">Reschedule / Swap Slot</h2>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              {swapTarget.course_code} · {swapTarget.section} (Current: {swapTarget.day} {fmtH(swapTarget.start_hour)}–{fmtH(swapTarget.end_hour)})
            </p>

            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Day</label>
                  <select value={swapForm.day} onChange={(e) => setSwapForm({ ...swapForm, day: e.target.value })} className="w-full px-2.5 py-2 border rounded-xl text-xs">
                    {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Start</label>
                  <select value={swapForm.start_hour} onChange={(e) => setSwapForm({ ...swapForm, start_hour: Number(e.target.value) })} className="w-full px-2.5 py-2 border rounded-xl text-xs">
                    {HOURS.map((h) => <option key={h} value={h}>{fmtH(h)}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">End</label>
                  <select value={swapForm.end_hour} onChange={(e) => setSwapForm({ ...swapForm, end_hour: Number(e.target.value) })} className="w-full px-2.5 py-2 border rounded-xl text-xs">
                    {HOURS.concat(21).filter((h) => h > swapForm.start_hour).map((h) => <option key={h} value={h}>{fmtH(h)}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Room</label>
                <select value={swapForm.room} onChange={(e) => setSwapForm({ ...swapForm, room: e.target.value })} className="w-full px-3 py-2 border rounded-xl text-xs">
                  {rooms.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Instructor</label>
                <select value={swapForm.instructor} onChange={(e) => setSwapForm({ ...swapForm, instructor: e.target.value })} className="w-full px-3 py-2 border rounded-xl text-xs">
                  {facultyList.map((f) => <option key={f.id} value={f.name}>{f.name}</option>)}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setSwapTarget(null)} className="px-4 py-2 rounded-xl border text-xs font-semibold text-slate-600">Cancel</button>
              <button onClick={() => void submitSwap()} className="px-4 py-2 rounded-xl text-xs font-bold text-white" style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}>
                Apply &amp; Re-Validate
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
