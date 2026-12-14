import { toast } from '../lib/toast'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Role } from '../App'
import {
  apiRequest,
  createRecord,
  deleteRecord,
  emitDataChanged,
  listRecords,
  updateCurrentProfile,
  updateRecord,
  type AcademicTerm,
  type AuthenticatedUser,
  type DepartmentRecord,
} from '../lib/api'

type Module = 'profile' | 'publishedSchedules'

export default function ModuleScreen({
  module,
  role = 'faculty',
  currentUser,
  activeTerm,
  onProfileUpdated,
}: {
  module: Module
  role?: Role
  currentUser?: AuthenticatedUser | null
  activeTerm?: AcademicTerm | null
  onProfileUpdated?: (user: AuthenticatedUser) => void
}) {
  if (module === 'profile') {
    return (
      <Profile
        currentUser={currentUser ?? null}
        onProfileUpdated={onProfileUpdated}
      />
    )
  }

  return (
    <PublishedSchedules
      role={role}
      userDepartment={currentUser?.department}
      activeTerm={activeTerm ?? null}
    />
  )
}

/* =====================================================
   PROFILE / ACCOUNT (Connected to PUT /api/profile)
===================================================== */

function Profile({
  currentUser,
  onProfileUpdated,
}: {
  currentUser: AuthenticatedUser | null
  onProfileUpdated?: (user: AuthenticatedUser) => void
}) {
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedMsg, setSavedMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [name, setName] = useState(currentUser?.name || '')
  const [department, setDepartment] = useState(currentUser?.department || '')
  const [departments, setDepartments] = useState<string[]>([])
  const [email, setEmail] = useState(currentUser?.email || '')
  const [rank, setRank] = useState(currentUser?.rank || '')
  const [specialization, setSpecialization] = useState(currentUser?.specialization || '')
  const [newPassword, setNewPassword] = useState('')

  useEffect(() => {
    listRecords<DepartmentRecord>('departments')
      .then((rows) => setDepartments(rows.map((d) => d.name)))
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!currentUser) return
    setName(currentUser.name)
    setDepartment(currentUser.department)
    setEmail(currentUser.email)
    setRank(currentUser.rank)
    setSpecialization(currentUser.specialization)
  }, [currentUser])

  async function handleSave() {
    if (!name.trim() || !email.trim()) {
      setError('Full name and email are required.')
      return
    }
    if (newPassword && newPassword.length < 6) {
      setError('New password must be at least 6 characters.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const { user } = await updateCurrentProfile({
        name: name.trim(),
        department: department.trim(),
        email: email.trim(),
        rank: rank.trim(),
        specialization: specialization.trim(),
        ...(newPassword ? { newPassword } : {}),
      })
      onProfileUpdated?.(user)
      setNewPassword('')
      setEditing(false)
      setSavedMsg('Profile changes saved to Supabase.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex-1 overflow-y-auto bg-[#F3F7F4]">
      <div className="bg-white border-b border-slate-200 px-6 py-6">
        <div className="max-w-3xl mx-auto">
          <h1 className="text-xl font-bold text-slate-900">Profile / Account</h1>
          <p className="text-sm text-slate-500 mt-1">
            View and update your FacultyMatrix account details.
          </p>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-6 py-6 space-y-4">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
            {error}
          </div>
        )}
        {savedMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700">
            {savedMsg}
          </div>
        )}

        {/* Header Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <div className="flex items-center gap-4">
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center text-xl font-bold text-white"
              style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
            >
              {(name || 'FM')
                .split(' ')
                .map((w) => w.replace('.', '')[0])
                .filter(Boolean)
                .slice(0, 2)
                .join('')
                .toUpperCase()}
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">{name || 'Faculty Member'}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {currentUser?.facultyId} · {rank} · {department}
              </p>
              <div className="mt-2 flex gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[10px] font-bold">
                  {currentUser?.role === 'chair' ? 'Department Chairperson' : currentUser?.employment || 'Faculty'}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                  {currentUser?.status || 'Active'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Editable Details */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Personal &amp; Academic Information</h2>
              <p className="text-xs text-slate-400 mt-1">Changes sync immediately across schedules and rosters.</p>
            </div>
            <button
              onClick={() => {
                setEditing(!editing)
                setSavedMsg(null)
                setError(null)
              }}
              className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 hover:bg-[#F3F7F4]"
            >
              {editing ? 'Cancel' : 'Edit Profile'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ProfileField label="Full Name" value={name} editing={editing} onChange={setName} />
            <ProfileField label="Email Address" value={email} editing={editing} onChange={setEmail} />
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">Department</label>
              {editing ? (
                <select
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F3F7F4] text-sm outline-none focus:bg-white focus:border-emerald-700"
                >
                  {[...new Set([...departments, department].filter(Boolean))].map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              ) : (
                <div className="px-3 py-2.5 rounded-xl bg-[#F3F7F4] border border-slate-100 text-sm text-slate-700">
                  {department || '—'}
                </div>
              )}
            </div>
            <ProfileField label="Academic Rank" value={rank} editing={editing} onChange={setRank} />
            <div className="md:col-span-2">
              <ProfileField label="Specialization" value={specialization} editing={editing} onChange={setSpecialization} />
            </div>
            {editing && (
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  New Password (leave blank to keep current password)
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F3F7F4] text-sm outline-none focus:bg-white focus:border-emerald-700"
                />
              </div>
            )}
          </div>

          {editing && (
            <button
              disabled={saving}
              onClick={() => void handleSave()}
              className="w-full mt-5 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60"
              style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          )}
        </div>

        {/* Workload Snapshot */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <h2 className="text-sm font-bold text-slate-900">Teaching Load Summary</h2>
          <div className="grid grid-cols-2 gap-4 mt-4">
            <div className="p-3.5 rounded-xl bg-[#F3F7F4]">
              <div className="text-[11px] text-slate-500">Assigned Units</div>
              <div className="text-xl font-bold text-slate-900 mt-1">
                {currentUser?.units ?? 0} / {currentUser?.max_units ?? 24} units
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F3F7F4]">
              <div className="text-[11px] text-slate-500">Assigned Subjects</div>
              <div className="text-xs font-semibold text-slate-700 mt-2">
                {currentUser?.subjects?.length ? currentUser.subjects.join(', ') : 'None yet'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function ProfileField({
  label,
  value,
  editing,
  onChange,
}: {
  label: string
  value: string
  editing: boolean
  onChange: (value: string) => void
}) {
  return (
    <div>
      <label className="block text-xs font-semibold text-slate-600 mb-1.5">{label}</label>
      {editing ? (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-[#F3F7F4] text-sm outline-none focus:bg-white focus:border-emerald-700"
        />
      ) : (
        <div className="px-3 py-2.5 rounded-xl bg-[#F3F7F4] border border-slate-100 text-sm text-slate-700">
          {value || '—'}
        </div>
      )}
    </div>
  )
}

/* =====================================================
   PUBLISHED SCHEDULES (Connected + Publish / Unpublish)
===================================================== */

type PublishedRow = {
  id: number
  schedule_id: number
  schedule_code?: string
  code: string
  course: string
  section: string
  department: string
  instructor: string
  faculty_id?: string | null
  day?: string
  start_hour?: number
  end_hour?: number
  schedule: string
  room: string
  status: string
  notes?: string
}

const PUB_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const PUB_HOURS = Array.from({ length: 14 }, (_, i) => i + 7)

function fmtPubHour(h: number) {
  if (h === 12) return '12:00 PM'
  return h < 12 ? `${h}:00 AM` : `${h - 12}:00 PM`
}

function PublishedSchedules({
  role,
  userDepartment,
  activeTerm,
}: {
  role: Role
  userDepartment?: string
  activeTerm: AcademicTerm | null
}) {
  const [schedules, setSchedules] = useState<PublishedRow[]>([])
  const [allDepartments, setAllDepartments] = useState<DepartmentRecord[]>([])
  const [search, setSearch] = useState('')
  const [deptFilter, setDeptFilter] = useState(userDepartment || 'All')
  const [publishing, setPublishing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Edit Published Schedule Modal state
  const [editingRow, setEditingRow] = useState<PublishedRow | null>(null)
  const [editRooms, setEditRooms] = useState<{ id: string; name: string; status: string }[]>([])
  const [editFaculty, setEditFaculty] = useState<{ id: string; name: string }[]>([])
  const [editSaving, setEditSaving] = useState(false)
  const [editForm, setEditForm] = useState({
    section: '',
    day: 'Mon',
    start_hour: 8,
    end_hour: 10,
    room: '',
    instructor: '',
    notes: '',
  })

  // Add New Published Schedule Modal state (Chairperson)
  const [showAddModal, setShowAddModal] = useState(false)
  const [addCourses, setAddCourses] = useState<{ code: string; name: string; units: number; hours?: number; type: string }[]>([])
  const [addRooms, setAddRooms] = useState<{ id: string; name: string; status: string }[]>([])
  const [addFaculty, setAddFaculty] = useState<{ id: string; name: string }[]>([])
  const [addSaving, setAddSaving] = useState(false)
  const [addForm, setAddForm] = useState({
    course_code: '',
    section: '',
    faculty_id: '',
    day: 'Mon',
    start_hour: 8,
    end_hour: 10,
    room: 'Auto',
    students: '35',
    notes: '',
  })

  useEffect(() => {
    listRecords<DepartmentRecord>('departments')
      .then(setAllDepartments)
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (userDepartment) {
      setDeptFilter(userDepartment)
    }
  }, [userDepartment])

  const reload = useCallback(async () => {
    try {
      const q = activeTerm ? `term_id=${activeTerm.term_id}` : undefined
      const rows = await listRecords<PublishedRow>('publishedSchedules', q)
      setSchedules(rows)
      setError(null)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load published schedules.')
    }
  }, [activeTerm])

  useEffect(() => {
    void reload()
  }, [reload])

  const departments = useMemo(
    () => [
      ...new Set([
        ...allDepartments.map((d) => d.name),
        ...schedules.map((s) => s.department).filter(Boolean),
      ]),
    ].sort(),
    [allDepartments, schedules],
  )

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    return schedules.filter((item) => {
      const matchDept = deptFilter === 'All' || item.department === deptFilter
      const matchSearch =
        !q ||
        item.code.toLowerCase().includes(q) ||
        item.course.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q) ||
        item.instructor.toLowerCase().includes(q) ||
        item.room.toLowerCase().includes(q)
      return matchDept && matchSearch
    })
  }, [schedules, search, deptFilter])

  async function publishAllConfirmed() {
    setPublishing(true)
    try {
      const res = await apiRequest<{ publishedCount: number; skippedConflicts: number }>(
        '/publishedSchedules/publish',
        {
          method: 'POST',
          body: JSON.stringify({
            term_id: activeTerm?.term_id,
            ...(deptFilter !== 'All' ? { department: deptFilter } : {}),
          }),
        },
      )
      emitDataChanged()
      await reload()
      setNotice(
        `Published ${res.publishedCount} confirmed schedules${
          res.skippedConflicts > 0 ? ` (${res.skippedConflicts} skipped due to unresolved conflicts)` : ''
        }.`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to publish schedules.')
    } finally {
      setPublishing(false)
    }
  }

  async function openEditModal(row: PublishedRow) {
    setEditingRow(row)
    setEditForm({
      section: row.section,
      day: row.day || 'Mon',
      start_hour: Number(row.start_hour ?? 8),
      end_hour: Number(row.end_hour ?? 10),
      room: row.room,
      instructor: row.instructor,
      notes: row.notes || '',
    })
    const deptParam = row.department
      ? `department=${encodeURIComponent(row.department)}`
      : undefined
    try {
      const [rms, facs] = await Promise.all([
        listRecords<{ id: string; name: string; status: string }>('rooms', deptParam),
        listRecords<{ id: string; name: string }>('faculty', deptParam),
      ])
      setEditRooms(rms)
      setEditFaculty(facs)
    } catch {
      setEditRooms([])
      setEditFaculty([])
    }
  }

  async function openAddModal() {
    setShowAddModal(true)
    const targetDept = userDepartment || (deptFilter !== 'All' ? deptFilter : '')
    const deptParam = targetDept ? `department=${encodeURIComponent(targetDept)}` : undefined
    try {
      const [coursesData, roomsData, facData] = await Promise.all([
        listRecords<{ code: string; name: string; units: number; hours?: number; type: string }>('courses', deptParam),
        listRecords<{ id: string; name: string; status: string }>('rooms', deptParam),
        listRecords<{ id: string; name: string }>('faculty', deptParam),
      ])
      setAddCourses(coursesData)
      setAddRooms(roomsData)
      setAddFaculty(facData)
      const firstCourse = coursesData[0]
      const dur = firstCourse?.hours || (firstCourse?.type === 'Lab' ? 3 : 2)
      setAddForm({
        course_code: firstCourse?.code || '',
        section: '',
        faculty_id: facData[0]?.id || '',
        day: 'Mon',
        start_hour: 8,
        end_hour: Math.min(12, 8 + dur),
        room: roomsData.find((r) => r.status !== 'Maintenance')?.name || 'Auto',
        students: '35',
        notes: `Official release for ${activeTerm?.term_label || 'Active Term'}`,
      })
    } catch {
      setAddCourses([])
      setAddRooms([])
      setAddFaculty([])
    }
  }

  async function saveNewPublishedSchedule() {
    if (!addForm.course_code || !addForm.section.trim()) {
      toast.error('Please select a course and enter a section (e.g. BAELS 2-A).')
      return
    }
    if (addForm.end_hour <= addForm.start_hour) {
      toast.error('End hour must be later than start hour.')
      return
    }
    setAddSaving(true)
    try {
      const targetDept = userDepartment || (deptFilter !== 'All' ? deptFilter : undefined)
      const created = await createRecord<PublishedRow & { conflict?: boolean }>('publishedSchedules', {
        term_id: activeTerm?.term_id,
        department: targetDept,
        course_code: addForm.course_code,
        section: addForm.section.trim(),
        faculty_id: addForm.faculty_id || undefined,
        day: addForm.day,
        start_hour: addForm.start_hour,
        end_hour: addForm.end_hour,
        room: addForm.room,
        students: Number(addForm.students) || 35,
        notes: addForm.notes.trim(),
      })
      setShowAddModal(false)
      await reload()
      setNotice(
        created?.conflict
          ? `Added & published ${created.code} (${created.section}). Note: a conflict was detected — review in Conflict Checking for one-click Auto-Resolve.`
          : `Added & published ${created.code} (${created.section}) on ${created.schedule} in ${created.room}.`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to add published schedule.')
    } finally {
      setAddSaving(false)
    }
  }

  async function savePublishedEdit() {
    if (!editingRow) return
    if (editForm.end_hour <= editForm.start_hour) {
      toast.error('End hour must be later than start hour.')
      return
    }
    setEditSaving(true)
    try {
      const updated = await updateRecord<PublishedRow & { conflict?: boolean }>(
        'publishedSchedules',
        editingRow.id,
        {
          section: editForm.section.trim() || editingRow.section,
          day: editForm.day,
          start_hour: editForm.start_hour,
          end_hour: editForm.end_hour,
          room: editForm.room,
          instructor: editForm.instructor,
          notes: editForm.notes.trim(),
        },
      )
      setEditingRow(null)
      await reload()
      setNotice(
        updated?.conflict
          ? `Updated published schedule ${editingRow.code} (${editForm.section}). Note: a conflict was detected — review in Conflict Checking for one-click Auto-Resolve.`
          : `Updated published schedule ${editingRow.code} (${editForm.section}) to ${editForm.day} ${fmtPubHour(editForm.start_hour)}–${fmtPubHour(editForm.end_hour)} in ${editForm.room}.`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update published schedule.')
    } finally {
      setEditSaving(false)
    }
  }

  async function unpublish(row: PublishedRow) {
    if (!window.confirm(`Unpublish ${row.code} (${row.section})?`)) return
    try {
      await deleteRecord('publishedSchedules', row.id)
      await reload()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to unpublish schedule.')
    }
  }

  function exportCsv() {
    const header = ['Course Code', 'Course Name', 'Section', 'Department', 'Instructor', 'Schedule', 'Room', 'Status']
    const csv = [
      header.join(','),
      ...filtered.map((s) =>
        [s.code, s.course, s.section, s.department, s.instructor, s.schedule, s.room, s.status]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(','),
      ),
    ].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'published-schedules.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex-1 overflow-y-auto bg-[#F3F7F4]">
      <div className="bg-white border-b border-slate-200 px-6 py-6">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Published Schedules</h1>
            <p className="text-sm text-slate-500 mt-1">
              Official class schedules published for {activeTerm?.term_label || 'the active term'}.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={exportCsv}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-[#F3F7F4]"
            >
              Export CSV
            </button>
            {role === 'chair' && (
              <>
                <button
                  onClick={() => void openAddModal()}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 cursor-pointer"
                  style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
                >
                  + Add Published Schedule
                </button>
                <button
                  disabled={publishing}
                  onClick={() => void publishAllConfirmed()}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-emerald-900 bg-emerald-100 border border-emerald-300 hover:bg-emerald-200/70 disabled:opacity-60 cursor-pointer"
                >
                  {publishing ? 'Publishing...' : 'Publish Confirmed Drafts'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6 py-6">
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Database sync error: {error}
          </div>
        )}
        {notice && (
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 flex items-center justify-between">
            <span>{notice}</span>
            <button onClick={() => setNotice(null)} className="font-bold">✕</button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="text-xs text-slate-400">Published Classes</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{schedules.length}</div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="text-xs text-slate-400">Active Sections</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">
              {new Set(schedules.map((i) => i.section)).size}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="text-xs text-slate-400">Departments Covered</div>
            <div className="text-2xl font-bold text-emerald-700 mt-1">{departments.length}</div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Official Class Schedule</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Showing {filtered.length} of {schedules.length} published entries
              </p>
            </div>
            <div className="flex gap-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search course, section, room..."
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
              />
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-600 outline-none"
              >
                <option value="All">All Departments</option>
                {departments.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#F3F7F4] border-b border-slate-200">
                <tr>
                  {['Course', 'Section', 'Department', 'Instructor', 'Schedule', 'Room', 'Status', ...(role === 'chair' ? ['Action'] : [])].map((h) => (
                    <th key={h} className="px-5 py-3 text-[10px] font-bold text-slate-500 uppercase">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.id} className="border-b border-slate-100 hover:bg-[#F3F7F4]">
                    <td className="px-5 py-4">
                      <div className="text-xs font-bold text-emerald-800">{item.code}</div>
                      <div className="text-xs font-semibold text-slate-800 mt-0.5">{item.course}</div>
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-slate-700">{item.section}</td>
                    <td className="px-5 py-4 text-xs text-slate-500">{item.department}</td>
                    <td className="px-5 py-4 text-xs text-slate-600">{item.instructor}</td>
                    <td className="px-5 py-4 text-xs text-slate-600">{item.schedule}</td>
                    <td className="px-5 py-4 text-xs font-semibold text-slate-700">{item.room}</td>
                    <td className="px-5 py-4">
                      <span className="inline-flex px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                        {item.status}
                      </span>
                    </td>
                    {role === 'chair' && (
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => void openEditModal(item)}
                            className="text-[10px] px-2.5 py-1 rounded-lg border border-emerald-200 text-emerald-800 hover:bg-emerald-50 font-semibold cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => void unpublish(item)}
                            className="text-[10px] px-2.5 py-1 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 font-semibold cursor-pointer"
                          >
                            Unpublish
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={role === 'chair' ? 8 : 7} className="px-5 py-12 text-center text-xs text-slate-400">
                      No published schedules yet. Confirm blocks in Class Scheduling and click &ldquo;Publish Confirmed Schedules&rdquo;.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ADD NEW PUBLISHED SCHEDULE MODAL */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
          onClick={() => setShowAddModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 chmsu-gradient text-white flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                  Direct Department Publication
                </div>
                <h2 className="text-base font-bold mt-0.5">Add New Published Schedule</h2>
                <p className="text-xs text-emerald-100 mt-0.5">
                  {userDepartment || 'Selected College'} · {activeTerm?.term_label || 'Active Term'}
                </p>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="w-8 h-8 rounded-lg hover:bg-white/15 text-white text-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-3.5 max-h-[70vh] overflow-y-auto">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Department Course *
                </label>
                <select
                  value={addForm.course_code}
                  onChange={(e) => {
                    const code = e.target.value
                    const matched = addCourses.find((c) => c.code === code)
                    const dur = matched?.hours || (matched?.type === 'Lab' ? 3 : 2)
                    setAddForm((prev) => ({
                      ...prev,
                      course_code: code,
                      end_hour: Math.min(20, prev.start_hour + dur),
                    }))
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                >
                  <option value="">-- Select course --</option>
                  {addCourses.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} · {c.name} ({c.units}u · {c.type})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Section *
                  </label>
                  <input
                    value={addForm.section}
                    onChange={(e) => setAddForm({ ...addForm, section: e.target.value })}
                    placeholder="e.g. BAELS 2-A"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Students
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={addForm.students}
                    onChange={(e) => setAddForm({ ...addForm, students: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Assigned Instructor ({userDepartment || 'Department'})
                </label>
                <select
                  value={addForm.faculty_id}
                  onChange={(e) => setAddForm({ ...addForm, faculty_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                >
                  {addFaculty.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.id})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Day
                  </label>
                  <select
                    value={addForm.day}
                    onChange={(e) => setAddForm({ ...addForm, day: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                  >
                    {PUB_DAYS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Start Hour
                  </label>
                  <select
                    value={addForm.start_hour}
                    onChange={(e) => {
                      const nextStart = Number(e.target.value)
                      const dur = Math.max(1, addForm.end_hour - addForm.start_hour)
                      setAddForm({
                        ...addForm,
                        start_hour: nextStart,
                        end_hour: Math.min(21, nextStart + dur),
                      })
                    }}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                  >
                    {PUB_HOURS.filter((h) => h !== 12).map((h) => (
                      <option key={h} value={h}>{fmtPubHour(h)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    End Hour
                  </label>
                  <select
                    value={addForm.end_hour}
                    onChange={(e) => setAddForm({ ...addForm, end_hour: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                  >
                    {PUB_HOURS.concat(21)
                      .filter((h) => h > addForm.start_hour)
                      .map((h) => (
                        <option key={h} value={h}>{fmtPubHour(h)}</option>
                      ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Assigned Room ({userDepartment || 'Department'})
                </label>
                <select
                  value={addForm.room}
                  onChange={(e) => setAddForm({ ...addForm, room: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                >
                  <option value="Auto">Auto-assign best free department room</option>
                  {addRooms.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name} ({r.status})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Publication Notes
                </label>
                <input
                  value={addForm.notes}
                  onChange={(e) => setAddForm({ ...addForm, notes: e.target.value })}
                  placeholder="Optional publication notes..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-100 bg-[#F3F7F4] flex justify-end gap-2">
              <button
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => void saveNewPublishedSchedule()}
                disabled={addSaving}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 cursor-pointer"
                style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
              >
                {addSaving ? 'Publishing...' : '+ Add & Publish Schedule'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT PUBLISHED SCHEDULE MODAL */}
      {editingRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
          onClick={() => setEditingRow(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 chmsu-gradient text-white flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                  Edit Published Schedule
                </div>
                <h2 className="text-base font-bold mt-0.5">
                  {editingRow.code} · {editingRow.course}
                </h2>
                <p className="text-xs text-emerald-100 mt-0.5">
                  {editingRow.department} · Changes sync live to timetable, faculty roster &amp; conflict audit.
                </p>
              </div>
              <button
                onClick={() => setEditingRow(null)}
                className="w-8 h-8 rounded-lg hover:bg-white/15 text-white text-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-3.5">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Section
                </label>
                <input
                  value={editForm.section}
                  onChange={(e) => setEditForm({ ...editForm, section: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Day
                  </label>
                  <select
                    value={editForm.day}
                    onChange={(e) => setEditForm({ ...editForm, day: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                  >
                    {PUB_DAYS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Start Hour
                  </label>
                  <select
                    value={editForm.start_hour}
                    onChange={(e) => {
                      const nextStart = Number(e.target.value)
                      const dur = Math.max(1, editForm.end_hour - editForm.start_hour)
                      setEditForm({
                        ...editForm,
                        start_hour: nextStart,
                        end_hour: Math.min(21, nextStart + dur),
                      })
                    }}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                  >
                    {PUB_HOURS.map((h) => (
                      <option key={h} value={h}>{fmtPubHour(h)}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    End Hour
                  </label>
                  <select
                    value={editForm.end_hour}
                    onChange={(e) => setEditForm({ ...editForm, end_hour: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                  >
                    {PUB_HOURS.concat(21)
                      .filter((h) => h > editForm.start_hour)
                      .map((h) => (
                        <option key={h} value={h}>{fmtPubHour(h)}</option>
                      ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Assigned Room ({editingRow.department})
                </label>
                <select
                  value={editForm.room}
                  onChange={(e) => setEditForm({ ...editForm, room: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                >
                  {![...editRooms.map((r) => r.name)].includes(editForm.room) && editForm.room && (
                    <option value={editForm.room}>{editForm.room} (Current)</option>
                  )}
                  {editRooms.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name} ({r.status})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Assigned Instructor ({editingRow.department})
                </label>
                <select
                  value={editForm.instructor}
                  onChange={(e) => setEditForm({ ...editForm, instructor: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                >
                  {![...editFaculty.map((f) => f.name)].includes(editForm.instructor) && editForm.instructor && (
                    <option value={editForm.instructor}>{editForm.instructor} (Current)</option>
                  )}
                  {editFaculty.map((f) => (
                    <option key={f.id} value={f.name}>{f.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Revision / Publication Notes
                </label>
                <input
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  placeholder="Optional note on why this published schedule was updated..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-700"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-100 bg-[#F3F7F4] flex justify-end gap-2">
              <button
                onClick={() => setEditingRow(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => void savePublishedEdit()}
                disabled={editSaving}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 cursor-pointer"
                style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
              >
                {editSaving ? 'Saving Changes...' : 'Save Published Schedule'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
