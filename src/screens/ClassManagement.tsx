import { toast } from '../lib/toast'
import { useEffect, useMemo, useState } from "react"
import {
  listRecords,
  usePersistentCollection,
  type AcademicTerm,
  type DepartmentRecord,
} from "../lib/api"

type ClassStatus = "Active" | "Scheduled" | "Unassigned" | "Inactive"

type ClassItem = {
  id: string
  code: string
  name: string
  section: string
  department?: string
  faculty: string
  room: string
  schedule: string
  students: number
  units: number
  course_type?: "Lec" | "Lab"
  hours?: number
  status: ClassStatus
  term_id?: number
}

type CourseOption = { code: string; name: string; units: number; type: "Lec" | "Lab"; hours: number; department: string }
type FacultyOption = { id: string; name: string; department: string }
type RoomOption = { id: string; name: string; status: string }

const STATUS_STYLES: Record<ClassStatus, string> = {
  Active: "bg-green-100 text-green-700",
  Scheduled: "bg-emerald-100 text-emerald-800",
  Unassigned: "bg-yellow-100 text-yellow-700",
  Inactive: "bg-slate-100 text-slate-600",
}

export default function ClassManagement({
  activeTerm,
  userDepartment,
}: {
  activeTerm?: AcademicTerm | null
  userDepartment?: string
}) {
  const classQuery = useMemo(() => {
    const params = new URLSearchParams()
    if (activeTerm?.term_id) params.set("term_id", String(activeTerm.term_id))
    if (userDepartment) params.set("department", userDepartment)
    return params.toString() || undefined
  }, [activeTerm?.term_id, userDepartment])

  const { records: classes, save, remove, error } = usePersistentCollection<ClassItem>(
    "classes",
    "id",
    [],
    classQuery,
  )

  const [courses, setCourses] = useState<CourseOption[]>([])
  const [facultyList, setFacultyList] = useState<FacultyOption[]>([])
  const [rooms, setRooms] = useState<RoomOption[]>([])
  const [departments, setDepartments] = useState<DepartmentRecord[]>([])

  const [search, setSearch] = useState("")
  const [departmentFilter, setDepartmentFilter] = useState(userDepartment || "All")
  const [statusFilter, setStatusFilter] = useState("All")
  const [sectionFilter, setSectionFilter] = useState("All")
  const [showForm, setShowForm] = useState(false)
  const [editingClass, setEditingClass] = useState<ClassItem | null>(null)

  const [form, setForm] = useState({
    code: "",
    name: "",
    section: "",
    department: userDepartment || "College of Computer Studies",
    faculty: "Unassigned",
    room: "Unassigned",
    schedule: "Not scheduled",
    students: "35",
    units: "3",
    course_type: "Lec" as "Lec" | "Lab",
    hours: "2",
    status: "Unassigned" as ClassStatus,
  })

  useEffect(() => {
    if (userDepartment) setDepartmentFilter(userDepartment)
  }, [userDepartment])

  useEffect(() => {
    const deptParam = userDepartment
      ? `department=${encodeURIComponent(userDepartment)}`
      : undefined
    Promise.all([
      listRecords<CourseOption>("courses", deptParam),
      listRecords<FacultyOption>("faculty", deptParam),
      listRecords<RoomOption>("rooms", deptParam),
      listRecords<DepartmentRecord>("departments"),
    ])
      .then(([c, f, r, d]) => {
        setCourses(c)
        setFacultyList(f)
        setRooms(r)
        setDepartments(d)
      })
      .catch(() => {})
  }, [userDepartment])

  const sectionOptions = useMemo(() => {
    return [...new Set(classes.map((c) => c.section).filter(Boolean))].sort()
  }, [classes])

  const filteredClasses = useMemo(() => {
    return classes.filter((item) => {
      const q = search.toLowerCase().trim()
      const matchesSearch =
        !q ||
        item.id.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q) ||
        item.faculty.toLowerCase().includes(q) ||
        item.room.toLowerCase().includes(q)
      const matchesStatus = statusFilter === "All" || item.status === statusFilter
      const matchesSection = sectionFilter === "All" || item.section === sectionFilter
      const matchesDept = departmentFilter === "All" || item.department === departmentFilter
      return matchesSearch && matchesStatus && matchesSection && matchesDept
    })
  }, [classes, search, statusFilter, sectionFilter, departmentFilter])

  const activeCount = classes.filter((i) => i.status === "Active").length
  const scheduledCount = classes.filter((i) => i.status === "Scheduled").length
  const unassignedCount = classes.filter((i) => i.status === "Unassigned").length

  function resetForm() {
    setForm({
      code: courses[0]?.code || "",
      name: courses[0]?.name || "",
      section: "",
      department: userDepartment || courses[0]?.department || "College of Computer Studies",
      faculty: "Unassigned",
      room: "Unassigned",
      schedule: "Not scheduled",
      students: "35",
      units: String(courses[0]?.units ?? 3),
      course_type: courses[0]?.type || "Lec",
      hours: String(courses[0]?.hours ?? 2),
      status: "Unassigned",
    })
    setEditingClass(null)
  }

  function openAddForm() {
    resetForm()
    setShowForm(true)
  }

  function openEditForm(item: ClassItem) {
    setEditingClass(item)
    setForm({
      code: item.code,
      name: item.name,
      section: item.section,
      department: item.department || "Computer Science",
      faculty: item.faculty,
      room: item.room,
      schedule: item.schedule,
      students: String(item.students),
      units: String(item.units),
      course_type: item.course_type || "Lec",
      hours: String(item.hours ?? 2),
      status: item.status,
    })
    setShowForm(true)
  }

  function handleCourseSelect(code: string) {
    const matched = courses.find((c) => c.code === code)
    if (matched) {
      setForm((prev) => ({
        ...prev,
        code: matched.code,
        name: matched.name,
        units: String(matched.units),
        course_type: matched.type,
        hours: String(matched.hours || (matched.type === "Lab" ? 3 : 2)),
        department: matched.department,
      }))
    } else {
      setForm((prev) => ({ ...prev, code }))
    }
  }

  async function saveClass() {
    if (!form.code.trim() || !form.name.trim() || !form.section.trim()) {
      toast.error("Please enter the course code, class name, and section.")
      return
    }
    const students = Number(form.students)
    const units = Number(form.units)
    const hours = Number(form.hours)
    if (!Number.isFinite(students) || students < 0 || !Number.isFinite(units) || units <= 0) {
      toast.error("Please enter valid student count and units.")
      return
    }

    const updatedClass: ClassItem = {
      id: editingClass?.id || `CLS-${String(Date.now()).slice(-4)}`,
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      section: form.section.trim(),
      department: userDepartment || form.department,
      faculty: form.faculty,
      room: form.room,
      schedule: form.schedule.trim() || "Not scheduled",
      students,
      units,
      course_type: form.course_type,
      hours: Number.isFinite(hours) && hours > 0 ? hours : 2,
      status: form.status,
      term_id: activeTerm?.term_id,
    }

    try {
      await save(updatedClass, editingClass?.id)
      setShowForm(false)
      resetForm()
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Failed to save class.")
    }
  }

  async function toggleStatus(item: ClassItem) {
    const nextStatus: ClassStatus = item.status === "Inactive" ? "Unassigned" : "Inactive"
    try {
      await save({ ...item, status: nextStatus }, item.id)
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Failed to update class.")
    }
  }

  async function handleDelete(item: ClassItem) {
    if (!window.confirm(`Delete class ${item.code} (${item.section})? Linked plotted schedules will also be removed.`)) return
    try {
      await remove(item.id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete class.")
    }
  }

  return (
    <div className="flex-1 overflow-auto p-6" style={{ background: "#F3F7F4" }}>
      {error && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Database sync error: {error}
        </div>
      )}

      <div className="flex items-start justify-between mb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">Class Management</h1>
            {userDepartment && (
              <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                {userDepartment}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            {userDepartment
              ? `Class offerings strictly for ${userDepartment} — linked to your department courses, faculty, and rooms`
              : "Create class offerings linked to courses, faculty, and rooms — unassigned classes automatically appear in Class Scheduling"}
          </p>
        </div>

        <button
          onClick={openAddForm}
          className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm"
          style={{ background: "linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)" }}
        >
          <span className="text-base leading-none">+</span>
          Add Class
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <SummaryCard label="Total Classes" value={classes.length} icon="▦" background="#ECFDF5" text="#0B5D36" />
        <SummaryCard label="Scheduled" value={scheduledCount} icon="◷" background="#ECFDF5" text="#15803D" />
        <SummaryCard label="Active" value={activeCount} icon="✓" background="#F0FDF4" text="#047857" />
        <SummaryCard label="Unassigned" value={unassignedCount} icon="!" background="#FEFCE8" text="#A16207" />
      </div>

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
                placeholder="Search class, course, section, faculty, or room..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border text-xs outline-none focus:ring-2 focus:ring-emerald-100"
                style={{ borderColor: "#DCE7E0" }}
              />
            </div>

            {!userDepartment && (
              <select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="px-3 py-2.5 rounded-xl border text-xs text-slate-600 outline-none" style={{ borderColor: "#DCE7E0" }}>
                <option value="All">All Colleges</option>
                {departments.map((d) => (
                  <option key={d.department_id} value={d.name}>{d.name}</option>
                ))}
              </select>
            )}

            <select value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)} className="px-3 py-2.5 rounded-xl border text-xs text-slate-600 outline-none" style={{ borderColor: "#DCE7E0" }}>
              <option value="All">All Sections</option>
              {sectionOptions.map((sec) => (
                <option key={sec} value={sec}>{sec}</option>
              ))}
            </select>

            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2.5 rounded-xl border text-xs text-slate-600 outline-none" style={{ borderColor: "#DCE7E0" }}>
              <option value="All">All Status</option>
              <option value="Scheduled">Scheduled</option>
              <option value="Unassigned">Unassigned</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ background: "#F3F7F4" }}>
                {["Course", "Class ID", "Section", "Faculty", "Room", "Schedule", "Students", "Units", "Status", "Actions"].map((h) => (
                  <th key={h} className="text-left px-5 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredClasses.map((item, index) => (
                <tr key={item.id} className="border-t hover:bg-[#F3F7F4]/70 transition-colors" style={{ borderColor: "#F1F5F9" }}>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg flex items-center justify-center text-[9px] font-bold text-white shrink-0" style={{ background: `hsl(${index * 43 + 210},58%,43%)` }}>
                        {item.code.slice(0, 4)}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 text-xs">{item.name}</div>
                        <div className="text-[10px] text-slate-400">{item.code} · {item.course_type || "Lec"}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">{item.id}</td>
                  <td className="px-5 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">{item.section}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">{item.faculty}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">{item.room}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">{item.schedule}</td>
                  <td className="px-5 py-3.5 whitespace-nowrap"><span className="font-mono text-xs font-bold text-slate-700">{item.students}</span></td>
                  <td className="px-5 py-3.5 whitespace-nowrap"><span className="font-mono text-xs font-bold text-emerald-800">{item.units}</span></td>
                  <td className="px-5 py-3.5">
                    <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold whitespace-nowrap ${STATUS_STYLES[item.status]}`}>
                      {item.status}
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex gap-1.5">
                      <button onClick={() => openEditForm(item)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-slate-600 hover:bg-slate-100" style={{ borderColor: "#DCE7E0" }}>
                        Edit
                      </button>
                      <button
                        onClick={() => void toggleStatus(item)}
                        className={`text-[10px] px-2.5 py-1.5 rounded-lg border font-medium ${item.status === "Inactive" ? "text-green-600 hover:bg-green-50" : "text-amber-700 hover:bg-amber-50"}`}
                        style={{ borderColor: item.status === "Inactive" ? "#BBF7D0" : "#FDE68A" }}
                      >
                        {item.status === "Inactive" ? "Activate" : "Deactivate"}
                      </button>
                      <button onClick={() => void handleDelete(item)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-red-600 hover:bg-red-50" style={{ borderColor: "#FECACA" }}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredClasses.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-5 py-12 text-center">
                    <div className="text-sm font-semibold text-slate-600">No classes found</div>
                    <div className="text-xs text-slate-400 mt-1">Try changing your search or filters.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3 border-t flex items-center justify-between" style={{ borderColor: "#F1F5F9" }}>
          <span className="text-[10px] text-slate-400">Showing {filteredClasses.length} of {classes.length} classes</span>
          <span className="text-[10px] text-slate-400">{activeTerm?.term_label || "No active term"}</span>
        </div>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => { setShowForm(false); resetForm() }} />
          <div className="relative w-full max-w-3xl bg-white rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b flex items-center justify-between" style={{ borderColor: "#DCE7E0" }}>
              <div>
                <h2 className="text-base font-bold text-slate-900">{editingClass ? "Edit Class" : "Add Class"}</h2>
                <p className="text-xs text-slate-500 mt-0.5">Select from your live course catalog, faculty roster, and room inventory.</p>
              </div>
              <button onClick={() => { setShowForm(false); resetForm() }} className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-400 text-lg">×</button>
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <FormField label="College / Department">
                  {userDepartment ? (
                    <input value={userDepartment} disabled className="form-input bg-emerald-50/70 text-emerald-900 font-semibold" />
                  ) : (
                    <select
                      value={form.department}
                      onChange={(e) => {
                        const nextDept = e.target.value
                        const firstDeptCourse = courses.find((c) => c.department === nextDept)
                        setForm((prev) => ({
                          ...prev,
                          department: nextDept,
                          ...(firstDeptCourse
                            ? {
                                code: firstDeptCourse.code,
                                name: firstDeptCourse.name,
                                units: String(firstDeptCourse.units),
                                course_type: firstDeptCourse.type,
                                hours: String(firstDeptCourse.hours || (firstDeptCourse.type === "Lab" ? 3 : 2)),
                              }
                            : {}),
                          faculty: "Unassigned",
                        }))
                      }}
                      className="form-input"
                    >
                      {departments.map((d) => (
                        <option key={d.department_id} value={d.name}>
                          {d.name} ({d.code})
                        </option>
                      ))}
                    </select>
                  )}
                </FormField>
              </div>

              <FormField label="Course (Aligned to Selected College)">
                <select value={form.code} onChange={(e) => handleCourseSelect(e.target.value)} className="form-input">
                  <option value="">-- Select course --</option>
                  {courses
                    .filter((c) => !form.department || c.department === form.department)
                    .map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} · {c.name} ({c.units}u {c.type})
                      </option>
                    ))}
                </select>
              </FormField>

              <FormField label="Course Code">
                <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="e.g. CS401" className="form-input" />
              </FormField>

              <FormField label="Class Name">
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Database Management Systems" className="form-input" />
              </FormField>

              <FormField label="Section">
                <input value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} placeholder="e.g. BSCS 4-A" className="form-input" />
              </FormField>

              <FormField label="Assigned Faculty (Aligned to College)">
                <select value={form.faculty} onChange={(e) => setForm({ ...form, faculty: e.target.value })} className="form-input">
                  <option value="Unassigned">Unassigned</option>
                  {facultyList
                    .filter((f) => !form.department || f.department === form.department)
                    .map((f) => (
                      <option key={f.id} value={f.name}>
                        {f.name} ({f.department})
                      </option>
                    ))}
                </select>
              </FormField>

              <FormField label="Preferred / Assigned Room">
                <select value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} className="form-input">
                  <option value="Unassigned">Unassigned</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name} ({r.status})
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label="Class Type">
                <select value={form.course_type} onChange={(e) => setForm({ ...form, course_type: e.target.value as "Lec" | "Lab", hours: e.target.value === "Lab" ? "3" : "2" })} className="form-input">
                  <option value="Lec">Lecture (2h)</option>
                  <option value="Lab">Laboratory (3h)</option>
                </select>
              </FormField>

              <FormField label="Number of Students">
                <input type="number" min="0" value={form.students} onChange={(e) => setForm({ ...form, students: e.target.value })} className="form-input" />
              </FormField>

              <FormField label="Units">
                <input type="number" min="1" value={form.units} onChange={(e) => setForm({ ...form, units: e.target.value })} className="form-input" />
              </FormField>

              <FormField label="Status">
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ClassStatus })} className="form-input">
                  <option>Unassigned</option>
                  <option>Scheduled</option>
                  <option>Active</option>
                  <option>Inactive</option>
                </select>
              </FormField>
            </div>

            <div className="px-6 py-4 border-t flex justify-end gap-2" style={{ borderColor: "#DCE7E0" }}>
              <button onClick={() => { setShowForm(false); resetForm() }} className="px-4 py-2 rounded-xl border text-xs font-semibold text-slate-600 hover:bg-[#F3F7F4]" style={{ borderColor: "#DCE7E0" }}>
                Cancel
              </button>
              <button onClick={() => void saveClass()} className="px-4 py-2 rounded-xl text-xs font-bold text-white" style={{ background: "linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)" }}>
                {editingClass ? "Save Changes" : "Add Class"}
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .form-input { width: 100%; padding: 9px 11px; border: 1px solid #DCE7E0; border-radius: 10px; font-size: 12px; color: #334155; outline: none; background: white; }
        .form-input:focus { border-color: #93C5FD; box-shadow: 0 0 0 3px rgba(59,130,246,0.10); }
      `}</style>
    </div>
  )
}

function SummaryCard({ label, value, icon, background, text }: { label: string; value: number; icon: string; background: string; text: string }) {
  return (
    <div className="bg-white rounded-2xl p-5 flex items-center gap-4" style={{ border: "1px solid #DCE7E0" }}>
      <div className="w-11 h-11 rounded-xl flex items-center justify-center text-lg font-bold" style={{ background, color: text }}>{icon}</div>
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
