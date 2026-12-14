import { toast } from '../lib/toast'
import { useEffect, useMemo, useState } from "react"
import {
  listRecords,
  usePersistentCollection,
  type AcademicTerm,
  type DepartmentRecord,
} from "../lib/api"

type CourseType = "Lec" | "Lab"

type Course = {
  code: string
  name: string
  units: number
  hours?: number
  type: CourseType
  department: string
  prerequisites: string
  description: string
  status: "Active" | "Inactive"
}

const TYPE_STYLES: Record<CourseType, string> = {
  Lec: "bg-emerald-100 text-emerald-800",
  Lab: "bg-purple-100 text-purple-700",
}

export default function CourseManagement({
  activeTerm,
  userDepartment,
}: {
  activeTerm?: AcademicTerm | null
  userDepartment?: string
}) {
  const deptQuery = userDepartment
    ? `department=${encodeURIComponent(userDepartment)}`
    : undefined
  const { records: courses, save, remove, error } = usePersistentCollection<Course>(
    "courses",
    "code",
    [],
    deptQuery,
  )
  const [departments, setDepartments] = useState<string[]>([])

  const [search, setSearch] = useState("")
  const [departmentFilter, setDepartmentFilter] = useState(userDepartment || "All")
  const [typeFilter, setTypeFilter] = useState("All")
  const [statusFilter, setStatusFilter] = useState("All")

  const [showForm, setShowForm] = useState(false)
  const [editingCourse, setEditingCourse] = useState<Course | null>(null)

  const [form, setForm] = useState({
    code: "",
    name: "",
    units: "3",
    hours: "2",
    type: "Lec" as CourseType,
    department: userDepartment || "",
    prerequisites: "None",
    description: "",
    status: "Active" as Course["status"],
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
    return [...new Set([...departments, ...courses.map((c) => c.department).filter(Boolean)])]
  }, [departments, courses])

  const filteredCourses = useMemo(() => {
    return courses.filter((course) => {
      const searchValue = search.toLowerCase().trim()
      const matchesSearch =
        !searchValue ||
        course.code.toLowerCase().includes(searchValue) ||
        course.name.toLowerCase().includes(searchValue) ||
        course.department.toLowerCase().includes(searchValue) ||
        course.prerequisites.toLowerCase().includes(searchValue)

      const matchesDepartment = departmentFilter === "All" || course.department === departmentFilter
      const matchesType = typeFilter === "All" || course.type === typeFilter
      const matchesStatus = statusFilter === "All" || course.status === statusFilter
      return matchesSearch && matchesDepartment && matchesType && matchesStatus
    })
  }, [courses, search, departmentFilter, typeFilter, statusFilter])

  const activeCount = courses.filter((c) => c.status === "Active").length
  const lectureCount = courses.filter((c) => c.type === "Lec").length
  const laboratoryCount = courses.filter((c) => c.type === "Lab").length

  function resetForm() {
    setForm({
      code: "",
      name: "",
      units: "3",
      hours: "2",
      type: "Lec",
      department: userDepartment || departmentOptions[0] || "College of Computer Studies",
      prerequisites: "None",
      description: "",
      status: "Active",
    })
    setEditingCourse(null)
  }

  function openAddForm() {
    resetForm()
    setShowForm(true)
  }

  function openEditForm(course: Course) {
    setEditingCourse(course)
    setForm({
      code: course.code,
      name: course.name,
      units: String(course.units),
      hours: String(course.hours ?? (course.type === "Lab" ? 3 : 2)),
      type: course.type,
      department: course.department,
      prerequisites: course.prerequisites,
      description: course.description,
      status: course.status,
    })
    setShowForm(true)
  }

  async function saveCourse() {
    if (!form.code.trim() || !form.name.trim()) {
      toast.error("Please enter the course code and course name.")
      return
    }
    const units = Number(form.units)
    const hours = Number(form.hours)
    if (!Number.isFinite(units) || units <= 0 || !Number.isFinite(hours) || hours <= 0) {
      toast.error("Please enter valid units and hours.")
      return
    }

    const updatedCourse: Course = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      units,
      hours,
      type: form.type,
      department: userDepartment || form.department,
      prerequisites: form.prerequisites.trim() || "None",
      description: form.description.trim(),
      status: form.status,
    }

    if (!editingCourse && courses.some((c) => c.code.toLowerCase() === updatedCourse.code.toLowerCase())) {
      toast.error("A course with this code already exists.")
      return
    }

    try {
      await save(updatedCourse, editingCourse?.code)
      setShowForm(false)
      resetForm()
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Failed to save course.")
    }
  }

  async function toggleStatus(course: Course) {
    const nextStatus = course.status === "Inactive" ? "Active" : "Inactive"
    try {
      await save({ ...course, status: nextStatus }, course.code)
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Failed to update course.")
    }
  }

  async function handleDelete(course: Course) {
    if (!window.confirm(`Delete course ${course.code} (${course.name})?`)) return
    try {
      await remove(course.code)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete course.")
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
            <h1 className="text-2xl font-bold text-slate-900">Course Management</h1>
            {userDepartment && (
              <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                {userDepartment}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            {userDepartment
              ? `Course catalog, units, contact hours, and prerequisites strictly for ${userDepartment}`
              : "Manage multi-department course offerings, units, contact hours, and prerequisites"}
          </p>
        </div>

        <button
          onClick={openAddForm}
          className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm"
          style={{ background: "linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)" }}
        >
          <span className="text-base leading-none">+</span>
          Add Course
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <SummaryCard label="Total Courses" value={courses.length} icon="📚" background="#ECFDF5" text="#0B5D36" />
        <SummaryCard label="Active Courses" value={activeCount} icon="✓" background="#F0FDF4" text="#047857" />
        <SummaryCard label="Lecture Courses" value={lectureCount} icon="▤" background="#ECFDF5" text="#15803D" />
        <SummaryCard label="Laboratory Courses" value={laboratoryCount} icon="⌘" background="#FAF5FF" text="#7E22CE" />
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
                placeholder="Search course code, name, department..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border text-xs outline-none focus:ring-2 focus:ring-emerald-100"
                style={{ borderColor: "#DCE7E0" }}
              />
            </div>

            {!userDepartment && (
              <select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="px-3 py-2.5 rounded-xl border text-xs text-slate-600 outline-none" style={{ borderColor: "#DCE7E0" }}>
                <option value="All">All Departments</option>
                {departmentOptions.map((dept) => (
                  <option key={dept} value={dept}>{dept}</option>
                ))}
              </select>
            )}

            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="px-3 py-2.5 rounded-xl border text-xs text-slate-600 outline-none" style={{ borderColor: "#DCE7E0" }}>
              <option value="All">All Types</option>
              <option value="Lec">Lecture</option>
              <option value="Lab">Laboratory</option>
            </select>

            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2.5 rounded-xl border text-xs text-slate-600 outline-none" style={{ borderColor: "#DCE7E0" }}>
              <option value="All">All Status</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ background: "#F3F7F4" }}>
                {["Course Code", "Course Name", "Units / Hrs", "Type", "Department", "Prerequisites", "Status", "Actions"].map((h) => (
                  <th key={h} className="text-left px-5 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredCourses.map((course) => (
                <tr key={course.code} className="border-t hover:bg-[#F3F7F4]/70 transition-colors" style={{ borderColor: "#F1F5F9" }}>
                  <td className="px-5 py-3.5"><span className="font-mono text-xs font-bold text-emerald-800">{course.code}</span></td>
                  <td className="px-5 py-3.5">
                    <div className="min-w-[220px]">
                      <div className="font-semibold text-slate-800 text-xs">{course.name}</div>
                      {course.description && (
                        <div className="text-[10px] text-slate-400 mt-0.5 max-w-[280px] truncate">{course.description}</div>
                      )}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <span className="font-mono text-xs font-bold text-slate-700">{course.units}u</span>
                    <span className="text-[10px] text-slate-400 ml-1">({course.hours ?? (course.type === "Lab" ? 3 : 2)}h)</span>
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold ${TYPE_STYLES[course.type]}`}>
                      {course.type === "Lec" ? "Lecture" : "Laboratory"}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">{course.department}</td>
                  <td className="px-5 py-3.5"><span className="font-mono text-[10px] text-slate-500">{course.prerequisites}</span></td>
                  <td className="px-5 py-3.5">
                    <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold ${course.status === "Active" ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"}`}>
                      {course.status}
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex gap-1.5">
                      <button onClick={() => openEditForm(course)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-slate-600 hover:bg-slate-100" style={{ borderColor: "#DCE7E0" }}>
                        Edit
                      </button>
                      <button
                        onClick={() => void toggleStatus(course)}
                        className={`text-[10px] px-2.5 py-1.5 rounded-lg border font-medium ${course.status === "Inactive" ? "text-green-600 hover:bg-green-50" : "text-amber-700 hover:bg-amber-50"}`}
                        style={{ borderColor: course.status === "Inactive" ? "#BBF7D0" : "#FDE68A" }}
                      >
                        {course.status === "Inactive" ? "Activate" : "Deactivate"}
                      </button>
                      <button onClick={() => void handleDelete(course)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-red-600 hover:bg-red-50" style={{ borderColor: "#FECACA" }}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredCourses.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center">
                    <div className="text-sm font-semibold text-slate-600">No courses found</div>
                    <div className="text-xs text-slate-400 mt-1">Try changing your search or filters.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3 border-t flex items-center justify-between" style={{ borderColor: "#F1F5F9" }}>
          <span className="text-[10px] text-slate-400">Showing {filteredCourses.length} of {courses.length} courses</span>
          <span className="text-[10px] text-slate-400">{activeTerm?.term_label || "No active term"}</span>
        </div>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => { setShowForm(false); resetForm() }} />
          <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b flex items-center justify-between" style={{ borderColor: "#DCE7E0" }}>
              <div>
                <h2 className="text-base font-bold text-slate-900">{editingCourse ? "Edit Course" : "Add Course"}</h2>
                <p className="text-xs text-slate-500 mt-0.5">Enter the course catalog details below.</p>
              </div>
              <button onClick={() => { setShowForm(false); resetForm() }} className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-400 text-lg">×</button>
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField label="Course Code">
                <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="e.g. CS601" className="form-input" />
              </FormField>
              <FormField label="Course Name">
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Artificial Intelligence" className="form-input" />
              </FormField>
              <FormField label="Units">
                <input type="number" min="1" value={form.units} onChange={(e) => setForm({ ...form, units: e.target.value })} className="form-input" />
              </FormField>
              <FormField label="Contact Hours / Session">
                <input type="number" min="1" max="6" value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })} className="form-input" />
              </FormField>
              <FormField label="Course Type">
                <select
                  value={form.type}
                  onChange={(e) => {
                    const nextType = e.target.value as CourseType
                    setForm({ ...form, type: nextType, hours: nextType === "Lab" ? "3" : "2" })
                  }}
                  className="form-input"
                >
                  <option value="Lec">Lecture</option>
                  <option value="Lab">Laboratory</option>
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
              <FormField label="Prerequisites">
                <input value={form.prerequisites} onChange={(e) => setForm({ ...form, prerequisites: e.target.value })} placeholder="e.g. CS201 or None" className="form-input" />
              </FormField>
              <FormField label="Status">
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Course["status"] })} className="form-input">
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </FormField>
              <div className="md:col-span-2">
                <FormField label="Course Description">
                  <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Brief description of the course..." rows={3} className="form-input resize-none" />
                </FormField>
              </div>
            </div>

            <div className="px-6 py-4 border-t flex justify-end gap-2" style={{ borderColor: "#DCE7E0" }}>
              <button onClick={() => { setShowForm(false); resetForm() }} className="px-4 py-2 rounded-xl border text-xs font-semibold text-slate-600 hover:bg-[#F3F7F4]" style={{ borderColor: "#DCE7E0" }}>
                Cancel
              </button>
              <button onClick={() => void saveCourse()} className="px-4 py-2 rounded-xl text-xs font-bold text-white" style={{ background: "linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)" }}>
                {editingCourse ? "Save Changes" : "Add Course"}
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
