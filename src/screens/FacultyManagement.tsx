import { toast } from '../lib/toast'
import { useEffect, useMemo, useState } from "react"
import {
  apiRequest,
  deleteRecord,
  emitDataChanged,
  listRecords,
  usePersistentCollection,
  type AcademicTerm,
  type DepartmentRecord,
} from "../lib/api"

type FacultyStatus = "Active" | "On Leave" | "Overloaded" | "Inactive"

type Faculty = {
  id: string
  name: string
  rank: string
  department: string
  email: string
  specialization: string
  units: number
  max_units?: number
  status: FacultyStatus
  employment: "Full-Time" | "Part-Time"
  facultyType?: "chair" | "full-time" | "part-time"
}

type CourseOption = {
  code: string
  name: string
  units: number
  hours?: number
  type: "Lec" | "Lab"
  department: string
}

type RoomOption = {
  id: string
  name: string
  building: string
  type: string
  status: string
}

type FacultyScheduleRow = {
  id: string
  course_code: string
  class_name: string
  section: string
  room: string
  day: string
  start_hour: number
  end_hour: number
  schedule_status: string
  confirmed?: boolean
  conflict?: boolean
}

type FacultyAvailabilityRow = {
  facultyId: string
  amAvailable?: boolean
  pmAvailable?: boolean
  availableDays?: string[]
  preferredAmHours?: string[]
  preferredPmHours?: string[]
}

const ASSIGN_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const ASSIGN_HOURS = [7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 18]

function fmtHour(h: number) {
  if (h === 12) return "12:00 PM"
  return h < 12 ? `${h}:00 AM` : `${h - 12}:00 PM`
}

const STATUS_STYLES: Record<FacultyStatus, string> = {
  Active: "bg-green-100 text-green-700",
  "On Leave": "bg-slate-100 text-slate-600",
  Overloaded: "bg-red-100 text-red-700",
  Inactive: "bg-gray-100 text-gray-600",
}

export default function FacultyManagement({
  activeTerm,
  userDepartment,
}: {
  activeTerm?: AcademicTerm | null
  userDepartment?: string
}) {
  const deptQuery = userDepartment
    ? `department=${encodeURIComponent(userDepartment)}`
    : undefined
  const { records: faculty, save, remove, reload, error } = usePersistentCollection<Faculty>(
    "faculty",
    "id",
    [],
    deptQuery,
  )
  const [departments, setDepartments] = useState<string[]>([])

  const [search, setSearch] = useState("")
  const [departmentFilter, setDepartmentFilter] = useState(userDepartment || "All")
  const [statusFilter, setStatusFilter] = useState("All")
  const [showForm, setShowForm] = useState(false)
  const [editingFaculty, setEditingFaculty] = useState<Faculty | null>(null)

  // Direct Course/Room/Schedule Assignment Modal state
  const [assignTarget, setAssignTarget] = useState<Faculty | null>(null)
  const [deptCourses, setDeptCourses] = useState<CourseOption[]>([])
  const [deptRooms, setDeptRooms] = useState<RoomOption[]>([])
  const [targetSchedules, setTargetSchedules] = useState<FacultyScheduleRow[]>([])
  const [targetAvailability, setTargetAvailability] = useState<FacultyAvailabilityRow | null>(null)
  const [assignLoading, setAssignLoading] = useState(false)
  const [assignSaving, setAssignSaving] = useState(false)
  const [assignFeedback, setAssignFeedback] = useState<{
    kind: "success" | "warning" | "error"
    text: string
  } | null>(null)
  const [assignForm, setAssignForm] = useState({
    course_code: "",
    section: "",
    day: "Mon",
    startHour: 8,
    endHour: 10,
    room: "Auto",
    students: "35",
    status: "Confirmed",
  })

  const [form, setForm] = useState({
    name: "",
    id: "",
    rank: "Instructor I",
    department: userDepartment || "",
    email: "",
    specialization: "",
    units: "0",
    max_units: "24",
    status: "Active" as FacultyStatus,
    employment: "Full-Time" as "Full-Time" | "Part-Time",
  })

  useEffect(() => {
    if (userDepartment) setDepartmentFilter(userDepartment)
  }, [userDepartment])

  useEffect(() => {
    listRecords<DepartmentRecord>("departments")
      .then((rows) => {
        const names = rows.map((d) => d.name)
        if (names.length > 0) setDepartments(names)
      })
      .catch(() => {})
  }, [])

  const departmentOptions = useMemo(() => {
    const set = new Set([...departments, ...faculty.map((f) => f.department).filter(Boolean)])
    return [...set]
  }, [departments, faculty])

  const filteredFaculty = useMemo(() => {
    return faculty.filter((person) => {
      const searchValue = search.toLowerCase().trim()
      const matchesSearch =
        !searchValue ||
        person.name.toLowerCase().includes(searchValue) ||
        person.id.toLowerCase().includes(searchValue) ||
        person.email.toLowerCase().includes(searchValue) ||
        (person.specialization || "").toLowerCase().includes(searchValue)

      const matchesDepartment =
        departmentFilter === "All" || person.department === departmentFilter
      const matchesStatus = statusFilter === "All" || person.status === statusFilter
      return matchesSearch && matchesDepartment && matchesStatus
    })
  }, [faculty, search, departmentFilter, statusFilter])

  const activeCount = faculty.filter((p) => p.status === "Active").length
  const leaveCount = faculty.filter((p) => p.status === "On Leave").length
  const overloadedCount = faculty.filter((p) => p.status === "Overloaded").length

  function resetForm() {
    setForm({
      name: "",
      id: "",
      rank: "Instructor I",
      department: userDepartment || departmentOptions[0] || "College of Computer Studies",
      email: "",
      specialization: "",
      units: "0",
      max_units: "24",
      status: "Active",
      employment: "Full-Time",
    })
    setEditingFaculty(null)
  }

  function openAddForm() {
    resetForm()
    setShowForm(true)
  }

  function openEditForm(person: Faculty) {
    setEditingFaculty(person)
    setForm({
      name: person.name,
      id: person.id,
      rank: person.rank,
      department: person.department,
      email: person.email,
      specialization: person.specialization,
      units: String(person.units),
      max_units: String(person.max_units ?? 24),
      status: person.status,
      employment: person.employment,
    })
    setShowForm(true)
  }

  async function saveFaculty() {
    if (!form.name.trim() || !form.id.trim()) {
      toast.error("Please enter the faculty name and faculty ID.")
      return
    }
    const units = Number(form.units)
    const maxUnits = Number(form.max_units)
    if (!Number.isFinite(units) || units < 0 || !Number.isFinite(maxUnits) || maxUnits <= 0) {
      toast.error("Please enter valid teaching units and maximum units.")
      return
    }

    const updatedFaculty: Faculty = {
      id: form.id.trim().toUpperCase(),
      name: form.name.trim(),
      rank: form.rank,
      department: userDepartment || form.department,
      email: form.email.trim(),
      specialization: form.specialization.trim(),
      units,
      max_units: maxUnits,
      status: form.status,
      employment: form.employment,
    }

    if (!editingFaculty && faculty.some((p) => p.id.toLowerCase() === updatedFaculty.id.toLowerCase())) {
      toast.error("A faculty member with this ID already exists.")
      return
    }

    try {
      await save(updatedFaculty, editingFaculty?.id)
      setShowForm(false)
      resetForm()
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Failed to save faculty.")
    }
  }

  async function toggleStatus(person: Faculty) {
    const nextStatus: FacultyStatus = person.status === "Inactive" ? "Active" : "Inactive"
    try {
      await save({ ...person, status: nextStatus }, person.id)
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Failed to update status.")
    }
  }

  async function handleDelete(person: Faculty) {
    if (!window.confirm(`Remove ${person.name} (${person.id}) from the faculty directory?`)) return
    try {
      await remove(person.id)
    } catch (delError) {
      toast.error(delError instanceof Error ? delError.message : "Failed to remove faculty.")
    }
  }

  async function openAssignModal(person: Faculty) {
    setAssignTarget(person)
    setAssignFeedback(null)
    setAssignLoading(true)
    const scopeDept = userDepartment || person.department
    const deptParam = scopeDept ? `department=${encodeURIComponent(scopeDept)}` : undefined
    const schedParams = new URLSearchParams()
    schedParams.set("faculty_id", person.id)
    if (activeTerm?.term_id) schedParams.set("term_id", String(activeTerm.term_id))

    try {
      const [coursesData, roomsData, schedulesData, availRows] = await Promise.all([
        listRecords<CourseOption>("courses", deptParam),
        listRecords<RoomOption>("rooms", deptParam),
        listRecords<FacultyScheduleRow>("schedules", schedParams.toString()),
        listRecords<FacultyAvailabilityRow>("faculty_availability"),
      ])
      setDeptCourses(coursesData)
      setDeptRooms(roomsData)
      setTargetSchedules(schedulesData)
      setTargetAvailability(availRows.find((a) => a.facultyId === person.id) || null)

      const firstCourse = coursesData[0]
      const duration = firstCourse?.hours || (firstCourse?.type === "Lab" ? 3 : 2)
      setAssignForm({
        course_code: firstCourse?.code || "",
        section: "",
        day: "Mon",
        startHour: 8,
        endHour: Math.min(12, 8 + duration),
        room: roomsData.find((r) => r.status !== "Maintenance")?.name || "Auto",
        students: "35",
        status: "Confirmed",
      })
    } catch (loadErr) {
      setAssignFeedback({
        kind: "error",
        text: loadErr instanceof Error ? loadErr.message : "Unable to load department courses and rooms.",
      })
    } finally {
      setAssignLoading(false)
    }
  }

  async function handleAssignSubmit() {
    if (!assignTarget) return
    if (!assignForm.course_code || !assignForm.section.trim()) {
      setAssignFeedback({
        kind: "error",
        text: "Please select a course and enter a section (e.g. BAELS 2-A).",
      })
      return
    }
    if (assignForm.endHour <= assignForm.startHour) {
      setAssignFeedback({ kind: "error", text: "End hour must be later than start hour." })
      return
    }
    setAssignSaving(true)
    setAssignFeedback(null)
    try {
      const result = await apiRequest<{
        schedule: FacultyScheduleRow
        message: string
      }>(`/faculty/${encodeURIComponent(assignTarget.id)}/assign-schedule`, {
        method: "POST",
        body: JSON.stringify({
          course_code: assignForm.course_code,
          section: assignForm.section.trim(),
          day: assignForm.day,
          start_hour: assignForm.startHour,
          end_hour: assignForm.endHour,
          room: assignForm.room,
          students: Number(assignForm.students) || 35,
          confirmed: assignForm.status === "Confirmed",
          term_id: activeTerm?.term_id,
        }),
      })
      emitDataChanged()
      await reload()

      const schedParams = new URLSearchParams()
      schedParams.set("faculty_id", assignTarget.id)
      if (activeTerm?.term_id) schedParams.set("term_id", String(activeTerm.term_id))
      const updatedSchedules = await listRecords<FacultyScheduleRow>("schedules", schedParams.toString())
      setTargetSchedules(updatedSchedules)
      setAssignForm((prev) => ({ ...prev, section: "" }))

      if (result.schedule?.conflict) {
        setAssignFeedback({
          kind: "warning",
          text: `${result.message}. Conflict flagged — review in Class Scheduling or Conflict Checking for one-click Auto-Resolve.`,
        })
      } else {
        setAssignFeedback({
          kind: "success",
          text: `${result.message} — Zero conflicts detected.`,
        })
      }
    } catch (assignErr) {
      setAssignFeedback({
        kind: "error",
        text: assignErr instanceof Error ? assignErr.message : "Failed to assign schedule.",
      })
    } finally {
      setAssignSaving(false)
    }
  }

  async function handleRemoveAssignedSchedule(block: FacultyScheduleRow) {
    if (!assignTarget) return
    if (!window.confirm(`Remove ${block.course_code} (${block.section}) on ${block.day} from ${assignTarget.name}'s schedule?`)) return
    try {
      await deleteRecord("schedules", block.id)
      setTargetSchedules((prev) => prev.filter((item) => item.id !== block.id))
      await reload()
      setAssignFeedback({
        kind: "success",
        text: `Removed ${block.course_code} (${block.section}) from ${assignTarget.name}'s schedule.`,
      })
    } catch (delErr) {
      setAssignFeedback({
        kind: "error",
        text: delErr instanceof Error ? delErr.message : "Failed to remove schedule.",
      })
    }
  }

  return (
    <div className="flex-1 overflow-auto p-6" style={{ background: "#F3F7F4" }}>
      {error && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Database sync error: {error}
        </div>
      )}

      {/* HEADER */}
      <div className="flex items-start justify-between mb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">Faculty Management</h1>
            {userDepartment && (
              <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                {userDepartment}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            {userDepartment
              ? `Manage ${userDepartment} faculty profiles, assign their courses, rooms, and schedules, and track unit loads`
              : "Manage faculty profiles, multi-department assignments, live teaching workload, and status"}
          </p>
        </div>

        <button
          onClick={openAddForm}
          className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm"
          style={{ background: "linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)" }}
        >
          <span className="text-base leading-none">+</span>
          Add Faculty
        </button>
      </div>

      {/* SUMMARY CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <SummaryCard label="Total Faculty" value={faculty.length} icon="👥" background="#ECFDF5" text="#0B5D36" />
        <SummaryCard label="Active" value={activeCount} icon="✓" background="#F0FDF4" text="#047857" />
        <SummaryCard label="On Leave" value={leaveCount} icon="◷" background="#F3F7F4" text="#475569" />
        <SummaryCard label="Overloaded" value={overloadedCount} icon="!" background="#FEF2F2" text="#B91C1C" />
      </div>

      {/* MAIN PANEL */}
      <div className="bg-white rounded-2xl overflow-hidden" style={{ border: "1px solid #DCE7E0" }}>
        <div className="p-4 border-b" style={{ borderColor: "#F1F5F9" }}>
          <div className="flex flex-col lg:flex-row gap-3">
            <div className="relative flex-1">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-4-4" />
              </svg>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search faculty, ID, email, or specialization..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border text-xs outline-none focus:ring-2 focus:ring-emerald-100"
                style={{ borderColor: "#DCE7E0" }}
              />
            </div>

            {!userDepartment && (
              <select
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
                className="px-3 py-2.5 rounded-xl border text-xs text-slate-600 outline-none"
                style={{ borderColor: "#DCE7E0" }}
              >
                <option value="All">All Departments</option>
                {departmentOptions.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            )}

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2.5 rounded-xl border text-xs text-slate-600 outline-none"
              style={{ borderColor: "#DCE7E0" }}
            >
              <option value="All">All Status</option>
              <option value="Active">Active</option>
              <option value="On Leave">On Leave</option>
              <option value="Overloaded">Overloaded</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>

        {/* TABLE */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ background: "#F3F7F4" }}>
                {["Faculty Member", "Faculty ID", "Rank", "Department", "Specialization", "Units", "Status", "Actions"].map((heading) => (
                  <th key={heading} className="text-left px-5 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider whitespace-nowrap">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {filteredFaculty.map((person, index) => (
                <tr key={person.id} className="border-t hover:bg-[#F3F7F4]/70 transition-colors" style={{ borderColor: "#F1F5F9" }}>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                        style={{ background: `hsl(${index * 43 + 210},58%,43%)` }}
                      >
                        {person.name
                          .split(" ")
                          .map((n) => n.replace(".", "")[0])
                          .filter(Boolean)
                          .slice(0, 2)
                          .join("")
                          .toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 text-xs">{person.name}</div>
                        <div className="text-[10px] text-slate-400 truncate max-w-[190px]">{person.email}</div>
                      </div>
                    </div>
                  </td>

                  <td className="px-5 py-3.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">{person.id}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">{person.rank}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">{person.department}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">{person.specialization || "—"}</td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <span
                      className="font-mono text-xs font-bold"
                      style={{
                        color: person.units > (person.max_units ?? 24) - 3 ? "#DC2626" : person.units < 15 ? "#15803D" : "#059669",
                      }}
                    >
                      {person.units} / {person.max_units ?? 24}u
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold whitespace-nowrap ${STATUS_STYLES[person.status] || "bg-slate-100 text-slate-600"}`}>
                      {person.status}
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        onClick={() => void openAssignModal(person)}
                        className="text-[10px] px-2.5 py-1.5 rounded-lg font-bold text-white hover:opacity-95 transition-opacity cursor-pointer"
                        style={{ background: "linear-gradient(135deg,#093822,#0B5D36 60%,#15803D)" }}
                        title="Assign course, room, and weekly schedule"
                      >
                        Assign Schedule
                      </button>
                      <button
                        onClick={() => openEditForm(person)}
                        className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                        style={{ borderColor: "#DCE7E0" }}
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => void toggleStatus(person)}
                        className={`text-[10px] px-2.5 py-1.5 rounded-lg border font-medium transition-colors cursor-pointer ${
                          person.status === "Inactive" ? "text-green-600 hover:bg-green-50" : "text-amber-700 hover:bg-amber-50"
                        }`}
                        style={{ borderColor: person.status === "Inactive" ? "#BBF7D0" : "#FDE68A" }}
                      >
                        {person.status === "Inactive" ? "Activate" : "Deactivate"}
                      </button>
                      <button
                        onClick={() => void handleDelete(person)}
                        className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        style={{ borderColor: "#FECACA" }}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}

              {filteredFaculty.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center">
                    <div className="text-sm font-semibold text-slate-600">No faculty members found</div>
                    <div className="text-xs text-slate-400 mt-1">Try changing your search or filters.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3 border-t flex items-center justify-between" style={{ borderColor: "#F1F5F9" }}>
          <span className="text-[10px] text-slate-400">
            Showing {filteredFaculty.length} of {faculty.length} faculty members
          </span>
          <span className="text-[10px] text-slate-400">
            {activeTerm?.term_label || "No active term"}
          </span>
        </div>
      </div>

      {/* ADD / EDIT MODAL */}
      {showForm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => { setShowForm(false); resetForm() }} />
          <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b flex items-center justify-between" style={{ borderColor: "#DCE7E0" }}>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {editingFaculty ? "Edit Faculty Member" : "Add Faculty Member"}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  New accounts default to password <span className="font-mono">password123</span>.
                </p>
              </div>
              <button onClick={() => { setShowForm(false); resetForm() }} className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-400 text-lg">
                ×
              </button>
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField label="Full Name">
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Dr. Juan Dela Cruz" className="form-input" />
              </FormField>

              <FormField label="Faculty ID">
                <input value={form.id} disabled={Boolean(editingFaculty)} onChange={(e) => setForm({ ...form, id: e.target.value })} placeholder="e.g. FAC-009" className="form-input disabled:bg-slate-100" />
              </FormField>

              <FormField label="Academic Rank">
                <select value={form.rank} onChange={(e) => setForm({ ...form, rank: e.target.value })} className="form-input">
                  <option>Instructor I</option>
                  <option>Instructor II</option>
                  <option>Instructor III</option>
                  <option>Assistant Professor</option>
                  <option>Associate Professor</option>
                  <option>Associate Professor II</option>
                  <option>Full Professor</option>
                  <option>Department Chairperson</option>
                </select>
              </FormField>

              <FormField label="Department">
                {userDepartment ? (
                  <input value={userDepartment} disabled className="form-input bg-emerald-50/70 text-emerald-900 font-semibold" />
                ) : (
                  <select value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className="form-input">
                    {departmentOptions.map((dept) => (
                      <option key={dept} value={dept}>{dept}</option>
                    ))}
                  </select>
                )}
              </FormField>

              <FormField label="Email Address">
                <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="faculty@chmsu.edu.ph" className="form-input" />
              </FormField>

              <FormField label="Specialization">
                <input value={form.specialization} onChange={(e) => setForm({ ...form, specialization: e.target.value })} placeholder="e.g. Software Engineering" className="form-input" />
              </FormField>

              <FormField label="Assigned Units">
                <input type="number" min="0" value={form.units} onChange={(e) => setForm({ ...form, units: e.target.value })} className="form-input" />
              </FormField>

              <FormField label="Max Unit Load">
                <input type="number" min="3" value={form.max_units} onChange={(e) => setForm({ ...form, max_units: e.target.value })} className="form-input" />
              </FormField>

              <FormField label="Employment Type">
                <select value={form.employment} onChange={(e) => setForm({ ...form, employment: e.target.value as "Full-Time" | "Part-Time" })} className="form-input">
                  <option>Full-Time</option>
                  <option>Part-Time</option>
                </select>
              </FormField>

              <FormField label="Status">
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as FacultyStatus })} className="form-input">
                  <option>Active</option>
                  <option>On Leave</option>
                  <option>Overloaded</option>
                  <option>Inactive</option>
                </select>
              </FormField>
            </div>

            <div className="px-6 py-4 border-t flex justify-end gap-2" style={{ borderColor: "#DCE7E0" }}>
              <button onClick={() => { setShowForm(false); resetForm() }} className="px-4 py-2 rounded-xl border text-xs font-semibold text-slate-600 hover:bg-[#F3F7F4]" style={{ borderColor: "#DCE7E0" }}>
                Cancel
              </button>
              <button onClick={() => void saveFaculty()} className="px-4 py-2 rounded-xl text-xs font-bold text-white" style={{ background: "linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)" }}>
                {editingFaculty ? "Save Changes" : "Add Faculty"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ASSIGN COURSE, ROOM & SCHEDULE MODAL */}
      {assignTarget && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/45" onClick={() => setAssignTarget(null)} />
          <div className="relative w-full max-w-4xl max-h-[90vh] bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b flex items-center justify-between chmsu-gradient text-white">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                  Direct Faculty Load &amp; Schedule Assignment
                </div>
                <h2 className="text-base font-bold mt-0.5">
                  {assignTarget.name} ({assignTarget.id})
                </h2>
                <p className="text-xs text-emerald-100 mt-0.5">
                  {assignTarget.department} · {assignTarget.rank} · Current Load: {faculty.find((f) => f.id === assignTarget.id)?.units ?? assignTarget.units} / {assignTarget.max_units ?? 24} units
                </p>
              </div>
              <button
                onClick={() => setAssignTarget(null)}
                className="w-8 h-8 rounded-lg hover:bg-white/15 text-white text-lg cursor-pointer"
              >
                ×
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {assignFeedback && (
                <div
                  className={`px-4 py-3 rounded-xl text-xs font-medium border ${
                    assignFeedback.kind === "success"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : assignFeedback.kind === "warning"
                        ? "bg-amber-50 border-amber-200 text-amber-900"
                        : "bg-red-50 border-red-200 text-red-700"
                  }`}
                >
                  {assignFeedback.text}
                </div>
              )}

              {/* Availability summary */}
              <div className="rounded-xl p-3.5 bg-emerald-50/70 border border-emerald-200/80 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                    Faculty Teaching Availability
                  </div>
                  <div className="text-xs text-slate-700 mt-0.5">
                    {targetAvailability?.availableDays && targetAvailability.availableDays.length > 0 ? (
                      <>
                        <strong>Days:</strong> {targetAvailability.availableDays.join(", ")} ·{" "}
                        <strong>Sessions:</strong>{" "}
                        {[
                          targetAvailability.amAvailable !== false ? "Morning (AM)" : null,
                          targetAvailability.pmAvailable !== false ? "Afternoon (PM)" : null,
                        ]
                          .filter(Boolean)
                          .join(" & ") || "Custom"}
                      </>
                    ) : (
                      "Standard Monday–Friday availability (no restricted hours set)."
                    )}
                  </div>
                </div>
                <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-white text-emerald-800 border border-emerald-200">
                  {activeTerm?.term_label || "Active Term"}
                </span>
              </div>

              {assignLoading ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  Loading department courses, rooms, and schedules...
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {/* Left: Assign New Course + Room + Schedule Form */}
                  <div className="rounded-2xl border p-4 space-y-3.5" style={{ borderColor: "#DCE7E0" }}>
                    <div>
                      <div className="text-xs font-extrabold text-slate-900">
                        Assign New Course &amp; Schedule
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Courses and rooms are filtered strictly to {userDepartment || assignTarget.department}.
                      </div>
                    </div>

                    <FormField label="Department Course">
                      <select
                        value={assignForm.course_code}
                        onChange={(e) => {
                          const code = e.target.value
                          const course = deptCourses.find((c) => c.code === code)
                          const dur = course?.hours || (course?.type === "Lab" ? 3 : 2)
                          setAssignForm((prev) => ({
                            ...prev,
                            course_code: code,
                            endHour: Math.min(20, prev.startHour + dur),
                          }))
                        }}
                        className="form-input"
                      >
                        <option value="">-- Select course --</option>
                        {deptCourses.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} · {c.name} ({c.units}u · {c.type})
                          </option>
                        ))}
                      </select>
                    </FormField>

                    <div className="grid grid-cols-2 gap-3">
                      <FormField label="Section">
                        <input
                          value={assignForm.section}
                          onChange={(e) => setAssignForm({ ...assignForm, section: e.target.value })}
                          placeholder="e.g. BAELS 2-A"
                          className="form-input"
                        />
                      </FormField>

                      <FormField label="Students">
                        <input
                          type="number"
                          min="1"
                          value={assignForm.students}
                          onChange={(e) => setAssignForm({ ...assignForm, students: e.target.value })}
                          className="form-input"
                        />
                      </FormField>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <FormField label="Day">
                        <select
                          value={assignForm.day}
                          onChange={(e) => setAssignForm({ ...assignForm, day: e.target.value })}
                          className="form-input"
                        >
                          {ASSIGN_DAYS.map((d) => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                      </FormField>

                      <FormField label="Start Time">
                        <select
                          value={assignForm.startHour}
                          onChange={(e) => {
                            const start = Number(e.target.value)
                            const course = deptCourses.find((c) => c.code === assignForm.course_code)
                            const dur = course?.hours || (course?.type === "Lab" ? 3 : 2)
                            setAssignForm({
                              ...assignForm,
                              startHour: start,
                              endHour: Math.min(20, start + dur),
                            })
                          }}
                          className="form-input"
                        >
                          {ASSIGN_HOURS.map((h) => (
                            <option key={h} value={h}>{fmtHour(h)}</option>
                          ))}
                        </select>
                      </FormField>

                      <FormField label="End Time">
                        <select
                          value={assignForm.endHour}
                          onChange={(e) => setAssignForm({ ...assignForm, endHour: Number(e.target.value) })}
                          className="form-input"
                        >
                          {[8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20]
                            .filter((h) => h > assignForm.startHour)
                            .map((h) => (
                              <option key={h} value={h}>{fmtHour(h)}</option>
                            ))}
                        </select>
                      </FormField>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <FormField label="Department Room">
                        <select
                          value={assignForm.room}
                          onChange={(e) => setAssignForm({ ...assignForm, room: e.target.value })}
                          className="form-input"
                        >
                          <option value="Auto">Auto-assign best free room</option>
                          {deptRooms.map((r) => (
                            <option key={r.id} value={r.name}>
                              {r.name} ({r.status})
                            </option>
                          ))}
                        </select>
                      </FormField>

                      <FormField label="Schedule Status">
                        <select
                          value={assignForm.status}
                          onChange={(e) => setAssignForm({ ...assignForm, status: e.target.value })}
                          className="form-input"
                        >
                          <option value="Confirmed">Confirmed</option>
                          <option value="Draft">Draft</option>
                        </select>
                      </FormField>
                    </div>

                    <button
                      onClick={() => void handleAssignSubmit()}
                      disabled={assignSaving}
                      className="w-full py-2.5 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60 cursor-pointer"
                      style={{ background: "linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)" }}
                    >
                      {assignSaving ? "Assigning & Checking Conflicts..." : "+ Assign Course & Schedule"}
                    </button>
                  </div>

                  {/* Right: Faculty's Current Assigned Schedules */}
                  <div className="rounded-2xl border p-4 flex flex-col" style={{ borderColor: "#DCE7E0" }}>
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <div className="text-xs font-extrabold text-slate-900">
                          Assigned Schedules ({targetSchedules.length})
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Live timetable blocks assigned to {assignTarget.name}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2.5 overflow-y-auto max-h-[320px] pr-1">
                      {targetSchedules.map((block) => (
                        <div
                          key={block.id}
                          className={`p-3 rounded-xl border text-xs ${
                            block.conflict
                              ? "border-red-200 bg-red-50/60"
                              : "border-emerald-100 bg-[#F3F7F4]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-bold text-slate-900">
                                {block.course_code} · {block.class_name}
                              </div>
                              <div className="text-[11px] text-slate-600 mt-0.5">
                                {block.section} · {block.day} {fmtHour(block.start_hour)}–{fmtHour(block.end_hour)}
                              </div>
                              <div className="text-[11px] text-emerald-800 font-medium mt-0.5">
                                Room: {block.room} · {block.schedule_status}
                              </div>
                              {block.conflict && (
                                <div className="text-[10px] font-semibold text-red-600 mt-1">
                                  ⚠ Conflict detected — auto-resolve available in Class Scheduling / Conflict Checking
                                </div>
                              )}
                            </div>
                            <button
                              onClick={() => void handleRemoveAssignedSchedule(block)}
                              className="text-[10px] px-2 py-1 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 shrink-0 cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}

                      {targetSchedules.length === 0 && (
                        <div className="py-10 text-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                          No classes assigned yet for this term. Use the form on the left to assign a course, room, and time slot.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <style>{`
        .form-input { width: 100%; padding: 9px 11px; border: 1px solid #DCE7E0; border-radius: 10px; font-size: 12px; color: #334155; outline: none; background: white; }
        .form-input:focus { border-color: #15803D; box-shadow: 0 0 0 3px rgba(21,128,61,0.12); }
      `}</style>
    </div>
  )
}

function SummaryCard({ label, value, icon, background, text }: { label: string; value: number; icon: string; background: string; text: string }) {
  return (
    <div className="bg-white rounded-2xl p-5 flex items-center gap-4" style={{ border: "1px solid #DCE7E0" }}>
      <div className="w-11 h-11 rounded-xl flex items-center justify-center text-lg font-bold" style={{ background, color: text }}>
        {icon}
      </div>
      <div>
        <div className="text-2xl font-bold" style={{ color: text }}>{value}</div>
        <div className="text-xs text-slate-500 mt-0.5">{label}</div>
      </div>
    </div>
  )
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">{label}</div>
      {children}
    </label>
  )
}
