import { useEffect, useState } from 'react'
import type { Role, Screen } from '../App'
import { apiRequest, type AcademicTerm, type AuthenticatedUser } from '../lib/api'

type DashboardResponse = {
  activeTerm: AcademicTerm | null
  todayLabel: string
  stats: {
    todayClasses: number
    weeklyClasses: number
    teachingHours: number
    unreadNotifications: number
    totalNotifications: number
    totalFaculty: number
    totalRooms: number
    unassignedClasses: number
    publishedClasses: number
    hardConflicts: number
    softConflicts: number
  }
  todaySchedules: {
    id: string
    course_code: string
    class_name: string
    section: string
    instructor: string
    room: string
    day: string
    start_hour: number
    end_hour: number
    conflict: boolean
    schedule_status: string
  }[]
  classes: {
    id: string
    code: string
    name: string
    section: string
    faculty: string
    room: string
    units: number
    status: string
  }[]
  notifications: {
    id: number
    type: 'schedule' | 'conflict' | 'announcement' | 'system'
    title: string
    message: string
    date: string
    time: string
    unread: boolean
  }[]
  departmentBreakdown?: {
    code: string
    name: string
    facultyCount: number
    classCount: number
    scheduledCount: number
    conflictCount: number
  }[]
  availability?: {
    available_days: string[]
    preferred_am_hours: string[]
    preferred_pm_hours: string[]
    am_available: boolean
    pm_available: boolean
    notes?: string
  } | null
}

function formatHour(hour: number) {
  const displayHour = hour % 12 || 12
  return `${displayHour}:00 ${hour >= 12 ? 'PM' : 'AM'}`
}

type DashboardProps = {
  role: Role
  currentUser: AuthenticatedUser | null
  activeTerm: AcademicTerm | null
  onNavigate: (screen: Screen) => void
}

export default function Dashboard({
  role,
  currentUser,
  activeTerm,
  onNavigate,
}: DashboardProps) {
  const isChair = role === 'chair'
  const [data, setData] = useState<DashboardResponse | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const params = new URLSearchParams({ role })
    if (currentUser?.facultyId) params.set('faculty_id', currentUser.facultyId)
    if (activeTerm?.term_id) params.set('term_id', String(activeTerm.term_id))

    apiRequest<DashboardResponse>(`/dashboard?${params.toString()}`)
      .then((res) => {
        if (!active) return
        setData(res)
        setLoadError(null)
      })
      .catch((error: unknown) => {
        if (!active) return
        setLoadError(error instanceof Error ? error.message : 'Unable to load dashboard data.')
      })

    return () => {
      active = false
    }
  }, [role, currentUser?.facultyId, activeTerm?.term_id])

  const stats = data?.stats
  const schedules = data?.todaySchedules ?? []
  const classes = data?.classes ?? []
  const notifications = data?.notifications ?? []

  return (
    <div className="flex-1 overflow-y-auto bg-[#F3F7F4]">
      <div className="max-w-7xl mx-auto p-6 space-y-6">
        {loadError && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Database sync error: {loadError}
          </div>
        )}

        {/* CHMSU HERO BANNER */}
        <div className="relative rounded-3xl chmsu-hero-pattern text-white overflow-hidden shadow-lg border border-emerald-900/40">
          <div className="absolute inset-0 chmsu-grid-overlay pointer-events-none" />
          <img
            src="/chmsu-logo.png"
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none absolute -right-10 -top-10 w-64 h-64 opacity-[0.09] object-contain"
          />

          <div className="relative z-10 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div className="flex items-start sm:items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-white/95 p-1 shadow-md ring-2 ring-amber-400/80 shrink-0 hidden sm:block">
                <img src="/chmsu-logo.png" alt="CHMSU" className="w-full h-full object-contain" />
              </div>
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-bold text-amber-300 mb-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                  {activeTerm?.term_label || data?.activeTerm?.term_label || 'Active Term'}
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
                  Welcome, {currentUser?.name || (isChair ? 'Department Chairperson' : 'Faculty')}
                </h1>
                <p className="text-xs sm:text-sm text-emerald-100/90 mt-1 max-w-2xl">
                  {isChair
                    ? 'Carlos Hilado Memorial State University — Live multi-department class plotting, real-time conflict auditing, and official schedule publishing.'
                    : `${currentUser?.department || 'CHMSU'} · Review your assigned classes, weekly timetable, and teaching availability preferences.`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 shrink-0">
              {isChair ? (
                <>
                  <button
                    onClick={() => onNavigate('classScheduling')}
                    className="px-4 py-2.5 rounded-xl text-xs font-bold bg-amber-400 text-emerald-950 hover:bg-amber-300 shadow-md transition-colors cursor-pointer"
                  >
                    Open Class Plotter →
                  </button>
                  <button
                    onClick={() => onNavigate('conflicts')}
                    className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white/15 text-white border border-white/25 hover:bg-white/20 backdrop-blur-sm transition-colors cursor-pointer"
                  >
                    Audit Conflicts ({stats?.hardConflicts ?? 0})
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => onNavigate('mySchedule')}
                    className="px-4 py-2.5 rounded-xl text-xs font-bold bg-amber-400 text-emerald-950 hover:bg-amber-300 shadow-md transition-colors cursor-pointer"
                  >
                    View My Schedule →
                  </button>
                  <button
                    onClick={() => onNavigate('availability')}
                    className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white/15 text-white border border-white/25 hover:bg-white/20 backdrop-blur-sm transition-colors cursor-pointer"
                  >
                    Update Availability
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* KPI SUMMARY CARDS */}
        {isChair ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="Plotted Classes"
              value={stats?.weeklyClasses ?? 0}
              sub={`${stats?.unassignedClasses ?? 0} unassigned ready to plot`}
              icon="📅"
              accent="#0B5D36"
              iconBg="#ECFDF5"
              onClick={() => onNavigate('classScheduling')}
            />
            <KpiCard
              label="Active Hard Conflicts"
              value={stats?.hardConflicts ?? 0}
              sub={`${stats?.softConflicts ?? 0} soft preference warnings`}
              icon="🚨"
              accent={(stats?.hardConflicts ?? 0) > 0 ? '#DC2626' : '#059669'}
              iconBg={(stats?.hardConflicts ?? 0) > 0 ? '#FEF2F2' : '#ECFDF5'}
              onClick={() => onNavigate('conflicts')}
            />
            <KpiCard
              label="Published Schedules"
              value={stats?.publishedClasses ?? 0}
              sub={`${stats?.totalFaculty ?? 0} faculty · ${stats?.totalRooms ?? 0} campus rooms`}
              icon="✅"
              accent="#047857"
              iconBg="#D1FAE5"
              onClick={() => onNavigate('publishedSchedules')}
            />
            <KpiCard
              label="University Notices"
              value={stats?.totalNotifications ?? 0}
              sub={`${stats?.unreadNotifications ?? 0} unread alerts`}
              icon="🔔"
              accent="#B45309"
              iconBg="#FEF3C7"
              onClick={() => onNavigate('notifications')}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="Today's Classes"
              value={stats?.todayClasses ?? 0}
              sub={`${schedules.filter((i) => i.start_hour < 12).length} morning · ${schedules.filter((i) => i.start_hour >= 12).length} afternoon`}
              icon="📚"
              accent="#0B5D36"
              iconBg="#ECFDF5"
              onClick={() => onNavigate('mySchedule')}
            />
            <KpiCard
              label="Weekly Classes"
              value={stats?.weeklyClasses ?? 0}
              sub="Monday – Saturday"
              icon="🗓"
              accent="#15803D"
              iconBg="#DCFCE7"
              onClick={() => onNavigate('mySchedule')}
            />
            <KpiCard
              label="Teaching Hours"
              value={stats?.teachingHours ?? 0}
              sub={`${currentUser?.units ?? 0} / ${currentUser?.max_units ?? 24} assigned units`}
              icon="⏱"
              accent="#B45309"
              iconBg="#FEF3C7"
              onClick={() => onNavigate('myClasses')}
            />
            <KpiCard
              label="Notifications"
              value={stats?.totalNotifications ?? 0}
              sub={`${stats?.unreadNotifications ?? 0} unread updates`}
              icon="🔔"
              accent="#047857"
              iconBg="#ECFDF5"
              onClick={() => onNavigate('notifications')}
            />
          </div>
        )}

        {/* LIVE MULTI-DEPARTMENT SCHEDULING COVERAGE (CHAIR) */}
        {isChair && (data?.departmentBreakdown?.length ?? 0) > 0 && (
          <div className="chmsu-card rounded-2xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display font-bold text-slate-900">
                  CHMSU Colleges &amp; Multi-Department Coverage
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Real-time class plotting progress across all active colleges
                </p>
              </div>
              <button
                onClick={() => onNavigate('matrix')}
                className="text-xs font-bold text-emerald-800 hover:text-emerald-950 cursor-pointer"
              >
                Open Master Matrix →
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {data!.departmentBreakdown!.map((dept) => {
                const pct =
                  dept.classCount > 0
                    ? Math.round((dept.scheduledCount / dept.classCount) * 100)
                    : 0
                return (
                  <div
                    key={dept.code}
                    className="rounded-2xl border border-[#DCE7E0] p-4 bg-[#F9FBF9] hover:border-emerald-400 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg bg-emerald-900 text-amber-300 font-mono">
                        {dept.code}
                      </span>
                      {dept.conflictCount > 0 ? (
                        <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-red-100 text-red-700">
                          ⚠ {dept.conflictCount} conflict{dept.conflictCount > 1 ? 's' : ''}
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                          ✓ Conflict-Free
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-bold text-slate-800 mt-2.5 truncate">
                      {dept.name}
                    </div>
                    <div className="mt-3">
                      <div className="flex justify-between text-[10px] text-slate-500 mb-1">
                        <span>{dept.scheduledCount} / {dept.classCount} classes plotted</span>
                        <span className="font-bold text-emerald-800">{pct}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-emerald-100 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.min(100, pct)}%`,
                            background: dept.conflictCount > 0
                              ? 'linear-gradient(90deg,#0B5D36,#D97706)'
                              : 'linear-gradient(90deg,#0B5D36,#16A34A)',
                          }}
                        />
                      </div>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-2">
                      {dept.facultyCount} faculty assigned
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* MAIN GRID: SCHEDULE + NOTIFICATIONS */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 chmsu-card rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-slate-900">
                  {isChair ? 'Active Term Schedule Highlights' : "Today's / Upcoming Schedule"}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isChair
                    ? 'Recent plotted classes across CHMSU colleges'
                    : 'Your confirmed and draft teaching blocks'}
                </p>
              </div>
              <button
                onClick={() => onNavigate(isChair ? 'matrix' : 'mySchedule')}
                className="text-xs font-bold text-emerald-800 hover:text-emerald-950 cursor-pointer"
              >
                View Full Schedule →
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {schedules.map((item) => (
                <div key={item.id} className="p-5 flex items-center gap-4 hover:bg-emerald-50/30 transition-colors">
                  <div className="w-32 shrink-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700">{item.day}</div>
                    <div className="text-xs font-bold text-emerald-900 mt-0.5">
                      {formatHour(item.start_hour)} – {formatHour(item.end_hour)}
                    </div>
                  </div>
                  <div className={`w-1.5 h-12 rounded-full ${item.conflict ? 'bg-red-500' : 'bg-emerald-700'}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-900">{item.course_code}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {item.section}
                      </span>
                      {item.conflict && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                          ⚠ Conflict
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 mt-1">{item.class_name}</div>
                    <div className="text-xs text-slate-400 mt-1">
                      📍 {item.room} · 👤 {item.instructor}
                    </div>
                  </div>
                </div>
              ))}
              {schedules.length === 0 && (
                <div className="p-10 text-center text-xs text-slate-400">
                  No classes scheduled yet for this view.
                </div>
              )}
            </div>
          </div>

          <div className="chmsu-card rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-slate-900">Notices &amp; Alerts</h2>
                <p className="text-xs text-slate-500 mt-0.5">Recent campus updates</p>
              </div>
              <button
                onClick={() => onNavigate('notifications')}
                className="text-xs font-bold text-emerald-800 hover:text-emerald-950 cursor-pointer"
              >
                View All
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {notifications.slice(0, 4).map((notification) => (
                <div key={notification.id} className="p-4 flex gap-3 hover:bg-emerald-50/30 transition-colors">
                  <div className="w-9 h-9 shrink-0 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-sm">
                    {notification.type === 'conflict' ? '⚠️' : notification.type === 'announcement' ? '📢' : '📅'}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-800">{notification.title}</span>
                      {notification.unread && <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">{notification.message}</div>
                    <div className="text-[10px] text-slate-400 mt-1">{notification.date} · {notification.time}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* BOTTOM SECTION: CLASSES + QUICK ACTIONS */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="chmsu-card rounded-2xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display font-bold text-slate-900">
                  {isChair ? 'Active Term Classes' : 'My Assigned Classes'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isChair ? 'Recent offerings across colleges' : 'Classes currently assigned to you'}
                </p>
              </div>
              <button
                onClick={() => onNavigate(isChair ? 'classManagement' : 'myClasses')}
                className="text-xs font-bold text-emerald-800 hover:text-emerald-950 cursor-pointer"
              >
                View All →
              </button>
            </div>

            <div className="space-y-2.5">
              {classes.slice(0, 4).map((item) => (
                <div key={item.id} className="border border-[#DCE7E0] rounded-xl p-3.5 hover:border-emerald-300 transition-colors bg-[#FAFDFB]">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-extrabold text-emerald-800 font-mono">{item.code}</div>
                      <div className="text-xs font-semibold text-slate-800 mt-0.5">{item.name}</div>
                    </div>
                    <span className="text-[10px] px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 font-bold shrink-0">
                      {item.units}u · {item.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-2">
                    Section: <strong>{item.section}</strong> · Room: {item.room}
                  </div>
                </div>
              ))}
              {classes.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-400">No classes assigned yet.</div>
              )}
            </div>
          </div>

          <div className="chmsu-card rounded-2xl p-5">
            <div className="mb-4">
              <h2 className="font-display font-bold text-slate-900">Quick Actions</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isChair ? 'Jump directly to CHMSU scheduling tools' : 'Quickly access your faculty tools'}
              </p>
            </div>

            {isChair ? (
              <div className="grid grid-cols-2 gap-3">
                <QuickAction title="Class Scheduling" description="Plot classes & allocate rooms" onClick={() => onNavigate('classScheduling')} />
                <QuickAction title="Conflict Checking" description="Audit & resolve overlaps" onClick={() => onNavigate('conflicts')} />
                <QuickAction title="Schedule Matrix" description="Visualize by college, room, faculty" onClick={() => onNavigate('matrix')} />
                <QuickAction title="Published Schedules" description="Review & release official timetable" onClick={() => onNavigate('publishedSchedules')} />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <QuickAction title="My Schedule" description="View weekly timetable" onClick={() => onNavigate('mySchedule')} />
                <QuickAction title="My Classes" description="View assigned classes" onClick={() => onNavigate('myClasses')} />
                <QuickAction title="Availability" description="Update teaching preferences" onClick={() => onNavigate('availability')} />
                <QuickAction title="Courses" description="View course information" onClick={() => onNavigate('courseInformation')} />
              </div>
            )}
          </div>
        </div>

        {/* SAVED AVAILABILITY SNAPSHOT (FACULTY) */}
        {!isChair && data?.availability && (
          <div className="chmsu-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-l-4 border-l-emerald-700">
            <div>
              <h2 className="font-display font-bold text-slate-900 text-sm">Your Saved Availability Preferences</h2>
              <p className="text-xs text-slate-600 mt-1">
                Available Days:{' '}
                <strong className="text-emerald-900">
                  {data.availability.available_days?.join(', ') || 'None selected'}
                </strong>
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Preferred Hours: {data.availability.preferred_am_hours?.length || 0} AM slots ·{' '}
                {data.availability.preferred_pm_hours?.length || 0} PM slots
              </p>
            </div>
            <button
              onClick={() => onNavigate('availability')}
              className="px-4 py-2.5 rounded-xl text-xs font-bold text-white shrink-0 self-start sm:self-auto chmsu-gradient cursor-pointer"
            >
              Update Availability
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function KpiCard({
  label,
  value,
  sub,
  icon,
  accent,
  iconBg,
  onClick,
}: {
  label: string
  value: number
  sub: string
  icon: string
  accent: string
  iconBg: string
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left chmsu-card chmsu-card-hover rounded-2xl p-5 flex items-start justify-between gap-3 cursor-pointer"
    >
      <div>
        <div className="text-xs font-semibold text-slate-500">{label}</div>
        <div className="font-display text-3xl font-extrabold mt-2" style={{ color: accent }}>
          {value}
        </div>
        <div className="text-[11px] text-slate-500 mt-1">{sub}</div>
      </div>
      <div
        className="w-11 h-11 rounded-2xl flex items-center justify-center text-xl shrink-0"
        style={{ background: iconBg }}
      >
        {icon}
      </div>
    </button>
  )
}

function QuickAction({ title, description, onClick }: { title: string; description: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="text-left p-4 rounded-xl border border-[#DCE7E0] bg-[#FAFDFB] hover:border-emerald-500 hover:bg-emerald-50/70 transition-all cursor-pointer"
    >
      <div className="text-sm font-bold text-slate-800">{title}</div>
      <div className="text-[11px] text-slate-500 mt-1">{description}</div>
      <div className="text-xs font-bold text-emerald-800 mt-3">Open →</div>
    </button>
  )
}
