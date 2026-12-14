import { toast } from '../lib/toast'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Role } from '../App'
import {
  apiRequest,
  emitDataChanged,
  listRecords,
  type AcademicTerm,
  type AuthenticatedUser,
} from '../lib/api'

interface ScheduleRow {
  id: string
  schedule_id: number
  course_code: string
  class_name: string
  section: string
  instructor: string
  room: string
  department: string
  day: string
  start_hour: number
  end_hour: number
  schedule_status: string
  conflict: boolean
}

interface FreeSlot {
  day: string
  start_hour: number
  end_hour: number
  label: string
  matchesPreference: boolean
  freeRooms: { room_id: number; name: string; building: string; capacity: number }[]
}

interface ScheduleRequestItem {
  id: number
  faculty_id: string
  faculty_name: string
  schedule_code: string
  status: 'Pending' | 'Approved' | 'Declined'
  course_code: string
  class_name: string
  section: string
  department: string
  current_day: string
  current_start_hour: number
  current_end_hour: number
  current_room: string
  requested_day: string
  requested_start_hour: number
  requested_end_hour: number
  requested_room: string
  reason: string
  chair_note?: string
  created_at: string
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_TO_ICS: Record<string, string> = {
  Mon: 'MO',
  Tue: 'TU',
  Wed: 'WE',
  Thu: 'TH',
  Fri: 'FR',
  Sat: 'SA',
}

function fmtH(h: number) {
  if (h === 12) return '12:00 PM'
  return h < 12 ? `${h}:00 AM` : `${h - 12}:00 PM`
}

export default function ScheduleAssistant({
  role,
  currentUser,
  activeTerm,
}: {
  role: Role
  currentUser: AuthenticatedUser | null
  activeTerm: AcademicTerm | null
}) {
  const [mySchedules, setMySchedules] = useState<ScheduleRow[]>([])
  const [requests, setRequests] = useState<ScheduleRequestItem[]>([])
  const [freeSlots, setFreeSlots] = useState<FreeSlot[]>([])
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [decidingId, setDecidingId] = useState<number | null>(null)
  const [banner, setBanner] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Request form state (Faculty)
  const [selectedScheduleCode, setSelectedScheduleCode] = useState('')
  const [reqDay, setReqDay] = useState('Mon')
  const [reqStart, setReqStart] = useState(8)
  const [reqEnd, setReqEnd] = useState(10)
  const [reqRoom, setReqRoom] = useState('')
  const [reqReason, setReqReason] = useState('')

  // Chair note per request
  const [chairNotes, setChairNotes] = useState<Record<number, string>>({})

  const loadData = useCallback(async () => {
    try {
      const reqParams = new URLSearchParams()
      if (role === 'faculty' && currentUser?.facultyId) {
        reqParams.set('faculty_id', currentUser.facultyId)
      } else if (role === 'chair' && currentUser?.department) {
        reqParams.set('department', currentUser.department)
      }

      const schedParams = new URLSearchParams()
      if (activeTerm?.term_id) schedParams.set('term_id', String(activeTerm.term_id))
      if (role === 'faculty' && currentUser?.facultyId) {
        schedParams.set('faculty_id', currentUser.facultyId)
      }

      const [reqRows, schedRows] = await Promise.all([
        apiRequest<ScheduleRequestItem[]>(`/schedule-requests?${reqParams.toString()}`),
        role === 'faculty'
          ? listRecords<ScheduleRow>('schedules', schedParams.toString() || undefined)
          : Promise.resolve([]),
      ])

      setRequests(reqRows)
      setMySchedules(schedRows)
      if (role === 'faculty' && schedRows.length > 0 && !selectedScheduleCode) {
        const first = schedRows[0]
        setSelectedScheduleCode(first.id)
        setReqDay(first.day)
        setReqStart(first.start_hour)
        setReqEnd(first.end_hour)
        setReqRoom(first.room)
      }
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load scheduling assistant data.')
    }
  }, [role, currentUser?.facultyId, currentUser?.department, activeTerm?.term_id, selectedScheduleCode])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const selectedSchedule = useMemo(
    () => mySchedules.find((s) => s.id === selectedScheduleCode) || null,
    [mySchedules, selectedScheduleCode],
  )

  // Whenever selected class changes, fetch genuinely conflict-free slots & free rooms
  useEffect(() => {
    if (role !== 'faculty' || !currentUser?.facultyId || !selectedSchedule) {
      setFreeSlots([])
      return
    }
    let active = true
    setLoadingSlots(true)
    const duration = Math.max(1, selectedSchedule.end_hour - selectedSchedule.start_hour)
    const q = new URLSearchParams({
      duration: String(duration),
      exclude_code: selectedSchedule.id,
      ...(activeTerm?.term_id ? { term_id: String(activeTerm.term_id) } : {}),
    })
    apiRequest<{ slots: FreeSlot[] }>(
      `/faculty/${encodeURIComponent(currentUser.facultyId)}/free-slots?${q.toString()}`,
    )
      .then((res) => {
        if (active) setFreeSlots(res.slots || [])
      })
      .catch(() => {
        if (active) setFreeSlots([])
      })
      .finally(() => {
        if (active) setLoadingSlots(false)
      })
    return () => {
      active = false
    }
  }, [role, currentUser?.facultyId, selectedSchedule, activeTerm?.term_id])

  // Daily load & free consultation hours overview for Faculty
  const dailySummary = useMemo(() => {
    return DAYS.map((day) => {
      const blocks = mySchedules
        .filter((s) => s.day === day)
        .sort((a, b) => a.start_hour - b.start_hour)
      const hours = blocks.reduce((acc, b) => acc + (b.end_hour - b.start_hour), 0)
      return { day, blocks, hours }
    })
  }, [mySchedules])

  async function submitChangeRequest() {
    if (!selectedSchedule) return
    if (!reqReason.trim()) {
      toast.error('Please explain briefly why you are requesting this schedule adjustment.')
      return
    }
    setSubmitting(true)
    try {
      await apiRequest('/schedule-requests', {
        method: 'POST',
        body: JSON.stringify({
          schedule_code: selectedSchedule.id,
          requested_day: reqDay,
          requested_start_hour: reqStart,
          requested_end_hour: reqEnd,
          requested_room: reqRoom || selectedSchedule.room,
          reason: reqReason.trim(),
        }),
      })
      emitDataChanged()
      setReqReason('')
      setBanner(
        `Submitted schedule change request for ${selectedSchedule.course_code} (${selectedSchedule.section}) to your Department Chairperson.`,
      )
      await loadData()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit schedule request.')
    } finally {
      setSubmitting(false)
    }
  }

  async function decideRequest(item: ScheduleRequestItem, decision: 'approved' | 'declined') {
    setDecidingId(item.id)
    try {
      await apiRequest(`/schedule-requests/${item.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          chair_note: chairNotes[item.id] || '',
        }),
      })
      emitDataChanged()
      setBanner(
        decision === 'approved'
          ? `Approved & applied ${item.faculty_name}'s schedule change for ${item.course_code} (${item.section}).`
          : `Declined ${item.faculty_name}'s request for ${item.course_code} (${item.section}).`,
      )
      await loadData()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to process request.')
    } finally {
      setDecidingId(null)
    }
  }

  function downloadIcsCalendar() {
    if (mySchedules.length === 0) {
      toast.error('No classes found for this semester to export.')
      return
    }
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//CHMSU FacultyMatrix//Academic Schedule//EN',
      'CALSCALE:GREGORIAN',
    ]
    const baseDate = activeTerm?.start_date?.replace(/-/g, '') || '20250811'
    for (const s of mySchedules) {
      const sh = `${String(s.start_hour).padStart(2, '0')}0000`
      const eh = `${String(s.end_hour).padStart(2, '0')}0000`
      const byDay = DAY_TO_ICS[s.day] || 'MO'
      lines.push(
        'BEGIN:VEVENT',
        `UID:${s.id}-${activeTerm?.term_id || 1}@chmsu.edu.ph`,
        `SUMMARY:${s.course_code} (${s.section}) - ${s.class_name}`,
        `LOCATION:${s.room} (${s.department})`,
        `DESCRIPTION:CHMSU FacultyMatrix · ${activeTerm?.term_label || ''} · Status: ${s.schedule_status}`,
        `DTSTART:${baseDate}T${sh}`,
        `DTEND:${baseDate}T${eh}`,
        `RRULE:FREQ=WEEKLY;BYDAY=${byDay};COUNT=18`,
        'END:VEVENT',
      )
    }
    lines.push('END:VCALENDAR')

    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `CHMSU-${currentUser?.facultyId || 'faculty'}-schedule.ics`
    link.click()
    URL.revokeObjectURL(url)
  }

  function printTeachingLoadSlip() {
    const w = window.open('', '_blank', 'width=960,height=720')
    if (!w) return
    const totalHours = mySchedules.reduce((sum, s) => sum + (s.end_hour - s.start_hour), 0)
    const rowsHtml = mySchedules
      .map(
        (s) => `<tr>
          <td><strong>${s.course_code}</strong></td>
          <td>${s.class_name}</td>
          <td>${s.section}</td>
          <td>${s.day} · ${fmtH(s.start_hour)} – ${fmtH(s.end_hour)}</td>
          <td>${s.room}</td>
          <td>${s.end_hour - s.start_hour} hrs</td>
          <td>${s.schedule_status}</td>
        </tr>`,
      )
      .join('')

    w.document.write(`<!doctype html><html><head><title>CHMSU Official Faculty Teaching Load</title>
      <style>
        body{font-family:system-ui,sans-serif;padding:30px;color:#0f172a}
        .hdr{display:flex;align-items:center;gap:14px;border-bottom:3px solid #0B5D36;padding-bottom:14px;margin-bottom:18px}
        .hdr img{width:60px;height:60px;object-fit:contain}
        h1{font-size:18px;margin:0;color:#0B5D36}
        .sub{font-size:12px;color:#475569;margin-top:2px}
        .meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;background:#F3F7F4;border:1px solid #DCE7E0;border-radius:10px;padding:12px;margin-bottom:18px;font-size:12px}
        table{width:100%;border-collapse:collapse;font-size:12px}
        th,td{border:1px solid #cbd5e1;padding:8px;text-align:left}
        th{background:#0B5D36;color:#fff;font-size:10px;text-transform:uppercase}
        .sigs{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:44px;font-size:12px}
        .sig-line{border-top:1px solid #334155;padding-top:6px;text-align:center}
      </style></head><body>
      <div class="hdr">
        <img src="${window.location.origin}/chmsu-logo.png" alt="CHMSU Seal" />
        <div>
          <h1>Carlos Hilado Memorial State University</h1>
          <div class="sub">Official Faculty Teaching Load &amp; Class Assignment Slip · ${activeTerm?.term_label || 'Active Term'}</div>
        </div>
      </div>
      <div class="meta">
        <div><strong>Faculty Name:</strong> ${currentUser?.name || ''}</div>
        <div><strong>Faculty ID:</strong> ${currentUser?.facultyId || ''}</div>
        <div><strong>College / Department:</strong> ${currentUser?.department || ''}</div>
        <div><strong>Classification:</strong> ${currentUser?.employment || ''} (${currentUser?.rank || ''})</div>
        <div><strong>Assigned Classes:</strong> ${mySchedules.length} classes</div>
        <div><strong>Total Contact Hours:</strong> ${totalHours} hrs/week</div>
      </div>
      <table>
        <thead><tr><th>Code</th><th>Course Title</th><th>Section</th><th>Schedule</th><th>Room</th><th>Hours</th><th>Status</th></tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="7">No classes assigned for this term.</td></tr>'}</tbody>
      </table>
      <div class="sigs">
        <div class="sig-line"><strong>${currentUser?.name || 'Faculty Member'}</strong><br/>Conforme / Faculty Signature</div>
        <div class="sig-line"><strong>Department Chairperson</strong><br/>${currentUser?.department || 'CHMSU'}</div>
      </div>
      <script>window.onload=()=>window.print()</script></body></html>`)
    w.document.close()
  }

  // =========================================================================
  // CHAIRPERSON VIEW: FACULTY SCHEDULE CHANGE REQUESTS QUEUE
  // =========================================================================
  if (role === 'chair') {
    const pendingCount = requests.filter((r) => r.status === 'Pending').length
    return (
      <div className="flex-1 overflow-y-auto p-6" style={{ background: '#F3F7F4' }}>
        <div className="max-w-5xl mx-auto">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl font-bold text-slate-900">Faculty Schedule Requests</h1>
                {currentUser?.department && (
                  <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                    {currentUser.department}
                  </span>
                )}
                {pendingCount > 0 && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900">
                    {pendingCount} Pending
                  </span>
                )}
              </div>
              <p className="text-sm text-slate-500 mt-0.5">
                Review and approve or decline faculty room and time-slot adjustment requests. Approved requests update the timetable automatically.
              </p>
            </div>
          </div>

          {error && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {error}
            </div>
          )}
          {banner && (
            <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 flex items-center justify-between">
              <span>{banner}</span>
              <button onClick={() => setBanner(null)} className="font-bold cursor-pointer">✕</button>
            </div>
          )}

          <div className="space-y-3.5">
            {requests.map((item) => (
              <div
                key={item.id}
                className="bg-white rounded-2xl border p-5 space-y-3"
                style={{
                  borderColor: item.status === 'Pending' ? '#FCD34D' : '#DCE7E0',
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full ${
                          item.status === 'Pending'
                            ? 'bg-amber-100 text-amber-900'
                            : item.status === 'Approved'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {item.status}
                      </span>
                      <span className="text-xs font-bold text-slate-900">
                        {item.faculty_name} ({item.faculty_id})
                      </span>
                    </div>
                    <div className="text-sm font-bold text-emerald-900 mt-1">
                      {item.course_code} · {item.class_name} ({item.section})
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Submitted {new Date(item.created_at).toLocaleString()}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Current Schedule</div>
                    <div className="font-mono font-semibold text-slate-800 mt-1">
                      {item.current_day} · {fmtH(item.current_start_hour)} – {fmtH(item.current_end_hour)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Room: {item.current_room}</div>
                  </div>
                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3">
                    <div className="text-[10px] font-bold uppercase text-emerald-700">Requested Schedule</div>
                    <div className="font-mono font-bold text-emerald-950 mt-1">
                      {item.requested_day} · {fmtH(item.requested_start_hour)} – {fmtH(item.requested_end_hour)}
                    </div>
                    <div className="text-[11px] text-emerald-800 font-medium mt-0.5">Room: {item.requested_room}</div>
                  </div>
                </div>

                <div className="text-xs text-slate-700 bg-[#F7FAF8] rounded-xl px-3.5 py-2.5 border border-[#DCE7E0]">
                  <strong>Faculty Reason:</strong> {item.reason}
                </div>

                {item.status === 'Pending' ? (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                    <input
                      value={chairNotes[item.id] || ''}
                      onChange={(e) => setChairNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      placeholder="Optional chairperson remarks..."
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                    />
                    <div className="flex gap-2">
                      <button
                        disabled={decidingId === item.id}
                        onClick={() => void decideRequest(item, 'approved')}
                        className="px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 cursor-pointer"
                        style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
                      >
                        ✓ Approve &amp; Apply
                      </button>
                      <button
                        disabled={decidingId === item.id}
                        onClick={() => void decideRequest(item, 'declined')}
                        className="px-4 py-2 rounded-xl text-xs font-bold border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-60 cursor-pointer"
                      >
                        ✕ Decline
                      </button>
                    </div>
                  </div>
                ) : (
                  item.chair_note && (
                    <div className="text-[11px] text-slate-600">
                      <strong>Chairperson Remarks:</strong> {item.chair_note}
                    </div>
                  )
                )}
              </div>
            ))}

            {requests.length === 0 && (
              <div className="bg-white rounded-2xl border border-[#DCE7E0] p-12 text-center">
                <div className="text-3xl mb-2">📬</div>
                <div className="text-sm font-bold text-slate-700">No Faculty Schedule Requests Yet</div>
                <p className="text-xs text-slate-400 mt-1">
                  When faculty members submit room or time-slot adjustment requests from their Scheduling Assistant, they will appear here for your approval.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  // =========================================================================
  // FACULTY VIEW: SMART SCHEDULING ASSISTANT
  // =========================================================================
  const totalHours = mySchedules.reduce((acc, s) => acc + (s.end_hour - s.start_hour), 0)

  return (
    <div className="flex-1 overflow-y-auto p-6" style={{ background: '#F3F7F4' }}>
      <div className="max-w-7xl mx-auto space-y-5">
        {/* HEADER */}
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-slate-900">Faculty Scheduling Assistant</h1>
              <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                {activeTerm?.term_label || 'Active Term'}
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-0.5">
              Smart tools to inspect your weekly load, export your teaching slip or calendar, find conflict-free time slots, and request schedule adjustments.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={downloadIcsCalendar}
              className="px-4 py-2 rounded-xl border border-emerald-200 bg-white text-xs font-bold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
            >
              📅 Export Calendar (.ics)
            </button>
            <button
              onClick={printTeachingLoadSlip}
              className="px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 cursor-pointer"
              style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
            >
              🖨 Print CHMSU Teaching Load Slip
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
            {error}
          </div>
        )}
        {banner && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 flex items-center justify-between">
            <span>{banner}</span>
            <button onClick={() => setBanner(null)} className="font-bold cursor-pointer">✕</button>
          </div>
        )}

        {/* WEEKLY TEACHING & FREE-WINDOW SNAPSHOT */}
        <div className="bg-white rounded-2xl border border-[#DCE7E0] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Weekly Teaching &amp; Free Consultation Overview</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {mySchedules.length} assigned classes · {totalHours} teaching hours/week · {currentUser?.department}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {dailySummary.map((d) => (
              <div
                key={d.day}
                className={`rounded-xl border p-3 ${
                  d.blocks.length > 0 ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-extrabold text-slate-800">{d.day}</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-emerald-800">
                    {d.hours}h
                  </span>
                </div>
                {d.blocks.length > 0 ? (
                  <div className="space-y-1.5">
                    {d.blocks.map((b) => (
                      <div key={b.id} className="rounded-lg bg-white border border-emerald-100 p-2 text-[10px]">
                        <div className="font-bold text-emerald-900">{b.course_code} · {b.section}</div>
                        <div className="text-slate-600 font-mono">{fmtH(b.start_hour)}–{fmtH(b.end_hour)}</div>
                        <div className="text-slate-400 truncate">{b.room}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[10px] text-slate-400 py-3 text-center">
                    Open / Consultation Day
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* TWO-COLUMN: SMART CHANGE REQUEST BUILDER + SUBMITTED REQUESTS */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          {/* Left 3 cols: Smart Free-Slot Finder & Request Form */}
          <div className="lg:col-span-3 bg-white rounded-2xl border border-[#DCE7E0] p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Request Schedule or Room Adjustment</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Pick one of your classes to discover conflict-free time slots and available department rooms, then send a request to your Chairperson.
              </p>
            </div>

            {mySchedules.length === 0 ? (
              <div className="py-10 text-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                No classes assigned for {activeTerm?.term_label || 'this semester'}. Switch semesters in the top bar to view other terms.
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Select Class to Adjust
                  </label>
                  <select
                    value={selectedScheduleCode}
                    onChange={(e) => {
                      const code = e.target.value
                      setSelectedScheduleCode(code)
                      const found = mySchedules.find((s) => s.id === code)
                      if (found) {
                        setReqDay(found.day)
                        setReqStart(found.start_hour)
                        setReqEnd(found.end_hour)
                        setReqRoom(found.room)
                      }
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#DCE7E0] text-xs font-medium outline-none focus:border-emerald-700"
                  >
                    {mySchedules.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.course_code} ({s.section}) · Current: {s.day} {fmtH(s.start_hour)}–{fmtH(s.end_hour)} · {s.room}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Smart Conflict-Free Slot Suggestions */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                      ✨ Recommended Conflict-Free Slots &amp; Free Rooms
                    </span>
                    {loadingSlots && <span className="text-[10px] text-slate-400">Checking rooms...</span>}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
                    {freeSlots.slice(0, 10).map((slot, i) => {
                      const active =
                        reqDay === slot.day &&
                        reqStart === slot.start_hour &&
                        reqEnd === slot.end_hour
                      return (
                        <button
                          key={`${slot.day}-${slot.start_hour}-${i}`}
                          type="button"
                          onClick={() => {
                            setReqDay(slot.day)
                            setReqStart(slot.start_hour)
                            setReqEnd(slot.end_hour)
                            if (slot.freeRooms[0]) setReqRoom(slot.freeRooms[0].name)
                          }}
                          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                            active
                              ? 'border-emerald-700 bg-emerald-50 ring-2 ring-emerald-200'
                              : 'border-[#DCE7E0] bg-[#F7FAF8] hover:border-emerald-400'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-slate-800">{slot.label}</span>
                            {slot.matchesPreference && (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-700 text-white">
                                ★ Pref
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-emerald-800 mt-1 truncate">
                            Free: {slot.freeRooms.map((r) => r.name).slice(0, 2).join(', ')}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Requested Details */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Requested Day</label>
                    <select value={reqDay} onChange={(e) => setReqDay(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-[#DCE7E0] text-xs">
                      {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Requested Time</label>
                    <input
                      readOnly
                      value={`${fmtH(reqStart)} – ${fmtH(reqEnd)}`}
                      className="w-full px-2.5 py-2 rounded-xl border border-[#DCE7E0] bg-slate-50 text-xs font-mono text-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Requested Room</label>
                    <input
                      value={reqRoom}
                      onChange={(e) => setReqRoom(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-xl border border-[#DCE7E0] text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Reason for Request *
                  </label>
                  <textarea
                    rows={2}
                    value={reqReason}
                    onChange={(e) => setReqReason(e.target.value)}
                    placeholder="e.g. Conflicts with graduate school seminar / prefer lab room with projector..."
                    className="w-full px-3 py-2 rounded-xl border border-[#DCE7E0] text-xs outline-none focus:border-emerald-700 resize-none"
                  />
                </div>

                <button
                  onClick={() => void submitChangeRequest()}
                  disabled={submitting}
                  className="w-full py-2.5 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 cursor-pointer"
                  style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
                >
                  {submitting ? 'Submitting Request...' : 'Submit Request to Department Chairperson'}
                </button>
              </>
            )}
          </div>

          {/* Right 2 cols: Request History */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-[#DCE7E0] p-5 flex flex-col">
            <h2 className="text-sm font-bold text-slate-900 mb-1">My Schedule Requests ({requests.length})</h2>
            <p className="text-xs text-slate-500 mb-4">Track chairperson approvals in real time.</p>

            <div className="space-y-3 overflow-y-auto max-h-[460px] pr-1">
              {requests.map((r) => (
                <div key={r.id} className="rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] p-3.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-emerald-900">{r.course_code} ({r.section})</span>
                    <span
                      className={`text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                        r.status === 'Pending'
                          ? 'bg-amber-100 text-amber-900'
                          : r.status === 'Approved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-700">
                    Proposed: <strong>{r.requested_day} {fmtH(r.requested_start_hour)}–{fmtH(r.requested_end_hour)}</strong> · {r.requested_room}
                  </div>
                  <div className="text-[10px] text-slate-500">Reason: {r.reason}</div>
                  {r.chair_note && (
                    <div className="text-[10px] text-emerald-800 font-medium pt-1 border-t border-emerald-100">
                      Chair: {r.chair_note}
                    </div>
                  )}
                </div>
              ))}

              {requests.length === 0 && (
                <div className="py-12 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200">
                  No requests submitted yet.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
