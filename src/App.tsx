import { useCallback, useEffect, useState } from "react"

import Login from "./screens/Login"
import Dashboard from "./screens/Dashboard"
import Preferences from "./screens/Preferences"
import Availability from "./screens/Availability"
import CourseInformation from "./screens/CourseInformation"
import Notifications from "./screens/Notifications"
import ClassPlotter from "./screens/ClassPlotter"
import ConflictValidator from "./screens/ConflictValidator"
import ScheduleMatrix from "./screens/ScheduleMatrix"
import AdminScreen from "./screens/AdminScreen"
import FacultyManagement from "./screens/FacultyManagement"
import CourseManagement from "./screens/CourseManagement"
import RoomManagement from "./screens/RoomManagement"
import ClassManagement from "./screens/ClassManagement"
import FacultyProfileDetails, { type FacultyType } from "./screens/FacultyProfileDetails"
import ModuleScreen from "./screens/ModuleScreen"
import ArchiveExplorer from "./screens/ArchiveExplorer"
import ScheduleAssistant from "./screens/ScheduleAssistant"
import ReportsAnalytics from "./screens/ReportsAnalytics"
import BulkImport from "./screens/BulkImport"
import ToastContainer from "./components/ToastContainer"
import SystemGuideDrawer from "./components/SystemGuideDrawer"

import {
  checkHealth,
  fetchCurrentSession,
  getAuthToken,
  listRecords,
  setAuthToken,
  type AcademicTerm,
  type AuthenticatedUser,
} from "./lib/api"

export type Role = "faculty" | "chair"

export type Screen =
  | "dashboard"
  | "facultyManagement"
  | "courseManagement"
  | "roomManagement"
  | "classManagement"
  | "bulkImport"
  | "classScheduling"
  | "conflicts"
  | "matrix"
  | "publishedSchedules"
  | "archiveExplorer"
  | "reportsAnalytics"
  | "scheduleAssistant"
  | "profile"
  | "mySchedule"
  | "myClasses"
  | "availability"
  | "courseInformation"
  | "notifications"
  | "admin"

export const ROLE_LABELS: Record<Role, string> = {
  faculty: "Faculty Member",
  chair: "Department Chairperson",
}

const ICONS: Record<string, string> = {
  dashboard: "M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 3h7v4h-7zm0-3h7",
  faculty:
    "M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8m7-1a4 4 0 100-8 4 4 0 000 8M16 13h2a4 4 0 014 4v2",
  course:
    "M4 19.5A2.5 2.5 0 016.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z",
  room: "M3 21h18M5 21V5l7-3 7 3v16M9 21v-4h6v4M9 8h.01M15 8h.01M9 12h.01M15 12h.01",
  class: "M4 4h16v16H4zM8 2v4m8-4v4M4 10h16",
  schedule:
    "M8 6h2v2H8zm0 4h2v2H8zm0 4h2v2H8zm6-8h2v2h-2zm0 4h2v2h-2zm0 4h2v2h-2zM3 3h18v18H3z",
  conflict:
    "M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01",
  matrix: "M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18",
  profile: "M12 2a5 5 0 100 10A5 5 0 0012 2zm-7 18a7 7 0 1114 0H5z",
  bell: "M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0",
  menu: "M3 12h18M3 6h18M3 18h18",
}

type NavItem = {
  id: Screen
  label: string
  icon: string
  group: string
}

const CHAIR_NAV: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: "dashboard", group: "Overview" },
  { id: "facultyManagement", label: "Faculty Management", icon: "faculty", group: "Academic Directory" },
  { id: "courseManagement", label: "Course Management", icon: "course", group: "Academic Directory" },
  { id: "roomManagement", label: "Room Management", icon: "room", group: "Academic Directory" },
  { id: "classManagement", label: "Class Management", icon: "class", group: "Academic Directory" },
  { id: "bulkImport", label: "Bulk CSV Import", icon: "course", group: "Academic Directory" },
  { id: "classScheduling", label: "Class Scheduling", icon: "schedule", group: "Timetabling & Audit" },
  { id: "conflicts", label: "Conflict Checking", icon: "conflict", group: "Timetabling & Audit" },
  { id: "matrix", label: "Schedule Visualization", icon: "matrix", group: "Timetabling & Audit" },
  { id: "publishedSchedules", label: "Published Schedules", icon: "matrix", group: "Timetabling & Audit" },
  { id: "archiveExplorer", label: "3-Year Archive & Drill-Down", icon: "course", group: "Historical Records" },
  { id: "reportsAnalytics", label: "Analytics & Dean Reports", icon: "dashboard", group: "Historical Records" },
  { id: "scheduleAssistant", label: "Faculty Requests", icon: "schedule", group: "Administration" },
  { id: "notifications", label: "Notices & Alerts", icon: "bell", group: "Administration" },
  { id: "admin", label: "System Administration", icon: "profile", group: "Administration" },
  { id: "profile", label: "Profile / Account", icon: "profile", group: "Administration" },
]

const FACULTY_NAV: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: "dashboard", group: "Overview" },
  { id: "mySchedule", label: "My Schedule", icon: "matrix", group: "Teaching Portal" },
  { id: "myClasses", label: "My Classes", icon: "class", group: "Teaching Portal" },
  { id: "availability", label: "Availability", icon: "schedule", group: "Teaching Portal" },
  { id: "scheduleAssistant", label: "Scheduling Assistant", icon: "schedule", group: "Teaching Portal" },
  { id: "courseInformation", label: "Course Information", icon: "course", group: "Teaching Portal" },
  { id: "publishedSchedules", label: "Published Schedules", icon: "matrix", group: "University Releases" },
  { id: "notifications", label: "Notifications", icon: "bell", group: "University Releases" },
  { id: "profile", label: "Profile", icon: "profile", group: "Account" },
]

export default function App() {
  const [booting, setBooting] = useState(true)
  const [schemaNotice, setSchemaNotice] = useState<string | null>(null)
  const [loggedIn, setLoggedIn] = useState(false)
  const [accountStep, setAccountStep] = useState<"login" | "profile" | "preferences">("login")

  const [currentUser, setCurrentUser] = useState<AuthenticatedUser | null>(null)
  const [activeTerm, setActiveTerm] = useState<AcademicTerm | null>(null)
  const [terms, setTerms] = useState<AcademicTerm[]>([])

  const [screen, setScreen] = useState<Screen>("dashboard")
  const [collapsed, setCollapsed] = useState(false)
  const [showUserMenu, setShowUserMenu] = useState(false)
  const [showGuideDrawer, setShowGuideDrawer] = useState(false)
  const [hardConflicts, setHardConflicts] = useState(0)
  const [unreadCount, setUnreadCount] = useState(0)
  const [focusScheduleCode, setFocusScheduleCode] = useState<string | null>(null)

  const role: Role = currentUser?.role ?? "faculty"
  const facultyType: FacultyType = currentUser?.facultyType ?? "full-time"

  const refreshShellStats = useCallback(async (termId?: number, dept?: string) => {
    try {
      const conflictParams = new URLSearchParams()
      if (termId) conflictParams.set("term_id", String(termId))
      if (dept) conflictParams.set("department", dept)
      const [termRows, conflictRows, notifRows] = await Promise.all([
        listRecords<AcademicTerm>("academicTerms"),
        listRecords<{ type: string; resolved: boolean }>(
          "conflicts",
          conflictParams.toString() || undefined,
        ),
        listRecords<{ unread: boolean }>("notifications"),
      ])
      setTerms(termRows)
      if (!termId) {
        const active = termRows.find((t) => t.term_status === "Active") || termRows[0] || null
        setActiveTerm(active)
      }
      setHardConflicts(conflictRows.filter((c) => !c.resolved && c.type === "hard").length)
      setUnreadCount(notifRows.filter((n) => n.unread).length)
    } catch {
      // Non-fatal badge refresh
    }
  }, [])

  useEffect(() => {
    let mounted = true
    async function init() {
      try {
        const health = await checkHealth()
        if (mounted && health.schemaReady === false) {
          setSchemaNotice(
            health.error ||
              "Database tables are not initialized yet. Run backend/supabase.sql in Supabase SQL Editor.",
          )
        }
      } catch {
        // Backend warming up
      }

      if (getAuthToken()) {
        try {
          const session = await fetchCurrentSession()
          if (mounted) {
            setCurrentUser(session.user)
            setActiveTerm(session.activeTerm)
            setLoggedIn(true)
          }
        } catch {
          setAuthToken(null)
        }
      }
      if (mounted) setBooting(false)
    }
    void init()
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    if (!loggedIn) return
    const deptScope = role === "chair" ? currentUser?.department : undefined
    void refreshShellStats(activeTerm?.term_id, deptScope)
    const onChanged = () => {
      void refreshShellStats(activeTerm?.term_id, deptScope)
    }
    window.addEventListener("facultymatrix:data-changed", onChanged)
    return () => {
      window.removeEventListener("facultymatrix:data-changed", onChanged)
    }
  }, [loggedIn, activeTerm?.term_id, role, currentUser?.department, refreshShellStats])

  async function handleTermSwitch(nextTermId: number) {
    const selected = terms.find((t) => t.term_id === nextTermId) || null
    setActiveTerm(selected)
    void refreshShellStats(nextTermId, role === "chair" ? currentUser?.department : undefined)
  }

  function handleSignOut() {
    setAuthToken(null)
    setCurrentUser(null)
    setLoggedIn(false)
    setAccountStep("login")
    setScreen("dashboard")
    setShowUserMenu(false)
  }

  if (booting) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F3F7F4] gap-3">
        <img src="/chmsu-logo.png" alt="CHMSU" className="w-16 h-16 animate-pulse object-contain" />
        <div className="text-xs font-semibold text-emerald-900">Loading CHMSU FacultyMatrix...</div>
      </div>
    )
  }

  if (!loggedIn) {
    return (
      <div className="min-h-screen flex flex-col">
        {schemaNotice && (
          <div className="bg-amber-50 border-b border-amber-200 px-6 py-3 text-xs text-amber-900 text-center">
            <strong>Database Setup Required:</strong> {schemaNotice}
          </div>
        )}

        {accountStep === "profile" ? (
          <FacultyProfileDetails
            onBack={() => setAccountStep("login")}
            onCreate={(newUser, term) => {
              setCurrentUser(newUser)
              setActiveTerm(term)
              setAccountStep("preferences")
            }}
          />
        ) : accountStep === "preferences" ? (
          <Preferences
            facultyId={currentUser?.facultyId ?? "FAC-001"}
            facultyType={facultyType}
            onSave={() => {
              setLoggedIn(true)
              setScreen("dashboard")
              setAccountStep("login")
            }}
          />
        ) : (
          <Login
            onSignIn={(user, term) => {
              setCurrentUser(user)
              setActiveTerm(term)
              setLoggedIn(true)
              setScreen("dashboard")
            }}
            onCreateAccount={() => setAccountStep("profile")}
          />
        )}
      </div>
    )
  }

  const nav = role === "chair" ? CHAIR_NAV : FACULTY_NAV
  const currentScreen = nav.some((item) => item.id === screen) ? screen : "dashboard"
  const activeNavMeta = nav.find((item) => item.id === currentScreen)

  function go(target: Screen) {
    if (nav.some((item) => item.id === target)) {
      setScreen(target)
    }
  }

  function locateSchedule(scheduleCode: string) {
    setFocusScheduleCode(scheduleCode)
    setScreen(role === "chair" ? "classScheduling" : "mySchedule")
  }

  const sidebarWidth = collapsed ? 76 : 272
  const displayName =
    currentUser?.name || (role === "chair" ? "Department Chairperson" : "Faculty Member")
  const initials =
    currentUser?.initials ||
    displayName
      .split(" ")
      .filter(Boolean)
      .map((part) => part[0])
      .slice(0, 2)
      .join("")
      .toUpperCase()

  const termLabel = activeTerm?.term_label || "Loading term..."
  const navGroups = [...new Set(nav.map((item) => item.group))]

  return (
    <div
      className="flex h-screen overflow-hidden bg-[#F3F7F4]"
      onClick={() => setShowUserMenu(false)}
    >
      {/* DEEP CHMSU PINE SIDEBAR */}
      <aside
        className="shrink-0 flex flex-col chmsu-sidebar-bg text-white overflow-hidden border-r border-emerald-950/60 shadow-xl z-30"
        style={{ width: sidebarWidth, transition: "width .2s ease" }}
      >
        {/* University Crest Header */}
        <div className="h-16 px-4 flex items-center gap-3 border-b border-white/10 shrink-0">
          <button
            onClick={() => go("dashboard")}
            className="w-10 h-10 rounded-full bg-white p-0.5 shadow-md ring-2 ring-amber-400/75 shrink-0 cursor-pointer"
            title="Carlos Hilado Memorial State University"
          >
            <img
              src="/chmsu-logo.png"
              alt="CHMSU Seal"
              className="w-full h-full object-contain"
            />
          </button>

          {!collapsed && (
            <div className="min-w-0 flex-1">
              <div className="font-display font-extrabold text-sm tracking-tight text-white leading-tight truncate">
                CHMSU <span className="text-amber-300">FacultyMatrix</span>
              </div>
              <div className="text-[10px] text-emerald-200/80 truncate">
                Academic Scheduling Portal
              </div>
            </div>
          )}
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-4">
          {navGroups.map((group) => (
            <div key={group}>
              {!collapsed && (
                <div className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-300/60">
                  {group}
                </div>
              )}
              <div className="space-y-0.5">
                {nav
                  .filter((item) => item.group === group)
                  .map((item) => {
                    const active = currentScreen === item.id
                    return (
                      <button
                        key={item.id}
                        onClick={() => go(item.id)}
                        title={collapsed ? item.label : undefined}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] transition-all cursor-pointer ${
                          active
                            ? "bg-white text-emerald-950 font-bold shadow-md"
                            : "text-emerald-100/85 hover:bg-white/10 hover:text-white font-medium"
                        }`}
                      >
                        <svg
                          className={`shrink-0 ${active ? "text-emerald-800" : "text-emerald-300/80"}`}
                          width="17"
                          height="17"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d={ICONS[item.icon]} />
                        </svg>
                        {!collapsed && (
                          <span className="truncate text-left flex-1">{item.label}</span>
                        )}
                        {!collapsed && item.id === "conflicts" && hardConflicts > 0 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-500 text-white">
                            {hardConflicts}
                          </span>
                        )}
                        {!collapsed && item.id === "notifications" && unreadCount > 0 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-400 text-emerald-950">
                            {unreadCount}
                          </span>
                        )}
                      </button>
                    )
                  })}
              </div>
            </div>
          ))}
        </nav>

        {/* University Status Footer */}
        {!collapsed && (
          <div className="p-3 border-t border-white/10 shrink-0">
            <div className="rounded-xl p-3 bg-white/[0.08] border border-white/10">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  {ROLE_LABELS[role]}
                </span>
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
              </div>
              <div className="text-xs font-semibold text-white truncate">
                {currentUser?.department || "Carlos Hilado Memorial State University"}
              </div>
              <div className="text-[10px] text-emerald-200/75 mt-1 leading-relaxed">
                {currentUser?.facultyId} · Negros Occidental
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* RIGHT CONTENT SHELL */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Institutional Green-to-Gold Accent Bar */}
        <div className="h-1 w-full chmsu-gold-bar shrink-0" />

        {/* Elevated Top Navbar */}
        <header className="h-15 shrink-0 bg-white/95 backdrop-blur border-b border-[#DCE7E0] z-20 flex items-center px-4 sm:px-6 gap-3">
          <button
            onClick={(e) => {
              e.stopPropagation()
              setCollapsed((v) => !v)
            }}
            className="p-2 rounded-xl hover:bg-emerald-50 text-emerald-900 transition-colors cursor-pointer"
            title="Toggle Sidebar"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d={ICONS.menu} />
            </svg>
          </button>

          <div className="min-w-0 hidden md:block">
            <div className="text-xs font-extrabold text-slate-900 leading-tight truncate">
              {activeNavMeta?.label || "Dashboard"}
            </div>
            <div className="text-[10px] text-emerald-800/80 font-medium truncate">
              Carlos Hilado Memorial State University · GREEN Institutional Portal
            </div>
          </div>

          {/* Center Academic Term Pill / 3-Year Semester Switcher (Chair & Faculty) */}
          <div className="flex-1 flex justify-center">
            {terms.length > 1 ? (
              <select
                value={activeTerm?.term_id ?? ""}
                onChange={(e) => void handleTermSwitch(Number(e.target.value))}
                className="px-4 py-1.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-900 border border-emerald-200 outline-none cursor-pointer hover:border-emerald-400 transition-colors"
                title="Switch Academic Year / Semester (3-Year History)"
              >
                {terms.map((t) => (
                  <option key={t.term_id} value={t.term_id}>
                    {t.term_label} ({t.term_status})
                  </option>
                ))}
              </select>
            ) : (
              <div className="hidden sm:flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-900 border border-emerald-200">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                {termLabel}
              </div>
            )}
          </div>

          {/* Right Action Cluster */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowGuideDrawer(true)}
              className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-[#F3F7F4] text-emerald-900 border border-[#DCE7E0] hover:bg-emerald-50 hover:border-emerald-300 transition-colors cursor-pointer"
              title="Open System Guide, Scope 1.2 & Live Supabase Status"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
              Guide &amp; Status
            </button>

            {role === "chair" && (
              <button
                onClick={() => go("conflicts")}
                className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                  hardConflicts > 0
                    ? "bg-red-50 text-red-700 border-red-200 hover:bg-red-100"
                    : "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100"
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${hardConflicts > 0 ? "bg-red-500 cpulse" : "bg-emerald-500"}`} />
                {hardConflicts > 0 ? `${hardConflicts} Hard Conflicts` : "0 Hard Conflicts"}
              </button>
            )}

            <button
              onClick={() => go("notifications")}
              title="Notifications"
              className="relative p-2 rounded-xl hover:bg-emerald-50 text-slate-600 hover:text-emerald-900 transition-colors cursor-pointer"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <path d={ICONS.bell} />
              </svg>
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-amber-500 text-white text-[9px] font-extrabold flex items-center justify-center border-2 border-white">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>

            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => setShowUserMenu((v) => !v)}
                className="flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-xl border border-transparent hover:border-emerald-200 hover:bg-emerald-50/70 transition-colors cursor-pointer"
              >
                <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white chmsu-gradient ring-2 ring-amber-400/60">
                  {initials || "CH"}
                </div>
                <div className="text-left hidden sm:block">
                  <div className="text-xs font-bold text-slate-800 leading-tight">{displayName}</div>
                  <div className="text-[10px] text-emerald-800 font-medium">{ROLE_LABELS[role]}</div>
                </div>
              </button>

              {showUserMenu && (
                <div className="absolute right-0 top-full mt-1.5 w-64 bg-white border border-[#DCE7E0] rounded-2xl shadow-2xl z-50 p-2 overflow-hidden">
                  <div className="px-3 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-100 mb-1.5">
                    <div className="text-xs font-bold text-slate-900">{displayName}</div>
                    <div className="text-[10px] text-slate-500 truncate">{currentUser?.email}</div>
                    <div className="text-[10px] text-emerald-800 font-bold mt-1">
                      {currentUser?.facultyId} · {currentUser?.department}
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      setShowUserMenu(false)
                      go("profile")
                    }}
                    className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-emerald-50 rounded-lg cursor-pointer"
                  >
                    Profile &amp; Account Settings
                  </button>

                  <button
                    onClick={handleSignOut}
                    className="w-full text-left px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                  >
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* MAIN SCREEN CONTENT */}
        <main className="flex-1 overflow-hidden flex flex-col min-w-0">
          {currentScreen === "dashboard" && (
            <Dashboard
              role={role}
              currentUser={currentUser}
              activeTerm={activeTerm}
              onNavigate={go}
            />
          )}

          {currentScreen === "mySchedule" && (
            <ScheduleMatrix
              facultyOnly
              facultyId={currentUser?.facultyId}
              facultyName={currentUser?.name}
              activeTerm={activeTerm}
            />
          )}

          {currentScreen === "matrix" && (
            <ScheduleMatrix
              activeTerm={activeTerm}
              userDepartment={currentUser?.department}
            />
          )}

          {currentScreen === "myClasses" && (
            <CourseInformation
              facultyId={currentUser?.facultyId}
              userDepartment={currentUser?.department}
              title="My Assigned Classes"
              subtitle={`Classes and teaching loads assigned to you in ${currentUser?.department || "your department"}.`}
              activeTerm={activeTerm}
            />
          )}

          {currentScreen === "classScheduling" && (
            <ClassPlotter
              role={role}
              activeTerm={activeTerm}
              userDepartment={currentUser?.department}
              focusScheduleCode={focusScheduleCode}
              onClearFocus={() => setFocusScheduleCode(null)}
              onNavigate={go}
            />
          )}

          {currentScreen === "availability" && (
            <Availability
              facultyId={currentUser?.facultyId ?? "FAC-001"}
              facultyType={facultyType}
              onSave={() => setScreen("dashboard")}
            />
          )}

          {currentScreen === "courseInformation" && (
            <CourseInformation
              userDepartment={currentUser?.department}
              activeTerm={activeTerm}
            />
          )}

          {currentScreen === "notifications" && (
            <Notifications role={role} facultyId={currentUser?.facultyId} />
          )}

          {currentScreen === "profile" && (
            <ModuleScreen
              module="profile"
              currentUser={currentUser}
              activeTerm={activeTerm}
              onProfileUpdated={(updated) => setCurrentUser(updated)}
            />
          )}

          {currentScreen === "facultyManagement" && (
            <FacultyManagement
              activeTerm={activeTerm}
              userDepartment={currentUser?.department}
            />
          )}

          {currentScreen === "courseManagement" && (
            <CourseManagement
              activeTerm={activeTerm}
              userDepartment={currentUser?.department}
            />
          )}

          {currentScreen === "classManagement" && (
            <ClassManagement
              activeTerm={activeTerm}
              userDepartment={currentUser?.department}
            />
          )}

          {currentScreen === "roomManagement" && (
            <RoomManagement
              activeTerm={activeTerm}
              userDepartment={currentUser?.department}
            />
          )}

          {currentScreen === "bulkImport" && (
            <BulkImport
              activeTerm={activeTerm}
              userDepartment={currentUser?.department}
            />
          )}

          {currentScreen === "publishedSchedules" && (
            <ModuleScreen
              module="publishedSchedules"
              role={role}
              currentUser={currentUser}
              activeTerm={activeTerm}
            />
          )}

          {currentScreen === "archiveExplorer" && (
            <ArchiveExplorer userDepartment={currentUser?.department} />
          )}

          {currentScreen === "reportsAnalytics" && (
            <ReportsAnalytics
              activeTerm={activeTerm}
              userDepartment={currentUser?.department}
            />
          )}

          {currentScreen === "scheduleAssistant" && (
            <ScheduleAssistant
              role={role}
              currentUser={currentUser}
              activeTerm={activeTerm}
            />
          )}

          {currentScreen === "conflicts" && (
            <ConflictValidator
              activeTerm={activeTerm}
              userDepartment={currentUser?.department}
              onLocateSchedule={locateSchedule}
            />
          )}

          {currentScreen === "admin" && (
            <AdminScreen
              activeTerm={activeTerm}
              onTermActivated={(term) => {
                setActiveTerm(term)
                void refreshShellStats(
                  term.term_id,
                  role === "chair" ? currentUser?.department : undefined,
                )
              }}
            />
          )}
        </main>
      </div>

      <SystemGuideDrawer
        open={showGuideDrawer}
        onClose={() => setShowGuideDrawer(false)}
        role={role}
      />
      <ToastContainer />
    </div>
  )
}
