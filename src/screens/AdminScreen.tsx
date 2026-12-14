import { toast } from '../lib/toast'
import { useCallback, useEffect, useState } from "react"
import {
  apiRequest,
  createRecord,
  deleteRecord,
  listRecords,
  updateRecord,
  type AcademicTerm,
  type DepartmentRecord,
} from "../lib/api"

type AdminTab = "terms" | "departments" | "faculty" | "rooms" | "courses" | "audit"

type FacultyRecord = {
  id: string
  name: string
  rank: string
  department: string
  email: string
  specialization?: string
  units: number
  max_units: number
  status: string
  employment: "Full-Time" | "Part-Time"
}

type RoomRecord = {
  id: string
  name: string
  building: string
  floor: string
  capacity: number
  type: string
  equipment: string
  status: "Available" | "Occupied" | "Maintenance"
}

type CourseRecord = {
  code: string
  name: string
  units: number
  hours?: number
  type: "Lec" | "Lab"
  department: string
  prerequisites: string
  description?: string
  status: string
}

type AuditLog = {
  log_id: number
  actor_name: string
  action: string
  entity_type: string
  entity_id: string
  details: string
  created_at: string
}

export default function AdminScreen({
  activeTerm,
  onTermActivated,
}: {
  activeTerm?: AcademicTerm | null
  onTermActivated?: (term: AcademicTerm) => void
}) {
  const [tab, setTab] = useState<AdminTab>("terms")
  const [terms, setTerms] = useState<AcademicTerm[]>([])
  const [departments, setDepartments] = useState<DepartmentRecord[]>([])
  const [faculty, setFaculty] = useState<FacultyRecord[]>([])
  const [rooms, setRooms] = useState<RoomRecord[]>([])
  const [courses, setCourses] = useState<CourseRecord[]>([])
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  // Term modal
  const [showTermModal, setShowTermModal] = useState(false)
  const [editingTerm, setEditingTerm] = useState<AcademicTerm | null>(null)
  const [termForm, setTermForm] = useState({
    school_year: "",
    semester: "First Semester",
    start_date: "",
    end_date: "",
    term_status: "Upcoming" as AcademicTerm["term_status"],
  })

  // Department modal
  const [showDeptModal, setShowDeptModal] = useState(false)
  const [editingDept, setEditingDept] = useState<DepartmentRecord | null>(null)
  const [deptForm, setDeptForm] = useState({
    code: "",
    name: "",
    chair_name: "",
    description: "",
    status: "Active" as "Active" | "Inactive",
  })

  // Faculty modal
  const [showFacultyModal, setShowFacultyModal] = useState(false)
  const [editingFaculty, setEditingFaculty] = useState<FacultyRecord | null>(null)
  const [facultyForm, setFacultyForm] = useState({
    id: "",
    name: "",
    email: "",
    rank: "Instructor I",
    department: "",
    specialization: "",
    max_units: "24",
    employment: "Full-Time" as "Full-Time" | "Part-Time",
    status: "Active",
  })

  // Room modal
  const [showRoomModal, setShowRoomModal] = useState(false)
  const [editingRoom, setEditingRoom] = useState<RoomRecord | null>(null)
  const [roomForm, setRoomForm] = useState({
    id: "",
    name: "",
    building: "",
    floor: "1st Floor",
    type: "Lecture Room",
    capacity: "40",
    equipment: "",
    status: "Available" as RoomRecord["status"],
  })

  // Course modal
  const [showCourseModal, setShowCourseModal] = useState(false)
  const [editingCourse, setEditingCourse] = useState<CourseRecord | null>(null)
  const [courseForm, setCourseForm] = useState({
    code: "",
    name: "",
    units: "3",
    hours: "2",
    type: "Lec" as "Lec" | "Lab",
    department: "",
    prerequisites: "None",
    description: "",
    status: "Active",
  })

  const reloadAll = useCallback(async () => {
    try {
      const [t, d, f, r, c, a] = await Promise.all([
        listRecords<AcademicTerm>("academicTerms"),
        listRecords<DepartmentRecord>("departments"),
        listRecords<FacultyRecord>("faculty"),
        listRecords<RoomRecord>("rooms"),
        listRecords<CourseRecord>("courses"),
        listRecords<AuditLog>("auditLogs"),
      ])
      setTerms(t)
      setDepartments(d)
      setFaculty(f)
      setRooms(r)
      setCourses(c)
      setLogs(a)
      setLoadError(null)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Unable to load administration data.")
    }
  }, [])

  useEffect(() => {
    void reloadAll()
  }, [reloadAll])

  // --- TERMS ---
  function openTermModal(term?: AcademicTerm) {
    if (term) {
      setEditingTerm(term)
      setTermForm({
        school_year: term.school_year,
        semester: term.semester,
        start_date: term.start_date || "",
        end_date: term.end_date || "",
        term_status: term.term_status,
      })
    } else {
      setEditingTerm(null)
      setTermForm({
        school_year: "",
        semester: "First Semester",
        start_date: "",
        end_date: "",
        term_status: "Upcoming",
      })
    }
    setShowTermModal(true)
  }

  async function saveTerm() {
    if (!termForm.school_year.trim() || !termForm.semester.trim()) {
      toast.error("School year and semester are required.")
      return
    }
    try {
      const payload = {
        ...termForm,
        term_label: `AY ${termForm.school_year.trim()} · ${termForm.semester.trim()}`,
      }
      const saved = editingTerm
        ? await updateRecord<AcademicTerm>("academicTerms", editingTerm.term_id, payload)
        : await createRecord<AcademicTerm>("academicTerms", payload)
      setShowTermModal(false)
      await reloadAll()
      if (saved.term_status === "Active") onTermActivated?.(saved)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save academic term.")
    }
  }

  async function handleActivateTerm(term: AcademicTerm) {
    try {
      const updated = await apiRequest<AcademicTerm>(
        `/academicTerms/${term.term_id}/activate`,
        { method: "POST" },
      )
      await reloadAll()
      onTermActivated?.(updated)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to activate term.")
    }
  }

  async function handleDeleteTerm(term: AcademicTerm) {
    if (term.term_status === "Active") {
      toast.error("Activate another term before deleting the currently active term.")
      return
    }
    if (!window.confirm(`Delete ${term.term_label}?`)) return
    try {
      await deleteRecord("academicTerms", term.term_id)
      await reloadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete term.")
    }
  }

  // --- DEPARTMENTS ---
  function openDeptModal(dept?: DepartmentRecord) {
    if (dept) {
      setEditingDept(dept)
      setDeptForm({
        code: dept.code,
        name: dept.name,
        chair_name: dept.chair_name,
        description: dept.description,
        status: dept.status,
      })
    } else {
      setEditingDept(null)
      setDeptForm({ code: "", name: "", chair_name: "", description: "", status: "Active" })
    }
    setShowDeptModal(true)
  }

  async function saveDepartment() {
    if (!deptForm.code.trim() || !deptForm.name.trim()) {
      toast.error("Department code and name are required.")
      return
    }
    try {
      if (editingDept) {
        await updateRecord<DepartmentRecord>("departments", editingDept.department_id, deptForm)
      } else {
        await createRecord<DepartmentRecord>("departments", deptForm)
      }
      setShowDeptModal(false)
      await reloadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save department.")
    }
  }

  async function handleToggleDepartment(dept: DepartmentRecord) {
    try {
      await updateRecord<DepartmentRecord>("departments", dept.department_id, {
        ...dept,
        status: dept.status === "Active" ? "Inactive" : "Active",
      })
      await reloadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update department.")
    }
  }

  async function handleDeleteDepartment(dept: DepartmentRecord) {
    if (!window.confirm(`Delete department "${dept.name}"?`)) return
    try {
      await deleteRecord("departments", dept.department_id)
      await reloadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete department.")
    }
  }

  // --- FACULTY ---
  function openFacultyModal(f?: FacultyRecord) {
    if (f) {
      setEditingFaculty(f)
      setFacultyForm({
        id: f.id,
        name: f.name,
        email: f.email,
        rank: f.rank,
        department: f.department,
        specialization: f.specialization || "",
        max_units: String(f.max_units ?? 24),
        employment: f.employment,
        status: f.status,
      })
    } else {
      setEditingFaculty(null)
      setFacultyForm({
        id: "",
        name: "",
        email: "",
        rank: "Instructor I",
        department: departments[0]?.name || "",
        specialization: "",
        max_units: "24",
        employment: "Full-Time",
        status: "Active",
      })
    }
    setShowFacultyModal(true)
  }

  async function saveFaculty() {
    if (!facultyForm.id.trim() || !facultyForm.name.trim()) {
      toast.error("Faculty ID and name are required.")
      return
    }
    try {
      const payload = {
        ...facultyForm,
        id: facultyForm.id.trim().toUpperCase(),
        max_units: Number(facultyForm.max_units) || 24,
      }
      if (editingFaculty) {
        await updateRecord("faculty", editingFaculty.id, payload)
      } else {
        await createRecord("faculty", payload)
      }
      setShowFacultyModal(false)
      await reloadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save faculty.")
    }
  }

  async function handleToggleFacultyStatus(f: FacultyRecord) {
    const next = f.status === "Inactive" ? "Active" : "Inactive"
    try {
      await updateRecord("faculty", f.id, { ...f, status: next })
      await reloadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update faculty status.")
    }
  }

  // --- ROOMS ---
  function openRoomModal(r?: RoomRecord) {
    if (r) {
      setEditingRoom(r)
      setRoomForm({
        id: r.id,
        name: r.name,
        building: r.building,
        floor: r.floor,
        type: r.type,
        capacity: String(r.capacity),
        equipment: r.equipment,
        status: r.status,
      })
    } else {
      setEditingRoom(null)
      setRoomForm({
        id: "",
        name: "",
        building: rooms[0]?.building || "",
        floor: "1st Floor",
        type: "Lecture Room",
        capacity: "40",
        equipment: "",
        status: "Available",
      })
    }
    setShowRoomModal(true)
  }

  async function saveRoom() {
    if (!roomForm.id.trim() || !roomForm.name.trim()) {
      toast.error("Room ID and name are required.")
      return
    }
    try {
      const payload = {
        ...roomForm,
        id: roomForm.id.trim().toUpperCase(),
        capacity: Number(roomForm.capacity) || 40,
      }
      if (editingRoom) {
        await updateRecord("rooms", editingRoom.id, payload)
      } else {
        await createRecord("rooms", payload)
      }
      setShowRoomModal(false)
      await reloadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save room.")
    }
  }

  async function handleCycleRoomStatus(r: RoomRecord) {
    const order: RoomRecord["status"][] = ["Available", "Occupied", "Maintenance"]
    const next = order[(order.indexOf(r.status) + 1) % order.length]
    try {
      await updateRecord("rooms", r.id, { ...r, status: next })
      await reloadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update room status.")
    }
  }

  // --- COURSES ---
  function openCourseModal(c?: CourseRecord) {
    if (c) {
      setEditingCourse(c)
      setCourseForm({
        code: c.code,
        name: c.name,
        units: String(c.units),
        hours: String(c.hours ?? (c.type === "Lab" ? 3 : 2)),
        type: c.type,
        department: c.department,
        prerequisites: c.prerequisites,
        description: c.description || "",
        status: c.status,
      })
    } else {
      setEditingCourse(null)
      setCourseForm({
        code: "",
        name: "",
        units: "3",
        hours: "2",
        type: "Lec",
        department: departments[0]?.name || "",
        prerequisites: "None",
        description: "",
        status: "Active",
      })
    }
    setShowCourseModal(true)
  }

  async function saveCourse() {
    if (!courseForm.code.trim() || !courseForm.name.trim()) {
      toast.error("Course code and name are required.")
      return
    }
    try {
      const payload = {
        ...courseForm,
        code: courseForm.code.trim().toUpperCase(),
        units: Number(courseForm.units) || 3,
        hours: Number(courseForm.hours) || 2,
      }
      if (editingCourse) {
        await updateRecord("courses", editingCourse.code, payload)
      } else {
        await createRecord("courses", payload)
      }
      setShowCourseModal(false)
      await reloadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save course.")
    }
  }

  async function handleRemoveCourse(c: CourseRecord) {
    if (!window.confirm(`Delete course ${c.code} (${c.name})?`)) return
    try {
      await deleteRecord("courses", c.code)
      await reloadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete course.")
    }
  }

  function handlePrimaryAdd() {
    if (tab === "terms") openTermModal()
    else if (tab === "departments") openDeptModal()
    else if (tab === "faculty") openFacultyModal()
    else if (tab === "rooms") openRoomModal()
    else if (tab === "courses") openCourseModal()
  }

  return (
    <div className="flex-1 overflow-auto p-6" style={{ background: "#F3F7F4" }}>
      {loadError && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Database sync error: {loadError}
        </div>
      )}

      <div className="flex items-start justify-between mb-5 gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">System Administration</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manage academic terms, multi-department setup, institutional masterlists, and live activity logs
          </p>
        </div>

        <div className="flex gap-2">
          {tab !== "audit" && (
            <button
              onClick={handlePrimaryAdd}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white"
              style={{ background: "linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)" }}
            >
              + Add {tab === "terms" ? "Academic Term" : tab === "departments" ? "Department" : tab === "faculty" ? "Faculty" : tab === "rooms" ? "Room" : "Course"}
            </button>
          )}
          <button
            onClick={() => void reloadAll()}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold border bg-white text-slate-600 hover:bg-[#F3F7F4]"
            style={{ borderColor: "#DCE7E0" }}
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-5">
        {[
          { label: "Academic Terms", count: terms.length, icon: "🗓", text: "#3730A3" },
          { label: "Departments", count: departments.length, icon: "🏢", text: "#6D28D9" },
          { label: "Faculty Roster", count: faculty.length, icon: "👥", text: "#0B5D36" },
          { label: "Rooms & Venues", count: rooms.length, icon: "🏛", text: "#065F46" },
          { label: "Courses", count: courses.length, icon: "📚", text: "#92400E" },
        ].map((c) => (
          <div key={c.label} className="bg-white rounded-2xl p-4 flex items-center gap-3" style={{ border: "1px solid #DCE7E0" }}>
            <span className="text-2xl">{c.icon}</span>
            <div>
              <div className="text-2xl font-bold" style={{ color: c.text }}>{c.count}</div>
              <div className="text-[11px] text-slate-500">{c.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="bg-white rounded-2xl overflow-hidden" style={{ border: "1px solid #DCE7E0" }}>
        <div className="flex overflow-x-auto border-b" style={{ borderColor: "#F1F5F9" }}>
          {(
            [
              ["terms", "Academic Terms"],
              ["departments", "Departments"],
              ["faculty", "Faculty Roster"],
              ["rooms", "Room Directory"],
              ["courses", "Course Masterlist"],
              ["audit", "Activity Audit Log"],
            ] as [AdminTab, string][]
          ).map(([t, l]) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className="px-5 py-3.5 text-xs font-semibold transition-colors border-b-2 whitespace-nowrap"
              style={
                tab === t
                  ? { borderColor: "#0B5D36", color: "#0B5D36", borderBottomWidth: 2 }
                  : { borderColor: "transparent", color: "#64748B" }
              }
            >
              {l}
            </button>
          ))}
        </div>

        {/* ACADEMIC TERMS */}
        {tab === "terms" && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ background: "#F3F7F4" }}>
                  {["Academic Term", "School Year", "Semester", "Date Range", "Status", "Actions"].map((h) => (
                    <th key={h} className="text-left px-5 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {terms.map((t) => (
                  <tr key={t.term_id} className="border-t hover:bg-[#F3F7F4]/70" style={{ borderColor: "#F1F5F9" }}>
                    <td className="px-5 py-3.5 font-semibold text-xs text-slate-800">
                      {t.term_label}
                      {activeTerm?.term_id === t.term_id && (
                        <span className="ml-2 text-[9px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">Current View</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600">{t.school_year}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{t.semester}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">
                      {t.start_date && t.end_date ? `${t.start_date} → ${t.end_date}` : "—"}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold ${t.term_status === "Active" ? "bg-green-100 text-green-700" : t.term_status === "Upcoming" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
                        {t.term_status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex gap-1.5">
                        <button onClick={() => openTermModal(t)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-slate-600 hover:bg-slate-100" style={{ borderColor: "#DCE7E0" }}>
                          Edit
                        </button>
                        {t.term_status !== "Active" && (
                          <button onClick={() => void handleActivateTerm(t)} className="text-[10px] px-2.5 py-1.5 rounded-lg font-bold text-white" style={{ background: "#0B5D36" }}>
                            Set Active
                          </button>
                        )}
                        <button onClick={() => void handleDeleteTerm(t)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-red-600 hover:bg-red-50" style={{ borderColor: "#FECACA" }}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* DEPARTMENTS */}
        {tab === "departments" && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ background: "#F3F7F4" }}>
                  {["Code", "Department Name", "Department Chair", "Description", "Status", "Actions"].map((h) => (
                    <th key={h} className="text-left px-5 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {departments.map((d) => (
                  <tr key={d.department_id} className="border-t hover:bg-[#F3F7F4]/70" style={{ borderColor: "#F1F5F9" }}>
                    <td className="px-5 py-3.5 font-mono text-xs font-bold text-emerald-800">{d.code}</td>
                    <td className="px-5 py-3.5 font-semibold text-xs text-slate-800">{d.name}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{d.chair_name || "—"}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-500 max-w-xs truncate">{d.description || "—"}</td>
                    <td className="px-5 py-3.5">
                      <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold ${d.status === "Active" ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-600"}`}>
                        {d.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex gap-1.5">
                        <button onClick={() => openDeptModal(d)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-slate-600 hover:bg-slate-100" style={{ borderColor: "#DCE7E0" }}>
                          Edit
                        </button>
                        <button onClick={() => void handleToggleDepartment(d)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-slate-600 hover:bg-slate-100" style={{ borderColor: "#DCE7E0" }}>
                          {d.status === "Active" ? "Deactivate" : "Activate"}
                        </button>
                        <button onClick={() => void handleDeleteDepartment(d)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-red-600 hover:bg-red-50" style={{ borderColor: "#FECACA" }}>
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* FACULTY */}
        {tab === "faculty" && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ background: "#F3F7F4" }}>
                  {["Faculty Member", "Faculty ID", "Rank", "Department", "Units", "Status", "Actions"].map((h) => (
                    <th key={h} className="text-left px-5 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {faculty.map((f, i) => (
                  <tr key={f.id} className="border-t hover:bg-[#F3F7F4]/70" style={{ borderColor: "#F1F5F9" }}>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0" style={{ background: `hsl(${i * 43 + 210},58%,43%)` }}>
                          {f.name.split(" ").map((n) => n[0]).slice(0, 2).join("")}
                        </div>
                        <span className="font-semibold text-slate-800 text-xs">{f.name}</span>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-[11px] text-slate-500">{f.id}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{f.rank}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{f.department}</td>
                    <td className="px-5 py-3.5">
                      <span className="font-mono text-xs font-bold" style={{ color: f.units > 21 ? "#DC2626" : f.units < 18 ? "#15803D" : "#059669" }}>
                        {f.units} / {f.max_units}u
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold ${f.status === "Active" ? "bg-green-100 text-green-700" : f.status === "On Leave" ? "bg-slate-100 text-slate-600" : "bg-red-100 text-red-700"}`}>
                        {f.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex gap-1.5">
                        <button onClick={() => openFacultyModal(f)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-slate-600 hover:bg-slate-100" style={{ borderColor: "#DCE7E0" }}>
                          Edit
                        </button>
                        <button onClick={() => void handleToggleFacultyStatus(f)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-red-600 hover:bg-red-50" style={{ borderColor: "#FECACA" }}>
                          {f.status === "Inactive" ? "Activate" : "Deactivate"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* ROOMS */}
        {tab === "rooms" && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ background: "#F3F7F4" }}>
                  {["Room", "Building", "Capacity", "Type", "Equipment", "Status", "Actions"].map((h) => (
                    <th key={h} className="text-left px-5 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rooms.map((r) => (
                  <tr key={r.id} className="border-t hover:bg-[#F3F7F4]/70" style={{ borderColor: "#F1F5F9" }}>
                    <td className="px-5 py-3.5 font-bold text-slate-800 text-xs">{r.name} <span className="font-mono font-normal text-slate-400">({r.id})</span></td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{r.building}</td>
                    <td className="px-5 py-3.5 font-mono text-xs font-bold text-slate-700">{r.capacity}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{r.type}</td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap gap-1">
                        {r.equipment.split(",").map((e) => e.trim()).filter(Boolean).map((e) => (
                          <span key={e} className="text-[9px] bg-emerald-50 text-emerald-800 px-1.5 py-0.5 rounded-md font-medium">{e}</span>
                        ))}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold ${r.status === "Available" ? "bg-green-100 text-green-700" : r.status === "Occupied" ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex gap-1.5">
                        <button onClick={() => openRoomModal(r)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-slate-600 hover:bg-slate-100" style={{ borderColor: "#DCE7E0" }}>
                          Edit
                        </button>
                        <button onClick={() => void handleCycleRoomStatus(r)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-emerald-800 hover:bg-emerald-50" style={{ borderColor: "#A7F3D0" }}>
                          Cycle Status
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* COURSES */}
        {tab === "courses" && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ background: "#F3F7F4" }}>
                  {["Code", "Course Name", "Units", "Type", "Department", "Prerequisites", "Actions"].map((h) => (
                    <th key={h} className="text-left px-5 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {courses.map((c) => (
                  <tr key={c.code} className="border-t hover:bg-[#F3F7F4]/70" style={{ borderColor: "#F1F5F9" }}>
                    <td className="px-5 py-3.5 font-mono text-xs font-bold text-emerald-800">{c.code}</td>
                    <td className="px-5 py-3.5 font-semibold text-slate-800 text-xs">{c.name}</td>
                    <td className="px-5 py-3.5 font-mono text-xs font-bold text-slate-600">{c.units}u</td>
                    <td className="px-5 py-3.5">
                      <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold ${c.type === "Lec" ? "bg-emerald-100 text-emerald-800" : "bg-purple-100 text-purple-700"}`}>
                        {c.type}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{c.department}</td>
                    <td className="px-5 py-3.5 font-mono text-[10px] text-slate-500">{c.prerequisites}</td>
                    <td className="px-5 py-3.5">
                      <div className="flex gap-1.5">
                        <button onClick={() => openCourseModal(c)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-slate-600 hover:bg-slate-100" style={{ borderColor: "#DCE7E0" }}>
                          Edit
                        </button>
                        <button onClick={() => void handleRemoveCourse(c)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-red-600 hover:bg-red-50" style={{ borderColor: "#FECACA" }}>
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* AUDIT LOGS */}
        {tab === "audit" && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ background: "#F3F7F4" }}>
                  {["Timestamp", "Actor", "Action", "Entity", "Details"].map((h) => (
                    <th key={h} className="text-left px-5 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.log_id} className="border-t hover:bg-[#F3F7F4]/70" style={{ borderColor: "#F1F5F9" }}>
                    <td className="px-5 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">{new Date(log.created_at).toLocaleString()}</td>
                    <td className="px-5 py-3 text-xs font-semibold text-slate-800 whitespace-nowrap">{log.actor_name}</td>
                    <td className="px-5 py-3"><span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">{log.action}</span></td>
                    <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">{log.entity_type} #{log.entity_id}</td>
                    <td className="px-5 py-3 text-xs text-slate-600">{log.details}</td>
                  </tr>
                ))}
                {logs.length === 0 && (
                  <tr><td colSpan={5} className="px-5 py-10 text-center text-xs text-slate-400">No activity recorded yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* TERM MODAL */}
      {showTermModal && (
        <Modal title={editingTerm ? "Edit Academic Term" : "Create Academic Term"} onClose={() => setShowTermModal(false)} onSave={() => void saveTerm()}>
          <div className="space-y-3">
            <Field label="School Year"><input value={termForm.school_year} onChange={(e) => setTermForm({ ...termForm, school_year: e.target.value })} placeholder="e.g. 2026-2027" className="admin-input" /></Field>
            <Field label="Semester">
              <select value={termForm.semester} onChange={(e) => setTermForm({ ...termForm, semester: e.target.value })} className="admin-input">
                <option>First Semester</option><option>Second Semester</option><option>Summer Term</option>
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start Date"><input type="date" value={termForm.start_date} onChange={(e) => setTermForm({ ...termForm, start_date: e.target.value })} className="admin-input" /></Field>
              <Field label="End Date"><input type="date" value={termForm.end_date} onChange={(e) => setTermForm({ ...termForm, end_date: e.target.value })} className="admin-input" /></Field>
            </div>
            <Field label="Status">
              <select value={termForm.term_status} onChange={(e) => setTermForm({ ...termForm, term_status: e.target.value as AcademicTerm["term_status"] })} className="admin-input">
                <option value="Upcoming">Upcoming</option><option value="Active">Active</option><option value="Archived">Archived</option>
              </select>
            </Field>
          </div>
        </Modal>
      )}

      {/* DEPARTMENT MODAL */}
      {showDeptModal && (
        <Modal title={editingDept ? "Edit Department" : "Add Department"} onClose={() => setShowDeptModal(false)} onSave={() => void saveDepartment()}>
          <div className="space-y-3">
            <Field label="Code"><input value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} placeholder="e.g. CPE" className="admin-input" /></Field>
            <Field label="Department Name"><input value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} placeholder="e.g. Computer Engineering" className="admin-input" /></Field>
            <Field label="Chairperson"><input value={deptForm.chair_name} onChange={(e) => setDeptForm({ ...deptForm, chair_name: e.target.value })} className="admin-input" /></Field>
            <Field label="Description"><textarea rows={2} value={deptForm.description} onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })} className="admin-input" /></Field>
          </div>
        </Modal>
      )}

      {/* FACULTY MODAL */}
      {showFacultyModal && (
        <Modal title={editingFaculty ? "Edit Faculty Member" : "Add Faculty Member"} onClose={() => setShowFacultyModal(false)} onSave={() => void saveFaculty()}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Faculty ID"><input disabled={Boolean(editingFaculty)} value={facultyForm.id} onChange={(e) => setFacultyForm({ ...facultyForm, id: e.target.value })} placeholder="FAC-010" className="admin-input disabled:bg-slate-100" /></Field>
            <Field label="Full Name"><input value={facultyForm.name} onChange={(e) => setFacultyForm({ ...facultyForm, name: e.target.value })} className="admin-input" /></Field>
            <Field label="Email"><input type="email" value={facultyForm.email} onChange={(e) => setFacultyForm({ ...facultyForm, email: e.target.value })} className="admin-input" /></Field>
            <Field label="Rank"><input value={facultyForm.rank} onChange={(e) => setFacultyForm({ ...facultyForm, rank: e.target.value })} className="admin-input" /></Field>
            <Field label="Department">
              <select value={facultyForm.department} onChange={(e) => setFacultyForm({ ...facultyForm, department: e.target.value })} className="admin-input">
                {departments.map((d) => <option key={d.department_id} value={d.name}>{d.name}</option>)}
              </select>
            </Field>
            <Field label="Max Units"><input type="number" min="3" value={facultyForm.max_units} onChange={(e) => setFacultyForm({ ...facultyForm, max_units: e.target.value })} className="admin-input" /></Field>
            <Field label="Employment">
              <select value={facultyForm.employment} onChange={(e) => setFacultyForm({ ...facultyForm, employment: e.target.value as "Full-Time" | "Part-Time" })} className="admin-input">
                <option>Full-Time</option><option>Part-Time</option>
              </select>
            </Field>
            <Field label="Status">
              <select value={facultyForm.status} onChange={(e) => setFacultyForm({ ...facultyForm, status: e.target.value })} className="admin-input">
                <option>Active</option><option>On Leave</option><option>Overloaded</option><option>Inactive</option>
              </select>
            </Field>
          </div>
        </Modal>
      )}

      {/* ROOM MODAL */}
      {showRoomModal && (
        <Modal title={editingRoom ? "Edit Room" : "Add Room"} onClose={() => setShowRoomModal(false)} onSave={() => void saveRoom()}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Room Code"><input disabled={Boolean(editingRoom)} value={roomForm.id} onChange={(e) => setRoomForm({ ...roomForm, id: e.target.value })} placeholder="RM-404" className="admin-input disabled:bg-slate-100" /></Field>
            <Field label="Room Name"><input value={roomForm.name} onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })} className="admin-input" /></Field>
            <Field label="Building"><input value={roomForm.building} onChange={(e) => setRoomForm({ ...roomForm, building: e.target.value })} className="admin-input" /></Field>
            <Field label="Floor"><input value={roomForm.floor} onChange={(e) => setRoomForm({ ...roomForm, floor: e.target.value })} className="admin-input" /></Field>
            <Field label="Room Type"><input value={roomForm.type} onChange={(e) => setRoomForm({ ...roomForm, type: e.target.value })} className="admin-input" /></Field>
            <Field label="Capacity"><input type="number" min="1" value={roomForm.capacity} onChange={(e) => setRoomForm({ ...roomForm, capacity: e.target.value })} className="admin-input" /></Field>
            <Field label="Status">
              <select value={roomForm.status} onChange={(e) => setRoomForm({ ...roomForm, status: e.target.value as RoomRecord["status"] })} className="admin-input">
                <option>Available</option><option>Occupied</option><option>Maintenance</option>
              </select>
            </Field>
            <Field label="Equipment"><input value={roomForm.equipment} onChange={(e) => setRoomForm({ ...roomForm, equipment: e.target.value })} className="admin-input" /></Field>
          </div>
        </Modal>
      )}

      {/* COURSE MODAL */}
      {showCourseModal && (
        <Modal title={editingCourse ? "Edit Course" : "Add Course"} onClose={() => setShowCourseModal(false)} onSave={() => void saveCourse()}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Code"><input disabled={Boolean(editingCourse)} value={courseForm.code} onChange={(e) => setCourseForm({ ...courseForm, code: e.target.value })} placeholder="CS601" className="admin-input disabled:bg-slate-100" /></Field>
            <Field label="Course Name"><input value={courseForm.name} onChange={(e) => setCourseForm({ ...courseForm, name: e.target.value })} className="admin-input" /></Field>
            <Field label="Units"><input type="number" min="1" value={courseForm.units} onChange={(e) => setCourseForm({ ...courseForm, units: e.target.value })} className="admin-input" /></Field>
            <Field label="Hours"><input type="number" min="1" value={courseForm.hours} onChange={(e) => setCourseForm({ ...courseForm, hours: e.target.value })} className="admin-input" /></Field>
            <Field label="Type">
              <select value={courseForm.type} onChange={(e) => setCourseForm({ ...courseForm, type: e.target.value as "Lec" | "Lab" })} className="admin-input">
                <option value="Lec">Lecture</option><option value="Lab">Laboratory</option>
              </select>
            </Field>
            <Field label="Department">
              <select value={courseForm.department} onChange={(e) => setCourseForm({ ...courseForm, department: e.target.value })} className="admin-input">
                {departments.map((d) => <option key={d.department_id} value={d.name}>{d.name}</option>)}
              </select>
            </Field>
            <div className="col-span-2"><Field label="Prerequisites"><input value={courseForm.prerequisites} onChange={(e) => setCourseForm({ ...courseForm, prerequisites: e.target.value })} className="admin-input" /></Field></div>
          </div>
        </Modal>
      )}

      <style>{`
        .admin-input { width: 100%; padding: 8px 10px; border: 1px solid #DCE7E0; border-radius: 10px; font-size: 12px; color: #334155; outline: none; background: white; }
        .admin-input:focus { border-color: #93C5FD; }
      `}</style>
    </div>
  )
}

function Modal({ title, onClose, onSave, children }: { title: string; onClose: () => void; onSave: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-base font-bold text-slate-900 mb-4">{title}</h2>
        {children}
        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onClose} className="px-4 py-2 rounded-xl border text-xs font-semibold text-slate-600">Cancel</button>
          <button onClick={onSave} className="px-4 py-2 rounded-xl text-xs font-bold text-white" style={{ background: "linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)" }}>Save</button>
        </div>
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-[10px] font-bold uppercase text-slate-400 mb-1">{label}</div>
      {children}
    </label>
  )
}
