import { useEffect, useState } from "react"
import {
  listRecords,
  registerAccount,
  type AcademicTerm,
  type AuthenticatedUser,
  type DepartmentRecord,
} from "../lib/api"

export type FacultyType = "full-time" | "part-time" | "chair"

export type FacultyProfile = {
  name: string
  facultyId: string
  email: string
  department: string
  rank: string
  facultyType: FacultyType
  specialization: string
}

type Props = {
  onCreate: (user: AuthenticatedUser, activeTerm: AcademicTerm | null) => void
  onBack?: () => void
}

export default function FacultyProfileDetails({ onCreate, onBack }: Props) {
  const [name, setName] = useState("")
  const [facultyId, setFacultyId] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [department, setDepartment] = useState("")
  const [rank, setRank] = useState("Instructor I")
  const [facultyType, setFacultyType] = useState<FacultyType>("full-time")
  const [specialization, setSpecialization] = useState("")
  const [departments, setDepartments] = useState<DepartmentRecord[]>([])
  const [error, setError] = useState("")
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    listRecords<DepartmentRecord>("departments")
      .then((rows) => {
        const active = rows.filter((d) => d.status === "Active")
        setDepartments(active)
        if (active.length > 0) setDepartment(active[0].name)
      })
      .catch(() => setError("Unable to load departments from database."))
  }, [])

  function handleSelectFacultyType(nextType: FacultyType) {
    setFacultyType(nextType)
    if (nextType === "chair") {
      setRank("Department Chairperson")
    } else if (rank === "Department Chairperson") {
      setRank("Instructor I")
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    if (!name.trim()) {
      setError("Please enter your full name.")
      return
    }
    if (!facultyId.trim()) {
      setError("Please enter your faculty ID.")
      return
    }
    if (!email.trim()) {
      setError("Please enter your email address.")
      return
    }
    if (password.trim().length < 6) {
      setError("Please enter a password of at least 6 characters.")
      return
    }
    if (!department.trim()) {
      setError(
        facultyType === "chair"
          ? "Please select which college or department you will chair."
          : "Please select your academic department.",
      )
      return
    }

    setError("")
    setSubmitting(true)
    try {
      const result = await registerAccount({
        name: name.trim(),
        facultyId: facultyId.trim().toUpperCase(),
        email: email.trim().toLowerCase(),
        password: password.trim(),
        department,
        rank,
        facultyType,
        specialization: specialization.trim(),
      })
      onCreate(result.user, result.activeTerm)
    } catch (regError) {
      setError(
        regError instanceof Error
          ? regError.message
          : "Unable to create account. Please check your details.",
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#F3F7F4] flex flex-col">
      <div className="h-1.5 w-full chmsu-gold-bar" />
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-3xl">
          {/* Header */}
          <div className="text-center mb-6">
            <div className="w-16 h-16 rounded-full bg-white p-1 mx-auto mb-3 shadow-md ring-2 ring-emerald-700/25">
              <img
                src="/chmsu-logo.png"
                alt="CHMSU Seal"
                className="w-full h-full object-contain"
              />
            </div>

            <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-800">
              Carlos Hilado Memorial State University
            </div>
            <h1 className="font-display text-2xl font-extrabold text-slate-900 mt-1">
              Faculty Account Registration
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Enter your academic profile details to join CHMSU FacultyMatrix.
            </p>
          </div>

        {/* Card */}
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-2xl border border-slate-200 shadow-sm"
        >
          {/* Personal Information */}
          <div className="p-6 border-b border-slate-100">
            <h2 className="text-sm font-bold text-slate-900">
              Personal Information
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Provide your basic faculty information and account credentials.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5">
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Dr. Rosa Cruz"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Faculty ID
                </label>
                <input
                  type="text"
                  value={facultyId}
                  onChange={(e) => setFacultyId(e.target.value)}
                  placeholder={facultyType === "chair" ? "e.g. CHAIR-CAS-01" : "e.g. FAC-009"}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="faculty@chmsu.edu.ph"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Account Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                />
              </div>
            </div>
          </div>

          {/* Academic Information */}
          <div className="p-6 border-b border-slate-100">
            <h2 className="text-sm font-bold text-slate-900">
              Academic Role &amp; Department Assignment
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Choose your account role first, then select the CHMSU college or department you belong to or will chair.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5">
              {/* Faculty Type / Role Selector */}
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-2">
                  Account Role / Faculty Classification
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => handleSelectFacultyType("full-time")}
                    className={`text-left p-4 rounded-xl border-2 transition-colors cursor-pointer ${
                      facultyType === "full-time"
                        ? "border-emerald-700 bg-emerald-50"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="text-sm font-bold text-slate-800">Full-Time Faculty</div>
                    <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                      Regular full-time faculty member (up to 24 units).
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectFacultyType("part-time")}
                    className={`text-left p-4 rounded-xl border-2 transition-colors cursor-pointer ${
                      facultyType === "part-time"
                        ? "border-emerald-700 bg-emerald-50"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="text-sm font-bold text-slate-800">Part-Time Faculty</div>
                    <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                      Faculty with flexible teaching availability (up to 12 units).
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectFacultyType("chair")}
                    className={`text-left p-4 rounded-xl border-2 transition-colors cursor-pointer ${
                      facultyType === "chair"
                        ? "border-emerald-700 bg-emerald-50 ring-2 ring-amber-300/60"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-800">Chairperson</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                        Admin
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                      Department Chairperson managing faculty, courses, rooms &amp; schedules.
                    </div>
                  </button>
                </div>
              </div>

              {/* Dedicated College / Department Selector */}
              {facultyType === "chair" ? (
                <div className="md:col-span-2 rounded-2xl border-2 border-emerald-200 bg-emerald-50/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div>
                      <div className="text-xs font-extrabold text-emerald-950 uppercase tracking-wider">
                        Choose Department / College to Chair *
                      </div>
                      <div className="text-[11px] text-emerald-800 mt-0.5">
                        Your Faculty, Course, Room, Class, Scheduling, and Conflict Checking tools will be dedicated to this college.
                      </div>
                    </div>
                    {department && (
                      <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-700 text-white">
                        Selected: {department}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {departments.map((dept) => {
                      const active = department === dept.name
                      return (
                        <button
                          key={dept.department_id}
                          type="button"
                          onClick={() => setDepartment(dept.name)}
                          className={`text-left p-3.5 rounded-xl border-2 transition-all cursor-pointer ${
                            active
                              ? "border-emerald-700 bg-white shadow-sm ring-2 ring-emerald-200"
                              : "border-emerald-200/70 bg-white/80 hover:bg-white hover:border-emerald-400"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900">
                              {dept.code}
                            </span>
                            {active && (
                              <span className="text-[10px] font-bold text-emerald-700">
                                ✓ Chairing This College
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold text-slate-900 mt-1.5">
                            {dept.name}
                          </div>
                          {dept.description && (
                            <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                              {dept.description}
                            </div>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    CHMSU College / Department
                  </label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                  >
                    {departments.map((dept) => (
                      <option key={dept.department_id} value={dept.name}>
                        {dept.name} ({dept.code})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className={facultyType === "chair" ? "" : ""}>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Academic Rank
                </label>
                <select
                  value={rank}
                  onChange={(e) => setRank(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                >
                  <option value="Instructor I">Instructor I</option>
                  <option value="Instructor II">Instructor II</option>
                  <option value="Instructor III">Instructor III</option>
                  <option value="Assistant Professor">Assistant Professor</option>
                  <option value="Associate Professor">Associate Professor</option>
                  <option value="Full Professor">Full Professor</option>
                  <option value="Department Chairperson">Department Chairperson</option>
                </select>
              </div>

              <div className={facultyType === "chair" ? "" : "md:col-span-2"}>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Area of Specialization
                </label>
                <input
                  type="text"
                  value={specialization}
                  onChange={(e) => setSpecialization(e.target.value)}
                  placeholder="e.g. Software Engineering, Mathematics, Psychology"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                />
              </div>
            </div>
          </div>

          {error && (
            <div className="mx-6 mt-5 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-600">
              {error}
            </div>
          )}

          {/* Footer */}
          <div className="p-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  ← Back to Login
                </button>
              )}
              <div>
                <div className="text-xs font-semibold text-slate-700">Account setup</div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  Step 1 of 2 · Profile information
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 transition-opacity disabled:opacity-60 chmsu-gradient"
            >
              {submitting ? "Creating Account..." : "Continue to Preferences"}
            </button>
          </div>
        </form>
        </div>
      </div>
    </div>
  )
}
