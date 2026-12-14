import { useEffect, useMemo, useState } from 'react'
import { listRecords, type AcademicTerm, type DepartmentRecord } from '../lib/api'

type ViewMode = 'department' | 'room' | 'faculty' | 'section'

const HOURS = Array.from({ length: 14 }, (_, i) => i + 7)
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const PALETTE = [
  '#3B82F6', '#8B5CF6', '#059669', '#D97706', '#EC4899', '#14B8A6',
  '#F97316', '#6366F1', '#0B5D36', '#0891B2', '#7C3AED', '#B45309',
]

function fH(h: number) {
  return `${h > 12 ? h - 12 : h}${h >= 12 ? 'PM' : 'AM'}`
}

type ScheduleRecord = {
  id: string
  course_code: string
  class_name: string
  section: string
  instructor: string
  faculty_id?: string | null
  room: string
  department: string
  day: string
  start_hour: number
  end_hour: number
  color_index: number
  confirmed: boolean
  conflict: boolean
  schedule_status: string
}

type FacultyRow = { id: string; name: string; units: number }
type RoomRow = { id: string; name: string; capacity: number; building?: string; floor?: string; equipment?: string }

interface TooltipData {
  block: ScheduleRecord
  x: number
  y: number
}

export default function ScheduleMatrix({
  facultyOnly = false,
  facultyId,
  facultyName,
  userDepartment,
  activeTerm,
}: {
  facultyOnly?: boolean
  facultyId?: string
  facultyName?: string
  userDepartment?: string
  activeTerm?: AcademicTerm | null
}) {
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([])
  const [facultyRows, setFacultyRows] = useState<FacultyRow[]>([])
  const [roomRows, setRoomRows] = useState<RoomRow[]>([])
  const [deptRows, setDeptRows] = useState<DepartmentRecord[]>([])

  const [loadError, setLoadError] = useState<string | null>(null)
  const [view, setView] = useState<ViewMode>('faculty')
  const [deptFilter, setDeptFilter] = useState<string>(
    !facultyOnly && userDepartment ? userDepartment : 'All',
  )
  const [zoom, setZoom] = useState(1)
  const [showConflicts, setShowConflicts] = useState(false)
  const [colorBy, setColorBy] = useState<'subject' | 'status'>('subject')
  const [search, setSearch] = useState('')
  const [showExport, setShowExport] = useState(false)
  const [exportFormat, setExportFormat] = useState<'csv' | 'pdf' | 'room-door' | 'section-grid'>('csv')
  const [printRoomTarget, setPrintRoomTarget] = useState<string>('ALL')
  const [printSectionTarget, setPrintSectionTarget] = useState<string>('')
  const [tooltip, setTooltip] = useState<TooltipData | null>(null)

  useEffect(() => {
    if (!facultyOnly && userDepartment) {
      setDeptFilter(userDepartment)
    }
  }, [facultyOnly, userDepartment])

  useEffect(() => {
    let active = true
    const params = new URLSearchParams()
    if (activeTerm?.term_id) params.set('term_id', String(activeTerm.term_id))
    if (facultyOnly && facultyId) params.set('faculty_id', facultyId)
    if (!facultyOnly && deptFilter !== 'All') params.set('department', deptFilter)
    const deptOnlyParam =
      !facultyOnly && deptFilter !== 'All'
        ? `department=${encodeURIComponent(deptFilter)}`
        : undefined

    Promise.all([
      listRecords<ScheduleRecord>('schedules', params.toString() || undefined),
      listRecords<FacultyRow>('faculty', deptOnlyParam),
      listRecords<RoomRow>('rooms', deptOnlyParam),
      listRecords<DepartmentRecord>('departments'),
    ])
      .then(([scheds, facs, rms, depts]) => {
        if (!active) return
        setSchedules(scheds)
        setFacultyRows(facs)
        setRoomRows(rms)
        setDeptRows(depts)
        setLoadError(null)
      })
      .catch((error: unknown) => {
        if (!active) return
        setLoadError(error instanceof Error ? error.message : 'Unable to load schedule data.')
      })

    return () => {
      active = false
    }
  }, [facultyOnly, facultyId, activeTerm?.term_id, deptFilter])

  const rows = useMemo(() => {
    if (facultyOnly && facultyName) {
      const me = facultyRows.find((f) => f.id === facultyId || f.name === facultyName)
      return [{ label: facultyName, meta: me ? `${me.units}u assigned` : '' }]
    }
    if (view === 'faculty') {
      const seen = new Map<string, string>()
      for (const f of facultyRows) seen.set(f.name, `${f.units}u`)
      for (const s of schedules) if (s.instructor && !seen.has(s.instructor)) seen.set(s.instructor, '')
      return [...seen.entries()].map(([label, meta]) => ({ label, meta }))
    }
    if (view === 'room') {
      const seen = new Map<string, string>()
      for (const r of roomRows) seen.set(r.name, `${r.capacity} seats`)
      for (const s of schedules) if (s.room && !seen.has(s.room)) seen.set(s.room, '')
      return [...seen.entries()].map(([label, meta]) => ({ label, meta }))
    }
    if (view === 'section') {
      const sections = [...new Set(schedules.map((s) => s.section).filter(Boolean))].sort()
      return sections.map((label) => ({ label, meta: '' }))
    }
    const depts = new Set([
      ...deptRows.map((d) => d.name),
      ...schedules.map((s) => s.department).filter(Boolean),
    ])
    return [...depts].map((label) => ({ label, meta: '' }))
  }, [facultyOnly, facultyId, facultyName, view, facultyRows, roomRows, deptRows, schedules])

  const filteredRows = rows.filter((row) =>
    row.label.toLowerCase().includes(search.toLowerCase()),
  )

  const displayBlocks = useMemo(() => {
    return schedules.filter((block) => !showConflicts || block.conflict === true)
  }, [schedules, showConflicts])

  function matchesRow(block: ScheduleRecord, rowLabel: string) {
    if (facultyOnly && facultyName) return true
    if (view === 'faculty') return block.instructor === rowLabel
    if (view === 'room') return block.room === rowLabel
    if (view === 'section') return block.section === rowLabel
    return block.department === rowLabel
  }

  const CELL_W = 148 * zoom
  const ROW_H = 60

  function getBlockColor(block: ScheduleRecord) {
    if (block.conflict) return '#DC2626'
    if (colorBy === 'status') {
      if (block.schedule_status === 'Published') return '#059669'
      if (block.confirmed) return '#15803D'
      return '#D97706'
    }
    return PALETTE[block.color_index % PALETTE.length]
  }

  const sectionOptions = useMemo(
    () => [...new Set(schedules.map((s) => s.section).filter(Boolean))].sort(),
    [schedules],
  )

  useEffect(() => {
    if (!printSectionTarget && sectionOptions.length > 0) {
      setPrintSectionTarget(sectionOptions[0])
    }
  }, [sectionOptions, printSectionTarget])

  function buildWeeklyGridHtml(title: string, subtitle: string, blocks: ScheduleRecord[], footerNote: string) {
    const gridHours = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]
    const rowsHtml = gridHours
      .map((hr) => {
        const isLunch = hr === 12
        const cells = DAYS.map((day) => {
          const hit = blocks.find((b) => b.day === day && b.start_hour <= hr && b.end_hour > hr)
          if (!hit) {
            return `<td class="${isLunch ? 'lunch' : ''}">${isLunch ? 'LUNCH' : ''}</td>`
          }
          if (hit.start_hour === hr) {
            const span = Math.max(1, hit.end_hour - hit.start_hour)
            return `<td rowspan="${span}" class="blk">
              <div class="code">${hit.course_code}</div>
              <div class="sec">${hit.section}</div>
              <div class="meta">${hit.instructor}</div>
              <div class="meta">${hit.room}</div>
            </td>`
          }
          return ''
        }).join('')
        return `<tr><td class="hr">${fH(hr)} – ${fH(hr + 1)}</td>${cells}</tr>`
      })
      .join('')

    return `<section class="sheet">
      <div class="hdr">
        <img src="${window.location.origin}/chmsu-logo.png" alt="CHMSU Seal" />
        <div>
          <h1>Carlos Hilado Memorial State University</h1>
          <div class="title">${title}</div>
          <div class="sub">${subtitle}</div>
        </div>
      </div>
      <table class="grid">
        <thead><tr><th style="width:95px">Time</th>${DAYS.map((d) => `<th>${d}</th>`).join('')}</tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="foot">
        <div>${footerNote}</div>
        <div class="sig">Approved by: <strong>Department Chairperson</strong></div>
      </div>
    </section>`
  }

  function handleExport() {
    setShowExport(false)

    if (exportFormat === 'room-door' || exportFormat === 'section-grid') {
      const w = window.open('', '_blank', 'width=1060,height=780')
      if (!w) return
      let sheetsHtml = ''
      let docTitle = 'CHMSU Official Timetable'

      if (exportFormat === 'room-door') {
        docTitle = 'CHMSU Official Room Door Schedule'
        const targetRooms =
          printRoomTarget === 'ALL'
            ? roomRows
            : roomRows.filter((r) => r.name === printRoomTarget)
        sheetsHtml = targetRooms
          .map((rm) => {
            const rmBlocks = displayBlocks.filter((b) => b.room === rm.name)
            return buildWeeklyGridHtml(
              `Room Door Schedule · ${rm.name}`,
              `${rm.building || 'CHMSU Campus'}${rm.floor ? ` · ${rm.floor}` : ''} · Capacity: ${rm.capacity} seats · ${activeTerm?.term_label || 'Active Term'}`,
              rmBlocks,
              `Facilities: ${rm.equipment || 'Standard Classroom'} · ${rmBlocks.length} plotted classes`,
            )
          })
          .join('')
      } else {
        const targetSec = printSectionTarget || sectionOptions[0] || ''
        docTitle = `CHMSU Section Timetable · ${targetSec}`
        const secBlocks = displayBlocks.filter((b) => b.section === targetSec)
        const secDept = secBlocks[0]?.department || userDepartment || 'CHMSU'
        sheetsHtml = buildWeeklyGridHtml(
          `Official Class Schedule · Section ${targetSec}`,
          `${secDept} · ${activeTerm?.term_label || 'Active Term'} · ${secBlocks.length} scheduled classes`,
          secBlocks,
          `Post on college bulletin board · Generated by CHMSU FacultyMatrix`,
        )
      }

      w.document.write(`<!doctype html><html><head><title>${docTitle}</title>
        <style>
          body{font-family:system-ui,sans-serif;margin:0;padding:18px;color:#0f172a}
          .sheet{page-break-after:always;padding:10px 6px}
          .sheet:last-child{page-break-after:auto}
          .hdr{display:flex;align-items:center;gap:12px;border-bottom:3px solid #0B5D36;padding-bottom:10px;margin-bottom:12px}
          .hdr img{width:54px;height:54px;object-fit:contain}
          h1{font-size:15px;margin:0;color:#0B5D36;text-transform:uppercase;letter-spacing:.04em}
          .title{font-size:16px;font-weight:800;color:#0f172a;margin-top:2px}
          .sub{font-size:11px;color:#475569;margin-top:2px}
          table.grid{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10px}
          table.grid th,table.grid td{border:1px solid #cbd5e1;padding:4px 5px;vertical-align:top;height:30px}
          table.grid th{background:#0B5D36;color:#fff;text-transform:uppercase;font-size:10px;text-align:center}
          td.hr{background:#F3F7F4;font-family:monospace;font-size:9px;font-weight:700;color:#334155;text-align:right;white-space:nowrap}
          td.lunch{background:#FEFCE8;color:#A16207;text-align:center;font-weight:700;font-size:9px;vertical-align:middle}
          td.blk{background:#ECFDF5;border:1.5px solid #0B5D36;color:#064E3B;vertical-align:middle}
          .code{font-weight:800;font-size:11px;color:#0B5D36}
          .sec{font-weight:700;font-size:10px;color:#0f172a}
          .meta{font-size:9px;color:#334155}
          .foot{display:flex;justify-content:space-between;align-items:center;margin-top:14px;font-size:10px;color:#475569;border-top:1px solid #e2e8f0;padding-top:8px}
          .sig{color:#0f172a}
        </style></head><body>${sheetsHtml}<script>window.onload=()=>window.print()</script></body></html>`)
      w.document.close()
      return
    }

    if (exportFormat === 'pdf') {
      const w = window.open('', '_blank', 'width=1000,height=700')
      if (!w) return
      const tableRows = displayBlocks
        .map(
          (b) => `<tr>
            <td><strong>${b.course_code}</strong><br/><small>${b.class_name}</small></td>
            <td>${b.section}</td>
            <td>${b.instructor}</td>
            <td>${b.room}</td>
            <td>${b.department}</td>
            <td>${b.day} ${fH(b.start_hour)} – ${fH(b.end_hour)}</td>
            <td>${b.conflict ? 'Conflict' : b.schedule_status}</td>
          </tr>`,
        )
        .join('')
      w.document.write(`<!doctype html><html><head><title>CHMSU FacultyMatrix Schedule</title>
        <style>
          body{font-family:system-ui,sans-serif;padding:28px;color:#0f172a}
          .hdr{display:flex;align-items:center;gap:14px;border-bottom:3px solid #0B5D36;padding-bottom:14px;margin-bottom:18px}
          .hdr img{width:56px;height:56px;object-fit:contain}
          h1{font-size:18px;margin:0;color:#0B5D36}
          .sub{font-size:12px;color:#475569;margin-top:2px}
          table{width:100%;border-collapse:collapse;font-size:12px}
          th,td{border:1px solid #cbd5e1;padding:8px;text-align:left}
          th{background:#0B5D36;color:#fff;text-transform:uppercase;font-size:10px}
        </style></head><body>
        <div class="hdr">
          <img src="${window.location.origin}/chmsu-logo.png" alt="CHMSU" />
          <div>
            <h1>Carlos Hilado Memorial State University — ${facultyOnly ? `${facultyName} Schedule` : 'Master Schedule Visualization'}</h1>
            <div class="sub">${activeTerm?.term_label || 'Active Term'} · View: ${view.toUpperCase()} · ${displayBlocks.length} plotted classes</div>
          </div>
        </div>
        <table><thead><tr><th>Course</th><th>Section</th><th>Instructor</th><th>Room</th><th>College / Dept</th><th>Schedule</th><th>Status</th></tr></thead>
        <tbody>${tableRows}</tbody></table>
        <script>window.onload=()=>window.print()</script></body></html>`)
      w.document.close()
      return
    }

    const header = ['Course', 'Class Name', 'Section', 'Instructor', 'Room', 'Department', 'Day', 'Start', 'End', 'Status', 'Conflict']
    const csv = [
      header.join(','),
      ...displayBlocks.map((b) =>
        [
          b.course_code, b.class_name, b.section, b.instructor, b.room, b.department,
          b.day, fH(b.start_hour), fH(b.end_hour), b.schedule_status, b.conflict ? 'Yes' : 'No',
        ]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(','),
      ),
    ].join('\n')

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `facultymatrix-schedule-${view}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col flex-1 overflow-hidden" style={{ background: '#F3F7F4' }}>
      {loadError && (
        <div role="alert" className="m-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Database sync error: {loadError}
        </div>
      )}

      {/* PAGE HEADER */}
      <div className="shrink-0 bg-white border-b border-slate-200 px-5 py-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              {facultyOnly ? 'My Schedule' : 'Schedule Visualization Matrix'}
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              {facultyOnly
                ? 'Live view of your assigned classes, rooms, days, and time slots.'
                : 'Live multi-department timetable synchronized across Faculty, Rooms, Sections, and Departments.'}
            </p>
          </div>
          <div className="hidden sm:flex items-center gap-2">
            <span className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
              {activeTerm?.term_label || 'Active Term'}
            </span>
          </div>
        </div>
      </div>

      {/* CONTROL BAR */}
      <div className="px-5 py-3 bg-white border-b flex items-center gap-3 flex-wrap" style={{ borderColor: '#DCE7E0' }}>
        <div className="flex gap-1 bg-slate-100 p-0.5 rounded-xl shrink-0">
          {(
            (facultyOnly
              ? [['faculty', 'My Timetable']]
              : [
                  ['department', 'By Dept.'],
                  ['room', 'By Room'],
                  ['faculty', 'By Faculty'],
                  ['section', 'By Section'],
                ]) as [ViewMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              onClick={() => setView(mode)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
              style={view === mode ? { background: '#0B5D36', color: 'white' } : { color: '#64748B' }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="h-4 w-px bg-slate-200 shrink-0" />

        {!facultyOnly && (
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="text-xs border rounded-xl px-2.5 py-2 text-slate-700 font-medium outline-none"
            style={{ borderColor: '#DCE7E0', background: '#F3F7F4' }}
          >
            <option value="All">All Colleges</option>
            {deptRows.map((d) => (
              <option key={d.department_id} value={d.name}>{d.name}</option>
            ))}
          </select>
        )}

        <div className="relative shrink-0">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Filter ${view}...`}
            className="text-xs border rounded-xl pl-7 pr-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-200 w-40"
            style={{ borderColor: '#DCE7E0', background: '#F3F7F4' }}
          />
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer shrink-0">
          <input type="checkbox" checked={showConflicts} onChange={(e) => setShowConflicts(e.target.checked)} className="rounded accent-red-600" />
          <span>Conflicts Only</span>
        </label>

        <div className="flex items-center gap-1.5 text-xs text-slate-600 shrink-0">
          <span>Color by:</span>
          <select value={colorBy} onChange={(e) => setColorBy(e.target.value as 'subject' | 'status')} className="text-xs border rounded-lg px-2 py-1.5" style={{ borderColor: '#DCE7E0' }}>
            <option value="subject">Subject</option>
            <option value="status">Schedule Status</option>
          </select>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <div className="flex items-center bg-slate-100 rounded-xl px-1 py-0.5">
            <button onClick={() => setZoom((v) => Math.max(0.6, +(v - 0.1).toFixed(1)))} className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-600 hover:bg-white font-bold">−</button>
            <span className="text-[10px] font-mono font-bold text-slate-600 w-10 text-center">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom((v) => Math.min(2, +(v + 0.1).toFixed(1)))} className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-600 hover:bg-white font-bold">+</button>
          </div>
          <button onClick={() => setZoom(1)} className="text-[10px] font-medium border rounded-lg px-2.5 py-1.5 text-slate-600 hover:bg-[#F3F7F4]" style={{ borderColor: '#DCE7E0' }}>
            Reset
          </button>
          <button
            onClick={() => setShowExport(true)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white hover:opacity-90 cursor-pointer"
            style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
          >
            Print / Export Schedule
          </button>
        </div>
      </div>

      {/* MATRIX */}
      <div className="flex-1 overflow-auto relative">
        <div style={{ minWidth: DAYS.length * CELL_W + 210 }}>
          <div className="flex sticky top-0 z-20 bg-white border-b shadow-sm" style={{ borderColor: '#DCE7E0' }}>
            <div className="shrink-0 border-r" style={{ width: 210, borderColor: '#DCE7E0' }}>
              <div className="h-14 flex items-end px-4 pb-2">
                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                  {view === 'faculty' ? 'Instructor' : view === 'room' ? 'Venue' : view === 'section' ? 'Section' : 'Department'}
                </span>
              </div>
            </div>
            {DAYS.map((day) => (
              <div key={day} className="shrink-0 border-l" style={{ width: CELL_W, borderColor: '#F1F5F9' }}>
                <div className="text-center font-bold text-slate-700 text-xs pt-2 pb-1">{day}</div>
                <div className="flex">
                  {[7, 9, 11, 13, 15, 17, 19].map((hour) => (
                    <div key={hour} className="flex-1 text-[8px] text-slate-400 text-center pb-1 font-mono">
                      {fH(hour)}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {filteredRows.map((row, rowIndex) => {
            const rowBlocks = displayBlocks.filter((b) => matchesRow(b, row.label))
            return (
              <div key={row.label} className="flex border-b" style={{ borderColor: '#F1F5F9', height: ROW_H }}>
                <div
                  className="shrink-0 border-r flex items-center px-4 gap-3"
                  style={{ width: 210, borderColor: '#DCE7E0', background: rowIndex % 2 === 0 ? 'white' : '#FAFAFA' }}
                >
                  <div className="w-6 h-6 rounded-lg flex items-center justify-center text-[9px] font-bold text-white shrink-0" style={{ background: `hsl(${rowIndex * 37 + 200},58%,43%)` }}>
                    {row.label.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-800 truncate">{row.label}</div>
                    {row.meta && <div className="text-[9px] text-slate-400">{row.meta}</div>}
                  </div>
                </div>

                {DAYS.map((day) => {
                  const cellBlocks = rowBlocks.filter((b) => b.day === day)
                  const totalHours = HOURS.length
                  return (
                    <div
                      key={day}
                      className="shrink-0 relative border-l"
                      style={{ width: CELL_W, height: ROW_H, borderColor: '#F1F5F9', background: rowIndex % 2 === 0 ? 'white' : '#FAFAFA' }}
                    >
                      {HOURS.map((_, hourIndex) => (
                        <div key={hourIndex} className="absolute top-0 bottom-0" style={{ left: `${(hourIndex / totalHours) * 100}%`, borderLeft: '1px dashed #F1F5F9' }} />
                      ))}

                      {cellBlocks.map((block) => {
                        const startPct = ((block.start_hour - 7) / totalHours) * 100
                        const widthPct = ((block.end_hour - block.start_hour) / totalHours) * 100
                        const color = getBlockColor(block)
                        return (
                          <div
                            key={block.id}
                            className="absolute top-1 bottom-1 rounded-xl overflow-hidden cursor-pointer"
                            style={{
                              left: `${startPct}%`,
                              width: `${widthPct}%`,
                              background: color,
                              outline: block.conflict ? '2px solid #991B1B' : 'none',
                              zIndex: 2,
                            }}
                            onMouseEnter={(e) => setTooltip({ block, x: e.clientX, y: e.clientY })}
                            onMouseLeave={() => setTooltip(null)}
                          >
                            <div className="h-full px-1.5 py-1 flex flex-col justify-center overflow-hidden">
                              <div className="text-[9px] font-bold text-white leading-tight truncate">{block.course_code}</div>
                              <div className="text-[8px] text-white/80 leading-tight truncate">
                                {view === 'room' ? block.instructor : view === 'faculty' ? block.room : block.section}
                              </div>
                              {block.conflict && <div className="text-[7px] text-white font-bold">⚠ Conflict</div>}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            )
          })}

          {filteredRows.length === 0 && (
            <div className="py-16 text-center bg-white">
              <div className="text-sm font-semibold text-slate-700">No schedule rows found</div>
              <p className="text-xs text-slate-400 mt-1">Plot classes in Class Scheduling or adjust your filter.</p>
            </div>
          )}
        </div>

        {/* TOOLTIP */}
        {tooltip && (
          <div className="fixed z-50 pointer-events-none shadow-2xl rounded-2xl overflow-hidden" style={{ left: Math.min(tooltip.x + 14, window.innerWidth - 290), top: Math.max(12, tooltip.y - 10), minWidth: 240, maxWidth: 280 }}>
            <div className="px-4 py-3" style={{ background: getBlockColor(tooltip.block) }}>
              <div className="text-white font-bold text-sm">{tooltip.block.course_code} · {tooltip.block.section}</div>
              <div className="text-white/85 text-xs truncate">{tooltip.block.class_name}</div>
            </div>
            <div className="bg-slate-900 px-4 py-3 space-y-1.5 text-xs">
              <div className="flex justify-between"><span className="text-slate-400">Instructor</span><span className="text-white font-medium">{tooltip.block.instructor}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Room</span><span className="text-white font-medium">{tooltip.block.room}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Department</span><span className="text-white font-medium">{tooltip.block.department}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Time</span><span className="text-white font-medium">{tooltip.block.day} · {fH(tooltip.block.start_hour)} – {fH(tooltip.block.end_hour)}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Status</span><span className="text-white font-medium">{tooltip.block.schedule_status}</span></div>
              {tooltip.block.conflict && (
                <div className="pt-1 mt-1 border-t border-slate-700 text-red-400 text-[10px] font-bold">
                  ⚠ Scheduling conflict detected
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* EXPORT MODAL */}
      {showExport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(15,23,42,.6)', backdropFilter: 'blur(4px)' }} onClick={() => setShowExport(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-5 border-b flex items-center justify-between" style={{ borderColor: '#DCE7E0' }}>
              <div>
                <h2 className="font-bold text-slate-900">Export Schedule</h2>
                <p className="text-xs text-slate-500 mt-0.5">Download CSV spreadsheet or open print-ready PDF timetable.</p>
              </div>
              <button onClick={() => setShowExport(false)} className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400">✕</button>
            </div>

            <div className="px-6 py-5 space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider block mb-3">Official CHMSU Export / Print Format</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setExportFormat('room-door')}
                    className={`p-3.5 rounded-xl text-left border-2 transition-colors cursor-pointer ${exportFormat === 'room-door' ? 'border-emerald-800 bg-emerald-50' : 'border-slate-200'}`}
                  >
                    <div className="text-xs font-bold text-slate-800">🚪 Room Door Timetable</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">Weekly grid ready to post outside rooms</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportFormat('section-grid')}
                    className={`p-3.5 rounded-xl text-left border-2 transition-colors cursor-pointer ${exportFormat === 'section-grid' ? 'border-emerald-800 bg-emerald-50' : 'border-slate-200'}`}
                  >
                    <div className="text-xs font-bold text-slate-800">🎓 Section Master Grid</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">Official class grid per section</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportFormat('pdf')}
                    className={`p-3.5 rounded-xl text-left border-2 transition-colors cursor-pointer ${exportFormat === 'pdf' ? 'border-emerald-800 bg-emerald-50' : 'border-slate-200'}`}
                  >
                    <div className="text-xs font-bold text-slate-800">📄 Master Table (.pdf)</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">Complete tabular master schedule</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportFormat('csv')}
                    className={`p-3.5 rounded-xl text-left border-2 transition-colors cursor-pointer ${exportFormat === 'csv' ? 'border-emerald-800 bg-emerald-50' : 'border-slate-200'}`}
                  >
                    <div className="text-xs font-bold text-slate-800">📊 Spreadsheet (.csv)</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">Excel-compatible schedule export</div>
                  </button>
                </div>
              </div>

              {exportFormat === 'room-door' && (
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                    Select Room to Print
                  </label>
                  <select
                    value={printRoomTarget}
                    onChange={(e) => setPrintRoomTarget(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DCE7E0] text-xs outline-none focus:border-emerald-700"
                  >
                    <option value="ALL">All Listed Rooms ({roomRows.length} pages — 1 per room)</option>
                    {roomRows.map((r) => (
                      <option key={r.id} value={r.name}>
                        {r.name} ({r.capacity} seats)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {exportFormat === 'section-grid' && (
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                    Select Section to Print
                  </label>
                  <select
                    value={printSectionTarget}
                    onChange={(e) => setPrintSectionTarget(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DCE7E0] text-xs outline-none focus:border-emerald-700"
                  >
                    {sectionOptions.map((sec) => (
                      <option key={sec} value={sec}>{sec}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="rounded-xl bg-[#F3F7F4] border border-slate-200 p-4 grid grid-cols-2 gap-3 text-xs">
                <div><div className="text-[10px] text-slate-400">View</div><div className="font-semibold capitalize">{view}</div></div>
                <div><div className="text-[10px] text-slate-400">Classes</div><div className="font-semibold">{displayBlocks.length}</div></div>
                <div className="col-span-2"><div className="text-[10px] text-slate-400">Academic Term</div><div className="font-semibold">{activeTerm?.term_label || 'Active Term'}</div></div>
              </div>
            </div>

            <div className="px-6 py-4 border-t flex gap-3 justify-end" style={{ borderColor: '#DCE7E0' }}>
              <button onClick={() => setShowExport(false)} className="px-4 py-2.5 rounded-xl text-sm font-medium border text-slate-600 hover:bg-[#F3F7F4] cursor-pointer" style={{ borderColor: '#DCE7E0' }}>Cancel</button>
              <button onClick={handleExport} className="px-6 py-2.5 rounded-xl text-sm font-bold text-white hover:opacity-90 cursor-pointer" style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}>
                {exportFormat === 'csv' ? 'Download CSV' : 'Open Print Preview'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
