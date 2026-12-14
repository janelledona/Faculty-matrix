import { useCallback, useEffect, useState } from 'react'
import { apiRequest, type AcademicTerm } from '../lib/api'

interface AnalyticsResponse {
  department: string
  activeTerm: AcademicTerm | null
  totals: {
    termClasses: number
    termUnits: number
    totalRooms: number
    avgRoomUtilizationPct: number
    activeFaculty: number
    total3YearSchedules: number
    unresolvedConflicts: number
    peakLabel: string
  }
  yearlyTrend: {
    school_year: string
    label: string
    totalClasses: number
    totalUnits: number
    oldCurriculum: number
    currentCurriculum: number
    activeFaculty: number
    roomsUsed: number
  }[]
  heatmap: {
    days: string[]
    hours: number[]
    matrix: Record<string, Record<number, number>>
    maxSlotCount: number
  }
  roomUtilization: {
    room_code: string
    room_name: string
    building: string
    room_type: string
    capacity: number
    status: string
    classCount: number
    bookedHours: number
    utilizationPct: number
  }[]
  facultyLoadSummary: {
    faculty_id: string
    name: string
    rank: string
    employment: string
    status: string
    classCount: number
    units: number
    maxUnits: number
    hoursPerWeek: number
    loadStatus: 'Underloaded' | 'Full Load' | 'Overloaded'
  }[]
}

function fmtH(h: number) {
  if (h === 12) return '12 PM'
  return h < 12 ? `${h} AM` : `${h - 12} PM`
}

export default function ReportsAnalytics({
  activeTerm,
  userDepartment,
}: {
  activeTerm: AcademicTerm | null
  userDepartment?: string
}) {
  const [data, setData] = useState<AnalyticsResponse | null>(null)
  const [scopeAllColleges, setScopeAllColleges] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const targetDept = scopeAllColleges ? 'All' : userDepartment || 'All'

  const loadAnalytics = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (activeTerm?.term_id) params.set('term_id', String(activeTerm.term_id))
      if (targetDept !== 'All') params.set('department', targetDept)
      const res = await apiRequest<AnalyticsResponse>(`/analytics/department?${params.toString()}`)
      setData(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics report.')
    } finally {
      setLoading(false)
    }
  }, [activeTerm?.term_id, targetDept])

  useEffect(() => {
    void loadAnalytics()
  }, [loadAnalytics])

  function printDeanReport() {
    if (!data) return
    const w = window.open('', '_blank', 'width=1050,height=780')
    if (!w) return

    const trendRows = data.yearlyTrend
      .map(
        (y) => `<tr>
          <td><strong>${y.label}</strong></td>
          <td>${y.totalClasses}</td>
          <td>${y.totalUnits}</td>
          <td>${y.oldCurriculum}</td>
          <td>${y.currentCurriculum}</td>
          <td>${y.activeFaculty}</td>
          <td>${y.roomsUsed}</td>
        </tr>`,
      )
      .join('')

    const roomRows = data.roomUtilization
      .map(
        (r) => `<tr>
          <td><strong>${r.room_name}</strong></td>
          <td>${r.building}</td>
          <td>${r.room_type}</td>
          <td>${r.classCount}</td>
          <td>${r.bookedHours} hrs/wk</td>
          <td>${r.utilizationPct}%</td>
          <td>${r.status}</td>
        </tr>`,
      )
      .join('')

    const facRows = data.facultyLoadSummary
      .map(
        (f) => `<tr>
          <td><strong>${f.name}</strong><br/><small>${f.faculty_id} · ${f.rank}</small></td>
          <td>${f.employment}</td>
          <td>${f.classCount}</td>
          <td>${f.units} / ${f.maxUnits}u</td>
          <td>${f.hoursPerWeek} hrs/wk</td>
          <td>${f.loadStatus}</td>
        </tr>`,
      )
      .join('')

    w.document.write(`<!doctype html><html><head><title>CHMSU Department Scheduling & Workload Report</title>
      <style>
        body{font-family:system-ui,sans-serif;padding:28px;color:#0f172a;font-size:12px}
        .hdr{display:flex;align-items:center;gap:14px;border-bottom:3px solid #0B5D36;padding-bottom:14px;margin-bottom:18px}
        .hdr img{width:60px;height:60px;object-fit:contain}
        h1{font-size:18px;margin:0;color:#0B5D36}
        h2{font-size:13px;color:#0B5D36;margin:20px 0 8px;text-transform:uppercase;letter-spacing:.05em}
        .sub{font-size:11px;color:#475569;margin-top:2px}
        .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:16px}
        .kpi{border:1px solid #DCE7E0;background:#F3F7F4;border-radius:10px;padding:10px}
        .kpi .v{font-size:18px;font-weight:800;color:#0B5D36}
        .kpi .l{font-size:10px;color:#64748b;text-transform:uppercase;font-weight:700}
        table{width:100%;border-collapse:collapse;font-size:11px;margin-bottom:14px}
        th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}
        th{background:#0B5D36;color:#fff;font-size:10px;text-transform:uppercase}
        .sigs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:28px;margin-top:38px;font-size:11px}
        .sig-line{border-top:1px solid #334155;padding-top:6px;text-align:center}
      </style></head><body>
      <div class="hdr">
        <img src="${window.location.origin}/chmsu-logo.png" alt="CHMSU Seal" />
        <div>
          <h1>Carlos Hilado Memorial State University</h1>
          <div class="sub"><strong>Official Department Scheduling, Room Utilization &amp; Faculty Load Report</strong></div>
          <div class="sub">${data.department} · ${data.activeTerm?.term_label || 'Active Term'} · Generated ${new Date().toLocaleDateString()}</div>
        </div>
      </div>
      <div class="kpis">
        <div class="kpi"><div class="l">Term Classes</div><div class="v">${data.totals.termClasses}</div></div>
        <div class="kpi"><div class="l">Total Units</div><div class="v">${data.totals.termUnits}u</div></div>
        <div class="kpi"><div class="l">Avg Room Utilization</div><div class="v">${data.totals.avgRoomUtilizationPct}%</div></div>
        <div class="kpi"><div class="l">Peak Teaching Slot</div><div class="v" style="font-size:13px">${data.totals.peakLabel}</div></div>
      </div>
      <h2>1. 3-Year Academic &amp; Curriculum Trend (AY 2023–2026)</h2>
      <table><thead><tr><th>Academic Year</th><th>Classes</th><th>Units</th><th>Old CMO 2018</th><th>Current 2024–2026</th><th>Active Faculty</th><th>Rooms Used</th></tr></thead><tbody>${trendRows}</tbody></table>
      <h2>2. Room Utilization Summary (${data.activeTerm?.term_label || ''})</h2>
      <table><thead><tr><th>Room</th><th>Building</th><th>Type</th><th>Classes</th><th>Booked Hrs/Wk</th><th>Utilization</th><th>Status</th></tr></thead><tbody>${roomRows}</tbody></table>
      <h2>3. Faculty Teaching Workload Summary</h2>
      <table><thead><tr><th>Faculty Member</th><th>Employment</th><th>Classes</th><th>Units</th><th>Hours/Wk</th><th>Load Status</th></tr></thead><tbody>${facRows}</tbody></table>
      <div class="sigs">
        <div class="sig-line"><strong>Prepared by:</strong><br/>Department Chairperson</div>
        <div class="sig-line"><strong>Reviewed by:</strong><br/>College Dean</div>
        <div class="sig-line"><strong>Noted by:</strong><br/>VP for Academic Affairs (VPAA)</div>
      </div>
      <script>window.onload=()=>window.print()</script></body></html>`)
    w.document.close()
  }

  function exportSummaryCsv() {
    if (!data) return
    const rows = [
      ['CHMSU Department Analytics Report', data.department, data.activeTerm?.term_label || ''],
      [],
      ['ROOM UTILIZATION'],
      ['Room Code', 'Room Name', 'Building', 'Type', 'Classes', 'Booked Hours/Week', 'Utilization %', 'Status'],
      ...data.roomUtilization.map((r) => [
        r.room_code, r.room_name, r.building, r.room_type, r.classCount, r.bookedHours, `${r.utilizationPct}%`, r.status,
      ]),
      [],
      ['FACULTY WORKLOAD'],
      ['Faculty ID', 'Name', 'Rank', 'Employment', 'Classes', 'Units', 'Max Units', 'Hours/Week', 'Load Status'],
      ...data.facultyLoadSummary.map((f) => [
        f.faculty_id, f.name, f.rank, f.employment, f.classCount, f.units, f.maxUnits, f.hoursPerWeek, f.loadStatus,
      ]),
    ]
    const csv = rows
      .map((line) => line.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `CHMSU-Department-Report.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const maxYearClasses = Math.max(1, ...(data?.yearlyTrend || []).map((y) => y.totalClasses))
  const maxHeat = Math.max(1, data?.heatmap.maxSlotCount || 1)

  function heatColor(count: number, isLunch: boolean) {
    if (isLunch && count === 0) return { bg: '#F8FAFC', text: '#94A3B8' }
    if (count === 0) return { bg: '#F3F7F4', text: '#CBD5E1' }
    const ratio = count / maxHeat
    if (ratio >= 0.75) return { bg: '#0B5D36', text: '#FFFFFF' }
    if (ratio >= 0.45) return { bg: '#15803D', text: '#FFFFFF' }
    if (ratio >= 0.2) return { bg: '#86EFAC', text: '#064E3B' }
    return { bg: '#DCFCE7', text: '#166534' }
  }

  return (
    <div className="flex-1 overflow-y-auto p-6" style={{ background: '#F3F7F4' }}>
      <div className="max-w-7xl mx-auto space-y-5">
        {/* HEADER */}
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-slate-900">Analytics &amp; Dean-Ready Reports</h1>
              <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                {scopeAllColleges ? 'All CHMSU Colleges' : userDepartment || 'All Colleges'}
              </span>
              <span className="text-[11px] font-semibold px-3 py-1 rounded-full bg-white text-slate-700 border border-[#DCE7E0]">
                {activeTerm?.term_label || 'Active Term'}
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-0.5">
              Live 3-year curriculum trends, peak-hour classroom heatmap, room utilization, and official CHMSU Dean/VPAA reports.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {userDepartment && (
              <button
                onClick={() => setScopeAllColleges((v) => !v)}
                className="px-3.5 py-2 rounded-xl border border-emerald-200 bg-white text-xs font-semibold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
              >
                {scopeAllColleges ? `Scope to ${userDepartment}` : 'Compare All Colleges'}
              </button>
            )}
            <button
              onClick={exportSummaryCsv}
              disabled={!data}
              className="px-3.5 py-2 rounded-xl border border-[#DCE7E0] bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              Export CSV
            </button>
            <button
              onClick={printDeanReport}
              disabled={!data}
              className="px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-50 cursor-pointer"
              style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
            >
              🖨 Print Official CHMSU Report
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="bg-white rounded-2xl border border-[#DCE7E0] p-14 text-center text-xs text-slate-500">
            Computing live 3-year analytics from Supabase...
          </div>
        ) : data ? (
          <>
            {/* KPI STRIP */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <KpiCard label="Classes This Term" value={String(data.totals.termClasses)} sub={`${data.totals.termUnits} total units`} accent="#0B5D36" />
              <KpiCard label="Avg Room Utilization" value={`${data.totals.avgRoomUtilizationPct}%`} sub={`across ${data.totals.totalRooms} rooms`} accent="#15803D" />
              <KpiCard label="Active Instructors" value={String(data.totals.activeFaculty)} sub={`of ${data.facultyLoadSummary.length} faculty`} accent="#047857" />
              <KpiCard label="Peak Teaching Slot" value={data.totals.peakLabel.split('(')[0].trim()} sub={data.totals.peakLabel.includes('(') ? `(${data.totals.peakLabel.split('(')[1]}` : 'Highest density'} accent="#B45309" small />
              <KpiCard label="3-Year Dataset" value={String(data.totals.total3YearSchedules)} sub="AY 2023–2026 schedules" accent="#093822" />
            </div>

            {/* ROW 1: 3-YEAR TREND + ROOM UTILIZATION */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* 3-Year Curriculum & Class Load Trend */}
              <div className="bg-white rounded-2xl border border-[#DCE7E0] p-5">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">3-Year Curriculum &amp; Schedule Trend</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Old CMO 2018 vs Current 2024–2026 curriculum transition across 3 academic years
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-bold">
                    <span className="flex items-center gap-1 text-amber-800">
                      <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" /> Old CMO 2018
                    </span>
                    <span className="flex items-center gap-1 text-emerald-800">
                      <span className="w-2.5 h-2.5 rounded-sm bg-emerald-700" /> Current 2024–2026
                    </span>
                  </div>
                </div>

                <div className="space-y-4">
                  {data.yearlyTrend.map((y) => {
                    const oldPct = Math.round((y.oldCurriculum / maxYearClasses) * 100)
                    const curPct = Math.round((y.currentCurriculum / maxYearClasses) * 100)
                    return (
                      <div key={y.school_year} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-800">{y.label}</span>
                          <span className="text-[11px] text-slate-600 font-mono">
                            <strong>{y.totalClasses}</strong> classes · {y.totalUnits}u · {y.activeFaculty} profs
                          </span>
                        </div>
                        <div className="h-7 w-full rounded-xl bg-[#F3F7F4] overflow-hidden flex border border-[#DCE7E0]">
                          {y.oldCurriculum > 0 && (
                            <div
                              className="h-full bg-amber-400 text-amber-950 text-[10px] font-extrabold flex items-center justify-center transition-all"
                              style={{ width: `${Math.max(8, oldPct)}%` }}
                              title={`Old Curriculum (CMO 2018): ${y.oldCurriculum} classes`}
                            >
                              {y.oldCurriculum}
                            </div>
                          )}
                          {y.currentCurriculum > 0 && (
                            <div
                              className="h-full bg-emerald-700 text-white text-[10px] font-extrabold flex items-center justify-center transition-all"
                              style={{ width: `${Math.max(8, curPct)}%` }}
                              title={`Current Curriculum (2024-2026): ${y.currentCurriculum} classes`}
                            >
                              {y.currentCurriculum}
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Room Utilization */}
              <div className="bg-white rounded-2xl border border-[#DCE7E0] p-5 flex flex-col">
                <div className="mb-4">
                  <h2 className="text-sm font-bold text-slate-900">Room Utilization ({activeTerm?.term_label})</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Weekly booked teaching hours vs 54-hour standard weekly capacity (Mon–Sat)
                  </p>
                </div>

                <div className="space-y-3 overflow-y-auto max-h-64 pr-1">
                  {data.roomUtilization.map((r) => (
                    <div key={r.room_code} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-bold text-slate-800">{r.room_name}</span>
                          <span className="text-[10px] text-slate-400 ml-1.5">{r.building}</span>
                        </div>
                        <span className="font-mono text-[11px] font-bold text-emerald-900 shrink-0">
                          {r.bookedHours}h/wk ({r.utilizationPct}%)
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[#F1F5F9] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.max(r.bookedHours > 0 ? 4 : 0, r.utilizationPct)}%`,
                            background:
                              r.status === 'Maintenance'
                                ? '#EA580C'
                                : r.utilizationPct >= 70
                                  ? '#0B5D36'
                                  : '#15803D',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* ROW 2: PEAK-HOUR HEATMAP */}
            <div className="bg-white rounded-2xl border border-[#DCE7E0] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Peak-Hour Scheduling Heatmap</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Number of active classes running simultaneously across Mon–Sat (7 AM – 7 PM)
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                  <span>Low</span>
                  <span className="w-4 h-3 rounded bg-[#F3F7F4] border border-slate-200" />
                  <span className="w-4 h-3 rounded bg-[#DCFCE7]" />
                  <span className="w-4 h-3 rounded bg-[#86EFAC]" />
                  <span className="w-4 h-3 rounded bg-[#15803D]" />
                  <span className="w-4 h-3 rounded bg-[#0B5D36]" />
                  <span>Peak</span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-center border-separate border-spacing-1">
                  <thead>
                    <tr>
                      <th className="text-left text-[10px] font-bold text-slate-400 uppercase px-2 py-1">Day</th>
                      {data.heatmap.hours.map((h) => (
                        <th key={h} className="text-[10px] font-mono font-bold text-slate-500 py-1">
                          {fmtH(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.heatmap.days.map((day) => (
                      <tr key={day}>
                        <td className="text-left text-xs font-bold text-slate-700 px-2 py-1">{day}</td>
                        {data.heatmap.hours.map((h) => {
                          const cnt = data.heatmap.matrix[day]?.[h] ?? 0
                          const isLunch = h === 12
                          const style = heatColor(cnt, isLunch)
                          return (
                            <td
                              key={h}
                              title={`${day} ${fmtH(h)}: ${cnt} active class${cnt === 1 ? '' : 'es'}${isLunch ? ' (Mandatory Lunch Break)' : ''}`}
                              className="rounded-lg py-2 text-[11px] font-mono font-bold transition-transform hover:scale-105"
                              style={{ background: style.bg, color: style.text }}
                            >
                              {isLunch && cnt === 0 ? '—' : cnt}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* ROW 3: FACULTY LOAD TABLE */}
            <div className="bg-white rounded-2xl border border-[#DCE7E0] overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="text-sm font-bold text-slate-900">Faculty Teaching Load Breakdown</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Per-instructor classes, units, and weekly contact hours for {activeTerm?.term_label}
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-[#F3F7F4] border-b border-slate-200">
                    <tr>
                      {['Faculty Member', 'Rank', 'Employment', 'Classes', 'Units', 'Hours / Wk', 'Load Status'].map((h) => (
                        <th key={h} className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.facultyLoadSummary.map((f) => (
                      <tr key={f.faculty_id} className="border-b border-slate-100 hover:bg-[#F3F7F4]/70">
                        <td className="px-4 py-3">
                          <div className="text-xs font-bold text-slate-800">{f.name}</div>
                          <div className="text-[10px] font-mono text-slate-400">{f.faculty_id}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">{f.rank}</td>
                        <td className="px-4 py-3 text-xs text-slate-600">{f.employment}</td>
                        <td className="px-4 py-3 text-xs font-mono font-bold text-slate-800">{f.classCount}</td>
                        <td className="px-4 py-3 text-xs font-mono font-bold text-emerald-900">
                          {f.units} / {f.maxUnits}u
                        </td>
                        <td className="px-4 py-3 text-xs font-mono text-slate-700">{f.hoursPerWeek}h</td>
                        <td className="px-4 py-3">
                          <span
                            className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                              f.loadStatus === 'Overloaded'
                                ? 'bg-red-100 text-red-700'
                                : f.loadStatus === 'Full Load'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {f.loadStatus}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
}

function KpiCard({
  label,
  value,
  sub,
  accent,
  small = false,
}: {
  label: string
  value: string
  sub: string
  accent: string
  small?: boolean
}) {
  return (
    <div className="bg-white rounded-2xl border border-[#DCE7E0] p-4">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <div
        className={`${small ? 'text-base' : 'text-2xl'} font-extrabold mt-1 truncate`}
        style={{ color: accent }}
        title={value}
      >
        {value}
      </div>
      <div className="text-[10px] text-slate-500 mt-0.5 truncate">{sub}</div>
    </div>
  )
}
