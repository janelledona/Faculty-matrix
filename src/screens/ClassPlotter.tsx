import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Role, Screen } from '../App'
import {
  apiRequest,
  createRecord,
  deleteRecord,
  emitDataChanged,
  listRecords,
  updateRecord,
  type AcademicTerm,
  type DepartmentRecord,
} from '../lib/api'
import { toast } from '../lib/toast'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const ALL_HOURS = Array.from({ length: 14 }, (_, i) => i + 7)
const PALETTE = ['#3B82F6', '#8B5CF6', '#059669', '#D97706', '#EC4899', '#14B8A6', '#F97316', '#6366F1', '#0B5D36', '#0891B2']

interface ClassRecord {
  class_id?: number
  id: string
  code: string
  name: string
  program_code?: string
  section: string
  department?: string
  faculty_id?: string | null
  faculty: string
  room: string
  students: number
  units: number
  course_type: 'Lec' | 'Lab'
  hours: number
  status: string
}

interface ScheduleRecord {
  schedule_id?: number
  id: string
  term_id?: number
  class_id?: number | null
  course_code: string
  class_name: string
  section: string
  instructor: string
  faculty_id?: string | null
  room: string
  room_id?: number | null
  department: string
  day: string
  start_hour: number
  end_hour: number
  color_index: number
  confirmed: boolean
  conflict: boolean
  schedule_status: string
}

interface SmartRoom {
  id: string
  room_id: number
  name: string
  building: string
  capacity: number
  equipment: string
  status: string
  freeAtSlot: boolean
  reason: string
}

interface FacultyOption {
  id: string
  name: string
  department: string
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

interface ConflictRecord {
  id: string
  conflict_id: number
  type: 'hard' | 'soft'
  category: string
  title: string
  detail: string
  resolved: boolean
  department?: string | null
  schedule?: { id: string; schedule_id: number; course_code: string; section: string } | null
  relatedSchedule?: { id: string; schedule_id: number; course_code: string; section: string } | null
  recommendation?: ConflictRecommendation | null
}

function fmtH(h: number) {
  return `${h > 12 ? h - 12 : h}${h >= 12 ? 'PM' : 'AM'}`
}

const CELL_H = 56

export default function ClassPlotter({
  role,
  activeTerm,
  userDepartment,
  focusScheduleCode,
  onClearFocus,
  onNavigate,
}: {
  role: Role
  activeTerm?: AcademicTerm | null
  userDepartment?: string
  focusScheduleCode?: string | null
  onClearFocus?: () => void
  onNavigate?: (screen: Screen) => void
}) {
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([])
  const [unassigned, setUnassigned] = useState<ClassRecord[]>([])
  const [rooms, setRooms] = useState<{ id: string; name: string; capacity: number; equipment: string; status: string }[]>([])
  const [facultyList, setFacultyList] = useState<FacultyOption[]>([])
  const [departments, setDepartments] = useState<DepartmentRecord[]>([])
  const [smartRooms, setSmartRooms] = useState<SmartRoom[]>([])
  const [conflicts, setConflicts] = useState<ConflictRecord[]>([])
  const [allTerms, setAllTerms] = useState<AcademicTerm[]>([])

  const [loadError, setLoadError] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [draggingClass, setDraggingClass] = useState<ClassRecord | null>(null)
  const [draggingBlock, setDraggingBlock] = useState<ScheduleRecord | null>(null)
  const [hoverCell, setHoverCell] = useState<{ day: string; h: number } | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showAutoResolveModal, setShowAutoResolveModal] = useState(false)
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const [resolvingAll, setResolvingAll] = useState(false)
  const [autoPlotting, setAutoPlotting] = useState(false)
  const [showCloneModal, setShowCloneModal] = useState(false)
  const [cloneSourceTermId, setCloneSourceTermId] = useState<number>(0)
  const [cloneOnlyPublished, setCloneOnlyPublished] = useState(true)
  const [cloningTerm, setCloningTerm] = useState(false)

  // Schedule Snapshots / Version History state
  const [showSnapshotsModal, setShowSnapshotsModal] = useState(false)
  const [snapshots, setSnapshots] = useState<
    { id: number; label: string; term_id: number; term_label: string; department: string; blockCount: number; savedBy: string; created_at: string }[]
  >([])
  const [snapshotLabel, setSnapshotLabel] = useState('')
  const [savingSnapshot, setSavingSnapshot] = useState(false)
  const [restoringSnapId, setRestoringSnapId] = useState<number | null>(null)
  const [confirmRestoreId, setConfirmRestoreId] = useState<number | null>(null)

  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | 'Lec' | 'Lab'>('all')
  const [programFilter, setProgramFilter] = useState<string>('ALL')
  const [deptFilter, setDeptFilter] = useState<string>(userDepartment || 'ALL')
  const [shiftFilter, setShiftFilter] = useState<'all' | 'morning' | 'afternoon' | 'evening'>('all')
  const [publishing, setPublishing] = useState(false)

  // Quick-plot modal state (works without drag-and-drop too)
  const [quickPlotClass, setQuickPlotClass] = useState<ClassRecord | null>(null)
  const [quickPlotForm, setQuickPlotForm] = useState({
    day: 'Mon',
    start_hour: 8,
    room: 'Auto',
  })

  const canEdit = role === 'chair'
  const scopedQuery = useMemo(() => {
    const params = new URLSearchParams()
    if (activeTerm?.term_id) params.set('term_id', String(activeTerm.term_id))
    if (userDepartment) params.set('department', userDepartment)
    return params.toString() || undefined
  }, [activeTerm?.term_id, userDepartment])

  const deptOnlyQuery = userDepartment
    ? `department=${encodeURIComponent(userDepartment)}`
    : undefined

  useEffect(() => {
    if (userDepartment) setDeptFilter(userDepartment)
  }, [userDepartment])

  const reloadData = useCallback(async () => {
    try {
      const [clsRows, schedRows, roomRows, facRows, deptRows, conflictRows, termRows] = await Promise.all([
        listRecords<ClassRecord>('classes', scopedQuery),
        listRecords<ScheduleRecord>('schedules', scopedQuery),
        listRecords<{ id: string; name: string; capacity: number; equipment: string; status: string }>('rooms', deptOnlyQuery),
        listRecords<FacultyOption>('faculty', deptOnlyQuery),
        listRecords<DepartmentRecord>('departments'),
        listRecords<ConflictRecord>('conflicts', scopedQuery),
        listRecords<AcademicTerm>('academicTerms'),
      ])
      setUnassigned(clsRows.filter((c) => c.status === 'Unassigned'))
      setSchedules(schedRows)
      setRooms(roomRows)
      setFacultyList(facRows)
      setDepartments(deptRows)
      setConflicts(conflictRows.filter((c) => !c.resolved))
      setAllTerms(termRows)
      setLoadError(null)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load scheduling data.')
    }
  }, [scopedQuery, deptOnlyQuery])

  useEffect(() => {
    void reloadData()
  }, [reloadData])

  useEffect(() => {
    if (focusScheduleCode && schedules.some((s) => s.id === focusScheduleCode)) {
      setSelectedId(focusScheduleCode)
      onClearFocus?.()
    }
  }, [focusScheduleCode, schedules, onClearFocus])

  const selected = useMemo(
    () => schedules.find((s) => s.id === selectedId) ?? null,
    [schedules, selectedId],
  )

  useEffect(() => {
    if (!selected) {
      setSmartRooms([])
      return
    }
    const q = new URLSearchParams({
      day: selected.day,
      start_hour: String(selected.start_hour),
      end_hour: String(selected.end_hour),
      exclude_id: selected.id,
      ...(activeTerm ? { term_id: String(activeTerm.term_id) } : {}),
    })
    apiRequest<SmartRoom[]>(`/schedules/smart-rooms?${q.toString()}`)
      .then(setSmartRooms)
      .catch(() => setSmartRooms([]))
  }, [selected, activeTerm])

  const programOptions = useMemo(() => {
    const progs = new Set<string>()
    for (const s of schedules) {
      const prefix = s.section?.trim().split(/\s+/)[0]?.toUpperCase()
      if (prefix) progs.add(prefix)
    }
    for (const c of unassigned) {
      const prefix = (c.program_code || c.section?.trim().split(/\s+/)[0])?.toUpperCase()
      if (prefix) progs.add(prefix)
    }
    return ['ALL', ...[...progs].sort()]
  }, [schedules, unassigned])

  const visibleUnassigned = useMemo(
    () =>
      unassigned.filter(
        (c) =>
          (typeFilter === 'all' || c.course_type === typeFilter) &&
          (deptFilter === 'ALL' || c.department === deptFilter) &&
          (c.code.toLowerCase().includes(search.toLowerCase()) ||
            c.section.toLowerCase().includes(search.toLowerCase()) ||
            c.faculty.toLowerCase().includes(search.toLowerCase())),
      ),
    [unassigned, typeFilter, deptFilter, search],
  )

  const visibleHours = useMemo(() => {
    if (shiftFilter === 'morning') return ALL_HOURS.filter((h) => h < 12)
    if (shiftFilter === 'afternoon') return ALL_HOURS.filter((h) => h >= 12 && h < 18)
    if (shiftFilter === 'evening') return ALL_HOURS.filter((h) => h >= 18)
    return ALL_HOURS
  }, [shiftFilter])

  const visibleSchedules = useMemo(() => {
    return schedules.filter((s) => {
      if (programFilter !== 'ALL' && !s.section.toUpperCase().startsWith(programFilter)) return false
      if (deptFilter !== 'ALL' && s.department !== deptFilter) return false
      return true
    })
  }, [schedules, programFilter, deptFilter])

  async function plotClassAt(cls: ClassRecord, day: string, startHour: number, roomOverride?: string) {
    const dur = cls.hours || (cls.course_type === 'Lab' ? 3 : 2)
    const endH = Math.min(21, startHour + dur)
    try {
      const created = await createRecord<ScheduleRecord>('schedules', {
        class_id: cls.id,
        term_id: activeTerm?.term_id,
        course_code: cls.code,
        class_name: cls.name,
        section: cls.section,
        instructor: cls.faculty,
        faculty_id: cls.faculty_id,
        room:
          roomOverride && roomOverride !== 'Auto'
            ? roomOverride
            : cls.room && cls.room !== 'Unassigned'
              ? cls.room
              : 'Auto',
        department: cls.department || departments[0]?.name || '',
        day,
        start_hour: startHour,
        end_hour: endH,
        color_index: Math.abs(cls.code.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0)) % PALETTE.length,
        confirmed: false,
      })
      await reloadData()
      setSelectedId(created.id)
      setStatusMessage(
        created.conflict
          ? `Plotted ${created.course_code} (${created.section}) — conflict detected! Review in Inspector or Conflict Checking.`
          : `Plotted ${created.course_code} (${created.section}) on ${day} ${fmtH(startHour)}–${fmtH(endH)} in ${created.room}.`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to plot class block.')
    }
  }

  async function handleCellDrop(day: string, h: number) {
    if (!canEdit) return
    setHoverCell(null)

    if (draggingClass) {
      const cls = draggingClass
      setDraggingClass(null)
      await plotClassAt(cls, day, h)
      return
    }

    if (draggingBlock) {
      const blk = draggingBlock
      setDraggingBlock(null)
      const dur = Math.max(1, blk.end_hour - blk.start_hour)
      const endH = Math.min(21, h + dur)
      if (blk.day === day && blk.start_hour === h) return
      try {
        const updated = await updateRecord<ScheduleRecord>('schedules', blk.id, {
          ...blk,
          day,
          start_hour: h,
          end_hour: endH,
        })
        await reloadData()
        setSelectedId(updated.id)
        setStatusMessage(
          updated.conflict
            ? `Moved ${updated.course_code} to ${day} ${fmtH(h)}–${fmtH(endH)} — conflict detected!`
            : `Moved ${updated.course_code} (${updated.section}) to ${day} ${fmtH(h)}–${fmtH(endH)}.`,
        )
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to move block.')
      }
    }
  }

  async function updateSelected(patch: Partial<ScheduleRecord>) {
    if (!selected || !canEdit) return
    try {
      const updated = await updateRecord<ScheduleRecord>('schedules', selected.id, {
        ...selected,
        ...patch,
      })
      await reloadData()
      setSelectedId(updated.id)
      setStatusMessage(`Updated ${updated.course_code} (${updated.section}).`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update schedule block.')
    }
  }

  async function removeSelected() {
    if (!selected || !canEdit) return
    if (!window.confirm(`Remove ${selected.course_code} (${selected.section}) from the timetable? It will return to Unassigned Classes.`)) return
    try {
      await deleteRecord('schedules', selected.id)
      setSelectedId(null)
      await reloadData()
      setStatusMessage('Removed block from timetable and returned class to Unassigned.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove schedule block.')
    }
  }

  async function handlePublishConfirmed() {
    setPublishing(true)
    try {
      const res = await apiRequest<{ publishedCount: number; skippedConflicts: number }>(
        '/publishedSchedules/publish',
        {
          method: 'POST',
          body: JSON.stringify({
            term_id: activeTerm?.term_id,
            ...(userDepartment ? { department: userDepartment } : {}),
          }),
        },
      )
      emitDataChanged()
      await reloadData()
      setStatusMessage(
        `Published ${res.publishedCount} confirmed schedules${
          res.skippedConflicts > 0 ? ` (${res.skippedConflicts} skipped due to conflicts)` : ''
        }.`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to publish schedules.')
    } finally {
      setPublishing(false)
    }
  }

  async function applyRecommendedFix(conflict: ConflictRecord) {
    setResolvingId(conflict.id)
    try {
      const res = await apiRequest<{ message: string }>(`/conflicts/${conflict.id}/auto-resolve`, {
        method: 'POST',
      })
      emitDataChanged()
      await reloadData()
      setStatusMessage(`Auto-Resolved: ${res.message}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to apply recommended fix.')
    } finally {
      setResolvingId(null)
    }
  }

  async function handleAutoPlotUnassigned() {
    setAutoPlotting(true)
    try {
      const res = await apiRequest<{
        plottedCount: number
        skippedCount: number
        message: string
      }>('/schedules/auto-plot', {
        method: 'POST',
        body: JSON.stringify({
          term_id: activeTerm?.term_id,
          ...(userDepartment ? { department: userDepartment } : {}),
        }),
      })
      emitDataChanged()
      await reloadData()
      setStatusMessage(res.message)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to auto-plot unassigned classes.')
    } finally {
      setAutoPlotting(false)
    }
  }

  function openCloneTermModal() {
    const otherTerms = allTerms.filter((t) => t.term_id !== activeTerm?.term_id)
    setCloneSourceTermId(otherTerms[0]?.term_id || 0)
    setCloneOnlyPublished(true)
    setShowCloneModal(true)
  }

  async function handleClonePreviousTerm() {
    if (!activeTerm?.term_id || !cloneSourceTermId) return
    setCloningTerm(true)
    try {
      const res = await apiRequest<{
        clonedCount: number
        skippedCount: number
        activeConflicts: number
        message: string
      }>('/schedules/clone-term', {
        method: 'POST',
        body: JSON.stringify({
          source_term_id: cloneSourceTermId,
          target_term_id: activeTerm.term_id,
          ...(userDepartment ? { department: userDepartment } : {}),
          include_only_published: cloneOnlyPublished,
        }),
      })
      emitDataChanged()
      await reloadData()
      setShowCloneModal(false)
      setStatusMessage(
        `${res.message}${res.activeConflicts > 0 ? ` (${res.activeConflicts} conflicts flagged — use Auto-Resolve to clear them)` : ''}`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to copy previous semester schedule.')
    } finally {
      setCloningTerm(false)
    }
  }

  async function openSnapshotsModal() {
    setShowSnapshotsModal(true)
    setConfirmRestoreId(null)
    try {
      const q = new URLSearchParams()
      if (activeTerm?.term_id) q.set('term_id', String(activeTerm.term_id))
      if (userDepartment) q.set('department', userDepartment)
      const list = await apiRequest<typeof snapshots>(`/schedules/snapshots?${q.toString()}`)
      setSnapshots(list)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load saved snapshots.')
    }
  }

  async function saveNewSnapshot() {
    setSavingSnapshot(true)
    try {
      const res = await apiRequest<{ message: string }>('/schedules/snapshots', {
        method: 'POST',
        body: JSON.stringify({
          label: snapshotLabel.trim() || undefined,
          term_id: activeTerm?.term_id,
          department: userDepartment || 'All',
        }),
      })
      setSnapshotLabel('')
      toast.success(res.message, 'Snapshot Saved')
      await openSnapshotsModal()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save snapshot.')
    } finally {
      setSavingSnapshot(false)
    }
  }

  async function restoreSnapshot(id: number) {
    setRestoringSnapId(id)
    try {
      const res = await apiRequest<{ message: string }>(`/schedules/snapshots/${id}/restore`, {
        method: 'POST',
      })
      emitDataChanged()
      await reloadData()
      setConfirmRestoreId(null)
      setShowSnapshotsModal(false)
      toast.success(res.message, 'Snapshot Restored')
      setStatusMessage(res.message)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to restore snapshot.')
    } finally {
      setRestoringSnapId(null)
    }
  }

  async function deleteSnapshot(id: number) {
    try {
      await apiRequest(`/schedules/snapshots/${id}`, { method: 'DELETE' })
      setSnapshots((prev) => prev.filter((s) => s.id !== id))
      toast.info('Snapshot removed.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete snapshot.')
    }
  }

  async function handleAutoResolveAll() {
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
      await reloadData()
      setShowAutoResolveModal(false)
      setStatusMessage(
        res.resolvedCount > 0
          ? `Auto-resolved ${res.resolvedCount} conflict${res.resolvedCount === 1 ? '' : 's'} using recommended solutions.`
          : 'No unresolved conflicts remaining.',
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to auto-resolve all conflicts.')
    } finally {
      setResolvingAll(false)
    }
  }

  const selectedConflicts = useMemo(() => {
    if (!selected) return []
    return conflicts.filter(
      (c) =>
        c.schedule?.id === selected.id ||
        c.relatedSchedule?.id === selected.id ||
        c.recommendation?.targetScheduleCode === selected.id,
    )
  }, [conflicts, selected])

  const selRoomInfo =
    smartRooms.find((r) => r.name === selected?.room) ||
    rooms.find((r) => r.name === selected?.room)

  return (
    <div className="flex flex-1 overflow-hidden relative" style={{ background: '#F3F7F4' }}>
      {loadError && (
        <div role="alert" className="absolute top-3 left-1/2 -translate-x-1/2 z-30 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 shadow">
          Database sync error: {loadError}
        </div>
      )}

      {/* Left: Unassigned drawer */}
      <div className="w-72 shrink-0 flex flex-col bg-white overflow-hidden" style={{ borderRight: '1px solid #DCE7E0' }}>
        <div className="px-4 py-3.5 border-b" style={{ borderColor: '#F1F5F9' }}>
          <h2 className="font-semibold text-slate-900 text-sm mb-2.5">Unassigned Classes</h2>
          <div className="relative mb-2.5">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, section, faculty…"
              className="w-full text-xs border rounded-xl pl-8 pr-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-200"
              style={{ borderColor: '#DCE7E0', background: '#F3F7F4' }}
            />
            <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </div>
          <div className="flex gap-1">
            {(['all', 'Lec', 'Lab'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setTypeFilter(f)}
                className="flex-1 py-1.5 text-[11px] font-semibold rounded-lg transition-colors"
                style={typeFilter === f ? { background: '#0B5D36', color: 'white' } : { background: '#F1F5F9', color: '#64748B' }}
              >
                {f === 'all' ? 'All Types' : f}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2">
          {visibleUnassigned.map((c, idx) => {
            const color = PALETTE[idx % PALETTE.length]
            return (
              <div
                key={c.id}
                draggable={canEdit}
                onDragStart={() => setDraggingClass(c)}
                onDragEnd={() => {
                  setDraggingClass(null)
                  setHoverCell(null)
                }}
                className="rounded-xl border bg-white hover:shadow-md transition-all cursor-grab active:cursor-grabbing select-none"
                style={{ borderLeft: `3px solid ${color}`, borderColor: '#DCE7E0', borderLeftColor: color }}
              >
                <div className="p-3">
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div>
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="text-xs font-bold text-slate-800">{c.code}</span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded-md font-bold text-white" style={{ background: color }}>
                          {c.course_type}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">{c.section}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-xs font-bold text-slate-600">{c.units}u</div>
                      <div className="text-[10px] text-slate-400">{c.hours}h {c.course_type}</div>
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-400 flex items-center gap-1">
                    <span className="truncate">{c.faculty}</span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuickPlotClass(c)
                          setQuickPlotForm({ day: 'Mon', start_hour: 8, room: 'Auto' })
                        }}
                        className="ml-auto text-[10px] font-bold text-emerald-800 hover:underline shrink-0"
                      >
                        + Plot
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
          {visibleUnassigned.length === 0 && (
            <div className="text-center py-10 text-xs text-slate-400">
              {search ? 'No matching classes' : '🎉 All classes plotted!'}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t space-y-2" style={{ borderColor: '#F1F5F9', background: '#F3F7F4' }}>
          <div className="text-[11px] text-slate-500">
            <strong className="text-slate-700">{visibleUnassigned.length}</strong> unassigned · drag or click + Plot
          </div>
          {canEdit && visibleUnassigned.length > 0 && (
            <button
              type="button"
              disabled={autoPlotting}
              onClick={() => void handleAutoPlotUnassigned()}
              className="w-full py-2 rounded-xl text-[11px] font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 cursor-pointer"
              style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
            >
              {autoPlotting ? 'Auto-Plotting Drafts...' : `✨ Auto-Plot ${visibleUnassigned.length} as Draft`}
            </button>
          )}
        </div>
      </div>

      {/* Center: Timetable */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <div className="px-4 py-2.5 bg-white border-b flex items-center gap-2 flex-wrap" style={{ borderColor: '#DCE7E0' }}>
          <span className="text-xs font-bold text-slate-700">{activeTerm?.term_label || 'Active Term'}</span>
          <div className="h-3.5 w-px bg-slate-200" />
          {programOptions.map((prog) => (
            <button
              key={prog}
              onClick={() => setProgramFilter(prog)}
              className="text-xs px-2.5 py-1 rounded-lg border transition-colors font-medium"
              style={
                programFilter === prog
                  ? { background: '#0B5D36', color: 'white', borderColor: '#0B5D36' }
                  : { borderColor: '#DCE7E0', color: '#475569' }
              }
            >
              {prog === 'ALL' ? 'All Programs' : prog}
            </button>
          ))}
          {userDepartment ? (
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-900 border border-emerald-200">
              {userDepartment}
            </span>
          ) : (
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="text-xs border rounded-xl px-2.5 py-1 text-slate-600 focus:outline-none"
              style={{ borderColor: '#DCE7E0' }}
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d.department_id} value={d.name}>{d.name}</option>
              ))}
            </select>
          )}
          <select
            value={shiftFilter}
            onChange={(e) => setShiftFilter(e.target.value as typeof shiftFilter)}
            className="text-xs border rounded-xl px-2.5 py-1 text-slate-600 focus:outline-none"
            style={{ borderColor: '#DCE7E0' }}
          >
            <option value="all">All Shifts</option>
            <option value="morning">Morning (7AM–12PM)</option>
            <option value="afternoon">Afternoon (12PM–6PM)</option>
            <option value="evening">Evening (6PM–9PM)</option>
          </select>

          <div className="ml-auto flex items-center gap-2 flex-wrap">
            {canEdit && (
              <button
                onClick={() => void openSnapshotsModal()}
                className="px-3 py-1.5 rounded-xl text-[11px] font-bold text-slate-700 bg-white border border-[#DCE7E0] hover:bg-emerald-50 hover:border-emerald-300 cursor-pointer"
                title="Save or restore timetable version snapshots"
              >
                🕒 Snapshots
              </button>
            )}
            {canEdit && allTerms.length > 1 && (
              <button
                onClick={openCloneTermModal}
                className="px-3 py-1.5 rounded-xl text-[11px] font-bold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 cursor-pointer"
              >
                📋 Copy Prev. Sem
              </button>
            )}
            {canEdit && conflicts.length > 0 && (
              <button
                onClick={() => setShowAutoResolveModal(true)}
                className="px-3 py-1.5 rounded-xl text-[11px] font-bold text-white shadow-sm hover:opacity-95 cursor-pointer flex items-center gap-1.5"
                style={{ background: 'linear-gradient(135deg,#B91C1C,#DC2626)' }}
              >
                <span>✨ Auto-Resolve ({conflicts.length})</span>
              </button>
            )}
            {canEdit && (
              <button
                onClick={() => void handlePublishConfirmed()}
                disabled={publishing}
                className="px-3 py-1.5 rounded-xl text-[11px] font-bold text-white shadow-sm hover:opacity-90 disabled:opacity-60 cursor-pointer"
                style={{ background: 'linear-gradient(135deg,#047857,#059669)' }}
              >
                {publishing ? 'Publishing...' : 'Publish Confirmed'}
              </button>
            )}
          </div>
        </div>

        {statusMessage && (
          <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between text-xs text-emerald-900">
            <span>{statusMessage}</span>
            <div className="flex items-center gap-3">
              {statusMessage.includes('conflict') && onNavigate && (
                <button onClick={() => onNavigate('conflicts')} className="font-bold underline">
                  Open Conflict Validator →
                </button>
              )}
              <button onClick={() => setStatusMessage(null)} className="text-blue-500 font-bold">✕</button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-auto">
          <div style={{ minWidth: 720 }}>
            <div className="flex sticky top-0 z-20 bg-white border-b" style={{ borderColor: '#DCE7E0' }}>
              <div className="shrink-0 border-r" style={{ width: 64, borderColor: '#DCE7E0' }} />
              {DAYS.map((d) => (
                <div key={d} className="flex-1 text-center text-xs font-bold text-slate-700 py-3 border-l" style={{ borderColor: '#F1F5F9' }}>
                  {d}
                </div>
              ))}
            </div>

            {visibleHours.map((h) => {
              const isLunch = h === 12
              return (
                <div key={h} className="flex" style={{ height: CELL_H, background: isLunch ? '#F3F7F4' : undefined }}>
                  <div
                    className="shrink-0 border-r flex items-start pt-1 pr-2 justify-end text-[10px] font-mono text-slate-400"
                    style={{ width: 64, borderColor: '#F1F5F9' }}
                  >
                    {fmtH(h)}
                  </div>
                  {DAYS.map((d) => {
                    const blocks = visibleSchedules.filter((b) => b.day === d && b.start_hour === h)
                    const isHover = hoverCell?.day === d && hoverCell?.h === h && (draggingClass || draggingBlock)
                    return (
                      <div
                        key={d}
                        className={`flex-1 border-l border-b relative transition-colors ${isHover ? 'bg-green-50/70' : 'hover:bg-[#F3F7F4]/70'}`}
                        style={{ borderColor: '#F1F5F9', height: CELL_H }}
                        onDragOver={(e) => {
                          if (!canEdit) return
                          e.preventDefault()
                          setHoverCell({ day: d, h })
                        }}
                        onDrop={() => void handleCellDrop(d, h)}
                        onDragLeave={() => setHoverCell(null)}
                      >
                        {isLunch && blocks.length === 0 && (
                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                            <span className="text-[9px] text-slate-300 font-semibold uppercase tracking-wider">Lunch</span>
                          </div>
                        )}

                        {isHover && (
                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                            <span className="text-[10px] text-green-700 font-bold bg-green-50 px-2 py-0.5 rounded-full border border-green-300">
                              Drop here
                            </span>
                          </div>
                        )}

                        {blocks.map((b, blockIdx) => {
                          const color = PALETTE[b.color_index % PALETTE.length]
                          const h_span = (b.end_hour - b.start_hour) * CELL_H
                          const isSel = selected?.id === b.id
                          const widthPct = blocks.length > 1 ? 100 / blocks.length : 100
                          const leftPct = blocks.length > 1 ? blockIdx * widthPct : 0
                          return (
                            <div
                              key={b.id}
                              draggable={canEdit}
                              onDragStart={() => setDraggingBlock(b)}
                              onDragEnd={() => {
                                setDraggingBlock(null)
                                setHoverCell(null)
                              }}
                              onClick={() => setSelectedId(b.id)}
                              className="absolute top-0.5 rounded-xl overflow-hidden cursor-pointer transition-shadow"
                              style={{
                                left: `calc(${leftPct}% + 2px)`,
                                width: `calc(${widthPct}% - 4px)`,
                                height: h_span - 4,
                                zIndex: isSel ? 15 : 5,
                                background: b.conflict ? '#FEF2F2' : b.confirmed ? color : `${color}18`,
                                border: isSel
                                  ? '2.5px solid #0F172A'
                                  : b.conflict
                                    ? '2px solid #DC2626'
                                    : b.confirmed
                                      ? `1.5px solid ${color}`
                                      : `1.5px dashed ${color}`,
                                color: b.conflict ? '#DC2626' : b.confirmed ? 'white' : color,
                              }}
                            >
                              <div className="px-2 pt-1.5 pb-1">
                                <div className="flex items-start justify-between gap-1">
                                  <div className="min-w-0">
                                    <div className="text-[10px] font-bold leading-tight truncate">{b.course_code}</div>
                                    {h_span > 60 && <div className="text-[9px] opacity-85 leading-tight truncate">{b.section}</div>}
                                  </div>
                                  {b.conflict && <span className="shrink-0 text-[8px] font-bold bg-red-600 text-white px-1 py-0.5 rounded">⚠</span>}
                                  {!b.conflict && b.schedule_status === 'Published' && (
                                    <span className="shrink-0 text-[8px] font-bold bg-emerald-600 text-white px-1 py-0.5 rounded">PUB</span>
                                  )}
                                  {!b.confirmed && !b.conflict && <span className="shrink-0 text-[8px] opacity-70">draft</span>}
                                </div>
                                {h_span > 80 && <div className="text-[9px] opacity-80 truncate">{b.instructor}</div>}
                                {h_span > 95 && <div className="mt-1 text-[9px] opacity-75 truncate">📍 {b.room}</div>}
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
          </div>
        </div>
      </div>

      {/* Right: Inspector */}
      {selected ? (
        <div className="w-80 shrink-0 flex flex-col bg-white overflow-y-auto" style={{ borderLeft: '1px solid #DCE7E0' }}>
          <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: '#F1F5F9' }}>
            <h3 className="font-semibold text-slate-900 text-sm">Schedule &amp; Room Inspector</h3>
            <button onClick={() => setSelectedId(null)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">✕</button>
          </div>

          <div className="m-4 rounded-2xl p-4 text-white" style={{ background: selected.conflict ? '#DC2626' : PALETTE[selected.color_index % PALETTE.length] }}>
            <div className="flex items-start justify-between">
              <div>
                <div className="font-bold text-base">{selected.course_code}</div>
                <div className="text-sm opacity-90">{selected.section}</div>
                <div className="text-xs opacity-80 mt-1">{selected.instructor}</div>
              </div>
              <div className="text-right text-xs opacity-90">
                <div className="font-bold">{selected.day}</div>
                <div>{fmtH(selected.start_hour)} – {fmtH(selected.end_hour)}</div>
                <div>{selected.end_hour - selected.start_hour}h block</div>
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-white/20 flex gap-2 flex-wrap">
              <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-white/20">{selected.schedule_status}</span>
              {selected.conflict && (
                <button onClick={() => onNavigate?.('conflicts')} className="text-[10px] font-bold px-2 py-1 rounded-lg bg-white text-red-700 hover:bg-red-50 cursor-pointer">
                  ⚠ All Conflicts →
                </button>
              )}
            </div>
          </div>

          {/* RECOMMENDED AUTO-RESOLVE OVERVIEW PANEL */}
          {canEdit && selectedConflicts.length > 0 && (
            <div className="mx-4 mb-4 space-y-2.5">
              {selectedConflicts.map((c) => {
                const rec = c.recommendation
                return (
                  <div
                    key={c.id}
                    className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[9px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                          {c.category}
                        </span>
                        <div className="text-xs font-bold text-slate-900 mt-1 leading-snug">
                          {rec?.strategy || 'Recommended Auto-Resolve'}
                        </div>
                      </div>
                      {rec?.confidence && (
                        <span className="shrink-0 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-700 text-white">
                          {rec.confidence}% Match
                        </span>
                      )}
                    </div>

                    {rec?.summary && (
                      <p className="text-[11px] text-emerald-950 font-medium leading-relaxed">
                        {rec.summary}
                      </p>
                    )}

                    {rec?.before && rec?.after && (
                      <div className="rounded-xl bg-white border border-emerald-200 p-2.5 text-[10px] space-y-1">
                        <div className="flex items-center justify-between text-slate-500">
                          <span className="font-bold uppercase text-red-600">Current</span>
                          <span className="font-mono">
                            {rec.before.day} {fmtH(rec.before.start_hour)}–{fmtH(rec.before.end_hour)} · {rec.before.room}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-emerald-900">
                          <span className="font-bold uppercase text-emerald-700">Recommended</span>
                          <span className="font-mono font-bold">
                            {rec.after.day} {fmtH(rec.after.start_hour)}–{fmtH(rec.after.end_hour)} · {rec.after.room}
                          </span>
                        </div>
                        {rec.before.instructor !== rec.after.instructor && (
                          <div className="text-[10px] text-emerald-800 pt-0.5 border-t border-emerald-100">
                            Instructor: <span className="line-through text-slate-400">{rec.before.instructor}</span> → <strong>{rec.after.instructor}</strong>
                          </div>
                        )}
                      </div>
                    )}

                    {rec?.reasons && rec.reasons.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[9px] font-extrabold uppercase tracking-wider text-emerald-800">
                          Why This Is the Most Recommended Solution
                        </div>
                        <ul className="space-y-1">
                          {rec.reasons.map((reason, idx) => (
                            <li key={idx} className="text-[10px] text-slate-700 flex items-start gap-1.5 leading-snug">
                              <span className="text-emerald-700 font-bold shrink-0">✓</span>
                              <span>{reason}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <button
                      onClick={() => void applyRecommendedFix(c)}
                      disabled={resolvingId === c.id}
                      className="w-full py-2 rounded-xl text-[11px] font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 cursor-pointer"
                      style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
                    >
                      {resolvingId === c.id ? 'Applying Recommended Fix...' : '✨ Apply Recommended Fix'}
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          {canEdit && (
            <div className="px-5 mb-4 space-y-2.5">
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Day &amp; Time Slot</div>
              <div className="grid grid-cols-3 gap-2">
                <select value={selected.day} onChange={(e) => void updateSelected({ day: e.target.value })} className="text-xs border rounded-xl px-2 py-2" style={{ borderColor: '#DCE7E0' }}>
                  {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <select
                  value={selected.start_hour}
                  onChange={(e) => {
                    const nextStart = Number(e.target.value)
                    const dur = Math.max(1, selected.end_hour - selected.start_hour)
                    void updateSelected({ start_hour: nextStart, end_hour: Math.min(21, nextStart + dur) })
                  }}
                  className="text-xs border rounded-xl px-2 py-2"
                  style={{ borderColor: '#DCE7E0' }}
                >
                  {ALL_HOURS.map((hr) => <option key={hr} value={hr}>{fmtH(hr)}</option>)}
                </select>
                <select value={selected.end_hour} onChange={(e) => void updateSelected({ end_hour: Number(e.target.value) })} className="text-xs border rounded-xl px-2 py-2" style={{ borderColor: '#DCE7E0' }}>
                  {ALL_HOURS.filter((hr) => hr > selected.start_hour).concat(21).map((hr) => (
                    <option key={hr} value={hr}>{fmtH(hr)}</option>
                  ))}
                </select>
              </div>

              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider pt-1">Assigned Instructor</div>
              <select
                value={selected.instructor}
                onChange={(e) => {
                  const fac = facultyList.find((f) => f.name === e.target.value)
                  void updateSelected({ instructor: e.target.value, faculty_id: fac?.id })
                }}
                className="w-full text-xs border rounded-xl px-3 py-2"
                style={{ borderColor: '#DCE7E0' }}
              >
                <optgroup label={`${selected.department} Faculty`}>
                  {facultyList
                    .filter((f) => f.department === selected.department)
                    .map((f) => (
                      <option key={f.id} value={f.name}>{f.name}</option>
                    ))}
                </optgroup>
                <optgroup label="Other CHMSU Colleges">
                  {facultyList
                    .filter((f) => f.department !== selected.department)
                    .map((f) => (
                      <option key={f.id} value={f.name}>{f.name} ({f.department})</option>
                    ))}
                </optgroup>
              </select>
            </div>
          )}

          <div className="px-5 mb-4">
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-2">Assigned Room</div>
            <select
              disabled={!canEdit}
              value={selected.room}
              onChange={(e) => void updateSelected({ room: e.target.value })}
              className="w-full text-xs border rounded-xl px-3 py-2.5 disabled:bg-[#F3F7F4]"
              style={{ borderColor: '#DCE7E0' }}
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.name}>{r.name} ({r.capacity} seats · {r.status})</option>
              ))}
            </select>
          </div>

          {selRoomInfo && (
            <div className="px-5 mb-4">
              <div className="rounded-xl border p-3.5 text-xs" style={{ borderColor: '#DCE7E0', background: '#F3F7F4' }}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-bold text-slate-800">{selRoomInfo.name}</span>
                  <span className="font-mono text-[11px] text-slate-600">{selRoomInfo.capacity} seats</span>
                </div>
                <div className="text-[11px] text-slate-500">{selRoomInfo.equipment || 'Standard classroom facilities'}</div>
              </div>
            </div>
          )}

          {canEdit && (
            <div className="px-5 mb-4">
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-2">
                Free Rooms for {selected.day} {fmtH(selected.start_hour)}–{fmtH(selected.end_hour)}
              </div>
              <div className="space-y-1.5">
                {smartRooms
                  .filter((r) => r.freeAtSlot && r.name !== selected.room)
                  .slice(0, 4)
                  .map((r) => (
                    <button
                      key={r.id}
                      onClick={() => void updateSelected({ room: r.name, room_id: r.room_id })}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left transition-colors hover:border-emerald-400 hover:bg-emerald-50"
                      style={{ borderColor: '#DCE7E0' }}
                    >
                      <div>
                        <div className="text-xs font-semibold text-slate-700">{r.name}</div>
                        <div className="text-[10px] text-slate-400">{r.capacity} seats · {r.building}</div>
                      </div>
                      <span className="text-[9px] font-bold text-green-700 bg-green-100 px-2 py-0.5 rounded-full">Free</span>
                    </button>
                  ))}
                {smartRooms.filter((r) => r.freeAtSlot && r.name !== selected.room).length === 0 && (
                  <div className="text-[11px] text-slate-400">No alternative free rooms at this slot.</div>
                )}
              </div>
            </div>
          )}

          {canEdit && (
            <div className="px-5 pb-5 space-y-2 mt-auto">
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">Block Status</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => void updateSelected({ confirmed: false })}
                  className="py-2 rounded-xl text-xs font-semibold border transition-colors"
                  style={!selected.confirmed ? { background: '#0B5D36', color: 'white', borderColor: '#0B5D36' } : { borderColor: '#DCE7E0', color: '#64748B' }}
                >
                  ○ Set Draft
                </button>
                <button
                  onClick={() => void updateSelected({ confirmed: true })}
                  className="py-2 rounded-xl text-xs font-semibold border transition-colors"
                  style={selected.confirmed ? { background: '#059669', color: 'white', borderColor: '#059669' } : { borderColor: '#DCE7E0', color: '#64748B' }}
                >
                  ● Confirm
                </button>
              </div>
              <button
                onClick={() => void removeSelected()}
                className="w-full py-2 rounded-xl text-xs font-semibold border text-red-600 border-red-200 hover:bg-red-50 transition-colors"
              >
                Remove Block
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="w-80 shrink-0 flex items-center justify-center bg-white" style={{ borderLeft: '1px solid #DCE7E0' }}>
          <div className="text-center px-8">
            <div className="text-3xl mb-2">🖱</div>
            <div className="text-xs font-semibold text-slate-700 mb-1">Schedule &amp; Room Inspector</div>
            <div className="text-[11px] text-slate-400">
              Drag unassigned classes or drag existing blocks to move them, or click any block to inspect &amp; allocate rooms
            </div>
          </div>
        </div>
      )}

      {/* SCHEDULE SNAPSHOTS & VERSION HISTORY MODAL */}
      {showSnapshotsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50" onClick={() => setShowSnapshotsModal(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 chmsu-gradient text-white flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                  Timetable Version History
                </div>
                <h2 className="text-base font-bold mt-0.5">Schedule Snapshots &amp; Restore</h2>
                <p className="text-xs text-emerald-100 mt-0.5">
                  Save safe checkpoints before Auto-Resolve or Rollover, and restore anytime.
                </p>
              </div>
              <button onClick={() => setShowSnapshotsModal(false)} className="w-8 h-8 rounded-lg hover:bg-white/15 text-white text-lg cursor-pointer">
                ✕
              </button>
            </div>

            <div className="p-5 border-b border-slate-100 bg-[#F3F7F4] flex gap-2">
              <input
                value={snapshotLabel}
                onChange={(e) => setSnapshotLabel(e.target.value)}
                placeholder="Snapshot name (e.g. Pre-Auto-Resolve Backup, Dean Draft 1)..."
                className="flex-1 px-3 py-2 rounded-xl border border-[#DCE7E0] bg-white text-xs outline-none focus:border-emerald-700"
              />
              <button
                disabled={savingSnapshot}
                onClick={() => void saveNewSnapshot()}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white shrink-0 disabled:opacity-60 cursor-pointer"
                style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
              >
                {savingSnapshot ? 'Saving...' : '+ Save Checkpoint'}
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-2.5 flex-1">
              {snapshots.map((snap) => (
                <div key={snap.id} className="rounded-xl border border-[#DCE7E0] bg-white p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">{snap.label}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {snap.blockCount} blocks · Saved by {snap.savedBy} · {new Date(snap.created_at).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {confirmRestoreId === snap.id ? (
                      <>
                        <button
                          disabled={restoringSnapId === snap.id}
                          onClick={() => void restoreSnapshot(snap.id)}
                          className="px-3 py-1.5 rounded-lg text-[10px] font-bold text-white bg-amber-600 hover:bg-amber-700 cursor-pointer"
                        >
                          {restoringSnapId === snap.id ? 'Restoring...' : 'Confirm Restore'}
                        </button>
                        <button
                          onClick={() => setConfirmRestoreId(null)}
                          className="px-2.5 py-1.5 rounded-lg text-[10px] border border-slate-200 text-slate-600 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => setConfirmRestoreId(snap.id)}
                          className="px-3 py-1.5 rounded-lg text-[10px] font-bold border border-emerald-200 text-emerald-900 hover:bg-emerald-50 cursor-pointer"
                        >
                          ↺ Restore
                        </button>
                        <button
                          onClick={() => void deleteSnapshot(snap.id)}
                          className="px-2.5 py-1.5 rounded-lg text-[10px] font-semibold border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}

              {snapshots.length === 0 && (
                <div className="py-10 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200">
                  No snapshots saved yet for this term. Click &ldquo;+ Save Checkpoint&rdquo; above to create one.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* COPY PREVIOUS SEMESTER (SEMESTER ROLLOVER) MODAL */}
      {showCloneModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50" onClick={() => setShowCloneModal(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 chmsu-gradient text-white flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                  Semester Rollover Wizard
                </div>
                <h2 className="text-base font-bold mt-0.5">Copy Previous Semester Schedule</h2>
                <p className="text-xs text-emerald-100 mt-0.5">
                  Clone schedules as Draft into {activeTerm?.term_label || 'current term'} for review.
                </p>
              </div>
              <button onClick={() => setShowCloneModal(false)} className="w-8 h-8 rounded-lg hover:bg-white/15 text-white text-lg cursor-pointer">
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Source Academic Term (Copy From)
                </label>
                <select
                  value={cloneSourceTermId}
                  onChange={(e) => setCloneSourceTermId(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#DCE7E0] text-xs outline-none focus:border-emerald-700"
                >
                  {allTerms
                    .filter((t) => t.term_id !== activeTerm?.term_id)
                    .map((t) => (
                      <option key={t.term_id} value={t.term_id}>
                        {t.term_label} ({t.term_status})
                      </option>
                    ))}
                </select>
              </div>

              <div className="rounded-xl bg-[#F3F7F4] border border-[#DCE7E0] p-3 text-xs space-y-1">
                <div><strong>Target Term:</strong> {activeTerm?.term_label || 'Active Term'}</div>
                <div><strong>College Scope:</strong> {userDepartment || 'All Colleges'}</div>
                <div className="text-[11px] text-slate-500 pt-1">
                  Cloned blocks are saved as <strong>Draft</strong>, duplicates are automatically skipped, and live conflict checking runs immediately.
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cloneOnlyPublished}
                  onChange={(e) => setCloneOnlyPublished(e.target.checked)}
                  className="rounded accent-emerald-700"
                />
                <span>Only copy officially Published schedules from the source term</span>
              </label>
            </div>

            <div className="px-6 py-4 border-t border-slate-100 bg-[#F3F7F4] flex justify-end gap-2">
              <button onClick={() => setShowCloneModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 cursor-pointer">
                Cancel
              </button>
              <button
                disabled={cloningTerm || !cloneSourceTermId}
                onClick={() => void handleClonePreviousTerm()}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 cursor-pointer"
                style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
              >
                {cloningTerm ? 'Cloning into Drafts...' : '📋 Clone into Drafts'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RECOMMENDED AUTO-RESOLVE OVERVIEW MODAL */}
      {showAutoResolveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50" onClick={() => setShowAutoResolveModal(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 chmsu-gradient text-white flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                  Smart Conflict Auto-Resolver
                </div>
                <h2 className="text-base font-bold mt-0.5">
                  Recommended Solutions ({conflicts.length} Active {conflicts.length === 1 ? 'Conflict' : 'Conflicts'})
                </h2>
                <p className="text-xs text-emerald-100 mt-0.5">
                  Review why each recommendation is optimal before applying individually or all at once.
                </p>
              </div>
              <button onClick={() => setShowAutoResolveModal(false)} className="w-8 h-8 rounded-lg hover:bg-white/15 text-white text-lg cursor-pointer">
                ✕
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5">
              {conflicts.map((c) => {
                const rec = c.recommendation
                return (
                  <div key={c.id} className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full ${c.type === 'hard' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                            {c.type === 'hard' ? 'Hard Conflict' : 'Soft Warning'}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-500">{c.category}</span>
                        </div>
                        <div className="text-xs font-bold text-slate-900 mt-1">{c.title}</div>
                      </div>
                      {rec?.confidence && (
                        <span className="shrink-0 text-[10px] font-extrabold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                          {rec.confidence}% Match · {rec.strategy}
                        </span>
                      )}
                    </div>

                    {rec && (
                      <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3 space-y-2">
                        <div className="text-xs font-semibold text-emerald-950">{rec.summary}</div>

                        {rec.before && rec.after && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                            <div className="rounded-lg bg-white border border-red-100 px-3 py-2">
                              <div className="text-[9px] font-bold uppercase text-red-600">Before (Conflicting)</div>
                              <div className="font-mono font-semibold text-slate-800 mt-0.5">
                                {rec.before.day} {fmtH(rec.before.start_hour)}–{fmtH(rec.before.end_hour)}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {rec.before.room} · {rec.before.instructor}
                              </div>
                            </div>
                            <div className="rounded-lg bg-white border border-emerald-200 px-3 py-2">
                              <div className="text-[9px] font-bold uppercase text-emerald-700">After (Recommended)</div>
                              <div className="font-mono font-bold text-emerald-900 mt-0.5">
                                {rec.after.day} {fmtH(rec.after.start_hour)}–{fmtH(rec.after.end_hour)}
                              </div>
                              <div className="text-[10px] text-emerald-800 font-medium">
                                {rec.after.room} · {rec.after.instructor}
                              </div>
                            </div>
                          </div>
                        )}

                        {rec.reasons.length > 0 && (
                          <div>
                            <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 mb-1">
                              Why This Is the Most Recommended Solution
                            </div>
                            <ul className="space-y-1">
                              {rec.reasons.map((r, i) => (
                                <li key={i} className="text-[11px] text-slate-700 flex items-start gap-1.5">
                                  <span className="text-emerald-700 font-bold">✓</span>
                                  <span>{r}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2">
                      {c.schedule && (
                        <button
                          onClick={() => {
                            setSelectedId(c.schedule!.id)
                            setShowAutoResolveModal(false)
                          }}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          Focus on Timetable
                        </button>
                      )}
                      <button
                        onClick={() => void applyRecommendedFix(c)}
                        disabled={resolvingId === c.id}
                        className="px-3.5 py-1.5 rounded-xl text-[11px] font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 cursor-pointer"
                        style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
                      >
                        {resolvingId === c.id ? 'Applying...' : '✨ Apply Recommended Fix'}
                      </button>
                    </div>
                  </div>
                )
              })}

              {conflicts.length === 0 && (
                <div className="py-10 text-center text-xs text-emerald-800 font-semibold">
                  ✅ All conflicts have been resolved!
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-100 bg-[#F3F7F4] flex items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                Final scheduling decisions remain under the Department Chairperson&apos;s responsibility.
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowAutoResolveModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Close
                </button>
                {conflicts.length > 0 && (
                  <button
                    onClick={() => void handleAutoResolveAll()}
                    disabled={resolvingAll}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 cursor-pointer"
                    style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
                  >
                    {resolvingAll ? 'Resolving All...' : `✨ Auto-Resolve All (${conflicts.length})`}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* QUICK PLOT MODAL */}
      {quickPlotClass && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40" onClick={() => setQuickPlotClass(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-bold text-slate-900">Plot Class onto Timetable</h2>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              {quickPlotClass.code} · {quickPlotClass.section} ({quickPlotClass.faculty}) · {quickPlotClass.hours}h {quickPlotClass.course_type}
            </p>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Day</label>
                  <select value={quickPlotForm.day} onChange={(e) => setQuickPlotForm({ ...quickPlotForm, day: e.target.value })} className="w-full px-3 py-2 border rounded-xl text-xs">
                    {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Start Hour</label>
                  <select value={quickPlotForm.start_hour} onChange={(e) => setQuickPlotForm({ ...quickPlotForm, start_hour: Number(e.target.value) })} className="w-full px-3 py-2 border rounded-xl text-xs">
                    {ALL_HOURS.filter((h) => h !== 12).map((h) => (
                      <option key={h} value={h}>{fmtH(h)} – {fmtH(Math.min(21, h + (quickPlotClass.hours || 2)))}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Room</label>
                <select value={quickPlotForm.room} onChange={(e) => setQuickPlotForm({ ...quickPlotForm, room: e.target.value })} className="w-full px-3 py-2 border rounded-xl text-xs">
                  <option value="Auto">Auto-select best available room</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.name}>{r.name} ({r.capacity} seats · {r.status})</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setQuickPlotClass(null)} className="px-4 py-2 rounded-xl border text-xs font-semibold text-slate-600">Cancel</button>
              <button
                onClick={async () => {
                  const target = quickPlotClass
                  setQuickPlotClass(null)
                  await plotClassAt(target, quickPlotForm.day, quickPlotForm.start_hour, quickPlotForm.room)
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white"
                style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
              >
                Plot Block
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
