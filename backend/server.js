const path = require("node:path");
const fs = require("node:fs");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const express = require("express");
const cors = require("cors");
const { createClient } = require("@supabase/supabase-js");
const {
  hashPassword,
  verifyPassword,
  signToken,
  attachAuth,
} = require("./auth");
const {
  inferRoomDepartment,
  formatHour,
  formatHourRange,
  nextNumericId,
  syncTermAudit,
  findSmartRooms,
  ensureTimeSlot,
  buildConflictRecommendation,
  applyConflictRecommendation,
  autoResolveConflict,
} = require("./conflictEngine");

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").trim();
const SUPABASE_KEY = (
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_KEY ||
  process.env.VITE_SUPABASE_KEY ||
  ""
).trim();

const supabase =
  SUPABASE_URL && SUPABASE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: false },
      })
    : null;

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use((req, res, next) => {
  if (!supabase && req.path.startsWith("/api/")) {
    const missing = [];
    if (!SUPABASE_URL) missing.push("SUPABASE_URL");
    if (!SUPABASE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
    return res.status(503).json({
      status: "missing_env",
      schemaReady: false,
      error: `Missing Vercel Environment Variable(s): ${missing.join(", ")}. Add them in Vercel Project Settings -> Environment Variables and Redeploy.`,
    });
  }
  next();
});
app.use(attachAuth);

// ============================================================================
// ROLE-BASED ACCESS CONTROL (RBAC) MIDDLEWARE
// ============================================================================
function enforceRbac(req, res, next) {
  const method = req.method.toUpperCase();
  const urlPath = req.path || "";

  // Public routes required before sign-in
  if (
    urlPath === "/api/health" ||
    urlPath === "/api/auth/login" ||
    urlPath === "/api/auth/register" ||
    (method === "GET" && urlPath === "/api/departments")
  ) {
    return next();
  }

  // All other API routes require a valid signed session token
  if (urlPath.startsWith("/api/")) {
    if (!req.user?.faculty_id) {
      return res.status(401).json({ error: "Authentication required. Please sign in to CHMSU FacultyMatrix." });
    }

    // Read requests are allowed for any authenticated CHMSU user
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      return next();
    }

    // Write endpoints explicitly permitted for Faculty Members
    const isFacultyAllowedWrite =
      (method === "PUT" && urlPath === "/api/profile") ||
      ((method === "POST" || method === "PUT") && urlPath.startsWith("/api/faculty_availability")) ||
      (method === "POST" && urlPath === "/api/schedule-requests") ||
      (method === "PUT" && /^\/api\/notifications\/\d+$/.test(urlPath)) ||
      (method === "POST" && urlPath === "/api/notifications/mark-all-read");

    if (isFacultyAllowedWrite) {
      return next();
    }

    // All remaining mutations are strictly Chairperson-only
    if (req.user.role !== "chair") {
      return res.status(403).json({
        error: "Department Chairperson access required for this action.",
      });
    }
  }

  return next();
}

app.use(enforceRbac);

// ============================================================================
// HELPERS
// ============================================================================

function computeInitials(name) {
  return String(name || "FM")
    .split(/\s+/)
    .map((part) => part.replace(/\./g, "")[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function normalizeCode(value) {
  return String(value ?? "")
    .replace(/[\s_-]/g, "")
    .toLowerCase();
}

function formatRelativeDate(iso) {
  if (!iso) return { date: "Today", time: "" };
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return { date: String(iso), time: "" };
  const now = new Date();
  const sameDay = dt.toDateString() === now.toDateString();
  const yesterday = new Date(now.getTime() - 86400000).toDateString() === dt.toDateString();
  const date = sameDay
    ? "Today"
    : yesterday
      ? "Yesterday"
      : dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const time = dt.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  return { date, time };
}

function sanitizeFaculty(row) {
  if (!row) return null;
  return {
    id: row.faculty_id,
    facultyId: row.faculty_id,
    name: row.faculty_name,
    email: row.email,
    role: row.role || (row.faculty_type === "chair" ? "chair" : "faculty"),
    department_id: row.department_id ?? null,
    department: row.department,
    rank: row.faculty_rank,
    specialization: row.specialization || "",
    employment: row.employment || "Full-Time",
    facultyType: row.faculty_type || "full-time",
    units: Number(row.units ?? 0),
    max_units: Number(row.max_units ?? 24),
    status: row.status || "Active",
    initials: row.initials || computeInitials(row.faculty_name),
    hue: Number(row.hue ?? 215),
    subjects: Array.isArray(row.subjects) ? row.subjects : [],
  };
}

function mapCourse(row) {
  return {
    course_id: row.course_id,
    code: row.course_code,
    name: row.course_name,
    units: Number(row.units ?? 3),
    hours: Number(row.hours ?? (row.course_type === "Lab" ? 3 : 2)),
    type: row.course_type || "Lec",
    department_id: row.department_id ?? null,
    department: row.department,
    prerequisites: row.prerequisites || "None",
    description: row.description || "",
    status: row.status || "Active",
  };
}

function mapRoom(row) {
  const department = inferRoomDepartment(row);
  const rawLocation = String(row.location || `${row.building} · ${row.floor}`);
  const cleanLocation = rawLocation.includes("|")
    ? rawLocation.split("|")[0].trim()
    : rawLocation;
  return {
    room_id: row.room_id,
    id: row.room_code,
    name: row.room_name,
    building: row.building,
    floor: row.floor,
    location: cleanLocation,
    department,
    type: row.room_type,
    capacity: Number(row.capacity ?? 40),
    equipment: row.equipment || "",
    status: row.status || "Available",
  };
}

function mapClass(row) {
  return {
    class_id: row.class_id,
    id: row.display_id,
    term_id: row.term_id,
    course_id: row.course_id,
    code: row.course_code,
    name: row.class_name,
    program_code: row.program_code,
    program_name: row.program_name,
    year_level: Number(row.year_level ?? 1),
    section: row.section,
    department: row.department || "Computer Science",
    faculty_id: row.faculty_id,
    faculty: row.faculty_name || "Unassigned",
    room_id: row.room_id,
    room: row.room_name || "Unassigned",
    schedule: row.schedule_text || "Not scheduled",
    students: Number(row.student_count ?? 0),
    units: Number(row.units ?? 3),
    course_type: row.course_type || "Lec",
    hours: Number(row.hours ?? 2),
    description: row.description || "",
    status: row.class_status || "Unassigned",
  };
}

function mapSchedule(row) {
  return {
    schedule_id: row.schedule_id,
    id: row.schedule_code,
    term_id: row.term_id,
    class_id: row.class_id,
    course_id: row.course_id,
    faculty_id: row.faculty_id,
    room_id: row.room_id,
    time_slot_id: row.time_slot_id,
    course_code: row.course_code,
    class_name: row.class_name,
    section: row.section,
    instructor: row.instructor_name,
    room: row.room_name,
    department: row.department,
    day: row.day,
    start_hour: Number(row.start_hour),
    end_hour: Number(row.end_hour),
    color_index: Number(row.color_index ?? 0),
    confirmed: Boolean(row.confirmed),
    conflict: Boolean(row.conflict),
    schedule_status: row.schedule_status || (row.confirmed ? "Confirmed" : "Draft"),
  };
}

function mapConflict(row) {
  return {
    id: String(row.conflict_id),
    conflict_id: row.conflict_id,
    conflict_key: row.conflict_key,
    term_id: row.term_id,
    schedule_id: row.schedule_id,
    related_schedule_id: row.related_schedule_id,
    type: row.conflict_type,
    category: row.category,
    title: row.title,
    detail: row.detail,
    resolved: Boolean(row.resolved),
    resolution_note: row.resolution_note || "",
    resolved_at: row.resolved_at,
  };
}

function mapNotification(row) {
  const rel = formatRelativeDate(row.created_at);
  return {
    id: row.notification_id,
    recipient_faculty_id: row.recipient_faculty_id,
    type: row.type,
    title: row.title,
    message: row.message,
    related_schedule_id: row.related_schedule_id,
    unread: Boolean(row.unread),
    date: rel.date,
    time: rel.time,
    created_at: row.created_at,
  };
}

async function getActiveTerm(requestedTermId) {
  if (requestedTermId && Number.isFinite(Number(requestedTermId))) {
    const { data, error } = await supabase
      .from("academicterm_records")
      .select("*")
      .eq("term_id", Number(requestedTermId))
      .maybeSingle();
    if (error) throw error;
    if (data) return data;
  }
  const { data: active, error } = await supabase
    .from("academicterm_records")
    .select("*")
    .eq("term_status", "Active")
    .order("term_id", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (active) return active;

  const { data: fallback, error: fbErr } = await supabase
    .from("academicterm_records")
    .select("*")
    .order("term_id", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (fbErr) throw fbErr;
  return fallback;
}

async function resolveDepartmentId(name) {
  if (!name) return null;
  const { data } = await supabase
    .from("departments")
    .select("department_id")
    .ilike("name", String(name).trim())
    .limit(1)
    .maybeSingle();
  return data?.department_id ?? null;
}

async function saveFacultyAvailabilitySafe(payload) {
  const { data: existing, error: findErr } = await supabase
    .from("faculty_availability")
    .select("availability_id")
    .eq("faculty_id", payload.faculty_id)
    .maybeSingle();
  if (findErr) throw findErr;

  if (existing) {
    const { data, error } = await supabase
      .from("faculty_availability")
      .update(payload)
      .eq("availability_id", existing.availability_id)
      .select("*")
      .single();
    if (error) throw error;
    return data;
  }

  const availability_id = await nextNumericId(
    supabase,
    "faculty_availability",
    "availability_id",
  );
  const { data, error } = await supabase
    .from("faculty_availability")
    .insert({ availability_id, ...payload })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

async function logAudit(req, action, entityType, entityId, details) {
  try {
    const log_id = await nextNumericId(supabase, "audit_logs", "log_id");
    await supabase.from("audit_logs").insert({
      log_id,
      actor_id: req?.user?.faculty_id || null,
      actor_name: req?.user?.name || "System",
      action,
      entity_type: entityType,
      entity_id: String(entityId ?? ""),
      details: details || "",
    });
  } catch (err) {
    console.warn("Audit log write skipped:", err.message);
  }
}

async function createNotification({
  recipientFacultyId = null,
  type = "schedule",
  title,
  message,
  relatedScheduleId = null,
}) {
  try {
    const notification_id = await nextNumericId(
      supabase,
      "notifications",
      "notification_id",
    );
    await supabase.from("notifications").insert({
      notification_id,
      recipient_faculty_id: recipientFacultyId,
      type,
      title,
      message,
      related_schedule_id: relatedScheduleId,
      unread: true,
    });
  } catch (err) {
    console.warn("Notification write skipped:", err.message);
  }
}

function handleError(res, label, error) {
  console.error(`${label}:`, error?.message || error);
  if (error?.code === "PGRST205") {
    return res.status(503).json({
      error:
        "Database tables are not initialized yet. Run backend/supabase.sql in your Supabase SQL Editor.",
      code: "SCHEMA_MISSING",
    });
  }
  if (error?.code === "23505") {
    return res.status(409).json({ error: error.details || error.message });
  }
  if (error?.code === "23503") {
    return res.status(400).json({ error: error.details || error.message });
  }
  return res.status(500).json({ error: error?.message || "Internal server error." });
}

// ============================================================================
// HEALTH
// ============================================================================

app.get("/api/health", async (_req, res) => {
  const { error } = await supabase
    .from("faculty_records")
    .select("faculty_id")
    .limit(1);
  if (error) {
    const schemaMissing = error.code === "PGRST205";
    return res.status(503).json({
      status: schemaMissing ? "schema_missing" : "error",
      schemaReady: false,
      error: schemaMissing
        ? "Supabase connected, but tables do not exist yet. Run backend/supabase.sql in Supabase SQL Editor."
        : error.message,
    });
  }
  res.json({
    status: "Connected to the application tables in Supabase.",
    schemaReady: true,
  });
});

// ============================================================================
// AUTHENTICATION & PROFILE
// ============================================================================

async function autoAssignStarterSchedulesForFaculty(createdFaculty) {
  if (!createdFaculty || createdFaculty.role === "chair") return createdFaculty;
  try {
    const [termsRes, coursesRes, roomsRes] = await Promise.all([
      supabase
        .from("academicterm_records")
        .select("*")
        .in("term_status", ["Active", "Upcoming"])
        .order("start_date", { ascending: true }),
      supabase
        .from("course_records")
        .select("*")
        .eq("department", createdFaculty.department)
        .eq("status", "Active")
        .order("course_id", { ascending: true }),
      supabase.from("room_records").select("*").neq("status", "Maintenance").order("room_id", { ascending: true }),
    ]);

    const terms = termsRes.data || [];
    const courses = coursesRes.data || [];
    const allRooms = roomsRes.data || [];
    const deptRooms = allRooms.filter((r) => inferRoomDepartment(r) === createdFaculty.department);
    const candidateRooms = deptRooms.length > 0 ? deptRooms : allRooms;
    if (!terms.length || !courses.length || !candidateRooms.length) return createdFaculty;

    const progMap = {
      "College of Computer Studies": { code: "BSIT", name: "BS Information Technology" },
      "College of Engineering": { code: "BSCE", name: "BS Civil Engineering" },
      "College of Business Management & Accountancy": { code: "BSBA", name: "BS Business Administration" },
      "College of Education": { code: "BSED", name: "BS Secondary Education" },
      "College of Arts and Sciences": { code: "BAELS", name: "BA English Language Studies" },
      "College of Industrial Technology": { code: "BSITech", name: "BS Industrial Technology" },
    };
    const prog = progMap[createdFaculty.department] || { code: "GEN", name: "General Studies" };
    const isPartTime = createdFaculty.faculty_type === "part-time";
    const targetPerTerm = isPartTime ? 2 : 3;
    const allowedDays = isPartTime
      ? ["Mon", "Wed", "Fri", "Sat"]
      : ["Mon", "Tue", "Wed", "Thu", "Fri"];
    const slots2h = isPartTime
      ? [[13, 15], [15, 17], [17, 19], [14, 16]]
      : [[8, 10], [10, 12], [13, 15], [15, 17], [9, 11], [14, 16]];
    const slots3h = isPartTime
      ? [[13, 16], [16, 19], [14, 17]]
      : [[8, 11], [9, 12], [13, 16], [15, 18], [14, 17]];

    let nextClassId = await nextNumericId(supabase, "class_records", "class_id");
    let nextSchedId = await nextNumericId(supabase, "schedule_records", "schedule_id");
    let nextPubId = await nextNumericId(supabase, "published_schedule", "published_id");

    let activeUnits = 0;
    const activeSubjects = new Set();

    for (let tIdx = 0; tIdx < terms.length; tIdx++) {
      const term = terms[tIdx];
      const { data: existingScheds } = await supabase
        .from("schedule_records")
        .select("faculty_id,room_id,section,day,start_hour,end_hour")
        .eq("term_id", term.term_id);
      const occupied = (existingScheds || []).map((s) => ({
        faculty_id: s.faculty_id,
        room_id: Number(s.room_id),
        section: s.section,
        day: s.day,
        start_hour: Number(s.start_hour),
        end_hour: Number(s.end_hour),
      }));

      for (let i = 0; i < Math.min(targetPerTerm, courses.length); i++) {
        const course = courses[(tIdx * targetPerTerm + i) % courses.length];
        const dur = Number(course.hours || (course.course_type === "Lab" ? 3 : 2));
        const candidateSlots = dur >= 3 ? slots3h : slots2h;
        const yearLevel = (i % 4) + 1;
        const secLetter = ["A", "B", "C", "D"][(tIdx + i) % 4];
        const section = `${prog.code} ${yearLevel}-${secLetter}`;

        let picked = null;
        for (const day of allowedDays) {
          for (const [sh, eh] of candidateSlots) {
            const facBusy = occupied.some(
              (o) => o.day === day && o.faculty_id === createdFaculty.faculty_id && o.start_hour < eh && sh < o.end_hour,
            );
            if (facBusy) continue;
            const secBusy = occupied.some(
              (o) => o.day === day && o.section === section && o.start_hour < eh && sh < o.end_hour,
            );
            if (secBusy) continue;
            const freeRoom = candidateRooms.find(
              (r) => !occupied.some((o) => o.day === day && o.room_id === Number(r.room_id) && o.start_hour < eh && sh < o.end_hour),
            );
            if (freeRoom) {
              picked = { day, sh, eh, room: freeRoom };
              break;
            }
          }
          if (picked) break;
        }
        if (!picked) continue;

        const scheduleText = formatHourRange(picked.day, picked.sh, picked.eh);
        const timeSlotId = await ensureTimeSlot(supabase, picked.day, picked.sh, picked.eh);
        const classId = nextClassId++;
        const schedId = nextSchedId++;

        await supabase.from("class_records").insert({
          class_id: classId,
          display_id: `CLS-${String(classId).padStart(4, "0")}`,
          term_id: term.term_id,
          course_id: course.course_id,
          course_code: course.course_code,
          class_name: course.course_name,
          program_code: prog.code,
          program_name: prog.name,
          year_level: yearLevel,
          section,
          department: createdFaculty.department,
          faculty_id: createdFaculty.faculty_id,
          faculty_name: createdFaculty.faculty_name,
          room_id: picked.room.room_id,
          room_name: picked.room.room_name,
          schedule_text: scheduleText,
          student_count: 34 + i * 2,
          units: Number(course.units || 3),
          course_type: course.course_type || "Lec",
          hours: picked.eh - picked.sh,
          description: course.description || "",
          class_status: "Scheduled",
        });

        const isPub = term.term_status === "Active";
        await supabase.from("schedule_records").insert({
          schedule_id: schedId,
          schedule_code: `SCH-${String(schedId).padStart(4, "0")}`,
          term_id: term.term_id,
          class_id: classId,
          course_id: course.course_id,
          faculty_id: createdFaculty.faculty_id,
          room_id: picked.room.room_id,
          time_slot_id: timeSlotId,
          course_code: course.course_code,
          class_name: course.course_name,
          section,
          instructor_name: createdFaculty.faculty_name,
          room_name: picked.room.room_name,
          department: createdFaculty.department,
          day: picked.day,
          start_hour: picked.sh,
          end_hour: picked.eh,
          color_index: schedId % 10,
          confirmed: true,
          conflict: false,
          schedule_status: isPub ? "Published" : "Confirmed",
        });

        if (isPub) {
          const pubId = nextPubId++;
          await supabase.from("published_schedule").insert({
            published_id: pubId,
            schedule_id: schedId,
            term_id: term.term_id,
            published_by: "CHAIR-001",
            publication_date: new Date().toISOString(),
            publication_status: "Published",
            notes: `Initial ${isPartTime ? "Part-Time" : "Full-Time"} Faculty Teaching Load · ${term.term_label}`,
          });
          activeUnits += Number(course.units || 3);
          activeSubjects.add(course.course_code);
        }

        occupied.push({
          faculty_id: createdFaculty.faculty_id,
          room_id: Number(picked.room.room_id),
          section,
          day: picked.day,
          start_hour: picked.sh,
          end_hour: picked.eh,
        });
      }
    }

    if (activeUnits > 0) {
      const { data: updatedFac } = await supabase
        .from("faculty_records")
        .update({ units: activeUnits, subjects: [...activeSubjects].sort() })
        .eq("faculty_id", createdFaculty.faculty_id)
        .select("*")
        .single();
      return updatedFac || createdFaculty;
    }
    return createdFaculty;
  } catch (err) {
    console.warn("Starter schedule auto-assign skipped:", err.message);
    return createdFaculty;
  }
}

app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }

    const { data: user, error } = await supabase
      .from("faculty_records")
      .select("*")
      .ilike("email", email)
      .maybeSingle();
    if (error) return handleError(res, "Login failed", error);
    if (!user) {
      return res.status(401).json({ error: "No account found with that email address." });
    }
    if (user.status === "Inactive") {
      return res.status(403).json({ error: "This account is inactive. Contact your Department Chairperson." });
    }

    const valid = user.password_hash
      ? verifyPassword(password, user.password_hash)
      : password === "password123";
    if (!valid) {
      return res.status(401).json({ error: "Incorrect password. Please try again." });
    }

    const token = signToken(user);
    const activeTerm = await getActiveTerm();
    await logAudit({ user: { faculty_id: user.faculty_id, name: user.faculty_name } }, "USER_LOGIN", "faculty", user.faculty_id, `${user.faculty_name} signed in`);

    res.json({
      token,
      user: sanitizeFaculty(user),
      activeTerm,
    });
  } catch (err) {
    handleError(res, "Login failed", err);
  }
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const facultyId = String(req.body?.facultyId || req.body?.id || "").trim().toUpperCase();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "password123");
    const department = String(req.body?.department || "Computer Studies").trim();
    const rank = String(req.body?.rank || "Instructor I").trim();
    const facultyType = ["chair", "full-time", "part-time"].includes(req.body?.facultyType)
      ? req.body.facultyType
      : "full-time";
    const specialization = String(req.body?.specialization || "").trim();

    if (!name || !facultyId || !email) {
      return res.status(400).json({ error: "Full name, Faculty ID, and Email are required." });
    }

    const role = facultyType === "chair" ? "chair" : "faculty";
    const employment = facultyType === "part-time" ? "Part-Time" : "Full-Time";
    const maxUnits = facultyType === "part-time" ? 12 : facultyType === "chair" ? 12 : 24;
    const departmentId = await resolveDepartmentId(department);

    const record = {
      faculty_id: facultyId,
      faculty_name: name,
      email,
      password_hash: hashPassword(password),
      role,
      department_id: departmentId,
      department,
      faculty_rank: rank,
      specialization,
      employment,
      faculty_type: facultyType,
      units: 0,
      max_units: maxUnits,
      status: "Active",
      initials: computeInitials(name),
      hue: (facultyId.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0) * 37) % 360,
      subjects: [],
    };

    const { data: created, error } = await supabase
      .from("faculty_records")
      .insert(record)
      .select("*")
      .single();
    if (error) return handleError(res, "Register failed", error);

    await saveFacultyAvailabilitySafe({
      faculty_id: created.faculty_id,
      faculty_type: facultyType,
      am_available: facultyType !== "part-time",
      pm_available: true,
      available_days:
        facultyType === "part-time"
          ? ["Monday", "Wednesday", "Friday", "Saturday"]
          : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      preferred_am_hours: facultyType === "part-time" ? [] : ["8:00 AM", "9:00 AM", "10:00 AM", "11:00 AM"],
      preferred_pm_hours: ["1:00 PM", "2:00 PM", "3:00 PM", "4:00 PM", "5:00 PM"],
    });

    // Automatically assign sensible, conflict-free starter classes, courses, and rooms per semester for Full-Time & Part-Time faculty
    const hydratedUser =
      role === "faculty" ? await autoAssignStarterSchedulesForFaculty(created) : created;

    const token = signToken(hydratedUser);
    const activeTerm = await getActiveTerm();
    await createNotification({
      recipientFacultyId: hydratedUser.faculty_id,
      type: "system",
      title: "Welcome to CHMSU FacultyMatrix",
      message:
        role === "chair"
          ? `Your Department Chairperson account (${hydratedUser.faculty_id}) for ${hydratedUser.department} is ready.`
          : `Your ${employment} account (${hydratedUser.faculty_id}) in ${hydratedUser.department} is ready with ${hydratedUser.units || 0} initial assigned units across active semesters.`,
    });
    await logAudit({ user: { faculty_id: hydratedUser.faculty_id, name: hydratedUser.faculty_name } }, "USER_REGISTERED", "faculty", hydratedUser.faculty_id, `Registered ${hydratedUser.faculty_name} (${role})`);

    res.status(201).json({
      token,
      user: sanitizeFaculty(hydratedUser),
      activeTerm,
    });
  } catch (err) {
    handleError(res, "Register failed", err);
  }
});

app.get("/api/auth/me", async (req, res) => {
  try {
    if (!req.user?.faculty_id) {
      return res.status(401).json({ error: "Not authenticated." });
    }
    const { data: user, error } = await supabase
      .from("faculty_records")
      .select("*")
      .eq("faculty_id", req.user.faculty_id)
      .maybeSingle();
    if (error) return handleError(res, "Auth me failed", error);
    if (!user) return res.status(401).json({ error: "Session user not found." });

    const activeTerm = await getActiveTerm();
    res.json({
      user: sanitizeFaculty(user),
      activeTerm,
    });
  } catch (err) {
    handleError(res, "Auth me failed", err);
  }
});

app.put("/api/profile", async (req, res) => {
  try {
    const targetId = req.user?.faculty_id || req.body?.facultyId || req.body?.id;
    if (!targetId) {
      return res.status(400).json({ error: "A valid faculty ID is required." });
    }

    const updates = {};
    if (req.body.name !== undefined) {
      updates.faculty_name = String(req.body.name).trim();
      updates.initials = computeInitials(updates.faculty_name);
    }
    if (req.body.email !== undefined) updates.email = String(req.body.email).trim().toLowerCase();
    if (req.body.department !== undefined) {
      updates.department = String(req.body.department).trim();
      updates.department_id = await resolveDepartmentId(updates.department);
    }
    if (req.body.rank !== undefined) updates.faculty_rank = String(req.body.rank).trim();
    if (req.body.specialization !== undefined) updates.specialization = String(req.body.specialization).trim();
    if (req.body.newPassword && String(req.body.newPassword).length >= 6) {
      updates.password_hash = hashPassword(req.body.newPassword);
    }

    const { data, error } = await supabase
      .from("faculty_records")
      .update(updates)
      .eq("faculty_id", targetId)
      .select("*")
      .maybeSingle();
    if (error) return handleError(res, "Profile update failed", error);
    if (!data) return res.status(404).json({ error: "Profile not found." });

    // Keep schedule & class instructor names synced if renamed
    if (updates.faculty_name) {
      await Promise.all([
        supabase
          .from("class_records")
          .update({ faculty_name: updates.faculty_name })
          .eq("faculty_id", targetId),
        supabase
          .from("schedule_records")
          .update({ instructor_name: updates.faculty_name })
          .eq("faculty_id", targetId),
      ]);
    }

    await createNotification({
      recipientFacultyId: targetId,
      type: "system",
      title: "Profile Updated",
      message: "Your faculty profile information has been successfully saved.",
    });
    await logAudit(req, "PROFILE_UPDATED", "faculty", targetId, `Updated profile for ${data.faculty_name}`);

    res.json({ user: sanitizeFaculty(data) });
  } catch (err) {
    handleError(res, "Profile update failed", err);
  }
});

// ============================================================================
// DEPARTMENTS (Multi-Department Management)
// ============================================================================

app.get("/api/departments", async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("departments")
      .select("*")
      .order("name", { ascending: true });
    if (error) return handleError(res, "Loading departments failed", error);
    res.json(data || []);
  } catch (err) {
    handleError(res, "Loading departments failed", err);
  }
});

app.post("/api/departments", async (req, res) => {
  try {
    const code = String(req.body?.code || "").trim().toUpperCase();
    const name = String(req.body?.name || "").trim();
    if (!code || !name) {
      return res.status(400).json({ error: "Department code and name are required." });
    }
    const department_id = await nextNumericId(supabase, "departments", "department_id");
    const { data, error } = await supabase
      .from("departments")
      .insert({
        department_id,
        code,
        name,
        chair_name: String(req.body?.chair_name || "").trim(),
        description: String(req.body?.description || "").trim(),
        status: req.body?.status || "Active",
      })
      .select("*")
      .single();
    if (error) return handleError(res, "Creating department failed", error);
    await logAudit(req, "DEPARTMENT_CREATED", "department", data.department_id, `Added department ${data.name} (${data.code})`);
    res.status(201).json(data);
  } catch (err) {
    handleError(res, "Creating department failed", err);
  }
});

app.put("/api/departments/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const updates = {};
    if (req.body.code !== undefined) updates.code = String(req.body.code).trim().toUpperCase();
    if (req.body.name !== undefined) updates.name = String(req.body.name).trim();
    if (req.body.chair_name !== undefined) updates.chair_name = String(req.body.chair_name).trim();
    if (req.body.description !== undefined) updates.description = String(req.body.description).trim();
    if (req.body.status !== undefined) updates.status = req.body.status;

    const { data, error } = await supabase
      .from("departments")
      .update(updates)
      .eq("department_id", id)
      .select("*")
      .maybeSingle();
    if (error) return handleError(res, "Updating department failed", error);
    if (!data) return res.status(404).json({ error: "Department not found." });
    await logAudit(req, "DEPARTMENT_UPDATED", "department", id, `Updated department ${data.name}`);
    res.json(data);
  } catch (err) {
    handleError(res, "Updating department failed", err);
  }
});

app.delete("/api/departments/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { data, error } = await supabase
      .from("departments")
      .delete()
      .eq("department_id", id)
      .select("department_id,name")
      .maybeSingle();
    if (error) return handleError(res, "Deleting department failed", error);
    if (!data) return res.status(404).json({ error: "Department not found." });
    await logAudit(req, "DEPARTMENT_DELETED", "department", id, `Removed department ${data.name}`);
    res.json({ success: true });
  } catch (err) {
    handleError(res, "Deleting department failed", err);
  }
});

// ============================================================================
// ACADEMIC TERMS
// ============================================================================

app.get("/api/academicTerms", async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("academicterm_records")
      .select("*")
      .order("term_id", { ascending: true });
    if (error) return handleError(res, "Loading academic terms failed", error);
    res.json(data || []);
  } catch (err) {
    handleError(res, "Loading academic terms failed", err);
  }
});

app.post("/api/academicTerms", async (req, res) => {
  try {
    const school_year = String(req.body?.school_year || "").trim();
    const semester = String(req.body?.semester || "").trim();
    if (!school_year || !semester) {
      return res.status(400).json({ error: "School year and semester are required." });
    }
    const term_label =
      String(req.body?.term_label || "").trim() || `AY ${school_year} · ${semester}`;
    const term_status = req.body?.term_status || "Upcoming";

    if (term_status === "Active") {
      await supabase
        .from("academicterm_records")
        .update({ term_status: "Archived" })
        .eq("term_status", "Active");
    }

    const term_id = await nextNumericId(supabase, "academicterm_records", "term_id");
    const { data, error } = await supabase
      .from("academicterm_records")
      .insert({
        term_id,
        school_year,
        semester,
        term_label,
        start_date: req.body?.start_date || null,
        end_date: req.body?.end_date || null,
        term_status,
      })
      .select("*")
      .single();
    if (error) return handleError(res, "Creating academic term failed", error);
    await logAudit(req, "TERM_CREATED", "academic_term", data.term_id, `Created ${data.term_label}`);
    res.status(201).json(data);
  } catch (err) {
    handleError(res, "Creating academic term failed", err);
  }
});

app.put("/api/academicTerms/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const updates = {};
    if (req.body.school_year !== undefined) updates.school_year = String(req.body.school_year).trim();
    if (req.body.semester !== undefined) updates.semester = String(req.body.semester).trim();
    if (req.body.term_label !== undefined) updates.term_label = String(req.body.term_label).trim();
    if (req.body.start_date !== undefined) updates.start_date = req.body.start_date || null;
    if (req.body.end_date !== undefined) updates.end_date = req.body.end_date || null;
    if (req.body.term_status !== undefined) updates.term_status = req.body.term_status;

    if (updates.term_status === "Active") {
      await supabase
        .from("academicterm_records")
        .update({ term_status: "Archived" })
        .eq("term_status", "Active")
        .neq("term_id", id);
    }

    const { data, error } = await supabase
      .from("academicterm_records")
      .update(updates)
      .eq("term_id", id)
      .select("*")
      .maybeSingle();
    if (error) return handleError(res, "Updating academic term failed", error);
    if (!data) return res.status(404).json({ error: "Academic term not found." });
    await logAudit(req, "TERM_UPDATED", "academic_term", id, `Updated ${data.term_label}`);
    res.json(data);
  } catch (err) {
    handleError(res, "Updating academic term failed", err);
  }
});

app.post("/api/academicTerms/:id/activate", async (req, res) => {
  try {
    const id = Number(req.params.id);
    await supabase
      .from("academicterm_records")
      .update({ term_status: "Archived" })
      .eq("term_status", "Active")
      .neq("term_id", id);

    const { data, error } = await supabase
      .from("academicterm_records")
      .update({ term_status: "Active" })
      .eq("term_id", id)
      .select("*")
      .maybeSingle();
    if (error) return handleError(res, "Activating term failed", error);
    if (!data) return res.status(404).json({ error: "Academic term not found." });

    await syncTermAudit(supabase, id);
    await logAudit(req, "TERM_ACTIVATED", "academic_term", id, `Activated ${data.term_label}`);
    res.json(data);
  } catch (err) {
    handleError(res, "Activating term failed", err);
  }
});

app.delete("/api/academicTerms/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { data, error } = await supabase
      .from("academicterm_records")
      .delete()
      .eq("term_id", id)
      .select("term_id,term_label")
      .maybeSingle();
    if (error) return handleError(res, "Deleting term failed", error);
    if (!data) return res.status(404).json({ error: "Academic term not found." });
    await logAudit(req, "TERM_DELETED", "academic_term", id, `Deleted ${data.term_label}`);
    res.json({ success: true });
  } catch (err) {
    handleError(res, "Deleting term failed", err);
  }
});

// ============================================================================
// FACULTY MANAGEMENT
// ============================================================================

app.get("/api/faculty", async (req, res) => {
  try {
    let query = supabase.from("faculty_records").select("*").order("faculty_name", { ascending: true });
    if (req.query.department && req.query.department !== "All") {
      query = query.eq("department", req.query.department);
    }
    const { data, error } = await query;
    if (error) return handleError(res, "Loading faculty failed", error);
    res.json((data || []).map(sanitizeFaculty));
  } catch (err) {
    handleError(res, "Loading faculty failed", err);
  }
});

app.post("/api/faculty", async (req, res) => {
  try {
    const id = String(req.body?.id || req.body?.facultyId || "").trim().toUpperCase();
    const name = String(req.body?.name || "").trim();
    if (!id || !name) {
      return res.status(400).json({ error: "Faculty ID and full name are required." });
    }
    const employment = req.body?.employment === "Part-Time" ? "Part-Time" : "Full-Time";
    const facultyType =
      req.body?.facultyType ||
      (req.body?.role === "chair"
        ? "chair"
        : employment === "Part-Time"
          ? "part-time"
          : "full-time");
    const role = req.body?.role || (facultyType === "chair" ? "chair" : "faculty");
    const department = String(req.body?.department || "Computer Studies").trim();
    const departmentId = await resolveDepartmentId(department);
    const email =
      String(req.body?.email || "").trim().toLowerCase() ||
      `${id.toLowerCase()}@usc.edu.ph`;

    const record = {
      faculty_id: id,
      faculty_name: name,
      email,
      password_hash: hashPassword(req.body?.password || "password123"),
      role,
      department_id: departmentId,
      department,
      faculty_rank: String(req.body?.rank || "Instructor I").trim(),
      specialization: String(req.body?.specialization || "").trim(),
      employment,
      faculty_type: facultyType,
      units: Number(req.body?.units ?? 0),
      max_units: Number(req.body?.max_units ?? (employment === "Part-Time" ? 12 : 24)),
      status: req.body?.status || "Active",
      initials: computeInitials(name),
      hue: (id.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0) * 37) % 360,
      subjects: Array.isArray(req.body?.subjects) ? req.body.subjects : [],
    };

    const { data, error } = await supabase
      .from("faculty_records")
      .insert(record)
      .select("*")
      .single();
    if (error) return handleError(res, "Creating faculty failed", error);

    await saveFacultyAvailabilitySafe({
      faculty_id: data.faculty_id,
      faculty_type: facultyType,
      am_available: true,
      pm_available: true,
      available_days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      preferred_am_hours: [],
      preferred_pm_hours: [],
    });

    await logAudit(req, "FACULTY_CREATED", "faculty", data.faculty_id, `Added faculty ${data.faculty_name}`);
    res.status(201).json(sanitizeFaculty(data));
  } catch (err) {
    handleError(res, "Creating faculty failed", err);
  }
});

app.put("/api/faculty/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const updates = {};
    if (req.body.name !== undefined) {
      updates.faculty_name = String(req.body.name).trim();
      updates.initials = computeInitials(updates.faculty_name);
    }
    if (req.body.rank !== undefined) updates.faculty_rank = String(req.body.rank).trim();
    if (req.body.department !== undefined) {
      updates.department = String(req.body.department).trim();
      updates.department_id = await resolveDepartmentId(updates.department);
    }
    if (req.body.email !== undefined) updates.email = String(req.body.email).trim().toLowerCase();
    if (req.body.specialization !== undefined) updates.specialization = String(req.body.specialization).trim();
    if (req.body.units !== undefined) updates.units = Number(req.body.units);
    if (req.body.max_units !== undefined) updates.max_units = Number(req.body.max_units);
    if (req.body.status !== undefined) updates.status = req.body.status;
    if (req.body.employment !== undefined) {
      updates.employment = req.body.employment;
      if (!req.body.facultyType) {
        updates.faculty_type =
          req.body.employment === "Part-Time" ? "part-time" : "full-time";
      }
    }
    if (req.body.facultyType !== undefined) {
      updates.faculty_type = req.body.facultyType;
      updates.role = req.body.facultyType === "chair" ? "chair" : "faculty";
    }

    const { data, error } = await supabase
      .from("faculty_records")
      .update(updates)
      .eq("faculty_id", id)
      .select("*")
      .maybeSingle();
    if (error) return handleError(res, "Updating faculty failed", error);
    if (!data) return res.status(404).json({ error: "Faculty record not found." });

    if (updates.faculty_name) {
      await Promise.all([
        supabase
          .from("class_records")
          .update({ faculty_name: updates.faculty_name })
          .eq("faculty_id", id),
        supabase
          .from("schedule_records")
          .update({ instructor_name: updates.faculty_name })
          .eq("faculty_id", id),
      ]);
    }

    await logAudit(req, "FACULTY_UPDATED", "faculty", id, `Updated faculty ${data.faculty_name}`);
    res.json(sanitizeFaculty(data));
  } catch (err) {
    handleError(res, "Updating faculty failed", err);
  }
});

app.post("/api/faculty/:id/assign-schedule", async (req, res) => {
  try {
    const facultyId = req.params.id;
    const { data: fac, error: facErr } = await supabase
      .from("faculty_records")
      .select("*")
      .eq("faculty_id", facultyId)
      .maybeSingle();
    if (facErr) return handleError(res, "Finding faculty failed", facErr);
    if (!fac) return res.status(404).json({ error: "Faculty member not found." });

    const activeTerm = await getActiveTerm(req.body?.term_id);
    const termId = activeTerm?.term_id ?? 2;

    const courseCode = String(req.body?.course_code || "").trim().toUpperCase();
    const section = String(req.body?.section || "").trim();
    const day = String(req.body?.day || "Mon");
    const startHour = Number(req.body?.start_hour ?? req.body?.startHour);
    const endHour = Number(req.body?.end_hour ?? req.body?.endHour);
    if (!courseCode || !section || !Number.isFinite(startHour) || !Number.isFinite(endHour) || endHour <= startHour) {
      return res.status(400).json({ error: "Course, section, day, and valid start/end hours are required." });
    }

    const { data: course } = await supabase
      .from("course_records")
      .select("*")
      .eq("course_code", courseCode)
      .maybeSingle();

    let room = null;
    if (req.body?.room && req.body.room !== "Auto" && req.body.room !== "Unassigned") {
      const r = await supabase
        .from("room_records")
        .select("*")
        .ilike("room_name", req.body.room)
        .limit(1)
        .maybeSingle();
      room = r.data;
    }
    if (!room) {
      const smart = await findSmartRooms(supabase, { termId, day, startHour, endHour });
      const chosen =
        smart.find((r) => r.freeAtSlot && inferRoomDepartment({ room_code: r.id, building: r.building }) === fac.department) ||
        smart.find((r) => r.freeAtSlot) ||
        smart[0];
      if (chosen) room = { room_id: chosen.room_id, room_name: chosen.name };
    }

    const class_id = await nextNumericId(supabase, "class_records", "class_id");
    const display_id = `CLS-${String(class_id).padStart(3, "0")}`;
    const programCode = section.split(/\s+/)[0] || "PROG";
    const yearLevel = Math.min(6, Math.max(1, Number(section.match(/\d+/)?.[0] || 1)));
    const scheduleText = formatHourRange(day, startHour, endHour);

    const { data: cls, error: clsErr } = await supabase
      .from("class_records")
      .insert({
        class_id,
        display_id,
        term_id: termId,
        course_id: course?.course_id ?? null,
        course_code: course?.course_code || courseCode,
        class_name: course?.course_name || req.body?.class_name || courseCode,
        program_code: programCode,
        program_name: `${programCode} Program`,
        year_level: yearLevel,
        section,
        department: course?.department || fac.department,
        faculty_id: fac.faculty_id,
        faculty_name: fac.faculty_name,
        room_id: room?.room_id ?? null,
        room_name: room?.room_name || "Unassigned",
        schedule_text: scheduleText,
        student_count: Number(req.body?.students ?? 35),
        units: Number(course?.units ?? req.body?.units ?? 3),
        course_type: course?.course_type || "Lec",
        hours: endHour - startHour,
        description: course?.description || "",
        class_status: "Scheduled",
      })
      .select("*")
      .single();
    if (clsErr) return handleError(res, "Assigning class failed", clsErr);

    const timeSlotId = await ensureTimeSlot(supabase, day, startHour, endHour);
    const schedule_id = await nextNumericId(supabase, "schedule_records", "schedule_id");
    const confirmed =
      req.body?.confirmed !== undefined
        ? Boolean(req.body.confirmed)
        : String(req.body?.status || "").toLowerCase() === "confirmed";

    const { data: sched, error: schedErr } = await supabase
      .from("schedule_records")
      .insert({
        schedule_id,
        schedule_code: `SCH-${String(schedule_id).padStart(3, "0")}`,
        term_id: termId,
        class_id: cls.class_id,
        course_id: cls.course_id,
        faculty_id: fac.faculty_id,
        room_id: room?.room_id ?? null,
        time_slot_id: timeSlotId,
        course_code: cls.course_code,
        class_name: cls.class_name,
        section: cls.section,
        instructor_name: fac.faculty_name,
        room_name: room?.room_name || "Unassigned",
        department: cls.department,
        day,
        start_hour: startHour,
        end_hour: endHour,
        color_index: schedule_id % 10,
        confirmed,
        conflict: false,
        schedule_status: confirmed ? "Confirmed" : "Draft",
      })
      .select("*")
      .single();
    if (schedErr) return handleError(res, "Assigning schedule failed", schedErr);

    const conflicts = await syncTermAudit(supabase, termId);
    const { data: refreshedSched } = await supabase
      .from("schedule_records")
      .select("*")
      .eq("schedule_id", sched.schedule_id)
      .single();

    await createNotification({
      recipientFacultyId: fac.faculty_id,
      type: refreshedSched?.conflict ? "conflict" : "schedule",
      title: "New Course & Schedule Assigned",
      message: `You have been assigned ${cls.course_code} (${cls.section}) on ${scheduleText} in ${sched.room_name}.`,
      relatedScheduleId: sched.schedule_id,
    });
    await logAudit(
      req,
      "FACULTY_SCHEDULE_ASSIGNED",
      "schedule",
      sched.schedule_code,
      `Assigned ${cls.course_code} (${cls.section}) to ${fac.faculty_name} at ${scheduleText} in ${sched.room_name}`,
    );

    res.status(201).json({
      message: `Assigned ${cls.course_code} (${cls.section}) to ${fac.faculty_name} on ${scheduleText} in ${sched.room_name}`,
      classRecord: mapClass(cls),
      schedule: mapSchedule(refreshedSched || sched),
      hasConflict: Boolean(refreshedSched?.conflict),
      activeConflicts: conflicts.filter((c) => !c.resolved).length,
    });
  } catch (err) {
    handleError(res, "Assigning faculty schedule failed", err);
  }
});

app.delete("/api/faculty/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const { data, error } = await supabase
      .from("faculty_records")
      .delete()
      .eq("faculty_id", id)
      .select("faculty_id,faculty_name")
      .maybeSingle();
    if (error) return handleError(res, "Deleting faculty failed", error);
    if (!data) return res.status(404).json({ error: "Faculty record not found." });
    await logAudit(req, "FACULTY_DELETED", "faculty", id, `Removed faculty ${data.faculty_name}`);
    res.json({ success: true });
  } catch (err) {
    handleError(res, "Deleting faculty failed", err);
  }
});

// ============================================================================
// FACULTY AVAILABILITY & PREFERENCES (with backward-compatible alias)
// ============================================================================

async function listAvailability(_req, res) {
  try {
    const { data, error } = await supabase
      .from("faculty_availability")
      .select("*")
      .order("faculty_id", { ascending: true });
    if (error) return handleError(res, "Loading availability failed", error);
    res.json(data || []);
  } catch (err) {
    handleError(res, "Loading availability failed", err);
  }
}

async function saveAvailability(req, res) {
  try {
    const faculty_id = String(req.params.id || req.body?.faculty_id || req.user?.faculty_id || "").trim();
    if (!faculty_id) {
      return res.status(400).json({ error: "faculty_id is required." });
    }

    const payload = {
      faculty_id,
      faculty_type: req.body?.faculty_type || "full-time",
      am_available: req.body?.am_available !== undefined ? Boolean(req.body.am_available) : true,
      pm_available: req.body?.pm_available !== undefined ? Boolean(req.body.pm_available) : true,
      available_days: Array.isArray(req.body?.available_days) ? req.body.available_days : [],
      preferred_am_hours: Array.isArray(req.body?.preferred_am_hours) ? req.body.preferred_am_hours : [],
      preferred_pm_hours: Array.isArray(req.body?.preferred_pm_hours) ? req.body.preferred_pm_hours : [],
      notes: String(req.body?.notes || "").trim(),
    };

    const data = await saveFacultyAvailabilitySafe(payload);

    // Re-run active term audit so preference conflicts update immediately!
    const activeTerm = await getActiveTerm();
    if (activeTerm) {
      await syncTermAudit(supabase, activeTerm.term_id);
    }

    await createNotification({
      recipientFacultyId: faculty_id,
      type: "system",
      title: "Teaching Availability Updated",
      message: "Your teaching availability and preferred hours were saved and synced with schedule conflict checking.",
    });
    await logAudit(req, "AVAILABILITY_UPDATED", "faculty_availability", faculty_id, `Updated availability preferences for ${faculty_id}`);

    res.status(200).json(data);
  } catch (err) {
    handleError(res, "Saving availability failed", err);
  }
}

app.get("/api/faculty_availability", listAvailability);
app.post("/api/faculty_availability", saveAvailability);
app.put("/api/faculty_availability/:id", saveAvailability);
app.get("/api/availability_preferences", listAvailability);
app.post("/api/availability_preferences", saveAvailability);
app.put("/api/availability_preferences/:id", saveAvailability);

// ============================================================================
// COURSE MANAGEMENT
// ============================================================================

app.get("/api/courses", async (req, res) => {
  try {
    let query = supabase
      .from("course_records")
      .select("*")
      .order("course_code", { ascending: true });
    if (req.query.department && req.query.department !== "All") {
      query = query.eq("department", req.query.department);
    }
    const { data, error } = await query;
    if (error) return handleError(res, "Loading courses failed", error);
    res.json((data || []).map(mapCourse));
  } catch (err) {
    handleError(res, "Loading courses failed", err);
  }
});

app.post("/api/courses", async (req, res) => {
  try {
    const code = String(req.body?.code || "").trim().toUpperCase();
    const name = String(req.body?.name || "").trim();
    if (!code || !name) {
      return res.status(400).json({ error: "Course code and name are required." });
    }
    const courseType = req.body?.type === "Lab" ? "Lab" : "Lec";
    const department = String(req.body?.department || "Computer Science").trim();
    const departmentId = await resolveDepartmentId(department);

    const course_id = await nextNumericId(supabase, "course_records", "course_id");
    const { data, error } = await supabase
      .from("course_records")
      .insert({
        course_id,
        course_code: code,
        course_name: name,
        units: Number(req.body?.units ?? 3),
        hours: Number(req.body?.hours ?? (courseType === "Lab" ? 3 : 2)),
        course_type: courseType,
        department_id: departmentId,
        department,
        prerequisites: String(req.body?.prerequisites || "None").trim() || "None",
        description: String(req.body?.description || "").trim(),
        status: req.body?.status || "Active",
      })
      .select("*")
      .single();
    if (error) return handleError(res, "Creating course failed", error);
    await logAudit(req, "COURSE_CREATED", "course", data.course_code, `Created course ${data.course_code} - ${data.course_name}`);
    res.status(201).json(mapCourse(data));
  } catch (err) {
    handleError(res, "Creating course failed", err);
  }
});

app.put("/api/courses/:code", async (req, res) => {
  try {
    const codeParam = req.params.code;
    const updates = {};
    if (req.body.code !== undefined) updates.course_code = String(req.body.code).trim().toUpperCase();
    if (req.body.name !== undefined) updates.course_name = String(req.body.name).trim();
    if (req.body.units !== undefined) updates.units = Number(req.body.units);
    if (req.body.type !== undefined) {
      updates.course_type = req.body.type === "Lab" ? "Lab" : "Lec";
      if (req.body.hours === undefined) updates.hours = updates.course_type === "Lab" ? 3 : 2;
    }
    if (req.body.hours !== undefined) updates.hours = Number(req.body.hours);
    if (req.body.department !== undefined) {
      updates.department = String(req.body.department).trim();
      updates.department_id = await resolveDepartmentId(updates.department);
    }
    if (req.body.prerequisites !== undefined) updates.prerequisites = String(req.body.prerequisites).trim() || "None";
    if (req.body.description !== undefined) updates.description = String(req.body.description).trim();
    if (req.body.status !== undefined) updates.status = req.body.status;

    const { data, error } = await supabase
      .from("course_records")
      .update(updates)
      .eq("course_code", codeParam)
      .select("*")
      .maybeSingle();
    if (error) return handleError(res, "Updating course failed", error);
    if (!data) return res.status(404).json({ error: "Course not found." });

    await logAudit(req, "COURSE_UPDATED", "course", data.course_code, `Updated course ${data.course_code}`);
    res.json(mapCourse(data));
  } catch (err) {
    handleError(res, "Updating course failed", err);
  }
});

app.delete("/api/courses/:code", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("course_records")
      .delete()
      .eq("course_code", req.params.code)
      .select("course_code")
      .maybeSingle();
    if (error) return handleError(res, "Deleting course failed", error);
    if (!data) return res.status(404).json({ error: "Course not found." });
    await logAudit(req, "COURSE_DELETED", "course", data.course_code, `Deleted course ${data.course_code}`);
    res.json({ success: true });
  } catch (err) {
    handleError(res, "Deleting course failed", err);
  }
});

// ============================================================================
// ROOM MANAGEMENT
// ============================================================================

app.get("/api/rooms", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("room_records")
      .select("*")
      .order("room_name", { ascending: true });
    if (error) return handleError(res, "Loading rooms failed", error);
    const mapped = (data || []).map(mapRoom);
    const filtered =
      req.query.department && req.query.department !== "All"
        ? mapped.filter((r) => r.department === req.query.department)
        : mapped;
    res.json(filtered);
  } catch (err) {
    handleError(res, "Loading rooms failed", err);
  }
});

app.post("/api/rooms", async (req, res) => {
  try {
    const code = String(req.body?.id || req.body?.room_code || "").trim().toUpperCase();
    const name = String(req.body?.name || "").trim();
    if (!code || !name) {
      return res.status(400).json({ error: "Room ID and name are required." });
    }
    const building = String(req.body?.building || "Main Building").trim();
    const floor = String(req.body?.floor || "1st Floor").trim();
    const department = String(req.body?.department || "").trim();
    const location = department
      ? `${building} · ${floor} | ${department}`
      : `${building} · ${floor}`;

    const room_id = await nextNumericId(supabase, "room_records", "room_id");
    const { data, error } = await supabase
      .from("room_records")
      .insert({
        room_id,
        room_code: code,
        room_name: name,
        building,
        floor,
        location,
        room_type: String(req.body?.type || "Lecture Room").trim(),
        capacity: Number(req.body?.capacity ?? 40),
        equipment: String(req.body?.equipment || "").trim(),
        status: req.body?.status || "Available",
      })
      .select("*")
      .single();
    if (error) return handleError(res, "Creating room failed", error);
    await logAudit(req, "ROOM_CREATED", "room", data.room_code, `Added room ${data.room_name} (${data.room_code})`);
    res.status(201).json(mapRoom(data));
  } catch (err) {
    handleError(res, "Creating room failed", err);
  }
});

app.put("/api/rooms/:id", async (req, res) => {
  try {
    const codeParam = req.params.id;
    const updates = {};
    if (req.body.id !== undefined) updates.room_code = String(req.body.id).trim().toUpperCase();
    if (req.body.name !== undefined) updates.room_name = String(req.body.name).trim();
    if (req.body.building !== undefined) updates.building = String(req.body.building).trim();
    if (req.body.floor !== undefined) updates.floor = String(req.body.floor).trim();
    if (updates.building || updates.floor || req.body.department !== undefined) {
      const b = updates.building || req.body.building || "";
      const fl = updates.floor || req.body.floor || "";
      const dept = String(req.body.department || "").trim();
      updates.location = dept ? `${b} · ${fl} | ${dept}` : `${b} · ${fl}`.trim();
    }
    if (req.body.type !== undefined) updates.room_type = String(req.body.type).trim();
    if (req.body.capacity !== undefined) updates.capacity = Number(req.body.capacity);
    if (req.body.equipment !== undefined) updates.equipment = String(req.body.equipment).trim();
    if (req.body.status !== undefined) updates.status = req.body.status;

    const { data, error } = await supabase
      .from("room_records")
      .update(updates)
      .eq("room_code", codeParam)
      .select("*")
      .maybeSingle();
    if (error) return handleError(res, "Updating room failed", error);
    if (!data) return res.status(404).json({ error: "Room not found." });

    if (updates.room_name) {
      await Promise.all([
        supabase.from("class_records").update({ room_name: updates.room_name }).eq("room_id", data.room_id),
        supabase.from("schedule_records").update({ room_name: updates.room_name }).eq("room_id", data.room_id),
      ]);
    }

    // Re-audit active term (e.g., if room status changed to Maintenance)
    const activeTerm = await getActiveTerm();
    if (activeTerm) await syncTermAudit(supabase, activeTerm.term_id);

    await logAudit(req, "ROOM_UPDATED", "room", data.room_code, `Updated room ${data.room_name} (${data.status})`);
    res.json(mapRoom(data));
  } catch (err) {
    handleError(res, "Updating room failed", err);
  }
});

app.delete("/api/rooms/:id", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("room_records")
      .delete()
      .eq("room_code", req.params.id)
      .select("room_code,room_name")
      .maybeSingle();
    if (error) return handleError(res, "Deleting room failed", error);
    if (!data) return res.status(404).json({ error: "Room not found." });

    const activeTerm = await getActiveTerm();
    if (activeTerm) await syncTermAudit(supabase, activeTerm.term_id);

    await logAudit(req, "ROOM_DELETED", "room", data.room_code, `Deleted room ${data.room_name}`);
    res.json({ success: true });
  } catch (err) {
    handleError(res, "Deleting room failed", err);
  }
});

// ============================================================================
// CLASS MANAGEMENT
// ============================================================================

async function resolveClassRelations(body) {
  const activeTerm = await getActiveTerm(body.term_id);
  const term_id = activeTerm?.term_id ?? 1;

  // Course lookup
  let course = null;
  if (body.course_id) {
    const r = await supabase.from("course_records").select("*").eq("course_id", body.course_id).maybeSingle();
    course = r.data;
  }
  if (!course && body.code) {
    const { data: courses } = await supabase.from("course_records").select("*");
    course = (courses || []).find(
      (c) => normalizeCode(c.course_code) === normalizeCode(body.code),
    );
  }

  // Faculty lookup
  let faculty = null;
  if (body.faculty_id) {
    const r = await supabase.from("faculty_records").select("*").eq("faculty_id", body.faculty_id).maybeSingle();
    faculty = r.data;
  } else if (body.faculty && body.faculty !== "Unassigned") {
    const r = await supabase.from("faculty_records").select("*").ilike("faculty_name", body.faculty).limit(1).maybeSingle();
    faculty = r.data;
  }

  // Room lookup
  let room = null;
  if (body.room_id) {
    const r = await supabase.from("room_records").select("*").eq("room_id", body.room_id).maybeSingle();
    room = r.data;
  } else if (body.room && body.room !== "Unassigned") {
    const byCode = await supabase.from("room_records").select("*").ilike("room_code", body.room).limit(1).maybeSingle();
    if (byCode.data) room = byCode.data;
    else {
      const byName = await supabase.from("room_records").select("*").ilike("room_name", body.room).limit(1).maybeSingle();
      room = byName.data;
    }
  }

  return { term_id, course, faculty, room };
}

app.get("/api/classes", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.query.term_id);
    let query = supabase
      .from("class_records")
      .select("*")
      .order("display_id", { ascending: true });

    if (req.query.all_terms !== "true" && activeTerm) {
      query = query.eq("term_id", activeTerm.term_id);
    }
    if (req.query.faculty_id) {
      query = query.eq("faculty_id", req.query.faculty_id);
    }
    if (req.query.department && req.query.department !== "All") {
      query = query.eq("department", req.query.department);
    }

    const { data, error } = await query;
    if (error) return handleError(res, "Loading classes failed", error);
    res.json((data || []).map(mapClass));
  } catch (err) {
    handleError(res, "Loading classes failed", err);
  }
});

app.post("/api/classes", async (req, res) => {
  try {
    const code = String(req.body?.code || "").trim();
    const name = String(req.body?.name || "").trim();
    const section = String(req.body?.section || "").trim();
    if (!code || !name || !section) {
      return res.status(400).json({ error: "Course code, class name, and section are required." });
    }

    const { term_id, course, faculty, room } = await resolveClassRelations(req.body);
    let display_id = String(req.body?.id || "").trim().toUpperCase();
    if (!display_id) {
      const { count } = await supabase
        .from("class_records")
        .select("*", { count: "exact", head: true });
      display_id = `CLS-${String((count || 0) + 1).padStart(3, "0")}`;
    }

    const programCode = req.body?.program_code || section.split(/\s+/)[0] || "BSCS";
    const yearLevel = Number(req.body?.year_level || section.match(/\d+/)?.[0] || 1);
    const courseType = req.body?.course_type || course?.course_type || "Lec";
    const hours = Number(req.body?.hours || course?.hours || (courseType === "Lab" ? 3 : 2));

    const class_id = await nextNumericId(supabase, "class_records", "class_id");
    const { data, error } = await supabase
      .from("class_records")
      .insert({
        class_id,
        display_id,
        term_id,
        course_id: course?.course_id ?? null,
        course_code: course?.course_code || code,
        class_name: name,
        program_code: programCode,
        program_name: req.body?.program_name || `${programCode} Program`,
        year_level: Math.min(6, Math.max(1, yearLevel)),
        section,
        department: req.body?.department || course?.department || faculty?.department || "Computer Science",
        faculty_id: faculty?.faculty_id ?? null,
        faculty_name: faculty?.faculty_name || req.body?.faculty || "Unassigned",
        room_id: room?.room_id ?? null,
        room_name: room?.room_name || req.body?.room || "Unassigned",
        schedule_text: String(req.body?.schedule || "Not scheduled").trim() || "Not scheduled",
        student_count: Number(req.body?.students ?? 30),
        units: Number(req.body?.units ?? course?.units ?? 3),
        course_type: courseType,
        hours,
        description: String(req.body?.description || course?.description || "").trim(),
        class_status: req.body?.status || "Unassigned",
      })
      .select("*")
      .single();
    if (error) return handleError(res, "Creating class failed", error);

    await syncTermAudit(supabase, term_id);
    await logAudit(req, "CLASS_CREATED", "class", data.display_id, `Created class ${data.course_code} (${data.section})`);
    res.status(201).json(mapClass(data));
  } catch (err) {
    handleError(res, "Creating class failed", err);
  }
});

app.put("/api/classes/:id", async (req, res) => {
  try {
    const displayId = req.params.id;
    const { data: existing, error: findErr } = await supabase
      .from("class_records")
      .select("*")
      .eq("display_id", displayId)
      .maybeSingle();
    if (findErr) return handleError(res, "Finding class failed", findErr);
    if (!existing) return res.status(404).json({ error: "Class not found." });

    const { term_id, course, faculty, room } = await resolveClassRelations({
      ...req.body,
      term_id: req.body.term_id ?? existing.term_id,
    });

    const updates = {
      course_id: course?.course_id ?? existing.course_id,
      course_code: req.body.code !== undefined ? String(req.body.code).trim() : existing.course_code,
      class_name: req.body.name !== undefined ? String(req.body.name).trim() : existing.class_name,
      section: req.body.section !== undefined ? String(req.body.section).trim() : existing.section,
      department: req.body.department ?? course?.department ?? existing.department,
      faculty_id: req.body.faculty === "Unassigned" ? null : faculty?.faculty_id ?? existing.faculty_id,
      faculty_name:
        req.body.faculty === "Unassigned"
          ? "Unassigned"
          : faculty?.faculty_name || req.body.faculty || existing.faculty_name,
      room_id: req.body.room === "Unassigned" ? null : room?.room_id ?? existing.room_id,
      room_name:
        req.body.room === "Unassigned"
          ? "Unassigned"
          : room?.room_name || req.body.room || existing.room_name,
      schedule_text: req.body.schedule !== undefined ? String(req.body.schedule).trim() : existing.schedule_text,
      student_count: req.body.students !== undefined ? Number(req.body.students) : existing.student_count,
      units: req.body.units !== undefined ? Number(req.body.units) : existing.units,
      course_type: req.body.course_type || course?.course_type || existing.course_type,
      hours: req.body.hours !== undefined ? Number(req.body.hours) : existing.hours,
      description: req.body.description !== undefined ? String(req.body.description).trim() : existing.description,
      class_status: req.body.status || existing.class_status,
    };

    const { data, error } = await supabase
      .from("class_records")
      .update(updates)
      .eq("class_id", existing.class_id)
      .select("*")
      .single();
    if (error) return handleError(res, "Updating class failed", error);

    // Sync any linked plotted schedules with updated class faculty/room/section
    await supabase
      .from("schedule_records")
      .update({
        course_code: data.course_code,
        class_name: data.class_name,
        section: data.section,
        department: data.department,
        faculty_id: data.faculty_id,
        instructor_name: data.faculty_name,
        ...(data.room_id ? { room_id: data.room_id, room_name: data.room_name } : {}),
      })
      .eq("class_id", existing.class_id);

    await syncTermAudit(supabase, term_id);
    await logAudit(req, "CLASS_UPDATED", "class", data.display_id, `Updated class ${data.course_code} (${data.section})`);
    res.json(mapClass(data));
  } catch (err) {
    handleError(res, "Updating class failed", err);
  }
});

app.delete("/api/classes/:id", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("class_records")
      .delete()
      .eq("display_id", req.params.id)
      .select("class_id,display_id,term_id,course_code,section")
      .maybeSingle();
    if (error) return handleError(res, "Deleting class failed", error);
    if (!data) return res.status(404).json({ error: "Class not found." });

    if (data.term_id) await syncTermAudit(supabase, data.term_id);
    await logAudit(req, "CLASS_DELETED", "class", data.display_id, `Deleted class ${data.course_code} (${data.section})`);
    res.json({ success: true });
  } catch (err) {
    handleError(res, "Deleting class failed", err);
  }
});

// ============================================================================
// SCHEDULES (Single Source of Truth for Class Plotter, Matrix, Dashboard)
// ============================================================================

app.get("/api/schedules/smart-rooms", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.query.term_id);
    const day = String(req.query.day || "Mon");
    const startHour = Number(req.query.start_hour ?? 8);
    const endHour = Number(req.query.end_hour ?? startHour + 2);
    const excludeScheduleId = req.query.exclude_id || null;

    const rooms = await findSmartRooms(supabase, {
      termId: activeTerm?.term_id ?? 1,
      day,
      startHour,
      endHour,
      excludeScheduleId,
    });
    res.json(rooms);
  } catch (err) {
    handleError(res, "Smart room suggestions failed", err);
  }
});

app.get("/api/schedules", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.query.term_id);
    let query = supabase
      .from("schedule_records")
      .select("*")
      .order("day", { ascending: true })
      .order("start_hour", { ascending: true });

    if (req.query.all_terms !== "true" && activeTerm) {
      query = query.eq("term_id", activeTerm.term_id);
    }
    if (req.query.faculty_id) {
      query = query.eq("faculty_id", req.query.faculty_id);
    }
    if (req.query.department && req.query.department !== "All") {
      query = query.eq("department", req.query.department);
    }
    if (req.query.department && req.query.department !== "All") {
      query = query.eq("department", req.query.department);
    }

    const { data, error } = await query;
    if (error) return handleError(res, "Loading schedules failed", error);
    res.json((data || []).map(mapSchedule));
  } catch (err) {
    handleError(res, "Loading schedules failed", err);
  }
});

app.post("/api/schedules", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.body?.term_id);
    const termId = activeTerm?.term_id ?? 1;
    const day = String(req.body?.day || "Mon");
    const startHour = Number(req.body?.start_hour);
    const endHour = Number(req.body?.end_hour);

    if (!Number.isFinite(startHour) || !Number.isFinite(endHour) || endHour <= startHour) {
      return res.status(400).json({ error: "Valid start_hour and end_hour are required." });
    }

    // Resolve class_record if provided
    let cls = null;
    if (req.body?.class_id) {
      const col = typeof req.body.class_id === "number" ? "class_id" : "display_id";
      const r = await supabase.from("class_records").select("*").eq(col, req.body.class_id).maybeSingle();
      cls = r.data;
    }

    // Resolve course
    let course = null;
    const targetCourseCode = req.body?.course_code || cls?.course_code;
    if (req.body?.course_id || cls?.course_id) {
      const r = await supabase
        .from("course_records")
        .select("*")
        .eq("course_id", req.body?.course_id || cls?.course_id)
        .maybeSingle();
      course = r.data;
    } else if (targetCourseCode) {
      const { data: courses } = await supabase.from("course_records").select("*");
      course = (courses || []).find((c) => normalizeCode(c.course_code) === normalizeCode(targetCourseCode));
    }

    // Resolve faculty
    let faculty = null;
    const targetFacId = req.body?.faculty_id || cls?.faculty_id;
    const targetInstructor = req.body?.instructor || cls?.faculty_name;
    if (targetFacId) {
      const r = await supabase.from("faculty_records").select("*").eq("faculty_id", targetFacId).maybeSingle();
      faculty = r.data;
    } else if (targetInstructor && targetInstructor !== "Unassigned") {
      const r = await supabase.from("faculty_records").select("*").ilike("faculty_name", targetInstructor).limit(1).maybeSingle();
      faculty = r.data;
    }

    // Resolve room (or automatically pick the best free room at that slot!)
    let room = null;
    if (req.body?.room_id) {
      const r = await supabase.from("room_records").select("*").eq("room_id", req.body.room_id).maybeSingle();
      room = r.data;
    } else if (req.body?.room && req.body.room !== "Auto" && req.body.room !== "Unassigned") {
      const byName = await supabase.from("room_records").select("*").ilike("room_name", req.body.room).limit(1).maybeSingle();
      if (byName.data) room = byName.data;
      else {
        const byCode = await supabase.from("room_records").select("*").ilike("room_code", req.body.room).limit(1).maybeSingle();
        room = byCode.data;
      }
    }
    if (!room) {
      const smart = await findSmartRooms(supabase, { termId, day, startHour, endHour });
      const chosen = smart.find((r) => r.freeAtSlot) || smart[0];
      if (chosen) {
        room = { room_id: chosen.room_id, room_name: chosen.name };
      }
    }

    const timeSlotId = await ensureTimeSlot(supabase, day, startHour, endHour);
    const scheduleCode = String(req.body?.id || `SCH-${Date.now().toString().slice(-6)}`).trim();
    const confirmed = Boolean(req.body?.confirmed);

    const schedule_id = await nextNumericId(supabase, "schedule_records", "schedule_id");
    const insertRow = {
      schedule_id,
      schedule_code: scheduleCode,
      term_id: termId,
      class_id: cls?.class_id ?? null,
      course_id: course?.course_id ?? null,
      faculty_id: faculty?.faculty_id ?? null,
      room_id: room?.room_id ?? null,
      time_slot_id: timeSlotId,
      course_code: course?.course_code || targetCourseCode || "COURSE",
      class_name: req.body?.class_name || cls?.class_name || course?.course_name || "",
      section: req.body?.section || cls?.section || "",
      instructor_name: faculty?.faculty_name || targetInstructor || "Unassigned",
      room_name: room?.room_name || req.body?.room || "Unassigned",
      department:
        req.body?.department || cls?.department || course?.department || faculty?.department || "Computer Science",
      day,
      start_hour: startHour,
      end_hour: endHour,
      color_index: Number(req.body?.color_index ?? 0),
      confirmed,
      conflict: false,
      schedule_status: confirmed ? "Confirmed" : "Draft",
    };

    const { data: created, error } = await supabase
      .from("schedule_records")
      .insert(insertRow)
      .select("*")
      .single();
    if (error) return handleError(res, "Creating schedule failed", error);

    // Sync linked class_records -> mark Scheduled + update schedule_text, room, faculty
    if (cls?.class_id) {
      await supabase
        .from("class_records")
        .update({
          class_status: "Scheduled",
          room_id: created.room_id,
          room_name: created.room_name,
          faculty_id: created.faculty_id,
          faculty_name: created.instructor_name,
          schedule_text: formatHourRange(day, startHour, endHour),
        })
        .eq("class_id", cls.class_id);
    }

    // Run live conflict audit
    const conflicts = await syncTermAudit(supabase, termId);
    const { data: refreshed } = await supabase
      .from("schedule_records")
      .select("*")
      .eq("schedule_id", created.schedule_id)
      .single();

    if (created.faculty_id) {
      await createNotification({
        recipientFacultyId: created.faculty_id,
        type: refreshed?.conflict ? "conflict" : "schedule",
        title: refreshed?.conflict ? "Schedule Plotted with Conflict" : "New Class Scheduled",
        message: `${created.course_code} (${created.section}) has been plotted on ${formatHourRange(day, startHour, endHour)} in ${created.room_name}.`,
        relatedScheduleId: created.schedule_id,
      });
    }

    await logAudit(
      req,
      "SCHEDULE_PLOTTED",
      "schedule",
      created.schedule_code,
      `Plotted ${created.course_code} (${created.section}) at ${formatHourRange(day, startHour, endHour)} in ${created.room_name}`,
    );

    res.status(201).json({
      ...mapSchedule(refreshed || created),
      activeConflicts: conflicts.filter((c) => !c.resolved).length,
    });
  } catch (err) {
    handleError(res, "Creating schedule failed", err);
  }
});

app.put("/api/schedules/:id", async (req, res) => {
  try {
    const idParam = req.params.id;
    const { data: existing, error: findErr } = await supabase
      .from("schedule_records")
      .select("*")
      .eq("schedule_code", idParam)
      .maybeSingle();
    if (findErr) return handleError(res, "Finding schedule failed", findErr);
    if (!existing) return res.status(404).json({ error: "Schedule record not found." });

    const day = req.body.day ?? existing.day;
    const startHour = req.body.start_hour !== undefined ? Number(req.body.start_hour) : existing.start_hour;
    const endHour = req.body.end_hour !== undefined ? Number(req.body.end_hour) : existing.end_hour;

    if (endHour <= startHour) {
      return res.status(400).json({ error: "End hour must be after start hour." });
    }

    const updates = { day, start_hour: startHour, end_hour: endHour };

    if (day !== existing.day || startHour !== existing.start_hour || endHour !== existing.end_hour) {
      updates.time_slot_id = await ensureTimeSlot(supabase, day, startHour, endHour);
    }

    if (req.body.room !== undefined || req.body.room_id !== undefined) {
      let room = null;
      if (req.body.room_id) {
        const r = await supabase.from("room_records").select("*").eq("room_id", req.body.room_id).maybeSingle();
        room = r.data;
      } else if (req.body.room) {
        const r = await supabase.from("room_records").select("*").ilike("room_name", req.body.room).limit(1).maybeSingle();
        room = r.data;
      }
      updates.room_id = room?.room_id ?? existing.room_id;
      updates.room_name = room?.room_name || req.body.room || existing.room_name;
    }

    if (req.body.instructor !== undefined || req.body.faculty_id !== undefined) {
      let fac = null;
      if (req.body.faculty_id) {
        const r = await supabase.from("faculty_records").select("*").eq("faculty_id", req.body.faculty_id).maybeSingle();
        fac = r.data;
      } else if (req.body.instructor) {
        const r = await supabase.from("faculty_records").select("*").ilike("faculty_name", req.body.instructor).limit(1).maybeSingle();
        fac = r.data;
      }
      updates.faculty_id = fac?.faculty_id ?? existing.faculty_id;
      updates.instructor_name = fac?.faculty_name || req.body.instructor || existing.instructor_name;
    }

    if (req.body.confirmed !== undefined) {
      updates.confirmed = Boolean(req.body.confirmed);
      if (existing.schedule_status !== "Published") {
        updates.schedule_status = updates.confirmed ? "Confirmed" : "Draft";
      }
    }
    if (req.body.section !== undefined) updates.section = req.body.section;
    if (req.body.department !== undefined) updates.department = req.body.department;
    if (req.body.color_index !== undefined) updates.color_index = Number(req.body.color_index);

    const { data: updated, error } = await supabase
      .from("schedule_records")
      .update(updates)
      .eq("schedule_id", existing.schedule_id)
      .select("*")
      .single();
    if (error) return handleError(res, "Updating schedule failed", error);

    if (existing.class_id) {
      await supabase
        .from("class_records")
        .update({
          room_id: updated.room_id,
          room_name: updated.room_name,
          faculty_id: updated.faculty_id,
          faculty_name: updated.instructor_name,
          schedule_text: formatHourRange(updated.day, updated.start_hour, updated.end_hour),
        })
        .eq("class_id", existing.class_id);
    }

    await syncTermAudit(supabase, existing.term_id);
    const { data: refreshed } = await supabase
      .from("schedule_records")
      .select("*")
      .eq("schedule_id", existing.schedule_id)
      .single();

    if (
      updated.faculty_id &&
      (updated.room_name !== existing.room_name ||
        updated.day !== existing.day ||
        updated.start_hour !== existing.start_hour)
    ) {
      await createNotification({
        recipientFacultyId: updated.faculty_id,
        type: "schedule",
        title: "Schedule Updated",
        message: `${updated.course_code} (${updated.section}) is now set for ${formatHourRange(updated.day, updated.start_hour, updated.end_hour)} in ${updated.room_name}.`,
        relatedScheduleId: updated.schedule_id,
      });
    }

    await logAudit(
      req,
      "SCHEDULE_UPDATED",
      "schedule",
      updated.schedule_code,
      `Updated ${updated.course_code} (${updated.section}): ${formatHourRange(updated.day, updated.start_hour, updated.end_hour)}, ${updated.room_name}`,
    );

    res.json(mapSchedule(refreshed || updated));
  } catch (err) {
    handleError(res, "Updating schedule failed", err);
  }
});

app.delete("/api/schedules/:id", async (req, res) => {
  try {
    const { data: existing, error: findErr } = await supabase
      .from("schedule_records")
      .select("*")
      .eq("schedule_code", req.params.id)
      .maybeSingle();
    if (findErr) return handleError(res, "Finding schedule failed", findErr);
    if (!existing) return res.status(404).json({ error: "Schedule block not found." });

    const { error } = await supabase
      .from("schedule_records")
      .delete()
      .eq("schedule_id", existing.schedule_id);
    if (error) return handleError(res, "Deleting schedule failed", error);

    // If linked class has no other schedules left, mark it back as Unassigned so it reappears in drawer
    if (existing.class_id) {
      const { count } = await supabase
        .from("schedule_records")
        .select("*", { count: "exact", head: true })
        .eq("class_id", existing.class_id);
      if (!count) {
        await supabase
          .from("class_records")
          .update({
            class_status: "Unassigned",
            room_id: null,
            room_name: "Unassigned",
            schedule_text: "Not scheduled",
          })
          .eq("class_id", existing.class_id);
      }
    }

    await syncTermAudit(supabase, existing.term_id);
    await logAudit(req, "SCHEDULE_REMOVED", "schedule", existing.schedule_code, `Unplotted ${existing.course_code} (${existing.section})`);
    res.json({ success: true });
  } catch (err) {
    handleError(res, "Deleting schedule failed", err);
  }
});

// ============================================================================
// CONFLICT CHECKING & WORKLOAD AUDIT
// ============================================================================

app.get("/api/conflicts", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.query.term_id);
    if (!activeTerm) return res.json([]);

    const conflicts = await syncTermAudit(supabase, activeTerm.term_id);
    const [schedulesRes, roomsRes, facultyRes, availRes] = await Promise.all([
      supabase.from("schedule_records").select("*").eq("term_id", activeTerm.term_id),
      supabase.from("room_records").select("*"),
      supabase.from("faculty_records").select("*"),
      supabase.from("faculty_availability").select("*"),
    ]);

    const allSchedules = schedulesRes.data || [];
    const schedById = new Map(allSchedules.map((s) => [Number(s.schedule_id), s]));
    const context = {
      schedules: allSchedules,
      rooms: roomsRes.data || [],
      faculty: facultyRes.data || [],
      availabilities: availRes.data || [],
    };

    const mapped = conflicts.map((c) => {
      const primary = c.schedule_id ? schedById.get(Number(c.schedule_id)) : null;
      const related = c.related_schedule_id ? schedById.get(Number(c.related_schedule_id)) : null;
      const recommendation = c.resolved
        ? null
        : buildConflictRecommendation(c, context);

      return {
        ...mapConflict(c),
        department: primary?.department || related?.department || "",
        recommendation,
        schedule: primary
          ? {
              schedule_id: primary.schedule_id,
              id: primary.schedule_code,
              course_code: primary.course_code,
              section: primary.section,
              department: primary.department,
              instructor: primary.instructor_name,
              room: primary.room_name,
              day: primary.day,
              start_hour: primary.start_hour,
              end_hour: primary.end_hour,
            }
          : null,
        relatedSchedule: related
          ? {
              schedule_id: related.schedule_id,
              id: related.schedule_code,
              course_code: related.course_code,
              section: related.section,
              department: related.department,
              instructor: related.instructor_name,
              room: related.room_name,
              day: related.day,
              start_hour: related.start_hour,
              end_hour: related.end_hour,
            }
          : null,
      };
    });

    let result = mapped;
    if (req.query.department && req.query.department !== "All") {
      result = result.filter(
        (c) =>
          !c.department ||
          c.department === req.query.department ||
          c.schedule?.department === req.query.department ||
          c.relatedSchedule?.department === req.query.department,
      );
    }
    if (req.query.schedule_code) {
      result = result.filter(
        (c) =>
          c.schedule?.id === req.query.schedule_code ||
          c.relatedSchedule?.id === req.query.schedule_code,
      );
    }

    res.json(result);
  } catch (err) {
    handleError(res, "Loading conflicts failed", err);
  }
});

app.post("/api/conflicts/auto-resolve-all", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.body?.term_id || req.query.term_id);
    if (!activeTerm) return res.status(400).json({ error: "No active term found." });

    const department = req.body?.department;
    const initial = await syncTermAudit(supabase, activeTerm.term_id);
    const { data: scheds } = await supabase
      .from("schedule_records")
      .select("schedule_id,department")
      .eq("term_id", activeTerm.term_id);
    const deptBySched = new Map((scheds || []).map((s) => [Number(s.schedule_id), s.department]));

    const unresolved = initial.filter((c) => {
      if (c.resolved) return false;
      if (department && department !== "All") {
        const d1 = c.schedule_id ? deptBySched.get(Number(c.schedule_id)) : null;
        const d2 = c.related_schedule_id ? deptBySched.get(Number(c.related_schedule_id)) : null;
        if (d1 && d1 !== department && d2 !== department) return false;
      }
      return true;
    });

    const applied = [];
    for (const item of unresolved) {
      const result = await applyConflictRecommendation(supabase, item.conflict_id);
      if (result.found) {
        applied.push({ conflict_id: item.conflict_id, category: item.category, message: result.message });
      }
    }

    await logAudit(
      req,
      "CONFLICTS_AUTO_RESOLVED_ALL",
      "academic_term",
      activeTerm.term_id,
      `Auto-resolved ${applied.length} conflicts using recommended solutions`,
    );

    res.json({
      resolvedCount: applied.length,
      resolutions: applied,
    });
  } catch (err) {
    handleError(res, "Auto-resolve all failed", err);
  }
});

app.post("/api/conflicts/audit", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.body?.term_id || req.query.term_id);
    if (!activeTerm) {
      return res.status(400).json({ error: "No active academic term found." });
    }
    const conflicts = await syncTermAudit(supabase, activeTerm.term_id);
    const { data: faculty } = await supabase
      .from("faculty_records")
      .select("*")
      .neq("role", "chair")
      .order("faculty_name", { ascending: true });

    await logAudit(
      req,
      "CONFLICT_AUDIT_RUN",
      "academic_term",
      activeTerm.term_id,
      `Audit completed: ${conflicts.filter((c) => !c.resolved && c.conflict_type === "hard").length} hard, ${conflicts.filter((c) => !c.resolved && c.conflict_type === "soft").length} soft conflicts`,
    );

    res.json({
      term: activeTerm,
      conflicts: conflicts.map(mapConflict),
      workloads: (faculty || []).map(sanitizeFaculty),
    });
  } catch (err) {
    handleError(res, "Conflict audit failed", err);
  }
});

app.post("/api/conflicts/:id/auto-resolve", async (req, res) => {
  try {
    const conflictId = Number(req.params.id);
    const result = await autoResolveConflict(supabase, conflictId);
    if (!result.found) return res.status(404).json({ error: "Conflict not found." });

    await logAudit(req, "CONFLICT_AUTO_RESOLVED", "conflict", conflictId, result.message);
    if (result.schedule?.faculty_id) {
      await createNotification({
        recipientFacultyId: result.schedule.faculty_id,
        type: "schedule",
        title: "Scheduling Conflict Resolved",
        message: result.message,
        relatedScheduleId: result.schedule.schedule_id,
      });
    }
    res.json(result);
  } catch (err) {
    handleError(res, "Auto-resolve failed", err);
  }
});

app.post("/api/conflicts/swap", async (req, res) => {
  try {
    const { schedule_code, day, start_hour, end_hour, room, instructor } = req.body || {};
    if (!schedule_code) {
      return res.status(400).json({ error: "schedule_code is required." });
    }

    const { data: existing, error: findErr } = await supabase
      .from("schedule_records")
      .select("*")
      .eq("schedule_code", schedule_code)
      .maybeSingle();
    if (findErr) return handleError(res, "Swap lookup failed", findErr);
    if (!existing) return res.status(404).json({ error: "Schedule not found." });

    const nextDay = day || existing.day;
    const nextStart = start_hour !== undefined ? Number(start_hour) : existing.start_hour;
    const nextEnd = end_hour !== undefined ? Number(end_hour) : existing.end_hour;
    if (nextEnd <= nextStart) {
      return res.status(400).json({ error: "End hour must be after start hour." });
    }

    const timeSlotId = await ensureTimeSlot(supabase, nextDay, nextStart, nextEnd);
    let roomId = existing.room_id;
    let roomName = existing.room_name;
    if (room) {
      const r = await supabase.from("room_records").select("*").ilike("room_name", room).limit(1).maybeSingle();
      if (r.data) {
        roomId = r.data.room_id;
        roomName = r.data.room_name;
      }
    }

    let facultyId = existing.faculty_id;
    let instructorName = existing.instructor_name;
    if (instructor) {
      const f = await supabase.from("faculty_records").select("*").ilike("faculty_name", instructor).limit(1).maybeSingle();
      if (f.data) {
        facultyId = f.data.faculty_id;
        instructorName = f.data.faculty_name;
      }
    }

    const { data: updated, error: updErr } = await supabase
      .from("schedule_records")
      .update({
        day: nextDay,
        start_hour: nextStart,
        end_hour: nextEnd,
        time_slot_id: timeSlotId,
        room_id: roomId,
        room_name: roomName,
        faculty_id: facultyId,
        instructor_name: instructorName,
      })
      .eq("schedule_id", existing.schedule_id)
      .select("*")
      .single();
    if (updErr) return handleError(res, "Swap update failed", updErr);

    if (existing.class_id) {
      await supabase
        .from("class_records")
        .update({
          room_id: roomId,
          room_name: roomName,
          faculty_id: facultyId,
          faculty_name: instructorName,
          schedule_text: formatHourRange(nextDay, nextStart, nextEnd),
        })
        .eq("class_id", existing.class_id);
    }

    const conflicts = await syncTermAudit(supabase, existing.term_id);
    if (facultyId) {
      await createNotification({
        recipientFacultyId: facultyId,
        type: "schedule",
        title: "Class Slot Rescheduled",
        message: `${updated.course_code} (${updated.section}) was moved to ${formatHourRange(nextDay, nextStart, nextEnd)} in ${roomName}.`,
        relatedScheduleId: updated.schedule_id,
      });
    }
    await logAudit(req, "SCHEDULE_SWAPPED", "schedule", updated.schedule_code, `Moved ${updated.course_code} to ${formatHourRange(nextDay, nextStart, nextEnd)} (${roomName})`);

    res.json({
      schedule: mapSchedule(updated),
      remainingHardConflicts: conflicts.filter((c) => !c.resolved && c.conflict_type === "hard").length,
    });
  } catch (err) {
    handleError(res, "Swap failed", err);
  }
});

app.put("/api/conflicts/:id", async (req, res) => {
  try {
    const conflictId = Number(req.params.id);
    const resolved = Boolean(req.body?.resolved);
    const { data, error } = await supabase
      .from("schedule_conflicts")
      .update({
        resolved,
        resolution_note: req.body?.resolution_note || (resolved ? "Resolved by Department Chairperson" : ""),
        resolved_at: resolved ? new Date().toISOString() : null,
      })
      .eq("conflict_id", conflictId)
      .select("*")
      .maybeSingle();
    if (error) return handleError(res, "Updating conflict failed", error);
    if (!data) return res.status(404).json({ error: "Conflict not found." });

    await syncTermAudit(supabase, data.term_id);
    await logAudit(req, resolved ? "CONFLICT_RESOLVED" : "CONFLICT_REOPENED", "conflict", conflictId, data.title);
    res.json(mapConflict(data));
  } catch (err) {
    handleError(res, "Updating conflict failed", err);
  }
});

app.get("/api/faculty_workloads", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.query.term_id);
    if (activeTerm) await syncTermAudit(supabase, activeTerm.term_id);

    const { data, error } = await supabase
      .from("faculty_records")
      .select("*")
      .neq("role", "chair")
      .order("faculty_name", { ascending: true });
    if (error) return handleError(res, "Loading workloads failed", error);
    const filtered =
      req.query.department && req.query.department !== "All"
        ? (data || []).filter((f) => f.department === req.query.department)
        : data || [];
    res.json(filtered.map(sanitizeFaculty));
  } catch (err) {
    handleError(res, "Loading workloads failed", err);
  }
});

// ============================================================================
// PUBLISHED SCHEDULES
// ============================================================================

app.get("/api/publishedSchedules", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.query.term_id);
    let query = supabase
      .from("published_schedule")
      .select("*")
      .eq("publication_status", "Published")
      .order("published_id", { ascending: true });

    if (activeTerm && req.query.all_terms !== "true") {
      query = query.eq("term_id", activeTerm.term_id);
    }

    const { data: publications, error } = await query;
    if (error) return handleError(res, "Loading published schedules failed", error);
    if (!publications?.length) return res.json([]);

    const scheduleIds = publications.map((p) => p.schedule_id);
    const { data: schedules, error: sErr } = await supabase
      .from("schedule_records")
      .select("*")
      .in("schedule_id", scheduleIds);
    if (sErr) return handleError(res, "Loading published details failed", sErr);

    const schedById = new Map((schedules || []).map((s) => [Number(s.schedule_id), s]));
    const rows = publications.flatMap((pub) => {
      const s = schedById.get(Number(pub.schedule_id));
      if (!s) return [];
      return [
        {
          id: pub.published_id,
          schedule_id: s.schedule_id,
          schedule_code: s.schedule_code,
          code: s.course_code,
          course: s.class_name,
          section: s.section,
          department: s.department,
          instructor: s.instructor_name,
          faculty_id: s.faculty_id,
          day: s.day,
          start_hour: s.start_hour,
          end_hour: s.end_hour,
          schedule: formatHourRange(s.day, s.start_hour, s.end_hour),
          room: s.room_name,
          status: pub.publication_status,
          publication_date: pub.publication_date,
          notes: pub.notes || "",
        },
      ];
    });

    const filteredRows =
      req.query.department && req.query.department !== "All"
        ? rows.filter((row) => row.department === req.query.department)
        : rows;

    res.json(filteredRows);
  } catch (err) {
    handleError(res, "Loading published schedules failed", err);
  }
});

app.post("/api/publishedSchedules", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.body?.term_id);
    if (!activeTerm) return res.status(400).json({ error: "No academic term found." });
    const termId = activeTerm.term_id;

    const courseCode = String(req.body?.course_code || "").trim().toUpperCase();
    const section = String(req.body?.section || "").trim();
    const day = String(req.body?.day || "Mon");
    const startHour = Number(req.body?.start_hour ?? req.body?.startHour);
    const endHour = Number(req.body?.end_hour ?? req.body?.endHour);
    if (!courseCode || !section || !Number.isFinite(startHour) || !Number.isFinite(endHour) || endHour <= startHour) {
      return res.status(400).json({ error: "Course, section, day, and valid start/end hours are required." });
    }

    const { data: course } = await supabase
      .from("course_records")
      .select("*")
      .eq("course_code", courseCode)
      .maybeSingle();

    let fac = null;
    if (req.body?.faculty_id) {
      const f = await supabase.from("faculty_records").select("*").eq("faculty_id", req.body.faculty_id).maybeSingle();
      fac = f.data;
    } else if (req.body?.instructor) {
      const f = await supabase.from("faculty_records").select("*").ilike("faculty_name", req.body.instructor).limit(1).maybeSingle();
      fac = f.data;
    }

    const department =
      String(req.body?.department || "").trim() ||
      course?.department ||
      fac?.department ||
      "College of Computer Studies";

    let room = null;
    if (req.body?.room && req.body.room !== "Auto" && req.body.room !== "Unassigned") {
      const r = await supabase.from("room_records").select("*").ilike("room_name", req.body.room).limit(1).maybeSingle();
      room = r.data;
    }
    if (!room) {
      const smart = await findSmartRooms(supabase, { termId, day, startHour, endHour });
      const chosen =
        smart.find((r) => r.freeAtSlot && inferRoomDepartment({ room_code: r.id, building: r.building }) === department) ||
        smart.find((r) => r.freeAtSlot) ||
        smart[0];
      if (chosen) room = { room_id: chosen.room_id, room_name: chosen.name };
    }

    const class_id = await nextNumericId(supabase, "class_records", "class_id");
    const display_id = `CLS-${String(class_id).padStart(4, "0")}`;
    const programCode = section.split(/\s+/)[0] || "PROG";
    const yearLevel = Math.min(6, Math.max(1, Number(section.match(/\d+/)?.[0] || 1)));
    const scheduleText = formatHourRange(day, startHour, endHour);

    const { data: cls, error: clsErr } = await supabase
      .from("class_records")
      .insert({
        class_id,
        display_id,
        term_id: termId,
        course_id: course?.course_id ?? null,
        course_code: course?.course_code || courseCode,
        class_name: course?.course_name || req.body?.course_name || courseCode,
        program_code: programCode,
        program_name: `${programCode} Program`,
        year_level: yearLevel,
        section,
        department,
        faculty_id: fac?.faculty_id ?? null,
        faculty_name: fac?.faculty_name || req.body?.instructor || "Unassigned",
        room_id: room?.room_id ?? null,
        room_name: room?.room_name || "Unassigned",
        schedule_text: scheduleText,
        student_count: Number(req.body?.students ?? 35),
        units: Number(course?.units ?? 3),
        course_type: course?.course_type || "Lec",
        hours: endHour - startHour,
        description: course?.description || "",
        class_status: "Scheduled",
      })
      .select("*")
      .single();
    if (clsErr) return handleError(res, "Creating published class failed", clsErr);

    const timeSlotId = await ensureTimeSlot(supabase, day, startHour, endHour);
    const schedule_id = await nextNumericId(supabase, "schedule_records", "schedule_id");
    const { data: sched, error: sErr } = await supabase
      .from("schedule_records")
      .insert({
        schedule_id,
        schedule_code: `SCH-${String(schedule_id).padStart(4, "0")}`,
        term_id: termId,
        class_id: cls.class_id,
        course_id: cls.course_id,
        faculty_id: cls.faculty_id,
        room_id: cls.room_id,
        time_slot_id: timeSlotId,
        course_code: cls.course_code,
        class_name: cls.class_name,
        section: cls.section,
        instructor_name: cls.faculty_name,
        room_name: cls.room_name,
        department,
        day,
        start_hour: startHour,
        end_hour: endHour,
        color_index: schedule_id % 10,
        confirmed: true,
        conflict: false,
        schedule_status: "Published",
      })
      .select("*")
      .single();
    if (sErr) return handleError(res, "Creating published schedule failed", sErr);

    const published_id = await nextNumericId(supabase, "published_schedule", "published_id");
    const notes = String(req.body?.notes || `Directly published by Department Chairperson · ${activeTerm.term_label}`).trim();
    const { data: pub, error: pErr } = await supabase
      .from("published_schedule")
      .insert({
        published_id,
        schedule_id: sched.schedule_id,
        term_id: termId,
        published_by: req.user?.faculty_id || "CHAIR-001",
        publication_date: new Date().toISOString(),
        publication_status: "Published",
        notes,
      })
      .select("*")
      .single();
    if (pErr) return handleError(res, "Saving published entry failed", pErr);

    await syncTermAudit(supabase, termId);
    const { data: refreshed } = await supabase
      .from("schedule_records")
      .select("conflict")
      .eq("schedule_id", sched.schedule_id)
      .maybeSingle();

    if (fac?.faculty_id) {
      await createNotification({
        recipientFacultyId: fac.faculty_id,
        type: refreshed?.conflict ? "conflict" : "schedule",
        title: "New Published Class Schedule",
        message: `${cls.course_code} (${section}) has been published on ${scheduleText} in ${cls.room_name} (${activeTerm.term_label}).`,
        relatedScheduleId: sched.schedule_id,
      });
    }

    await logAudit(
      req,
      "PUBLISHED_SCHEDULE_ADDED",
      "published",
      pub.published_id,
      `Added published ${cls.course_code} (${section}) on ${scheduleText} in ${cls.room_name}`,
    );

    res.status(201).json({
      id: pub.published_id,
      schedule_id: sched.schedule_id,
      schedule_code: sched.schedule_code,
      code: sched.course_code,
      course: sched.class_name,
      section: sched.section,
      department: sched.department,
      instructor: sched.instructor_name,
      faculty_id: sched.faculty_id,
      day: sched.day,
      start_hour: sched.start_hour,
      end_hour: sched.end_hour,
      schedule: scheduleText,
      room: sched.room_name,
      status: pub.publication_status,
      publication_date: pub.publication_date,
      notes: pub.notes,
      conflict: Boolean(refreshed?.conflict),
    });
  } catch (err) {
    handleError(res, "Adding published schedule failed", err);
  }
});

app.post("/api/publishedSchedules/publish", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.body?.term_id);
    if (!activeTerm) return res.status(400).json({ error: "No active academic term found." });

    await syncTermAudit(supabase, activeTerm.term_id);

    let query = supabase
      .from("schedule_records")
      .select("*")
      .eq("term_id", activeTerm.term_id)
      .eq("confirmed", true);

    if (req.body?.department && req.body.department !== "All") {
      query = query.eq("department", req.body.department);
    }

    if (Array.isArray(req.body?.schedule_ids) && req.body.schedule_ids.length > 0) {
      query = query.in("schedule_id", req.body.schedule_ids);
    }

    const { data: confirmedSchedules, error } = await query;
    if (error) return handleError(res, "Fetching confirmed schedules failed", error);

    const eligible = (confirmedSchedules || []).filter((s) => !s.conflict);
    const skippedConflicts = (confirmedSchedules || []).length - eligible.length;

    if (eligible.length === 0) {
      return res.status(400).json({
        error:
          skippedConflicts > 0
            ? "All confirmed schedules currently have unresolved conflicts. Resolve conflicts before publishing."
            : "No confirmed schedules are ready to publish. Confirm draft blocks in Class Scheduling first.",
      });
    }

    const { data: existingPubs, error: epErr } = await supabase
      .from("published_schedule")
      .select("published_id,schedule_id")
      .in("schedule_id", eligible.map((s) => s.schedule_id));
    if (epErr) return handleError(res, "Checking published schedules failed", epErr);

    const existingPubMap = new Map(
      (existingPubs || []).map((p) => [Number(p.schedule_id), p.published_id]),
    );
    const pubDate = new Date().toISOString();
    const pubNotes = String(req.body?.notes || `Official release for ${activeTerm.term_label}`);
    const pubBy = req.user?.faculty_id || "CHAIR-001";

    let nextPubId = await nextNumericId(supabase, "published_schedule", "published_id");
    const toInsertPubs = [];
    const toUpdatePubs = [];
    for (const s of eligible) {
      const existingPubId = existingPubMap.get(Number(s.schedule_id));
      if (existingPubId) {
        toUpdatePubs.push(
          supabase
            .from("published_schedule")
            .update({
              published_by: pubBy,
              publication_date: pubDate,
              publication_status: "Published",
              notes: pubNotes,
            })
            .eq("published_id", existingPubId),
        );
      } else {
        toInsertPubs.push({
          published_id: nextPubId++,
          schedule_id: s.schedule_id,
          term_id: activeTerm.term_id,
          published_by: pubBy,
          publication_date: pubDate,
          publication_status: "Published",
          notes: pubNotes,
        });
      }
    }
    if (toUpdatePubs.length > 0) await Promise.all(toUpdatePubs);
    if (toInsertPubs.length > 0) {
      const { error: pubErr } = await supabase.from("published_schedule").insert(toInsertPubs);
      if (pubErr) return handleError(res, "Publishing schedules failed", pubErr);
    }

    await supabase
      .from("schedule_records")
      .update({ schedule_status: "Published" })
      .in("schedule_id", eligible.map((s) => s.schedule_id));

    await createNotification({
      recipientFacultyId: null,
      type: "schedule",
      title: "Official Schedule Published",
      message: `${eligible.length} confirmed class schedules for ${activeTerm.term_label} have been officially published.`,
    });

    await logAudit(
      req,
      "SCHEDULES_PUBLISHED",
      "published",
      `term-${activeTerm.term_id}`,
      `Published ${eligible.length} confirmed schedules (${skippedConflicts} skipped due to conflicts)`,
    );

    res.json({
      publishedCount: eligible.length,
      skippedConflicts,
      term: activeTerm,
    });
  } catch (err) {
    handleError(res, "Publishing schedules failed", err);
  }
});

app.put("/api/publishedSchedules/:id", async (req, res) => {
  try {
    const pubId = Number(req.params.id);
    const { data: pub, error: findErr } = await supabase
      .from("published_schedule")
      .select("*")
      .eq("published_id", pubId)
      .maybeSingle();
    if (findErr) return handleError(res, "Finding published schedule failed", findErr);
    if (!pub) return res.status(404).json({ error: "Published schedule entry not found." });

    const { data: existing, error: sErr } = await supabase
      .from("schedule_records")
      .select("*")
      .eq("schedule_id", pub.schedule_id)
      .maybeSingle();
    if (sErr) return handleError(res, "Finding linked schedule failed", sErr);
    if (!existing) return res.status(404).json({ error: "Linked schedule record not found." });

    const day = req.body?.day || existing.day;
    const startHour = req.body?.start_hour !== undefined ? Number(req.body.start_hour) : existing.start_hour;
    const endHour = req.body?.end_hour !== undefined ? Number(req.body.end_hour) : existing.end_hour;
    if (endHour <= startHour) {
      return res.status(400).json({ error: "End hour must be after start hour." });
    }

    const timeSlotId = await ensureTimeSlot(supabase, day, startHour, endHour);

    let roomId = existing.room_id;
    let roomName = existing.room_name;
    if (req.body?.room) {
      const r = await supabase.from("room_records").select("*").ilike("room_name", req.body.room).limit(1).maybeSingle();
      if (r.data) {
        roomId = r.data.room_id;
        roomName = r.data.room_name;
      }
    }

    let facultyId = existing.faculty_id;
    let instructorName = existing.instructor_name;
    if (req.body?.instructor) {
      const f = await supabase.from("faculty_records").select("*").ilike("faculty_name", req.body.instructor).limit(1).maybeSingle();
      if (f.data) {
        facultyId = f.data.faculty_id;
        instructorName = f.data.faculty_name;
      }
    }

    const section = req.body?.section !== undefined ? String(req.body.section).trim() : existing.section;
    const notes = req.body?.notes !== undefined ? String(req.body.notes).trim() : pub.notes;

    const { data: updatedSched, error: uErr } = await supabase
      .from("schedule_records")
      .update({
        day,
        start_hour: startHour,
        end_hour: endHour,
        time_slot_id: timeSlotId,
        room_id: roomId,
        room_name: roomName,
        faculty_id: facultyId,
        instructor_name: instructorName,
        section,
      })
      .eq("schedule_id", existing.schedule_id)
      .select("*")
      .single();
    if (uErr) return handleError(res, "Updating published schedule record failed", uErr);

    if (existing.class_id) {
      await supabase
        .from("class_records")
        .update({
          section,
          room_id: roomId,
          room_name: roomName,
          faculty_id: facultyId,
          faculty_name: instructorName,
          schedule_text: formatHourRange(day, startHour, endHour),
        })
        .eq("class_id", existing.class_id);
    }

    await supabase
      .from("published_schedule")
      .update({ notes, publication_date: new Date().toISOString() })
      .eq("published_id", pubId);

    await syncTermAudit(supabase, existing.term_id);

    if (facultyId) {
      await createNotification({
        recipientFacultyId: facultyId,
        type: "schedule",
        title: "Published Schedule Updated",
        message: `${updatedSched.course_code} (${section}) was updated by the Department Chairperson to ${formatHourRange(day, startHour, endHour)} in ${roomName}.`,
        relatedScheduleId: updatedSched.schedule_id,
      });
    }

    await logAudit(
      req,
      "PUBLISHED_SCHEDULE_EDITED",
      "published",
      pubId,
      `Edited published ${updatedSched.course_code} (${section}): ${formatHourRange(day, startHour, endHour)}, ${roomName}, ${instructorName}`,
    );

    res.json({
      id: pubId,
      schedule_id: updatedSched.schedule_id,
      code: updatedSched.course_code,
      course: updatedSched.class_name,
      section,
      department: updatedSched.department,
      instructor: instructorName,
      day,
      start_hour: startHour,
      end_hour: endHour,
      schedule: formatHourRange(day, startHour, endHour),
      room: roomName,
      status: pub.publication_status,
      notes,
    });
  } catch (err) {
    handleError(res, "Editing published schedule failed", err);
  }
});

app.delete("/api/publishedSchedules/:id", async (req, res) => {
  try {
    const pubId = Number(req.params.id);
    const { data, error } = await supabase
      .from("published_schedule")
      .delete()
      .eq("published_id", pubId)
      .select("published_id,schedule_id")
      .maybeSingle();
    if (error) return handleError(res, "Unpublishing failed", error);
    if (!data) return res.status(404).json({ error: "Published entry not found." });

    await supabase
      .from("schedule_records")
      .update({ schedule_status: "Confirmed" })
      .eq("schedule_id", data.schedule_id);

    await logAudit(req, "SCHEDULE_UNPUBLISHED", "published", pubId, `Unpublished schedule #${data.schedule_id}`);
    res.json({ success: true });
  } catch (err) {
    handleError(res, "Unpublishing failed", err);
  }
});

// ============================================================================
// NOTIFICATIONS & ANNOUNCEMENTS
// ============================================================================

app.get("/api/notifications", async (req, res) => {
  try {
    const facultyId = req.query.faculty_id || req.user?.faculty_id || null;
    let query = supabase
      .from("notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);

    if (facultyId && req.user?.role !== "chair") {
      query = query.or(`recipient_faculty_id.is.null,recipient_faculty_id.eq.${facultyId}`);
    }

    const { data, error } = await query;
    if (error) return handleError(res, "Loading notifications failed", error);
    res.json((data || []).map(mapNotification));
  } catch (err) {
    handleError(res, "Loading notifications failed", err);
  }
});

app.post("/api/notifications", async (req, res) => {
  try {
    const title = String(req.body?.title || "").trim();
    const message = String(req.body?.message || "").trim();
    if (!title || !message) {
      return res.status(400).json({ error: "Title and message are required." });
    }
    const notification_id = await nextNumericId(supabase, "notifications", "notification_id");
    const { data, error } = await supabase
      .from("notifications")
      .insert({
        notification_id,
        recipient_faculty_id: req.body?.recipient_faculty_id || null,
        type: req.body?.type || "announcement",
        title,
        message,
        related_schedule_id: req.body?.related_schedule_id || null,
        unread: true,
      })
      .select("*")
      .single();
    if (error) return handleError(res, "Creating notification failed", error);

    await logAudit(req, "ANNOUNCEMENT_POSTED", "notification", data.notification_id, `Sent "${data.title}"`);
    res.status(201).json(mapNotification(data));
  } catch (err) {
    handleError(res, "Creating notification failed", err);
  }
});

app.put("/api/notifications/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { data, error } = await supabase
      .from("notifications")
      .update({ unread: Boolean(req.body?.unread) })
      .eq("notification_id", id)
      .select("*")
      .maybeSingle();
    if (error) return handleError(res, "Updating notification failed", error);
    if (!data) return res.status(404).json({ error: "Notification not found." });
    res.json(mapNotification(data));
  } catch (err) {
    handleError(res, "Updating notification failed", err);
  }
});

app.post("/api/notifications/mark-all-read", async (req, res) => {
  try {
    const facultyId = req.body?.faculty_id || req.user?.faculty_id || null;
    let query = supabase.from("notifications").update({ unread: false }).eq("unread", true);
    if (facultyId && req.user?.role !== "chair") {
      query = query.or(`recipient_faculty_id.is.null,recipient_faculty_id.eq.${facultyId}`);
    }
    const { error } = await query;
    if (error) return handleError(res, "Mark all read failed", error);
    res.json({ success: true });
  } catch (err) {
    handleError(res, "Mark all read failed", err);
  }
});

app.delete("/api/notifications/:id", async (req, res) => {
  try {
    const { error } = await supabase
      .from("notifications")
      .delete()
      .eq("notification_id", Number(req.params.id));
    if (error) return handleError(res, "Deleting notification failed", error);
    res.json({ success: true });
  } catch (err) {
    handleError(res, "Deleting notification failed", err);
  }
});

// ============================================================================
// DASHBOARD SUMMARY & AUDIT LOGS
// ============================================================================

app.get("/api/dashboard", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.query.term_id);
    const termId = activeTerm?.term_id ?? 1;
    const role = req.query.role || req.user?.role || "faculty";
    const facultyId = req.query.faculty_id || req.user?.faculty_id || null;

    const conflicts = await syncTermAudit(supabase, termId);

    const [schedulesRes, classesRes, facultyRes, roomsRes, publishedRes, notifRes, deptRes, availRes] =
      await Promise.all([
        supabase.from("schedule_records").select("*").eq("term_id", termId),
        supabase.from("class_records").select("*").eq("term_id", termId),
        supabase.from("faculty_records").select("*").neq("role", "chair"),
        supabase.from("room_records").select("*"),
        supabase
          .from("published_schedule")
          .select("*")
          .eq("term_id", termId)
          .eq("publication_status", "Published"),
        supabase
          .from("notifications")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(20),
        supabase.from("departments").select("*").order("name", { ascending: true }),
        facultyId
          ? supabase
              .from("faculty_availability")
              .select("*")
              .eq("faculty_id", facultyId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);

    for (const r of [schedulesRes, classesRes, facultyRes, roomsRes, publishedRes, notifRes, deptRes, availRes]) {
      if (r.error) throw r.error;
    }

    const allSchedules = (schedulesRes.data || []).map(mapSchedule);
    const allClasses = (classesRes.data || []).map(mapClass);
    const allFaculty = facultyRes.data || [];
    const departmentBreakdown = (deptRes.data || []).map((dept) => ({
      code: dept.code,
      name: dept.name,
      facultyCount: allFaculty.filter((f) => f.department === dept.name).length,
      classCount: allClasses.filter((c) => c.department === dept.name).length,
      scheduledCount: allSchedules.filter((s) => s.department === dept.name).length,
      conflictCount: allSchedules.filter((s) => s.department === dept.name && s.conflict).length,
    }));
    const allNotifications = (notifRes.data || [])
      .filter(
        (n) =>
          role === "chair" ||
          !facultyId ||
          n.recipient_faculty_id === null ||
          n.recipient_faculty_id === facultyId,
      )
      .map(mapNotification);

    const userSchedules =
      role === "faculty" && facultyId
        ? allSchedules.filter((s) => s.faculty_id === facultyId)
        : allSchedules;

    const userClasses =
      role === "faculty" && facultyId
        ? allClasses.filter((c) => c.faculty_id === facultyId)
        : allClasses;

    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const todayShort = dayNames[new Date().getDay()];
    const todaySchedules = userSchedules.filter((s) => s.day === todayShort);
    const upcomingSchedules =
      todaySchedules.length > 0 ? todaySchedules : userSchedules.slice(0, 5);

    const unresolvedHard = conflicts.filter((c) => !c.resolved && c.conflict_type === "hard").length;
    const unresolvedSoft = conflicts.filter((c) => !c.resolved && c.conflict_type === "soft").length;

    res.json({
      activeTerm,
      todayLabel: todayShort === "Sun" ? "Next Teaching Day" : todayShort,
      stats: {
        todayClasses: todaySchedules.length,
        weeklyClasses: userSchedules.length,
        teachingHours: userSchedules.reduce((sum, s) => sum + (s.end_hour - s.start_hour), 0),
        unreadNotifications: allNotifications.filter((n) => n.unread).length,
        totalNotifications: allNotifications.length,
        totalFaculty: (facultyRes.data || []).length,
        totalRooms: (roomsRes.data || []).length,
        unassignedClasses: allClasses.filter((c) => c.status === "Unassigned").length,
        publishedClasses: (publishedRes.data || []).length,
        hardConflicts: unresolvedHard,
        softConflicts: unresolvedSoft,
      },
      todaySchedules: upcomingSchedules,
      classes: userClasses.slice(0, 6),
      notifications: allNotifications.slice(0, 5),
      departmentBreakdown,
      availability: availRes.data || null,
    });
  } catch (err) {
    handleError(res, "Loading dashboard failed", err);
  }
});

app.get("/api/auditLogs", async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return handleError(res, "Loading audit logs failed", error);
    res.json(data || []);
  } catch (err) {
    handleError(res, "Loading audit logs failed", err);
  }
});

// ============================================================================
// 3-YEAR HISTORICAL ARCHIVE & DRILL-DOWN / DRILL-UP EXPLORER
// ============================================================================

app.get("/api/archive/explorer", async (req, res) => {
  try {
    const deptFilter = req.query.department && req.query.department !== "All" ? String(req.query.department) : null;
    const yearFilter = req.query.school_year && req.query.school_year !== "All" ? String(req.query.school_year) : null;
    const termFilter = req.query.term_id && req.query.term_id !== "All" ? Number(req.query.term_id) : null;
    const currFilter = req.query.curriculum && req.query.curriculum !== "All" ? String(req.query.curriculum) : null;
    const buildingFilter = req.query.building && req.query.building !== "All" ? String(req.query.building) : null;
    const roomFilter = req.query.room && req.query.room !== "All" ? String(req.query.room) : null;
    const courseFilter = req.query.course_code && req.query.course_code !== "All" ? String(req.query.course_code) : null;
    const facFilter = req.query.faculty_id && req.query.faculty_id !== "All" ? String(req.query.faculty_id) : null;

    const [termsRes, schedsRes, coursesRes, roomsRes, facRes] = await Promise.all([
      supabase.from("academicterm_records").select("*").order("start_date", { ascending: false }),
      supabase.from("schedule_records").select("*").order("schedule_id", { ascending: true }),
      supabase.from("course_records").select("*").order("course_code", { ascending: true }),
      supabase.from("room_records").select("*").order("building", { ascending: true }),
      supabase.from("faculty_records").select("*").order("faculty_name", { ascending: true }),
    ]);

    for (const r of [termsRes, schedsRes, coursesRes, roomsRes, facRes]) {
      if (r.error) throw r.error;
    }

    const termById = new Map((termsRes.data || []).map((t) => [Number(t.term_id), t]));
    const courseByCode = new Map((coursesRes.data || []).map((c) => [c.course_code, c]));
    const roomById = new Map((roomsRes.data || []).map((r) => [Number(r.room_id), r]));
    const roomByName = new Map((roomsRes.data || []).map((r) => [String(r.room_name).toLowerCase(), r]));
    const facById = new Map((facRes.data || []).map((f) => [f.faculty_id, f]));

    // Build enriched 3-year master rows scoped to department (if provided)
    const enriched = (schedsRes.data || [])
      .map((s) => {
        const term = termById.get(Number(s.term_id));
        const course = courseByCode.get(s.course_code);
        const room =
          (s.room_id ? roomById.get(Number(s.room_id)) : null) ||
          roomByName.get(String(s.room_name || "").toLowerCase());
        const fac = s.faculty_id ? facById.get(s.faculty_id) : null;
        const isOldCurriculum =
          String(s.course_code || "").endsWith("-OLD") ||
          String(course?.description || "").includes("Old Curriculum") ||
          term?.school_year === "2023-2024";
        const curriculum_era = isOldCurriculum
          ? "Old Curriculum (CMO 2018)"
          : "Current Curriculum (2024-2026)";
        const curriculum_key = isOldCurriculum ? "old" : "current";
        const building = room?.building || "Main Campus";

        return {
          schedule_id: s.schedule_id,
          schedule_code: s.schedule_code,
          term_id: s.term_id,
          school_year: term?.school_year || "2025-2026",
          semester: term?.semester || "First Semester",
          term_label: term?.term_label || "AY 2025-2026",
          term_status: term?.term_status || "Active",
          curriculum_key,
          curriculum_era,
          department: s.department,
          building,
          room_code: room?.room_code || "",
          room_name: s.room_name,
          room_type: room?.room_type || "Lecture Room",
          room_capacity: room?.capacity || 40,
          course_code: s.course_code,
          course_name: s.class_name || course?.course_name || s.course_code,
          course_type: course?.course_type || "Lec",
          units: Number(course?.units ?? 3),
          course_status: course?.status || "Active",
          section: s.section,
          faculty_id: s.faculty_id || "",
          instructor_name: s.instructor_name,
          faculty_rank: fac?.faculty_rank || "Faculty",
          faculty_employment: fac?.employment || "Full-Time",
          faculty_status: fac?.status || "Active",
          day: s.day,
          start_hour: Number(s.start_hour),
          end_hour: Number(s.end_hour),
          schedule: formatHourRange(s.day, Number(s.start_hour), Number(s.end_hour)),
          schedule_status: s.schedule_status,
        };
      })
      .filter((row) => !deptFilter || row.department === deptFilter);

    // Apply hierarchical filters for drill-down records
    const filtered = enriched.filter((row) => {
      if (yearFilter && row.school_year !== yearFilter) return false;
      if (termFilter && Number(row.term_id) !== termFilter) return false;
      if (currFilter && row.curriculum_key !== currFilter) return false;
      if (buildingFilter && row.building !== buildingFilter) return false;
      if (roomFilter && row.room_name !== roomFilter) return false;
      if (courseFilter && row.course_code !== courseFilter) return false;
      if (facFilter && row.faculty_id !== facFilter) return false;
      return true;
    });

    // Helper to build facet counts cleanly
    const countBy = (list, keyFn, metaFn) => {
      const map = new Map();
      for (const item of list) {
        const k = keyFn(item);
        if (!k) continue;
        if (!map.has(k)) map.set(k, { key: k, count: 0, ...(metaFn ? metaFn(item) : {}) });
        map.get(k).count += 1;
      }
      return [...map.values()].sort((a, b) => b.count - a.count || String(a.key).localeCompare(String(b.key)));
    };

    const yearRows = enriched;
    const semRows = yearFilter ? yearRows.filter((r) => r.school_year === yearFilter) : yearRows;
    const currRows = termFilter ? semRows.filter((r) => Number(r.term_id) === termFilter) : semRows;
    const bldgRows = currFilter ? currRows.filter((r) => r.curriculum_key === currFilter) : currRows;
    const roomRows = buildingFilter ? bldgRows.filter((r) => r.building === buildingFilter) : bldgRows;

    res.json({
      totalDepartmentRecords: enriched.length,
      filteredCount: filtered.length,
      facets: {
        years: countBy(yearRows, (r) => r.school_year, (r) => ({ label: `AY ${r.school_year}` }))
          .sort((a, b) => b.key.localeCompare(a.key)),
        semesters: countBy(semRows, (r) => String(r.term_id), (r) => ({
          term_id: r.term_id,
          label: r.term_label,
          school_year: r.school_year,
          semester: r.semester,
          status: r.term_status,
        })),
        curriculums: countBy(currRows, (r) => r.curriculum_key, (r) => ({ label: r.curriculum_era })),
        buildings: countBy(bldgRows, (r) => r.building, (r) => ({
          label: r.building,
          isLegacy: r.building.includes("Old") || r.building.includes("Legacy"),
        })),
        rooms: countBy(roomRows, (r) => r.room_name, (r) => ({
          label: r.room_name,
          building: r.building,
          room_type: r.room_type,
          capacity: r.room_capacity,
        })),
        courses: countBy(filtered, (r) => r.course_code, (r) => ({
          label: `${r.course_code} · ${r.course_name}`,
          course_name: r.course_name,
          curriculum_era: r.curriculum_era,
          units: r.units,
          status: r.course_status,
        })),
        professors: countBy(filtered, (r) => r.faculty_id, (r) => ({
          label: r.instructor_name,
          rank: r.faculty_rank,
          employment: r.faculty_employment,
          status: r.faculty_status,
        })),
      },
      records: filtered,
    });
  } catch (err) {
    handleError(res, "Loading archive explorer failed", err);
  }
});

// ============================================================================
// FACULTY SCHEDULING ASSISTANT (FREE-SLOT FINDER & SCHEDULE CHANGE REQUESTS)
// ============================================================================

app.get("/api/faculty/:id/free-slots", async (req, res) => {
  try {
    const facultyId = req.params.id;
    const activeTerm = await getActiveTerm(req.query.term_id);
    const termId = activeTerm?.term_id ?? 2;
    const duration = Math.min(4, Math.max(1, Number(req.query.duration || 2)));
    const excludeCode = req.query.exclude_code ? String(req.query.exclude_code) : null;

    const [facRes, availRes, schedsRes, roomsRes] = await Promise.all([
      supabase.from("faculty_records").select("*").eq("faculty_id", facultyId).maybeSingle(),
      supabase.from("faculty_availability").select("*").eq("faculty_id", facultyId).maybeSingle(),
      supabase.from("schedule_records").select("*").eq("term_id", termId),
      supabase.from("room_records").select("*").neq("status", "Maintenance"),
    ]);

    if (facRes.error) return handleError(res, "Finding faculty failed", facRes.error);
    if (!facRes.data) return res.status(404).json({ error: "Faculty not found." });

    const fac = facRes.data;
    const avail = availRes.data;
    const allScheds = (schedsRes.data || []).filter((s) => s.schedule_code !== excludeCode);
    const deptRooms = (roomsRes.data || []).filter((r) => inferRoomDepartment(r) === fac.department);
    const rooms = deptRooms.length > 0 ? deptRooms : roomsRes.data || [];

    const dayMap = { Monday: "Mon", Tuesday: "Tue", Wednesday: "Wed", Thursday: "Thu", Friday: "Fri", Saturday: "Sat" };
    const prefDays =
      Array.isArray(avail?.available_days) && avail.available_days.length > 0
        ? avail.available_days.map((d) => dayMap[d] || d)
        : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const startHours = [7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 18];
    const suggestions = [];

    for (const day of days) {
      for (const sh of startHours) {
        const eh = sh + duration;
        if (eh > 20) continue;
        // Skip lunch break 12:00 - 13:00
        if (sh < 13 && eh > 12) continue;

        const facBusy = allScheds.some(
          (s) => s.faculty_id === facultyId && s.day === day && Number(s.start_hour) < eh && sh < Number(s.end_hour),
        );
        if (facBusy) continue;

        const freeRooms = rooms.filter(
          (r) =>
            !allScheds.some(
              (s) => Number(s.room_id) === Number(r.room_id) && s.day === day && Number(s.start_hour) < eh && sh < Number(s.end_hour),
            ),
        );
        if (freeRooms.length === 0) continue;

        const matchesDay = prefDays.includes(day);
        const matchesPeriod =
          (sh < 12 && avail?.am_available !== false) ||
          (sh >= 13 && avail?.pm_available !== false);

        suggestions.push({
          day,
          start_hour: sh,
          end_hour: eh,
          label: formatHourRange(day, sh, eh),
          matchesPreference: matchesDay && matchesPeriod,
          freeRooms: freeRooms.slice(0, 5).map((r) => ({
            room_id: r.room_id,
            name: r.room_name,
            building: r.building,
            capacity: r.capacity,
          })),
        });
      }
    }

    suggestions.sort((a, b) => Number(b.matchesPreference) - Number(a.matchesPreference));
    res.json({
      faculty_id: facultyId,
      department: fac.department,
      term_label: activeTerm?.term_label || "",
      slots: suggestions.slice(0, 24),
    });
  } catch (err) {
    handleError(res, "Computing free slots failed", err);
  }
});

app.get("/api/schedule-requests", async (req, res) => {
  try {
    const facultyId = req.query.faculty_id ? String(req.query.faculty_id) : null;
    const deptFilter = req.query.department && req.query.department !== "All" ? String(req.query.department) : null;

    const { data, error } = await supabase
      .from("audit_logs")
      .select("*")
      .eq("entity_type", "schedule_request")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) return handleError(res, "Loading schedule requests failed", error);

    const parsed = (data || [])
      .map((row) => {
        let payload = {};
        try {
          payload = JSON.parse(row.details || "{}");
        } catch {
          payload = { reason: row.details };
        }
        return {
          id: row.log_id,
          faculty_id: row.actor_id,
          faculty_name: row.actor_name,
          schedule_code: row.entity_id,
          status:
            row.action === "REQUEST_APPROVED"
              ? "Approved"
              : row.action === "REQUEST_DECLINED"
                ? "Declined"
                : "Pending",
          created_at: row.created_at,
          ...payload,
        };
      })
      .filter((r) => (!facultyId || r.faculty_id === facultyId) && (!deptFilter || r.department === deptFilter));

    res.json(parsed);
  } catch (err) {
    handleError(res, "Loading schedule requests failed", err);
  }
});

app.post("/api/schedule-requests", async (req, res) => {
  try {
    const scheduleCode = String(req.body?.schedule_code || "").trim();
    const requestedDay = String(req.body?.requested_day || "Mon");
    const requestedStart = Number(req.body?.requested_start_hour);
    const requestedEnd = Number(req.body?.requested_end_hour);
    const requestedRoom = String(req.body?.requested_room || "").trim();
    const reason = String(req.body?.reason || "").trim();

    if (!scheduleCode || !Number.isFinite(requestedStart) || !Number.isFinite(requestedEnd) || requestedEnd <= requestedStart) {
      return res.status(400).json({ error: "Schedule, day, and valid start/end hours are required." });
    }
    if (!reason) {
      return res.status(400).json({ error: "Please provide a brief reason for your schedule change request." });
    }

    const { data: sched, error: sErr } = await supabase
      .from("schedule_records")
      .select("*")
      .eq("schedule_code", scheduleCode)
      .maybeSingle();
    if (sErr) return handleError(res, "Finding schedule failed", sErr);
    if (!sched) return res.status(404).json({ error: "Schedule record not found." });

    const payload = {
      course_code: sched.course_code,
      class_name: sched.class_name,
      section: sched.section,
      department: sched.department,
      term_id: sched.term_id,
      current_day: sched.day,
      current_start_hour: Number(sched.start_hour),
      current_end_hour: Number(sched.end_hour),
      current_room: sched.room_name,
      requested_day: requestedDay,
      requested_start_hour: requestedStart,
      requested_end_hour: requestedEnd,
      requested_room: requestedRoom || sched.room_name,
      reason,
      chair_note: "",
    };

    const log_id = await nextNumericId(supabase, "audit_logs", "log_id");
    const { data: created, error } = await supabase
      .from("audit_logs")
      .insert({
        log_id,
        actor_id: req.user?.faculty_id || sched.faculty_id,
        actor_name: req.user?.name || sched.instructor_name,
        action: "REQUEST_PENDING",
        entity_type: "schedule_request",
        entity_id: sched.schedule_code,
        details: JSON.stringify(payload),
      })
      .select("*")
      .single();
    if (error) return handleError(res, "Submitting schedule request failed", error);

    // Notify department chairperson(s)
    const { data: chairs } = await supabase
      .from("faculty_records")
      .select("faculty_id")
      .eq("role", "chair")
      .eq("department", sched.department);
    for (const ch of chairs || []) {
      await createNotification({
        recipientFacultyId: ch.faculty_id,
        type: "schedule",
        title: `Schedule Change Request · ${sched.course_code} (${sched.section})`,
        message: `${req.user?.name || sched.instructor_name} requested moving ${sched.course_code} (${sched.section}) to ${formatHourRange(requestedDay, requestedStart, requestedEnd)} in ${payload.requested_room}. Reason: ${reason}`,
        relatedScheduleId: sched.schedule_id,
      });
    }

    res.status(201).json({
      id: created.log_id,
      faculty_id: created.actor_id,
      faculty_name: created.actor_name,
      schedule_code: created.entity_id,
      status: "Pending",
      created_at: created.created_at,
      ...payload,
    });
  } catch (err) {
    handleError(res, "Submitting schedule request failed", err);
  }
});

app.post("/api/schedule-requests/:id/decision", async (req, res) => {
  try {
    const logId = Number(req.params.id);
    const decision = String(req.body?.decision || "").toLowerCase();
    const chairNote = String(req.body?.chair_note || "").trim();
    if (!["approved", "declined"].includes(decision)) {
      return res.status(400).json({ error: "Decision must be 'approved' or 'declined'." });
    }

    const { data: reqRow, error: fErr } = await supabase
      .from("audit_logs")
      .select("*")
      .eq("log_id", logId)
      .eq("entity_type", "schedule_request")
      .maybeSingle();
    if (fErr) return handleError(res, "Finding schedule request failed", fErr);
    if (!reqRow) return res.status(404).json({ error: "Schedule request not found." });

    let payload = {};
    try {
      payload = JSON.parse(reqRow.details || "{}");
    } catch {
      payload = {};
    }

    if (decision === "approved") {
      const { data: sched } = await supabase
        .from("schedule_records")
        .select("*")
        .eq("schedule_code", reqRow.entity_id)
        .maybeSingle();

      if (sched) {
        const nextDay = payload.requested_day || sched.day;
        const nextStart = Number(payload.requested_start_hour ?? sched.start_hour);
        const nextEnd = Number(payload.requested_end_hour ?? sched.end_hour);
        const timeSlotId = await ensureTimeSlot(supabase, nextDay, nextStart, nextEnd);

        let roomId = sched.room_id;
        let roomName = sched.room_name;
        if (payload.requested_room) {
          const r = await supabase.from("room_records").select("*").ilike("room_name", payload.requested_room).limit(1).maybeSingle();
          if (r.data) {
            roomId = r.data.room_id;
            roomName = r.data.room_name;
          }
        }

        await supabase
          .from("schedule_records")
          .update({
            day: nextDay,
            start_hour: nextStart,
            end_hour: nextEnd,
            time_slot_id: timeSlotId,
            room_id: roomId,
            room_name: roomName,
          })
          .eq("schedule_id", sched.schedule_id);

        if (sched.class_id) {
          await supabase
            .from("class_records")
            .update({
              room_id: roomId,
              room_name: roomName,
              schedule_text: formatHourRange(nextDay, nextStart, nextEnd),
            })
            .eq("class_id", sched.class_id);
        }

        await syncTermAudit(supabase, sched.term_id);
      }
    }

    payload.chair_note = chairNote || (decision === "approved" ? "Approved and applied by Department Chairperson." : "Declined by Department Chairperson.");
    payload.decided_by = req.user?.name || "Department Chairperson";
    payload.decided_at = new Date().toISOString();

    const { error: uErr } = await supabase
      .from("audit_logs")
      .update({
        action: decision === "approved" ? "REQUEST_APPROVED" : "REQUEST_DECLINED",
        details: JSON.stringify(payload),
      })
      .eq("log_id", logId);
    if (uErr) return handleError(res, "Updating schedule request failed", uErr);

    if (reqRow.actor_id) {
      await createNotification({
        recipientFacultyId: reqRow.actor_id,
        type: "schedule",
        title: `Schedule Request ${decision === "approved" ? "Approved" : "Declined"}`,
        message:
          decision === "approved"
            ? `Your request for ${payload.course_code} (${payload.section}) to ${formatHourRange(payload.requested_day, payload.requested_start_hour, payload.requested_end_hour)} in ${payload.requested_room} has been approved and applied.`
            : `Your request for ${payload.course_code} (${payload.section}) was declined. ${payload.chair_note}`,
      });
    }

    res.json({
      id: logId,
      status: decision === "approved" ? "Approved" : "Declined",
      ...payload,
    });
  } catch (err) {
    handleError(res, "Deciding schedule request failed", err);
  }
});

// ============================================================================
// SEMESTER ROLLOVER (CLONE PREVIOUS TERM) & DRAFT AUTO-PLOT UNASSIGNED CLASSES
// ============================================================================

app.post("/api/schedules/clone-term", async (req, res) => {
  try {
    const sourceTermId = Number(req.body?.source_term_id);
    const targetTermId = Number(req.body?.target_term_id);
    const deptFilter =
      req.body?.department && req.body.department !== "All"
        ? String(req.body.department)
        : req.user?.department || null;
    const onlyPublished = Boolean(req.body?.include_only_published);

    if (!Number.isFinite(sourceTermId) || !Number.isFinite(targetTermId) || sourceTermId === targetTermId) {
      return res.status(400).json({ error: "Select two different academic terms (source and target)." });
    }

    const [srcTermRes, tgtTermRes, srcSchedsRes, tgtSchedsRes, srcClassesRes, srcPubsRes] =
      await Promise.all([
        supabase.from("academicterm_records").select("*").eq("term_id", sourceTermId).maybeSingle(),
        supabase.from("academicterm_records").select("*").eq("term_id", targetTermId).maybeSingle(),
        supabase.from("schedule_records").select("*").eq("term_id", sourceTermId),
        supabase.from("schedule_records").select("course_code,section,day,start_hour").eq("term_id", targetTermId),
        supabase.from("class_records").select("*").eq("term_id", sourceTermId),
        onlyPublished
          ? supabase.from("published_schedule").select("schedule_id").eq("term_id", sourceTermId).eq("publication_status", "Published")
          : Promise.resolve({ data: null, error: null }),
      ]);

    if (!srcTermRes.data || !tgtTermRes.data) {
      return res.status(404).json({ error: "Source or target academic term not found." });
    }

    const publishedIds = onlyPublished
      ? new Set((srcPubsRes.data || []).map((p) => Number(p.schedule_id)))
      : null;

    const srcClassById = new Map((srcClassesRes.data || []).map((c) => [Number(c.class_id), c]));
    const existingKeys = new Set(
      (tgtSchedsRes.data || []).map((s) => `${s.course_code}|${s.section}|${s.day}|${s.start_hour}`),
    );

    const candidates = (srcSchedsRes.data || []).filter((s) => {
      if (deptFilter && s.department !== deptFilter) return false;
      if (publishedIds && !publishedIds.has(Number(s.schedule_id))) return false;
      return true;
    });

    let nextClassId = await nextNumericId(supabase, "class_records", "class_id");
    let nextSchedId = await nextNumericId(supabase, "schedule_records", "schedule_id");

    const classesToInsert = [];
    const schedsToInsert = [];
    let skippedCount = 0;

    for (const s of candidates) {
      const dedupKey = `${s.course_code}|${s.section}|${s.day}|${s.start_hour}`;
      if (existingKeys.has(dedupKey)) {
        skippedCount += 1;
        continue;
      }
      existingKeys.add(dedupKey);

      const srcCls = s.class_id ? srcClassById.get(Number(s.class_id)) : null;
      const newClassId = nextClassId++;
      const newSchedId = nextSchedId++;
      const timeSlotId = await ensureTimeSlot(supabase, s.day, Number(s.start_hour), Number(s.end_hour));

      classesToInsert.push({
        class_id: newClassId,
        display_id: `CLS-${String(newClassId).padStart(4, "0")}`,
        term_id: targetTermId,
        course_id: s.course_id,
        course_code: s.course_code,
        class_name: s.class_name || srcCls?.class_name || s.course_code,
        program_code: srcCls?.program_code || (s.section.split(/\s+/)[0] || "PROG"),
        program_name: srcCls?.program_name || "Degree Program",
        year_level: srcCls?.year_level || 1,
        section: s.section,
        department: s.department,
        faculty_id: s.faculty_id,
        faculty_name: s.instructor_name,
        room_id: s.room_id,
        room_name: s.room_name,
        schedule_text: formatHourRange(s.day, Number(s.start_hour), Number(s.end_hour)),
        student_count: Number(srcCls?.student_count ?? 35),
        units: Number(srcCls?.units ?? 3),
        course_type: srcCls?.course_type || "Lec",
        hours: Math.max(1, Number(s.end_hour) - Number(s.start_hour)),
        description: srcCls?.description || "",
        class_status: "Scheduled",
      });

      schedsToInsert.push({
        schedule_id: newSchedId,
        schedule_code: `SCH-${String(newSchedId).padStart(4, "0")}`,
        term_id: targetTermId,
        class_id: newClassId,
        course_id: s.course_id,
        faculty_id: s.faculty_id,
        room_id: s.room_id,
        time_slot_id: timeSlotId,
        course_code: s.course_code,
        class_name: s.class_name,
        section: s.section,
        instructor_name: s.instructor_name,
        room_name: s.room_name,
        department: s.department,
        day: s.day,
        start_hour: Number(s.start_hour),
        end_hour: Number(s.end_hour),
        color_index: Number(s.color_index ?? newSchedId % 10),
        confirmed: false,
        conflict: false,
        schedule_status: "Draft",
      });
    }

    if (classesToInsert.length > 0) {
      const { error: cErr } = await supabase.from("class_records").insert(classesToInsert);
      if (cErr) return handleError(res, "Cloning classes failed", cErr);
      const { error: sErr } = await supabase.from("schedule_records").insert(schedsToInsert);
      if (sErr) return handleError(res, "Cloning schedules failed", sErr);
    }

    const conflicts = await syncTermAudit(supabase, targetTermId);
    const activeConflicts = conflicts.filter((c) => !c.resolved).length;

    await logAudit(
      req,
      "TERM_CLONED",
      "academic_term",
      targetTermId,
      `Cloned ${schedsToInsert.length} draft schedules from ${srcTermRes.data.term_label} to ${tgtTermRes.data.term_label}${deptFilter ? ` (${deptFilter})` : ""}`,
    );

    res.json({
      clonedCount: schedsToInsert.length,
      skippedCount,
      activeConflicts,
      clonedScheduleCodes: schedsToInsert.map((s) => s.schedule_code),
      clonedClassIds: classesToInsert.map((c) => c.display_id),
      message:
        schedsToInsert.length > 0
          ? `Cloned ${schedsToInsert.length} schedule${schedsToInsert.length === 1 ? "" : "s"} as Draft from ${srcTermRes.data.term_label} into ${tgtTermRes.data.term_label}${skippedCount > 0 ? ` (${skippedCount} duplicates skipped)` : ""}.`
          : `All ${skippedCount} matching classes from ${srcTermRes.data.term_label} already exist in ${tgtTermRes.data.term_label}.`,
    });
  } catch (err) {
    handleError(res, "Cloning term schedules failed", err);
  }
});

app.post("/api/schedules/auto-plot", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.body?.term_id);
    if (!activeTerm) return res.status(400).json({ error: "No academic term found." });
    const termId = activeTerm.term_id;
    const deptFilter =
      req.body?.department && req.body.department !== "All"
        ? String(req.body.department)
        : req.user?.department || null;

    const [unassignedRes, schedsRes, roomsRes, availRes] = await Promise.all([
      supabase
        .from("class_records")
        .select("*")
        .eq("term_id", termId)
        .eq("class_status", "Unassigned")
        .order("class_id", { ascending: true }),
      supabase.from("schedule_records").select("*").eq("term_id", termId),
      supabase.from("room_records").select("*").neq("status", "Maintenance").order("room_name", { ascending: true }),
      supabase.from("faculty_availability").select("*"),
    ]);

    const unassigned = (unassignedRes.data || []).filter(
      (c) => !deptFilter || c.department === deptFilter,
    );
    if (unassigned.length === 0) {
      return res.json({
        plottedCount: 0,
        skippedCount: 0,
        plotted: [],
        skipped: [],
        message: "No unassigned classes available to auto-plot for this department and term.",
      });
    }

    const occupied = (schedsRes.data || []).map((s) => ({
      faculty_id: s.faculty_id,
      room_id: Number(s.room_id),
      section: s.section,
      day: s.day,
      start_hour: Number(s.start_hour),
      end_hour: Number(s.end_hour),
    }));
    const allRooms = roomsRes.data || [];
    const availByFac = new Map((availRes.data || []).map((a) => [a.faculty_id, a]));
    const dayMap = { Monday: "Mon", Tuesday: "Tue", Wednesday: "Wed", Thursday: "Thu", Friday: "Fri", Saturday: "Sat" };
    const allDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const startHours = [8, 9, 10, 13, 14, 15, 16, 17, 7];

    let nextSchedId = await nextNumericId(supabase, "schedule_records", "schedule_id");
    const plotted = [];
    const skipped = [];

    for (const cls of unassigned) {
      const dur = Math.min(4, Math.max(1, Number(cls.hours || (cls.course_type === "Lab" ? 3 : 2))));
      const avail = cls.faculty_id ? availByFac.get(cls.faculty_id) : null;
      const prefDays =
        Array.isArray(avail?.available_days) && avail.available_days.length > 0
          ? avail.available_days.map((d) => dayMap[d] || d)
          : allDays;
      const orderedDays = [...prefDays, ...allDays.filter((d) => !prefDays.includes(d))];

      const deptRooms = allRooms.filter((r) => inferRoomDepartment(r) === cls.department);
      const candidateRooms = deptRooms.length > 0 ? deptRooms : allRooms;

      // Prefer lab rooms for Lab classes and lecture rooms for Lec classes
      const orderedRooms = [...candidateRooms].sort((a, b) => {
        const aIsLab = String(a.room_type || "").toLowerCase().includes("lab");
        const bIsLab = String(b.room_type || "").toLowerCase().includes("lab");
        if (cls.course_type === "Lab") return Number(bIsLab) - Number(aIsLab);
        return Number(aIsLab) - Number(bIsLab);
      });

      let chosen = null;
      for (const day of orderedDays) {
        for (const sh of startHours) {
          const eh = sh + dur;
          if (eh > 20) continue;
          // Mandatory 12:00-1:00 PM lunch break guard
          if (sh < 13 && eh > 12) continue;
          // Respect AM/PM availability preferences when set
          if (avail && sh < 12 && avail.am_available === false) continue;
          if (avail && sh >= 13 && avail.pm_available === false) continue;

          if (
            cls.faculty_id &&
            occupied.some(
              (o) => o.day === day && o.faculty_id === cls.faculty_id && o.start_hour < eh && sh < o.end_hour,
            )
          ) {
            continue;
          }
          if (
            occupied.some(
              (o) => o.day === day && o.section === cls.section && o.start_hour < eh && sh < o.end_hour,
            )
          ) {
            continue;
          }

          const freeRoom = orderedRooms.find(
            (r) =>
              !occupied.some(
                (o) => o.day === day && o.room_id === Number(r.room_id) && o.start_hour < eh && sh < o.end_hour,
              ),
          );
          if (freeRoom) {
            chosen = { day, sh, eh, room: freeRoom };
            break;
          }
        }
        if (chosen) break;
      }

      if (!chosen) {
        skipped.push({ class_id: cls.display_id, course_code: cls.course_code, section: cls.section, reason: "No conflict-free slot/room matched availability." });
        continue;
      }

      const timeSlotId = await ensureTimeSlot(supabase, chosen.day, chosen.sh, chosen.eh);
      const schedId = nextSchedId++;
      const schedCode = `SCH-${String(schedId).padStart(4, "0")}`;
      const scheduleText = formatHourRange(chosen.day, chosen.sh, chosen.eh);

      const { error: sErr } = await supabase.from("schedule_records").insert({
        schedule_id: schedId,
        schedule_code: schedCode,
        term_id: termId,
        class_id: cls.class_id,
        course_id: cls.course_id,
        faculty_id: cls.faculty_id,
        room_id: chosen.room.room_id,
        time_slot_id: timeSlotId,
        course_code: cls.course_code,
        class_name: cls.class_name,
        section: cls.section,
        instructor_name: cls.faculty_name,
        room_name: chosen.room.room_name,
        department: cls.department,
        day: chosen.day,
        start_hour: chosen.sh,
        end_hour: chosen.eh,
        color_index: schedId % 10,
        confirmed: false,
        conflict: false,
        schedule_status: "Draft",
      });
      if (sErr) {
        skipped.push({ class_id: cls.display_id, course_code: cls.course_code, section: cls.section, reason: sErr.message });
        continue;
      }

      await supabase
        .from("class_records")
        .update({
          class_status: "Scheduled",
          room_id: chosen.room.room_id,
          room_name: chosen.room.room_name,
          schedule_text: scheduleText,
        })
        .eq("class_id", cls.class_id);

      occupied.push({
        faculty_id: cls.faculty_id,
        room_id: Number(chosen.room.room_id),
        section: cls.section,
        day: chosen.day,
        start_hour: chosen.sh,
        end_hour: chosen.eh,
      });

      plotted.push({
        schedule_code: schedCode,
        course_code: cls.course_code,
        section: cls.section,
        room: chosen.room.room_name,
        schedule: scheduleText,
      });
    }

    await syncTermAudit(supabase, termId);
    await logAudit(
      req,
      "SCHEDULES_AUTO_PLOTTED",
      "academic_term",
      termId,
      `Auto-plotted ${plotted.length} unassigned classes as Draft (${skipped.length} skipped)`,
    );

    res.json({
      plottedCount: plotted.length,
      skippedCount: skipped.length,
      plotted,
      skipped,
      message:
        plotted.length > 0
          ? `Auto-plotted ${plotted.length} unassigned class${plotted.length === 1 ? "" : "es"} as Draft in conflict-free slots${skipped.length > 0 ? ` (${skipped.length} skipped)` : ""}. Review and confirm blocks when ready.`
          : "Could not find conflict-free slots for the remaining unassigned classes.",
    });
  } catch (err) {
    handleError(res, "Auto-plotting classes failed", err);
  }
});

// ============================================================================
// 3-YEAR ANALYTICS, PEAK-HOUR HEATMAP & ROOM UTILIZATION REPORT
// ============================================================================

app.get("/api/analytics/department", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.query.term_id);
    const termId = activeTerm?.term_id ?? 2;
    const deptFilter =
      req.query.department && req.query.department !== "All"
        ? String(req.query.department)
        : null;

    const [termsRes, schedsRes, coursesRes, roomsRes, facRes, conflictsRes] = await Promise.all([
      supabase.from("academicterm_records").select("*").order("start_date", { ascending: true }),
      supabase.from("schedule_records").select("*"),
      supabase.from("course_records").select("*"),
      supabase.from("room_records").select("*").order("room_name", { ascending: true }),
      supabase.from("faculty_records").select("*").neq("role", "chair").order("faculty_name", { ascending: true }),
      supabase.from("schedule_conflicts").select("*").eq("term_id", termId).eq("resolved", false),
    ]);

    for (const r of [termsRes, schedsRes, coursesRes, roomsRes, facRes, conflictsRes]) {
      if (r.error) throw r.error;
    }

    const terms = termsRes.data || [];
    const termById = new Map(terms.map((t) => [Number(t.term_id), t]));
    const courseByCode = new Map((coursesRes.data || []).map((c) => [c.course_code, c]));

    const allDeptScheds = (schedsRes.data || []).filter(
      (s) => !deptFilter || s.department === deptFilter,
    );
    const termScheds = allDeptScheds.filter((s) => Number(s.term_id) === Number(termId));

    // 1. 3-Year Academic Trend (by school_year)
    const yearMap = new Map();
    for (const s of allDeptScheds) {
      const term = termById.get(Number(s.term_id));
      const sy = term?.school_year || "2025-2026";
      const course = courseByCode.get(s.course_code);
      const isOld =
        String(s.course_code || "").endsWith("-OLD") ||
        String(course?.description || "").includes("Old Curriculum") ||
        sy === "2023-2024";
      if (!yearMap.has(sy)) {
        yearMap.set(sy, {
          school_year: sy,
          totalClasses: 0,
          totalUnits: 0,
          oldCurriculum: 0,
          currentCurriculum: 0,
          facultySet: new Set(),
          roomSet: new Set(),
        });
      }
      const entry = yearMap.get(sy);
      entry.totalClasses += 1;
      entry.totalUnits += Number(course?.units ?? 3);
      if (isOld) entry.oldCurriculum += 1;
      else entry.currentCurriculum += 1;
      if (s.faculty_id) entry.facultySet.add(s.faculty_id);
      if (s.room_name) entry.roomSet.add(s.room_name);
    }

    const yearlyTrend = [...yearMap.values()]
      .sort((a, b) => a.school_year.localeCompare(b.school_year))
      .map((y) => ({
        school_year: y.school_year,
        label: `AY ${y.school_year}`,
        totalClasses: y.totalClasses,
        totalUnits: y.totalUnits,
        oldCurriculum: y.oldCurriculum,
        currentCurriculum: y.currentCurriculum,
        activeFaculty: y.facultySet.size,
        roomsUsed: y.roomSet.size,
      }));

    // 2. Peak-Hour Heatmap (Mon-Sat x 7:00 AM - 7:00 PM) for selected term
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const hours = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
    const heatmap = {};
    let maxSlotCount = 0;
    let peakSlot = { day: "Mon", hour: 8, count: 0 };

    for (const d of days) {
      heatmap[d] = {};
      for (const h of hours) {
        const count = termScheds.filter(
          (s) => s.day === d && Number(s.start_hour) <= h && Number(s.end_hour) > h,
        ).length;
        heatmap[d][h] = count;
        if (count > maxSlotCount) {
          maxSlotCount = count;
          peakSlot = { day: d, hour: h, count };
        }
      }
    }

    // 3. Room Utilization for selected term
    const deptRooms = (roomsRes.data || []).filter(
      (r) => !deptFilter || inferRoomDepartment(r) === deptFilter,
    );
    const STANDARD_WEEKLY_HOURS = 54; // 6 days x 9 standard teaching hours/day
    const roomUtilization = deptRooms.map((r) => {
      const roomScheds = termScheds.filter(
        (s) =>
          Number(s.room_id) === Number(r.room_id) ||
          String(s.room_name || "").toLowerCase() === String(r.room_name || "").toLowerCase(),
      );
      const bookedHours = roomScheds.reduce(
        (sum, s) => sum + Math.max(1, Number(s.end_hour) - Number(s.start_hour)),
        0,
      );
      const utilizationPct = Math.min(100, Math.round((bookedHours / STANDARD_WEEKLY_HOURS) * 100));
      return {
        room_code: r.room_code,
        room_name: r.room_name,
        building: r.building,
        room_type: r.room_type,
        capacity: Number(r.capacity ?? 40),
        status: r.status,
        classCount: roomScheds.length,
        bookedHours,
        utilizationPct,
      };
    }).sort((a, b) => b.bookedHours - a.bookedHours);

    // 4. Faculty Workload Summary for selected term
    const deptFaculty = (facRes.data || []).filter(
      (f) => !deptFilter || f.department === deptFilter,
    );
    const facultyLoadSummary = deptFaculty.map((f) => {
      const fScheds = termScheds.filter((s) => s.faculty_id === f.faculty_id);
      const units = fScheds.reduce(
        (sum, s) => sum + Number(courseByCode.get(s.course_code)?.units ?? 3),
        0,
      );
      const hoursPerWeek = fScheds.reduce(
        (sum, s) => sum + Math.max(1, Number(s.end_hour) - Number(s.start_hour)),
        0,
      );
      const maxUnits = Number(f.max_units ?? (f.faculty_type === "part-time" ? 12 : 24));
      const target = f.faculty_type === "part-time" ? maxUnits : 21;
      const loadStatus =
        units > target ? "Overloaded" : units >= Math.min(15, target) ? "Full Load" : "Underloaded";
      return {
        faculty_id: f.faculty_id,
        name: f.faculty_name,
        rank: f.faculty_rank,
        employment: f.employment,
        status: f.status,
        classCount: fScheds.length,
        units,
        maxUnits,
        hoursPerWeek,
        loadStatus,
      };
    }).sort((a, b) => b.units - a.units);

    const avgUtilization =
      roomUtilization.length > 0
        ? Math.round(
            roomUtilization.reduce((sum, r) => sum + r.utilizationPct, 0) / roomUtilization.length,
          )
        : 0;

    res.json({
      department: deptFilter || "All CHMSU Colleges",
      activeTerm,
      totals: {
        termClasses: termScheds.length,
        termUnits: termScheds.reduce(
          (sum, s) => sum + Number(courseByCode.get(s.course_code)?.units ?? 3),
          0,
        ),
        totalRooms: roomUtilization.length,
        avgRoomUtilizationPct: avgUtilization,
        activeFaculty: facultyLoadSummary.filter((f) => f.classCount > 0).length,
        total3YearSchedules: allDeptScheds.length,
        unresolvedConflicts: (conflictsRes.data || []).length,
        peakLabel:
          peakSlot.count > 0
            ? `${peakSlot.day} · ${formatHour(peakSlot.hour)} (${peakSlot.count} classes)`
            : "No plotted classes",
      },
      yearlyTrend,
      heatmap: { days, hours, matrix: heatmap, maxSlotCount },
      roomUtilization,
      facultyLoadSummary,
    });
  } catch (err) {
    handleError(res, "Loading department analytics failed", err);
  }
});

// ============================================================================
// BULK CSV / SPREADSHEET IMPORTER (FACULTY, COURSES, ROOMS, CLASSES)
// ============================================================================

app.post("/api/import/:entity", async (req, res) => {
  try {
    const entity = String(req.params.entity || "").toLowerCase();
    if (!["faculty", "courses", "rooms", "classes"].includes(entity)) {
      return res.status(400).json({ error: "Unsupported import type. Use faculty, courses, rooms, or classes." });
    }
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      return res.status(400).json({ error: "No rows provided to import." });
    }
    if (rows.length > 500) {
      return res.status(400).json({ error: "Maximum 500 rows per batch import." });
    }

    const defaultDept = String(req.body?.department || req.user?.department || "College of Computer Studies").trim();
    const defaultDeptId = await resolveDepartmentId(defaultDept);
    const activeTerm = await getActiveTerm(req.body?.term_id);
    const termId = activeTerm?.term_id ?? 2;

    let importedCount = 0;
    let skippedCount = 0;
    const errors = [];

    if (entity === "faculty") {
      const { data: existing } = await supabase.from("faculty_records").select("faculty_id,email");
      const seenIds = new Set((existing || []).map((f) => String(f.faculty_id).toUpperCase()));
      const seenEmails = new Set((existing || []).map((f) => String(f.email).toLowerCase()));
      const defaultPwHash = hashPassword("password123");

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i] || {};
        const id = String(r.faculty_id || r.id || "").trim().toUpperCase();
        const name = String(r.faculty_name || r.name || "").trim();
        const email = String(r.email || "").trim().toLowerCase() || (id ? `${id.toLowerCase()}@chmsu.edu.ph` : "");
        if (!id || !name) {
          errors.push(`Row ${i + 1}: Missing faculty_id or name.`);
          skippedCount += 1;
          continue;
        }
        if (seenIds.has(id) || seenEmails.has(email)) {
          skippedCount += 1;
          continue;
        }
        const dept = String(r.department || defaultDept).trim();
        const deptId = dept === defaultDept ? defaultDeptId : await resolveDepartmentId(dept);
        const emp = String(r.employment || "Full-Time").toLowerCase().includes("part") ? "Part-Time" : "Full-Time";
        const fType = emp === "Part-Time" ? "part-time" : "full-time";

        const { error: insErr } = await supabase.from("faculty_records").insert({
          faculty_id: id,
          faculty_name: name,
          email,
          password_hash: defaultPwHash,
          role: "faculty",
          department_id: deptId,
          department: dept,
          faculty_rank: String(r.rank || r.faculty_rank || "Instructor I").trim(),
          specialization: String(r.specialization || "").trim(),
          employment: emp,
          faculty_type: fType,
          units: 0,
          max_units: Number(r.max_units || (emp === "Part-Time" ? 12 : 24)),
          status: ["Active", "On Leave", "Inactive"].includes(r.status) ? r.status : "Active",
          initials: computeInitials(name),
          hue: (id.split("").reduce((a, c) => a + c.charCodeAt(0), 0) * 37) % 360,
          subjects: [],
        });
        if (insErr) {
          errors.push(`Row ${i + 1} (${id}): ${insErr.message}`);
          skippedCount += 1;
          continue;
        }
        await saveFacultyAvailabilitySafe({
          faculty_id: id,
          faculty_type: fType,
          am_available: fType !== "part-time",
          pm_available: true,
          available_days:
            fType === "part-time"
              ? ["Monday", "Wednesday", "Friday", "Saturday"]
              : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
          preferred_am_hours: fType === "part-time" ? [] : ["8:00 AM", "9:00 AM", "10:00 AM", "11:00 AM"],
          preferred_pm_hours: ["1:00 PM", "2:00 PM", "3:00 PM", "4:00 PM"],
        });
        seenIds.add(id);
        seenEmails.add(email);
        importedCount += 1;
      }
    } else if (entity === "courses") {
      const { data: existing } = await supabase.from("course_records").select("course_code");
      const seenCodes = new Set((existing || []).map((c) => String(c.course_code).toUpperCase()));
      let nextId = await nextNumericId(supabase, "course_records", "course_id");

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i] || {};
        const code = String(r.course_code || r.code || "").trim().toUpperCase();
        const name = String(r.course_name || r.name || "").trim();
        if (!code || !name) {
          errors.push(`Row ${i + 1}: Missing course_code or course_name.`);
          skippedCount += 1;
          continue;
        }
        if (seenCodes.has(code)) {
          skippedCount += 1;
          continue;
        }
        const type = String(r.course_type || r.type || "Lec").toLowerCase().includes("lab") ? "Lab" : "Lec";
        const units = Math.max(1, Number(r.units || 3));
        const hours = Math.max(1, Number(r.hours || (type === "Lab" ? 3 : 2)));
        const dept = String(r.department || defaultDept).trim();
        const deptId = dept === defaultDept ? defaultDeptId : await resolveDepartmentId(dept);

        const { error: insErr } = await supabase.from("course_records").insert({
          course_id: nextId++,
          course_code: code,
          course_name: name,
          units,
          hours,
          course_type: type,
          department_id: deptId,
          department: dept,
          prerequisites: String(r.prerequisites || "None").trim() || "None",
          description: String(r.description || `[Current Curriculum · 2024-2026] ${name}`).trim(),
          status: r.status === "Inactive" ? "Inactive" : "Active",
        });
        if (insErr) {
          errors.push(`Row ${i + 1} (${code}): ${insErr.message}`);
          skippedCount += 1;
          continue;
        }
        seenCodes.add(code);
        importedCount += 1;
      }
    } else if (entity === "rooms") {
      const { data: existing } = await supabase.from("room_records").select("room_code");
      const seenCodes = new Set((existing || []).map((r) => String(r.room_code).toUpperCase()));
      let nextId = await nextNumericId(supabase, "room_records", "room_id");

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i] || {};
        const code = String(r.room_code || r.id || "").trim().toUpperCase();
        const name = String(r.room_name || r.name || "").trim();
        if (!code || !name) {
          errors.push(`Row ${i + 1}: Missing room_code or room_name.`);
          skippedCount += 1;
          continue;
        }
        if (seenCodes.has(code)) {
          skippedCount += 1;
          continue;
        }
        const building = String(r.building || "CHMSU Main Building").trim();
        const floor = String(r.floor || "1st Floor").trim();
        const dept = String(r.department || defaultDept).trim();

        const { error: insErr } = await supabase.from("room_records").insert({
          room_id: nextId++,
          room_code: code,
          room_name: name,
          building,
          floor,
          location: `${building} · ${floor} | ${dept}`,
          room_type: String(r.room_type || r.type || "Lecture Room").trim(),
          capacity: Math.max(1, Number(r.capacity || 40)),
          equipment: String(r.equipment || "Projector, Whiteboard").trim(),
          status: ["Available", "Occupied", "Maintenance"].includes(r.status) ? r.status : "Available",
        });
        if (insErr) {
          errors.push(`Row ${i + 1} (${code}): ${insErr.message}`);
          skippedCount += 1;
          continue;
        }
        seenCodes.add(code);
        importedCount += 1;
      }
    } else if (entity === "classes") {
      const [coursesRes, facRes] = await Promise.all([
        supabase.from("course_records").select("*"),
        supabase.from("faculty_records").select("*"),
      ]);
      const courseMap = new Map((coursesRes.data || []).map((c) => [String(c.course_code).toUpperCase(), c]));
      const facById = new Map((facRes.data || []).map((f) => [String(f.faculty_id).toUpperCase(), f]));
      const facByName = new Map((facRes.data || []).map((f) => [String(f.faculty_name).toLowerCase(), f]));
      let nextId = await nextNumericId(supabase, "class_records", "class_id");

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i] || {};
        const code = String(r.course_code || r.code || "").trim().toUpperCase();
        const section = String(r.section || "").trim();
        if (!code || !section) {
          errors.push(`Row ${i + 1}: Missing course_code or section.`);
          skippedCount += 1;
          continue;
        }
        const course = courseMap.get(code);
        const facRaw = String(r.faculty_id || r.faculty || r.instructor || "").trim();
        const fac = facById.get(facRaw.toUpperCase()) || facByName.get(facRaw.toLowerCase()) || null;
        const cid = nextId++;
        const progCode = section.split(/\s+/)[0] || "PROG";
        const yearLevel = Math.min(6, Math.max(1, Number(section.match(/\d+/)?.[0] || 1)));
        const cType = String(r.course_type || course?.course_type || "Lec").toLowerCase().includes("lab") ? "Lab" : "Lec";

        const { error: insErr } = await supabase.from("class_records").insert({
          class_id: cid,
          display_id: `CLS-${String(cid).padStart(4, "0")}`,
          term_id: termId,
          course_id: course?.course_id ?? null,
          course_code: code,
          class_name: String(r.class_name || r.course_name || course?.course_name || code).trim(),
          program_code: progCode,
          program_name: `${progCode} Program`,
          year_level: yearLevel,
          section,
          department: String(r.department || course?.department || defaultDept).trim(),
          faculty_id: fac?.faculty_id ?? null,
          faculty_name: fac?.faculty_name || facRaw || "Unassigned",
          room_id: null,
          room_name: "Unassigned",
          schedule_text: "Not scheduled",
          student_count: Math.max(0, Number(r.students || r.student_count || 35)),
          units: Math.max(1, Number(r.units || course?.units || 3)),
          course_type: cType,
          hours: Math.max(1, Number(r.hours || course?.hours || (cType === "Lab" ? 3 : 2))),
          description: course?.description || "",
          class_status: "Unassigned",
        });
        if (insErr) {
          errors.push(`Row ${i + 1} (${code} ${section}): ${insErr.message}`);
          skippedCount += 1;
          continue;
        }
        importedCount += 1;
      }
    }

    await logAudit(
      req,
      `BULK_IMPORT_${entity.toUpperCase()}`,
      entity,
      defaultDept,
      `Imported ${importedCount} ${entity} rows (${skippedCount} skipped) for ${defaultDept}`,
    );

    res.status(201).json({
      entity,
      importedCount,
      skippedCount,
      errors: errors.slice(0, 20),
      message: `Imported ${importedCount} ${entity} record${importedCount === 1 ? "" : "s"} into Supabase${skippedCount > 0 ? ` (${skippedCount} duplicates/invalid rows skipped)` : ""}.`,
    });
  } catch (err) {
    handleError(res, "Bulk import failed", err);
  }
});

// ============================================================================
// SCHEDULE SNAPSHOTS & ONE-CLICK RESTORE (VERSION HISTORY)
// ============================================================================

app.get("/api/schedules/snapshots", async (req, res) => {
  try {
    const termFilter = req.query.term_id ? Number(req.query.term_id) : null;
    const deptFilter = req.query.department && req.query.department !== "All" ? String(req.query.department) : null;

    const { data, error } = await supabase
      .from("audit_logs")
      .select("*")
      .eq("entity_type", "schedule_snapshot")
      .order("created_at", { ascending: false })
      .limit(40);
    if (error) return handleError(res, "Loading snapshots failed", error);

    const snapshots = (data || [])
      .map((row) => {
        let meta = {};
        try {
          meta = JSON.parse(row.details || "{}");
        } catch {
          meta = {};
        }
        return {
          id: row.log_id,
          label: meta.label || row.entity_id || "Saved Snapshot",
          term_id: Number(meta.term_id || 0),
          term_label: meta.term_label || "",
          department: meta.department || "All",
          blockCount: Array.isArray(meta.schedules) ? meta.schedules.length : 0,
          savedBy: row.actor_name,
          created_at: row.created_at,
        };
      })
      .filter((s) => (!termFilter || s.term_id === termFilter) && (!deptFilter || s.department === deptFilter));

    res.json(snapshots);
  } catch (err) {
    handleError(res, "Loading snapshots failed", err);
  }
});

app.post("/api/schedules/snapshots", async (req, res) => {
  try {
    const activeTerm = await getActiveTerm(req.body?.term_id);
    if (!activeTerm) return res.status(400).json({ error: "No academic term found." });
    const dept =
      req.body?.department && req.body.department !== "All"
        ? String(req.body.department)
        : req.user?.department || "All";
    const label =
      String(req.body?.label || "").trim() ||
      `Snapshot · ${new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;

    let q = supabase.from("schedule_records").select("*").eq("term_id", activeTerm.term_id);
    if (dept !== "All") q = q.eq("department", dept);
    const { data: scheds, error: sErr } = await q;
    if (sErr) return handleError(res, "Reading schedules for snapshot failed", sErr);

    const payload = {
      label,
      term_id: activeTerm.term_id,
      term_label: activeTerm.term_label,
      department: dept,
      schedules: (scheds || []).map((s) => ({
        schedule_code: s.schedule_code,
        class_id: s.class_id,
        course_id: s.course_id,
        faculty_id: s.faculty_id,
        room_id: s.room_id,
        time_slot_id: s.time_slot_id,
        course_code: s.course_code,
        class_name: s.class_name,
        section: s.section,
        instructor_name: s.instructor_name,
        room_name: s.room_name,
        department: s.department,
        day: s.day,
        start_hour: Number(s.start_hour),
        end_hour: Number(s.end_hour),
        color_index: Number(s.color_index ?? 0),
        confirmed: Boolean(s.confirmed),
        schedule_status: s.schedule_status,
      })),
    };

    const log_id = await nextNumericId(supabase, "audit_logs", "log_id");
    const { data: created, error } = await supabase
      .from("audit_logs")
      .insert({
        log_id,
        actor_id: req.user?.faculty_id || null,
        actor_name: req.user?.name || "Department Chairperson",
        action: "SNAPSHOT_SAVED",
        entity_type: "schedule_snapshot",
        entity_id: label,
        details: JSON.stringify(payload),
      })
      .select("*")
      .single();
    if (error) return handleError(res, "Saving snapshot failed", error);

    res.status(201).json({
      id: created.log_id,
      label,
      term_id: activeTerm.term_id,
      term_label: activeTerm.term_label,
      department: dept,
      blockCount: payload.schedules.length,
      savedBy: created.actor_name,
      created_at: created.created_at,
      message: `Saved snapshot "${label}" with ${payload.schedules.length} schedule blocks.`,
    });
  } catch (err) {
    handleError(res, "Saving snapshot failed", err);
  }
});

app.post("/api/schedules/snapshots/:id/restore", async (req, res) => {
  try {
    const snapId = Number(req.params.id);
    const { data: snapRow, error: findErr } = await supabase
      .from("audit_logs")
      .select("*")
      .eq("log_id", snapId)
      .eq("entity_type", "schedule_snapshot")
      .maybeSingle();
    if (findErr) return handleError(res, "Finding snapshot failed", findErr);
    if (!snapRow) return res.status(404).json({ error: "Snapshot not found." });

    const meta = JSON.parse(snapRow.details || "{}");
    const termId = Number(meta.term_id);
    const dept = meta.department || "All";
    const savedBlocks = Array.isArray(meta.schedules) ? meta.schedules : [];

    // Remove current blocks in that term & department scope
    let delQ = supabase.from("schedule_records").delete().eq("term_id", termId);
    if (dept !== "All") delQ = delQ.eq("department", dept);
    const { error: delErr } = await delQ;
    if (delErr) return handleError(res, "Clearing current blocks for restore failed", delErr);

    let nextSchedId = await nextNumericId(supabase, "schedule_records", "schedule_id");
    const toInsert = [];
    for (const b of savedBlocks) {
      const sid = nextSchedId++;
      const slotId = await ensureTimeSlot(supabase, b.day, Number(b.start_hour), Number(b.end_hour));
      toInsert.push({
        schedule_id: sid,
        schedule_code: `SCH-${String(sid).padStart(4, "0")}`,
        term_id: termId,
        class_id: b.class_id ?? null,
        course_id: b.course_id ?? null,
        faculty_id: b.faculty_id ?? null,
        room_id: b.room_id ?? null,
        time_slot_id: slotId,
        course_code: b.course_code,
        class_name: b.class_name,
        section: b.section,
        instructor_name: b.instructor_name,
        room_name: b.room_name,
        department: b.department,
        day: b.day,
        start_hour: Number(b.start_hour),
        end_hour: Number(b.end_hour),
        color_index: Number(b.color_index ?? 0),
        confirmed: Boolean(b.confirmed),
        conflict: false,
        schedule_status: b.schedule_status === "Published" ? "Confirmed" : b.schedule_status || "Draft",
      });
    }

    if (toInsert.length > 0) {
      const { error: insErr } = await supabase.from("schedule_records").insert(toInsert);
      if (insErr) return handleError(res, "Restoring snapshot blocks failed", insErr);
      for (const s of toInsert) {
        if (s.class_id) {
          await supabase
            .from("class_records")
            .update({
              class_status: "Scheduled",
              room_id: s.room_id,
              room_name: s.room_name,
              faculty_id: s.faculty_id,
              faculty_name: s.instructor_name,
              schedule_text: formatHourRange(s.day, s.start_hour, s.end_hour),
            })
            .eq("class_id", s.class_id);
        }
      }
    }

    const conflicts = await syncTermAudit(supabase, termId);
    await logAudit(
      req,
      "SNAPSHOT_RESTORED",
      "academic_term",
      termId,
      `Restored snapshot "${meta.label}" (${toInsert.length} blocks) for ${dept}`,
    );

    res.json({
      restoredCount: toInsert.length,
      activeConflicts: conflicts.filter((c) => !c.resolved).length,
      message: `Restored "${meta.label}" (${toInsert.length} schedule blocks) and re-ran live conflict check.`,
    });
  } catch (err) {
    handleError(res, "Restoring snapshot failed", err);
  }
});

app.delete("/api/schedules/snapshots/:id", async (req, res) => {
  try {
    const { error } = await supabase
      .from("audit_logs")
      .delete()
      .eq("log_id", Number(req.params.id))
      .eq("entity_type", "schedule_snapshot");
    if (error) return handleError(res, "Deleting snapshot failed", error);
    res.json({ success: true });
  } catch (err) {
    handleError(res, "Deleting snapshot failed", err);
  }
});

// ============================================================================
// LIVE SYSTEM STATUS, RBAC MATRIX & SCOPE 1.2 HEALTH OVERVIEW
// ============================================================================

app.get("/api/system/status", async (req, res) => {
  try {
    const tables = [
      "departments",
      "academicterm_records",
      "faculty_records",
      "faculty_availability",
      "course_records",
      "room_records",
      "class_records",
      "timeslots_records",
      "schedule_records",
      "schedule_conflicts",
      "published_schedule",
      "notifications",
      "audit_logs",
    ];

    const counts = await Promise.all(
      tables.map(async (table) => {
        const { count, error } = await supabase.from(table).select("*", { count: "exact", head: true });
        return { table, count: error ? 0 : count || 0 };
      }),
    );

    const activeTerm = await getActiveTerm();
    res.json({
      connected: true,
      database: "Supabase PostgreSQL (Live)",
      uptimeSeconds: Math.round(process.uptime()),
      totalRecords: counts.reduce((sum, item) => sum + item.count, 0),
      tables: counts,
      activeTerm,
      rbac: {
        currentUser: req.user?.name || "Authenticated User",
        role: req.user?.role || "faculty",
        department: req.user?.department || "",
        enforced: true,
      },
      scopeRules: {
        included: [
          "Room Double-Booking Detection & Relocation",
          "Faculty Time Overlap Detection & Reassignment",
          "Student Section Time Overlap Detection",
          "Room Maintenance Block Check",
          "Mandatory Lunch Break Protection (12:00 PM – 1:00 PM)",
          "Faculty Availability & Teaching Preference Validation",
          "Faculty Teaching Unit Load Monitoring (Full-Time / Part-Time)",
        ],
        excludedPerScope12: [
          "Automated room-capacity optimization",
          "Student personal schedule preferences",
          "Automated room-to-room transit time calculations",
        ],
        authorityNote: "Final scheduling decisions remain under the Department Chairperson's responsibility.",
      },
    });
  } catch (err) {
    handleError(res, "Loading system status failed", err);
  }
});

// ============================================================================
// PRODUCTION STATIC FRONTEND SERVING (NODE SERVER / NON-VERCEL HOSTS)
// ============================================================================
const distDir = path.join(__dirname, "..", "dist");
if (!process.env.VERCEL && fs.existsSync(path.join(distDir, "index.html"))) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

const PORT = Number(process.env.PORT || 5000);
if (require.main === module) {
  app.listen(PORT, () => console.log(`FacultyMatrix API running on http://localhost:${PORT}`));
}

module.exports = app;
