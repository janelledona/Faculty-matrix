import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiRequest } from '../lib/api'

interface FacetItem {
  key: string
  label: string
  count: number
  term_id?: number
  school_year?: string
  semester?: string
  status?: string
  isLegacy?: boolean
  building?: string
  room_type?: string
  capacity?: number
  course_name?: string
  curriculum_era?: string
  units?: number
  rank?: string
  employment?: string
}

interface ArchiveRecord {
  schedule_id: number
  schedule_code: string
  term_id: number
  school_year: string
  semester: string
  term_label: string
  term_status: string
  curriculum_key: 'old' | 'current'
  curriculum_era: string
  department: string
  building: string
  room_code: string
  room_name: string
  room_type: string
  room_capacity: number
  course_code: string
  course_name: string
  course_type: string
  units: number
  course_status: string
  section: string
  faculty_id: string
  instructor_name: string
  faculty_rank: string
  faculty_employment: string
  faculty_status: string
  day: string
  start_hour: number
  end_hour: number
  schedule: string
  schedule_status: string
}

interface ArchiveResponse {
  totalDepartmentRecords: number
  filteredCount: number
  facets: {
    years: FacetItem[]
    semesters: FacetItem[]
    curriculums: FacetItem[]
    buildings: FacetItem[]
    rooms: FacetItem[]
    courses: FacetItem[]
    professors: FacetItem[]
  }
  records: ArchiveRecord[]
}

export default function ArchiveExplorer({
  userDepartment,
}: {
  userDepartment?: string
}) {
  const [schoolYear, setSchoolYear] = useState('All')
  const [termId, setTermId] = useState('All')
  const [curriculum, setCurriculum] = useState('All')
  const [building, setBuilding] = useState('All')
  const [room, setRoom] = useState('All')
  const [courseCode, setCourseCode] = useState('All')
  const [facultyId, setFacultyId] = useState('All')
  const [search, setSearch] = useState('')
  const [scopeAllColleges, setScopeAllColleges] = useState(false)

  const [data, setData] = useState<ArchiveResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const activeDepartment = scopeAllColleges ? 'All' : userDepartment || 'All'

  const loadArchive = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (activeDepartment !== 'All') params.set('department', activeDepartment)
      if (schoolYear !== 'All') params.set('school_year', schoolYear)
      if (termId !== 'All') params.set('term_id', termId)
      if (curriculum !== 'All') params.set('curriculum', curriculum)
      if (building !== 'All') params.set('building', building)
      if (room !== 'All') params.set('room', room)
      if (courseCode !== 'All') params.set('course_code', courseCode)
      if (facultyId !== 'All') params.set('faculty_id', facultyId)

      const res = await apiRequest<ArchiveResponse>(`/archive/explorer?${params.toString()}`)
      setData(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load 3-year historical archive.')
    } finally {
      setLoading(false)
    }
  }, [activeDepartment, schoolYear, termId, curriculum, building, room, courseCode, facultyId])

  useEffect(() => {
    void loadArchive()
  }, [loadArchive])

  // Drill-Up hierarchy stack
  const breadcrumbs = useMemo(() => {
    const crumbs: { level: string; label: string; onClick: () => void }[] = [
      {
        level: 'root',
        label: 'All 3 Years (2023–2026)',
        onClick: () => {
          setSchoolYear('All')
          setTermId('All')
          setCurriculum('All')
          setBuilding('All')
          setRoom('All')
          setCourseCode('All')
          setFacultyId('All')
        },
      },
    ]
    if (schoolYear !== 'All') {
      crumbs.push({
        level: 'year',
        label: `AY ${schoolYear}`,
        onClick: () => {
          setTermId('All')
          setCurriculum('All')
          setBuilding('All')
          setRoom('All')
          setCourseCode('All')
          setFacultyId('All')
        },
      })
    }
    if (termId !== 'All') {
      const semLabel = data?.facets.semesters.find((s) => s.key === termId)?.label || `Term #${termId}`
      crumbs.push({
        level: 'term',
        label: semLabel,
        onClick: () => {
          setCurriculum('All')
          setBuilding('All')
          setRoom('All')
          setCourseCode('All')
          setFacultyId('All')
        },
      })
    }
    if (curriculum !== 'All') {
      crumbs.push({
        level: 'curriculum',
        label: curriculum === 'old' ? 'Old Curriculum (CMO 2018)' : 'Current Curriculum (2024–2026)',
        onClick: () => {
          setBuilding('All')
          setRoom('All')
          setCourseCode('All')
          setFacultyId('All')
        },
      })
    }
    if (building !== 'All') {
      crumbs.push({
        level: 'building',
        label: building,
        onClick: () => {
          setRoom('All')
          setCourseCode('All')
          setFacultyId('All')
        },
      })
    }
    if (room !== 'All') {
      crumbs.push({
        level: 'room',
        label: room,
        onClick: () => {
          setCourseCode('All')
          setFacultyId('All')
        },
      })
    }
    if (courseCode !== 'All') {
      crumbs.push({
        level: 'course',
        label: courseCode,
        onClick: () => {
          setFacultyId('All')
        },
      })
    }
    if (facultyId !== 'All') {
      const profLabel = data?.facets.professors.find((p) => p.key === facultyId)?.label || facultyId
      crumbs.push({
        level: 'professor',
        label: profLabel,
        onClick: () => {},
      })
    }
    return crumbs
  }, [schoolYear, termId, curriculum, building, room, courseCode, facultyId, data])

  function drillUpOneLevel() {
    if (facultyId !== 'All') return setFacultyId('All')
    if (courseCode !== 'All') return setCourseCode('All')
    if (room !== 'All') return setRoom('All')
    if (building !== 'All') return setBuilding('All')
    if (curriculum !== 'All') return setCurriculum('All')
    if (termId !== 'All') return setTermId('All')
    if (schoolYear !== 'All') return setSchoolYear('All')
  }

  // Determine the next natural drill-down dimension to showcase as interactive cards
  const activeDrillStage = useMemo(() => {
    if (!data) return { title: 'Loading...', items: [] as FacetItem[], onPick: (_k: string) => {} }
    if (schoolYear === 'All') {
      return {
        title: 'Drill Down by Academic Year (3-Year Span: 2023–2026)',
        items: data.facets.years,
        onPick: (k: string) => {
          setSchoolYear(k)
          setTermId('All')
        },
      }
    }
    if (termId === 'All') {
      return {
        title: `Drill Down by Semester in AY ${schoolYear}`,
        items: data.facets.semesters,
        onPick: (k: string) => setTermId(k),
      }
    }
    if (curriculum === 'All') {
      return {
        title: 'Drill Down by Curriculum Era (Old CMO 2018 vs Current 2024–2026)',
        items: data.facets.curriculums,
        onPick: (k: string) => setCurriculum(k),
      }
    }
    if (building === 'All') {
      return {
        title: 'Drill Down by Campus Building / Annex',
        items: data.facets.buildings,
        onPick: (k: string) => {
          setBuilding(k)
          setRoom('All')
        },
      }
    }
    if (room === 'All') {
      return {
        title: `Drill Down by Room in ${building}`,
        items: data.facets.rooms,
        onPick: (k: string) => setRoom(k),
      }
    }
    if (courseCode === 'All') {
      return {
        title: `Drill Down by Subject / Course in ${room}`,
        items: data.facets.courses,
        onPick: (k: string) => setCourseCode(k),
      }
    }
    return {
      title: `Professors Teaching ${courseCode}`,
      items: data.facets.professors,
      onPick: (k: string) => setFacultyId(k),
    }
  }, [data, schoolYear, termId, curriculum, building, room, courseCode])

  const visibleRecords = useMemo(() => {
    const q = search.toLowerCase().trim()
    return (data?.records || []).filter((r) => {
      if (!q) return true
      return (
        r.course_code.toLowerCase().includes(q) ||
        r.course_name.toLowerCase().includes(q) ||
        r.instructor_name.toLowerCase().includes(q) ||
        r.building.toLowerCase().includes(q) ||
        r.room_name.toLowerCase().includes(q) ||
        r.section.toLowerCase().includes(q) ||
        r.curriculum_era.toLowerCase().includes(q)
      )
    })
  }, [data?.records, search])

  function exportCsv() {
    const headers = [
      'Academic Year', 'Semester', 'Curriculum Era', 'Department', 'Building', 'Room',
      'Course Code', 'Course Name', 'Units', 'Section', 'Professor', 'Rank', 'Faculty Status', 'Schedule', 'Status',
    ]
    const csv = [
      headers.join(','),
      ...visibleRecords.map((r) =>
        [
          r.school_year, r.semester, r.curriculum_era, r.department, r.building, r.room_name,
          r.course_code, r.course_name, r.units, r.section, r.instructor_name, r.faculty_rank, r.faculty_status, r.schedule, r.schedule_status,
        ]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(','),
      ),
    ].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `chmsu-3yr-archive-${schoolYear}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const canDrillUp = breadcrumbs.length > 1

  return (
    <div className="flex-1 overflow-y-auto p-6" style={{ background: '#F3F7F4' }}>
      {error && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          Database sync error: {error}
        </div>
      )}

      {/* HEADER */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 mb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">3-Year Academic Archive &amp; Drill-Down</h1>
            <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
              {scopeAllColleges ? 'All CHMSU Colleges' : userDepartment || 'All Colleges'}
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            Explore 3 years of historical &amp; current schedules (AY 2023–2026) — drill down or drill up across old curriculums, subjects, buildings, rooms, and professors.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {userDepartment && (
            <button
              onClick={() => setScopeAllColleges((v) => !v)}
              className="px-3.5 py-2 rounded-xl border border-emerald-200 bg-white text-xs font-semibold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
            >
              {scopeAllColleges ? `Back to ${userDepartment}` : 'View All CHMSU Colleges'}
            </button>
          )}
          <button
            onClick={exportCsv}
            className="px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 cursor-pointer"
            style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
          >
            Export Filtered Archive (.csv)
          </button>
        </div>
      </div>

      {/* SUMMARY METRICS */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
        <MetricCard label="Matching Schedules" value={visibleRecords.length} sub={`of ${data?.totalDepartmentRecords ?? 0} total (3 yrs)`} accent="#0B5D36" />
        <MetricCard label="Academic Terms" value={data?.facets.semesters.length ?? 0} sub="AY 2023–2026" accent="#15803D" />
        <MetricCard label="Buildings / Annexes" value={data?.facets.buildings.length ?? 0} sub={`${data?.facets.rooms.length ?? 0} rooms`} accent="#047857" />
        <MetricCard label="Courses / Subjects" value={data?.facets.courses.length ?? 0} sub="Old & Current CMO" accent="#B45309" />
        <MetricCard label="Professors" value={data?.facets.professors.length ?? 0} sub="Active & Legacy" accent="#1E40AF" />
      </div>

      {/* DRILL-UP BREADCRUMB BAR + MULTI-DIMENSIONAL DROPDOWNS */}
      <div className="bg-white rounded-2xl border border-[#DCE7E0] p-4 mb-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-1.5 flex-wrap text-xs">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mr-1">
              Drill Path:
            </span>
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1
              return (
                <div key={crumb.level} className="flex items-center gap-1.5">
                  {idx > 0 && <span className="text-slate-300 font-bold">/</span>}
                  <button
                    onClick={crumb.onClick}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      isLast
                        ? 'bg-emerald-800 text-white'
                        : 'bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                    }`}
                  >
                    {crumb.label}
                  </button>
                </div>
              )
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={drillUpOneLevel}
              disabled={!canDrillUp}
              className="px-3 py-1.5 rounded-xl border border-emerald-200 text-xs font-bold text-emerald-900 hover:bg-emerald-50 disabled:opacity-40 cursor-pointer"
            >
              ↑ Drill Up
            </button>
            {canDrillUp && (
              <button
                onClick={breadcrumbs[0].onClick}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Reset All
              </button>
            )}
          </div>
        </div>

        {/* All Dropdown Filters (Instant Drill-Down / Cross-Filter) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
          <FilterSelect
            label="Academic Year"
            value={schoolYear}
            onChange={(v) => {
              setSchoolYear(v)
              setTermId('All')
            }}
            options={(data?.facets.years || []).map((y) => ({ value: y.key, label: `${y.label} (${y.count})` }))}
            allLabel="All 3 Years"
          />
          <FilterSelect
            label="Semester"
            value={termId}
            onChange={setTermId}
            options={(data?.facets.semesters || []).map((s) => ({ value: s.key, label: `${s.label} (${s.count})` }))}
            allLabel="All Semesters"
          />
          <FilterSelect
            label="Curriculum"
            value={curriculum}
            onChange={setCurriculum}
            options={(data?.facets.curriculums || []).map((c) => ({ value: c.key, label: `${c.label} (${c.count})` }))}
            allLabel="All Curriculums"
          />
          <FilterSelect
            label="Building"
            value={building}
            onChange={(v) => {
              setBuilding(v)
              setRoom('All')
            }}
            options={(data?.facets.buildings || []).map((b) => ({ value: b.key, label: `${b.label} (${b.count})` }))}
            allLabel="All Buildings"
          />
          <FilterSelect
            label="Room"
            value={room}
            onChange={setRoom}
            options={(data?.facets.rooms || []).map((r) => ({ value: r.key, label: `${r.label} (${r.count})` }))}
            allLabel="All Rooms"
          />
          <FilterSelect
            label="Course / Subject"
            value={courseCode}
            onChange={setCourseCode}
            options={(data?.facets.courses || []).map((c) => ({ value: c.key, label: `${c.key} (${c.count})` }))}
            allLabel="All Subjects"
          />
          <FilterSelect
            label="Professor"
            value={facultyId}
            onChange={setFacultyId}
            options={(data?.facets.professors || []).map((p) => ({ value: p.key, label: `${p.label} (${p.count})` }))}
            allLabel="All Professors"
          />
        </div>

        {/* Interactive Drill-Down Cards */}
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-900 mb-2">
            {activeDrillStage.title}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
            {activeDrillStage.items.slice(0, 8).map((item) => (
              <button
                key={item.key}
                onClick={() => activeDrillStage.onPick(item.key)}
                className="text-left p-3.5 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] hover:bg-emerald-50 hover:border-emerald-500 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 truncate group-hover:text-emerald-900">
                    {item.label}
                  </span>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 shrink-0">
                    {item.count}
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 mt-1 flex items-center justify-between">
                  <span>
                    {item.isLegacy
                      ? 'Legacy Wing (2018–2024)'
                      : item.status
                        ? `Status: ${item.status}`
                        : item.room_type
                          ? `${item.room_type} · ${item.capacity} seats`
                          : item.curriculum_era || item.rank || 'Click to drill down'}
                  </span>
                  <span className="font-bold text-emerald-700">Drill Down →</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* DETAILED RECORDS TABLE */}
      <div className="bg-white rounded-2xl border border-[#DCE7E0] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Historical &amp; Current Records</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {loading ? 'Loading live Supabase records...' : `Showing ${visibleRecords.length} matching records`}
            </p>
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Quick search course, professor, building, room, section..."
            className="px-3.5 py-2 rounded-xl border border-[#DCE7E0] text-xs outline-none focus:border-emerald-700 w-full sm:w-80"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#F3F7F4] border-b border-slate-200">
              <tr>
                {['AY / Semester', 'Curriculum', 'Course / Subject', 'Section', 'Professor', 'Building & Room', 'Schedule', 'Status'].map((h) => (
                  <th key={h} className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRecords.slice(0, 150).map((row) => (
                <tr key={row.schedule_id} className="border-b border-slate-100 hover:bg-[#F3F7F4]/70">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="text-xs font-bold text-slate-800">AY {row.school_year}</div>
                    <div className="text-[10px] text-slate-500">{row.semester}</div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        row.curriculum_key === 'old'
                          ? 'bg-amber-100 text-amber-900 border border-amber-200'
                          : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      }`}
                    >
                      {row.curriculum_key === 'old' ? 'Old CMO 2018' : 'Current 2024–2026'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-xs font-bold text-emerald-900">{row.course_code}</div>
                    <div className="text-[11px] text-slate-700 max-w-[220px] truncate">{row.course_name}</div>
                    <div className="text-[10px] text-slate-400">{row.units}u · {row.course_type}</div>
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold text-slate-700 whitespace-nowrap">
                    {row.section}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="text-xs font-semibold text-slate-800">{row.instructor_name}</div>
                    <div className="text-[10px] text-slate-500">
                      {row.faculty_rank} · {row.faculty_employment}
                      {row.faculty_status === 'Inactive' && (
                        <span className="ml-1 text-amber-700 font-bold">(Legacy/Retired)</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="text-xs font-semibold text-slate-800">{row.room_name}</div>
                    <div className="text-[10px] text-slate-500">{row.building}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap font-mono">
                    {row.schedule}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {row.schedule_status}
                    </span>
                  </td>
                </tr>
              ))}

              {!loading && visibleRecords.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-xs text-slate-400">
                    No records match your current drill-down filters. Click &ldquo;Drill Up&rdquo; or &ldquo;Reset All&rdquo; to broaden the view.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {visibleRecords.length > 150 && (
          <div className="px-5 py-3 bg-[#F3F7F4] border-t border-slate-100 text-[11px] text-slate-500 text-center">
            Displaying first 150 of {visibleRecords.length} matching records. Use the drill-down filters above or Export CSV for the full set.
          </div>
        )}
      </div>
    </div>
  )
}

function MetricCard({ label, value, sub, accent }: { label: string; value: number; sub: string; accent: string }) {
  return (
    <div className="bg-white rounded-2xl border border-[#DCE7E0] p-4">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <div className="text-2xl font-extrabold mt-1" style={{ color: accent }}>
        {value}
      </div>
      <div className="text-[10px] text-slate-500 mt-0.5">{sub}</div>
    </div>
  )
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  allLabel: string
}) {
  return (
    <label className="block">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">{label}</div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-2.5 py-2 rounded-xl border border-[#DCE7E0] bg-white text-xs text-slate-700 outline-none focus:border-emerald-700"
      >
        <option value="All">{allLabel}</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  )
}
