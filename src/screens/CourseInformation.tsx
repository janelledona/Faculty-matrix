import { useEffect, useMemo, useState } from 'react'
import { listRecords, type AcademicTerm, type DepartmentRecord } from '../lib/api'

type CourseClassRecord = {
  id: string
  code: string
  name: string
  units: number
  section: string
  department: string
  faculty: string
  room: string
  schedule: string
  students: number
  status: string
  description: string
}

type CatalogCourse = {
  code: string
  name: string
  units: number
  hours: number
  type: 'Lec' | 'Lab'
  department: string
  prerequisites: string
  description: string
  status: string
}

export default function CourseInformation({
  facultyId,
  userDepartment,
  title = 'Course Information',
  subtitle,
  activeTerm,
}: {
  facultyId?: string
  userDepartment?: string
  title?: string
  subtitle?: string
  activeTerm?: AcademicTerm | null
}) {
  const isMyClasses = Boolean(facultyId)
  const [viewTab, setViewTab] = useState<'classes' | 'catalog'>('classes')
  const [selectedDepartment, setSelectedDepartment] = useState<string>(
    userDepartment || 'All',
  )
  const [departments, setDepartments] = useState<DepartmentRecord[]>([])
  const [classes, setClasses] = useState<CourseClassRecord[]>([])
  const [catalog, setCatalog] = useState<CatalogCourse[]>([])
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [selectedClass, setSelectedClass] = useState<CourseClassRecord | null>(null)

  useEffect(() => {
    if (userDepartment) {
      setSelectedDepartment(userDepartment)
    }
  }, [userDepartment])

  useEffect(() => {
    listRecords<DepartmentRecord>('departments')
      .then(setDepartments)
      .catch(() => {})
  }, [])

  useEffect(() => {
    let active = true
    const classParams = new URLSearchParams()
    if (activeTerm?.term_id) classParams.set('term_id', String(activeTerm.term_id))
    if (facultyId) {
      classParams.set('faculty_id', facultyId)
    } else if (selectedDepartment && selectedDepartment !== 'All') {
      classParams.set('department', selectedDepartment)
    }

    const courseParams = new URLSearchParams()
    if (!facultyId && selectedDepartment && selectedDepartment !== 'All') {
      courseParams.set('department', selectedDepartment)
    } else if (facultyId && userDepartment) {
      courseParams.set('department', userDepartment)
    }

    Promise.all([
      listRecords<CourseClassRecord>('classes', classParams.toString() || undefined),
      listRecords<CatalogCourse>('courses', courseParams.toString() || undefined),
    ])
      .then(([classRows, courseRows]) => {
        if (!active) return
        setClasses(classRows.filter((r) => r.status !== 'Inactive'))
        setCatalog(courseRows.filter((c) => c.status !== 'Inactive'))
        setError(null)
      })
      .catch((loadError: unknown) => {
        if (!active) return
        setError(loadError instanceof Error ? loadError.message : 'Unable to load course information.')
      })

    return () => {
      active = false
    }
  }, [facultyId, userDepartment, selectedDepartment, activeTerm?.term_id])

  const filteredClasses = useMemo(() => {
    const q = search.toLowerCase().trim()
    return classes.filter(
      (c) =>
        !q ||
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.section.toLowerCase().includes(q) ||
        c.faculty.toLowerCase().includes(q),
    )
  }, [classes, search])

  const filteredCatalog = useMemo(() => {
    const q = search.toLowerCase().trim()
    return catalog.filter(
      (c) =>
        !q ||
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.prerequisites.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q),
    )
  }, [catalog, search])

  const activeScopeLabel = isMyClasses
    ? userDepartment || 'My Department'
    : selectedDepartment === 'All'
      ? 'All CHMSU Colleges'
      : selectedDepartment

  return (
    <div className="flex-1 overflow-y-auto bg-[#F3F7F4]">
      <div className="max-w-6xl mx-auto px-6 py-7">
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Database sync error: {error}
          </div>
        )}

        {/* HEADER */}
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 mb-6">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-900 mb-2">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-700" />
              {activeScopeLabel}
            </div>
            <h1 className="font-display text-2xl font-extrabold text-slate-900">{title}</h1>
            <p className="text-sm text-slate-500 mt-1">
              {subtitle ||
                `Courses and class offerings aligned to ${activeScopeLabel} for ${activeTerm?.term_label || 'the active term'}.`}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            {!isMyClasses && (
              <select
                value={selectedDepartment}
                onChange={(e) => setSelectedDepartment(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-[#DCE7E0] bg-white text-xs font-semibold text-emerald-950 outline-none focus:border-emerald-700"
              >
                {userDepartment && (
                  <option value={userDepartment}>My Department ({userDepartment})</option>
                )}
                {departments
                  .filter((d) => d.name !== userDepartment)
                  .map((d) => (
                    <option key={d.department_id} value={d.name}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                <option value="All">All CHMSU Colleges</option>
              </select>
            )}

            <div className="relative w-full sm:w-64">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search course, section..."
                className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-[#DCE7E0] bg-white text-xs outline-none focus:border-emerald-700"
              />
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            </div>
          </div>
        </div>

        {/* SUMMARY */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          <div className="chmsu-card rounded-2xl p-5">
            <div className="text-xs text-slate-500">
              {isMyClasses ? 'Assigned Classes' : 'Department Classes'}
            </div>
            <div className="font-display text-2xl font-extrabold text-emerald-900 mt-1">
              {classes.length}
            </div>
          </div>
          <div className="chmsu-card rounded-2xl p-5">
            <div className="text-xs text-slate-500">Department Courses in Catalog</div>
            <div className="font-display text-2xl font-extrabold text-emerald-900 mt-1">
              {catalog.length}
            </div>
          </div>
          <div className="chmsu-card rounded-2xl p-5">
            <div className="text-xs text-slate-500">Total Class Units</div>
            <div className="font-display text-2xl font-extrabold text-amber-700 mt-1">
              {classes.reduce((total, c) => total + c.units, 0)}
            </div>
          </div>
        </div>

        {/* TABS (Department Classes vs Department Course Catalog) */}
        {!isMyClasses && (
          <div className="flex gap-2 mb-5">
            <button
              type="button"
              onClick={() => setViewTab('classes')}
              className="px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer"
              style={
                viewTab === 'classes'
                  ? { background: '#0B5D36', color: 'white' }
                  : { background: 'white', color: '#475569', border: '1px solid #DCE7E0' }
              }
            >
              Department Classes ({filteredClasses.length})
            </button>
            <button
              type="button"
              onClick={() => setViewTab('catalog')}
              className="px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer"
              style={
                viewTab === 'catalog'
                  ? { background: '#0B5D36', color: 'white' }
                  : { background: 'white', color: '#475569', border: '1px solid #DCE7E0' }
              }
            >
              Department Course Catalog ({filteredCatalog.length})
            </button>
          </div>
        )}

        {/* DEPARTMENT CLASSES LIST */}
        {(isMyClasses || viewTab === 'classes') && (
          <div className="space-y-3">
            {filteredClasses.map((course) => (
              <button
                key={course.id}
                type="button"
                onClick={() => setSelectedClass(course)}
                className="w-full text-left chmsu-card chmsu-card-hover rounded-2xl p-5 cursor-pointer"
              >
                <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                  <div
                    className="w-16 h-14 rounded-xl flex items-center justify-center shrink-0 text-white font-bold text-xs font-mono"
                    style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
                  >
                    {course.code}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-bold text-slate-900">{course.name}</h2>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[10px] font-bold">
                        {course.units} Units
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 text-[10px] font-semibold">
                        {course.department}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">
                        {course.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-x-5 gap-y-1 mt-2 text-xs text-slate-500">
                      <span>Section: <strong className="text-slate-700">{course.section}</strong></span>
                      <span>Instructor: {course.faculty}</span>
                      <span>Room: {course.room}</span>
                      <span>Students: {course.students}</span>
                    </div>
                  </div>

                  <div className="lg:text-right shrink-0">
                    <div className="text-xs font-semibold text-slate-700">{course.schedule}</div>
                    <div className="text-[10px] font-bold text-emerald-700 mt-1">View Details →</div>
                  </div>
                </div>
              </button>
            ))}

            {filteredClasses.length === 0 && (
              <div className="chmsu-card rounded-2xl p-10 text-center">
                <div className="text-sm font-bold text-slate-700">
                  {isMyClasses
                    ? 'No classes assigned to you yet'
                    : `No classes found for ${activeScopeLabel}`}
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {isMyClasses
                    ? `Once your Department Chairperson assigns classes in ${userDepartment || 'your college'}, they will appear here automatically.`
                    : 'Try adjusting your search or switch to the Department Course Catalog tab.'}
                </p>
              </div>
            )}
          </div>
        )}

        {/* DEPARTMENT COURSE CATALOG */}
        {!isMyClasses && viewTab === 'catalog' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredCatalog.map((c) => (
              <div key={c.code} className="chmsu-card rounded-2xl p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-900 text-amber-300 font-mono text-xs font-bold">
                      {c.code}
                    </span>
                    <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800">
                      {c.units} Units · {c.hours}h {c.type}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 mt-3">{c.name}</h3>
                  <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                    {c.description || 'Official CHMSU departmental course offering.'}
                  </p>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span>{c.department}</span>
                  <span className="font-mono">Prereq: {c.prerequisites}</span>
                </div>
              </div>
            ))}
            {filteredCatalog.length === 0 && (
              <div className="md:col-span-2 chmsu-card rounded-2xl p-10 text-center text-xs text-slate-400">
                No catalog courses found for {activeScopeLabel}.
              </div>
            )}
          </div>
        )}
      </div>

      {/* CLASS DETAILS MODAL */}
      {selectedClass && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15,23,42,.55)', backdropFilter: 'blur(3px)' }}
          onClick={() => setSelectedClass(null)}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-5 chmsu-gradient">
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-amber-300 text-xs font-bold font-mono">
                    {selectedClass.code} · {selectedClass.department}
                  </div>
                  <h2 className="text-white font-bold text-lg mt-1">{selectedClass.name}</h2>
                </div>
                <button onClick={() => setSelectedClass(null)} className="text-white/70 hover:text-white cursor-pointer">✕</button>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <div className="text-[10px] font-semibold text-slate-400 uppercase">Description</div>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                  {selectedClass.description || 'No description provided for this course.'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-[#F3F7F4]">
                  <div className="text-[10px] text-slate-400">Units</div>
                  <div className="text-sm font-semibold text-slate-800 mt-1">{selectedClass.units}</div>
                </div>
                <div className="p-3 rounded-xl bg-[#F3F7F4]">
                  <div className="text-[10px] text-slate-400">Section</div>
                  <div className="text-sm font-semibold text-slate-800 mt-1">{selectedClass.section}</div>
                </div>
                <div className="p-3 rounded-xl bg-[#F3F7F4]">
                  <div className="text-[10px] text-slate-400">Room</div>
                  <div className="text-sm font-semibold text-slate-800 mt-1">{selectedClass.room}</div>
                </div>
                <div className="p-3 rounded-xl bg-[#F3F7F4]">
                  <div className="text-[10px] text-slate-400">Instructor</div>
                  <div className="text-sm font-semibold text-slate-800 mt-1">{selectedClass.faculty}</div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-[10px] font-semibold text-emerald-700 uppercase">Schedule</div>
                <div className="text-sm font-bold text-emerald-950 mt-1">{selectedClass.schedule}</div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => setSelectedClass(null)}
                className="px-5 py-2.5 rounded-xl text-sm font-semibold text-white chmsu-gradient cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
