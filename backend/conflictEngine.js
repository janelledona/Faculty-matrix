const DAY_SHORT_TO_FULL = {
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
};

const ALL_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const ROOM_PREFIX_TO_DEPT = [
  { match: /^(CCS|ITL|LAB)/i, dept: "College of Computer Studies" },
  { match: /^ENG/i, dept: "College of Engineering" },
  { match: /^CBMA/i, dept: "College of Business Management & Accountancy" },
  { match: /^EDUC/i, dept: "College of Education" },
  { match: /^(CAS|AUD)/i, dept: "College of Arts and Sciences" },
  { match: /^CIT/i, dept: "College of Industrial Technology" },
];

function inferRoomDepartment(room) {
  if (!room) return "";
  const loc = String(room.location || "");
  if (loc.includes("|")) {
    const deptPart = loc.split("|").pop().trim();
    if (deptPart) return deptPart;
  }
  const code = String(room.room_code || "").trim();
  for (const rule of ROOM_PREFIX_TO_DEPT) {
    if (rule.match.test(code)) return rule.dept;
  }
  const bldg = String(room.building || "").toLowerCase();
  if (bldg.includes("ccs")) return "College of Computer Studies";
  if (bldg.includes("engineering")) return "College of Engineering";
  if (bldg.includes("cbma")) return "College of Business Management & Accountancy";
  if (bldg.includes("tech wing")) return "College of Industrial Technology";
  if (bldg.includes("main hall")) return "College of Arts and Sciences";
  return "College of Computer Studies";
}

function formatHour(hour) {
  const h = Number(hour);
  const period = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:00 ${period}`;
}

function formatHourRange(day, startHour, endHour) {
  return `${day} · ${formatHour(startHour)} - ${formatHour(endHour)}`;
}

function hoursOverlap(s1, e1, s2, e2) {
  return Number(s1) < Number(e2) && Number(s2) < Number(e1);
}

function normalizeSection(section) {
  return String(section || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function hourLabel(hour) {
  const h = Number(hour);
  const period = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:00 ${period}`;
}

function checkAvailabilityViolation(schedule, availability) {
  if (!availability) return null;

  const fullDay = DAY_SHORT_TO_FULL[schedule.day] || schedule.day;
  const availableDays = Array.isArray(availability.available_days)
    ? availability.available_days
    : [];

  if (availableDays.length > 0 && !availableDays.includes(fullDay)) {
    return {
      reason: `${schedule.instructor_name} marked ${fullDay} as unavailable`,
      detail: `${schedule.course_code} (${schedule.section}) is scheduled on ${fullDay} (${formatHour(schedule.start_hour)} – ${formatHour(schedule.end_hour)}), but ${schedule.instructor_name}'s available days are: ${availableDays.join(", ")}.`,
    };
  }

  const start = Number(schedule.start_hour);
  const end = Number(schedule.end_hour);

  // Part-time availability is primarily day-based + AM/PM toggle
  if (availability.faculty_type === "part-time") {
    if (!availability.am_available && start < 12) {
      return {
        reason: `${schedule.instructor_name} is unavailable for morning (AM) slots`,
        detail: `${schedule.course_code} (${schedule.section}) is scheduled ${schedule.day} ${formatHour(start)} – ${formatHour(end)}, while ${schedule.instructor_name} is marked unavailable in the morning.`,
      };
    }
    if (!availability.pm_available && end > 12) {
      return {
        reason: `${schedule.instructor_name} is unavailable for afternoon (PM) slots`,
        detail: `${schedule.course_code} (${schedule.section}) is scheduled ${schedule.day} ${formatHour(start)} – ${formatHour(end)}, while ${schedule.instructor_name} is marked unavailable in the afternoon.`,
      };
    }
    return null;
  }

  // Full-time / Chair preference hours check
  const prefAm = Array.isArray(availability.preferred_am_hours)
    ? availability.preferred_am_hours
    : [];
  const prefPm = Array.isArray(availability.preferred_pm_hours)
    ? availability.preferred_pm_hours
    : [];

  if (prefAm.length > 0 || prefPm.length > 0) {
    const preferredSet = new Set([...prefAm, ...prefPm]);
    const violatedHours = [];
    for (let h = start; h < end; h += 1) {
      if (h === 12) continue; // Lunch handled as hard conflict
      const label = hourLabel(h);
      if (!preferredSet.has(label)) {
        violatedHours.push(label);
      }
    }
    if (violatedHours.length > 0) {
      return {
        reason: `${schedule.instructor_name} assigned outside preferred hours (${violatedHours.join(", ")})`,
        detail: `${schedule.course_code} (${schedule.section}) is scheduled ${schedule.day} ${formatHour(start)} – ${formatHour(end)}. ${schedule.instructor_name} did not select ${violatedHours.join(", ")} in their teaching preferences. Consider moving to a preferred slot.`,
      };
    }
  }

  return null;
}

/**
 * Pure conflict analyzer aligned with Scope 1.2:
 * Detects:
 *  - Hard: Room Double-Booking
 *  - Hard: Faculty Overlap
 *  - Hard: Section Overlap
 *  - Hard: Room Maintenance
 *  - Hard: Mandatory Lunch Break Violation (12:00 PM - 1:00 PM)
 *  - Soft: Faculty Availability / Preference Violation
 *  - Soft: Faculty Workload Overload
 * Excluded per Scope 1.2: room-capacity optimization, student personal preferences, room-to-room transit time.
 */
function analyzeSchedules({ schedules, rooms, faculty, availabilities, classes }) {
  const conflicts = [];
  const roomById = new Map(rooms.map((r) => [Number(r.room_id), r]));
  const roomByName = new Map(
    rooms.map((r) => [String(r.room_name || "").toLowerCase(), r]),
  );
  const availByFacultyId = new Map(availabilities.map((a) => [a.faculty_id, a]));
  const classById = new Map(classes.map((c) => [Number(c.class_id), c]));

  // Pairwise overlap checks
  for (let i = 0; i < schedules.length; i += 1) {
    const a = schedules[i];
    for (let j = i + 1; j < schedules.length; j += 1) {
      const b = schedules[j];
      if (a.day !== b.day) continue;
      if (!hoursOverlap(a.start_hour, a.end_hour, b.start_hour, b.end_hour)) continue;

      const lowId = Math.min(Number(a.schedule_id), Number(b.schedule_id));
      const highId = Math.max(Number(a.schedule_id), Number(b.schedule_id));

      // 1. Room Double-Booking
      const sameRoom =
        (a.room_id && b.room_id && Number(a.room_id) === Number(b.room_id)) ||
        (a.room_name &&
          b.room_name &&
          a.room_name.toLowerCase() !== "unassigned" &&
          a.room_name.toLowerCase() === b.room_name.toLowerCase());

      if (sameRoom) {
        conflicts.push({
          conflict_key: `room:${lowId}:${highId}`,
          schedule_id: a.schedule_id,
          related_schedule_id: b.schedule_id,
          conflict_type: "hard",
          category: "Room Double-Booking",
          title: `${a.room_name} assigned to 2 classes on ${a.day} ${formatHour(Math.min(a.start_hour, b.start_hour))}–${formatHour(Math.max(a.end_hour, b.end_hour))}`,
          detail: `${a.course_code} (${a.section}, ${a.instructor_name}, ${formatHour(a.start_hour)}–${formatHour(a.end_hour)}) and ${b.course_code} (${b.section}, ${b.instructor_name}, ${formatHour(b.start_hour)}–${formatHour(b.end_hour)}) are both assigned to ${a.room_name} on ${a.day}. Reassign one class to an available room or different time slot.`,
        });
      }

      // 2. Faculty Overlap
      const sameFaculty =
        (a.faculty_id && b.faculty_id && a.faculty_id === b.faculty_id) ||
        (a.instructor_name &&
          b.instructor_name &&
          a.instructor_name.toLowerCase() !== "unassigned" &&
          a.instructor_name.toLowerCase() === b.instructor_name.toLowerCase());

      if (sameFaculty) {
        conflicts.push({
          conflict_key: `faculty:${lowId}:${highId}`,
          schedule_id: a.schedule_id,
          related_schedule_id: b.schedule_id,
          conflict_type: "hard",
          category: "Faculty Overlap",
          title: `${a.instructor_name} has 2 overlapping classes on ${a.day}`,
          detail: `${a.course_code} (${a.section}, ${formatHour(a.start_hour)}–${formatHour(a.end_hour)}) and ${b.course_code} (${b.section}, ${formatHour(b.start_hour)}–${formatHour(b.end_hour)}) both require ${a.instructor_name} on ${a.day}. Reassign an instructor or shift one time slot.`,
        });
      }

      // 3. Section Overlap
      const secA = normalizeSection(a.section);
      const secB = normalizeSection(b.section);
      if (secA && secB && secA === secB) {
        conflicts.push({
          conflict_key: `section:${lowId}:${highId}`,
          schedule_id: a.schedule_id,
          related_schedule_id: b.schedule_id,
          conflict_type: "hard",
          category: "Section Overlap",
          title: `Section ${a.section} has overlapping classes on ${a.day}`,
          detail: `${a.course_code} (${formatHour(a.start_hour)}–${formatHour(a.end_hour)}) and ${b.course_code} (${formatHour(b.start_hour)}–${formatHour(b.end_hour)}) are both scheduled for ${a.section} on ${a.day}. Students cannot attend two classes simultaneously.`,
        });
      }
    }
  }

  // Single-schedule checks
  for (const s of schedules) {
    // 4. Mandatory Lunch Break (12:00 PM - 1:00 PM)
    if (Number(s.start_hour) < 13 && Number(s.end_hour) > 12) {
      conflicts.push({
        conflict_key: `lunch:${s.schedule_id}`,
        schedule_id: s.schedule_id,
        related_schedule_id: null,
        conflict_type: "hard",
        category: "Lunch Break Violation",
        title: `${s.course_code} (${s.section}) overlaps mandatory 12:00–1:00 PM lunch break`,
        detail: `${s.course_code} (${s.section}, ${s.instructor_name}) is scheduled ${s.day} ${formatHour(s.start_hour)} – ${formatHour(s.end_hour)}, overlapping the mandatory 12:00 PM – 1:00 PM lunch break. Move the class to end by 12:00 PM or start at 1:00 PM.`,
      });
    }

    // 5. Room Under Maintenance
    const room =
      (s.room_id ? roomById.get(Number(s.room_id)) : null) ||
      roomByName.get(String(s.room_name || "").toLowerCase());
    if (room && room.status === "Maintenance") {
      conflicts.push({
        conflict_key: `room_maint:${s.schedule_id}`,
        schedule_id: s.schedule_id,
        related_schedule_id: null,
        conflict_type: "hard",
        category: "Room Unavailable",
        title: `${room.room_name} is under Maintenance (${s.course_code})`,
        detail: `${s.course_code} (${s.section}) on ${s.day} ${formatHour(s.start_hour)}–${formatHour(s.end_hour)} is assigned to ${room.room_name}, which is currently marked as Maintenance. Relocate to an available room.`,
      });
    }

    // 6. Faculty Availability / Preference Violation
    if (s.faculty_id) {
      const avail = availByFacultyId.get(s.faculty_id);
      const violation = checkAvailabilityViolation(s, avail);
      if (violation) {
        conflicts.push({
          conflict_key: `pref:${s.schedule_id}`,
          schedule_id: s.schedule_id,
          related_schedule_id: null,
          conflict_type: "soft",
          category: "Preference Violation",
          title: violation.reason,
          detail: violation.detail,
        });
      }
    }
  }

  // 7. Faculty Workload Computation & Overload Soft Warnings
  const workloadByFaculty = new Map();
  for (const f of faculty) {
    workloadByFaculty.set(f.faculty_id, {
      faculty_id: f.faculty_id,
      units: 0,
      subjects: new Set(),
      scheduleIds: [],
    });
  }

  // Sum unique class units per faculty from active term schedules (fallback 3 units per class)
  const countedClassIds = new Set();
  for (const s of schedules) {
    if (!s.faculty_id || !workloadByFaculty.has(s.faculty_id)) continue;
    const entry = workloadByFaculty.get(s.faculty_id);
    entry.subjects.add(s.course_code);
    entry.scheduleIds.push(s.schedule_id);
    const dedupKey = s.class_id ? `cls:${s.class_id}` : `sch:${s.schedule_id}`;
    if (!countedClassIds.has(dedupKey)) {
      countedClassIds.add(dedupKey);
      const cls = s.class_id ? classById.get(Number(s.class_id)) : null;
      entry.units += Number(cls?.units ?? 3);
    }
  }

  // Also include assigned non-inactive classes not yet plotted so load reflects total teaching assignment
  for (const c of classes) {
    if (
      !c.faculty_id ||
      c.class_status === "Inactive" ||
      !workloadByFaculty.has(c.faculty_id)
    ) {
      continue;
    }
    const dedupKey = `cls:${c.class_id}`;
    if (!countedClassIds.has(dedupKey)) {
      countedClassIds.add(dedupKey);
      const entry = workloadByFaculty.get(c.faculty_id);
      entry.units += Number(c.units ?? 3);
      entry.subjects.add(c.course_code);
    }
  }

  for (const f of faculty) {
    const entry = workloadByFaculty.get(f.faculty_id);
    if (!entry) continue;
    const targetLimit = f.faculty_type === "part-time" ? Number(f.max_units || 12) : 21;
    const maxUnits = Number(f.max_units || 24);
    if (entry.units > targetLimit) {
      conflicts.push({
        conflict_key: `load:${f.faculty_id}`,
        schedule_id: entry.scheduleIds[0] ?? null,
        related_schedule_id: null,
        conflict_type: "soft",
        category: "Workload Overload",
        title: `${f.faculty_name} exceeds teaching load (${entry.units} / ${maxUnits} units)`,
        detail: `${f.faculty_name} is currently assigned ${entry.units} units across ${[...entry.subjects].join(", ") || "assigned classes"} (regular target: ${targetLimit} units, max: ${maxUnits} units). Review workload distribution or secure Dean approval.`,
      });
    }
  }

  return { conflicts, workloadByFaculty };
}

async function nextNumericId(supabase, table, pkCol) {
  const { data, error } = await supabase
    .from(table)
    .select(pkCol)
    .order(pkCol, { ascending: false })
    .limit(1);
  if (error) throw error;
  return Number(data?.[0]?.[pkCol] ?? 0) + 1;
}

async function syncTermAudit(supabase, termId) {
  const [schedulesRes, roomsRes, facultyRes, availRes, classesRes, existingConflictsRes] =
    await Promise.all([
      supabase.from("schedule_records").select("*").eq("term_id", termId),
      supabase.from("room_records").select("*"),
      supabase.from("faculty_records").select("*"),
      supabase.from("faculty_availability").select("*"),
      supabase.from("class_records").select("*").eq("term_id", termId),
      supabase.from("schedule_conflicts").select("*").eq("term_id", termId),
    ]);

  for (const res of [
    schedulesRes,
    roomsRes,
    facultyRes,
    availRes,
    classesRes,
    existingConflictsRes,
  ]) {
    if (res.error) throw res.error;
  }

  const schedules = schedulesRes.data || [];
  const rooms = roomsRes.data || [];
  const faculty = facultyRes.data || [];
  const availabilities = availRes.data || [];
  const classes = classesRes.data || [];
  const existingConflicts = existingConflictsRes.data || [];

  const { conflicts: detected, workloadByFaculty } = analyzeSchedules({
    schedules,
    rooms,
    faculty,
    availabilities,
    classes,
  });

  const existingByKey = new Map(existingConflicts.map((c) => [c.conflict_key, c]));
  const detectedKeys = new Set(detected.map((c) => c.conflict_key));

  // Remove resolved/stale conflicts that no longer exist
  const staleIds = existingConflicts
    .filter((c) => !detectedKeys.has(c.conflict_key))
    .map((c) => c.conflict_id);

  if (staleIds.length > 0) {
    const { error } = await supabase
      .from("schedule_conflicts")
      .delete()
      .in("conflict_id", staleIds);
    if (error) throw error;
  }

  // Update existing conflicts & insert new conflicts safely without colliding on identity sequence
  if (detected.length > 0) {
    const toUpdate = [];
    const toInsert = [];
    for (const c of detected) {
      const prev = existingByKey.get(c.conflict_key);
      if (prev) {
        toUpdate.push(
          supabase
            .from("schedule_conflicts")
            .update({
              schedule_id: c.schedule_id,
              related_schedule_id: c.related_schedule_id,
              conflict_type: c.conflict_type,
              category: c.category,
              title: c.title,
              detail: c.detail,
            })
            .eq("conflict_id", prev.conflict_id),
        );
      } else {
        toInsert.push({
          conflict_key: c.conflict_key,
          term_id: termId,
          schedule_id: c.schedule_id,
          related_schedule_id: c.related_schedule_id,
          conflict_type: c.conflict_type,
          category: c.category,
          title: c.title,
          detail: c.detail,
          resolved: false,
          resolution_note: "",
          resolved_at: null,
        });
      }
    }

    if (toUpdate.length > 0) {
      await Promise.all(toUpdate);
    }

    if (toInsert.length > 0) {
      let nextId = await nextNumericId(supabase, "schedule_conflicts", "conflict_id");
      const numbered = toInsert.map((row) => ({
        conflict_id: nextId++,
        ...row,
      }));
      const { error } = await supabase.from("schedule_conflicts").insert(numbered);
      if (error) throw error;
    }
  }

  // Reload canonical conflicts for this term
  const { data: latestConflicts, error: reloadErr } = await supabase
    .from("schedule_conflicts")
    .select("*")
    .eq("term_id", termId)
    .order("conflict_type", { ascending: true })
    .order("conflict_id", { ascending: true });
  if (reloadErr) throw reloadErr;

  // Determine which schedule_ids currently have unresolved conflicts
  const conflictedScheduleIds = new Set();
  for (const c of latestConflicts || []) {
    if (c.resolved) continue;
    if (c.schedule_id) conflictedScheduleIds.add(Number(c.schedule_id));
    if (c.related_schedule_id) conflictedScheduleIds.add(Number(c.related_schedule_id));
  }

  // Update schedule_records.conflict flags where changed
  const scheduleUpdates = [];
  for (const s of schedules) {
    const shouldConflict = conflictedScheduleIds.has(Number(s.schedule_id));
    const nextStatus = shouldConflict
      ? "Conflict"
      : s.schedule_status === "Conflict"
        ? s.confirmed
          ? "Confirmed"
          : "Draft"
        : s.schedule_status;

    if (Boolean(s.conflict) !== shouldConflict || s.schedule_status !== nextStatus) {
      scheduleUpdates.push(
        supabase
          .from("schedule_records")
          .update({ conflict: shouldConflict, schedule_status: nextStatus })
          .eq("schedule_id", s.schedule_id),
      );
    }
  }
  if (scheduleUpdates.length > 0) {
    await Promise.all(scheduleUpdates);
  }

  // Sync computed faculty workload units & subjects into faculty_records
  const facultyUpdates = [];
  for (const f of faculty) {
    const wl = workloadByFaculty.get(f.faculty_id);
    if (!wl) continue;
    const computedSubjects = [...wl.subjects].sort();
    // Only overwrite units if faculty has plotted/term classes, OR keep accurate live count
    const computedUnits = wl.units;
    const prevSubjects = JSON.stringify(Array.isArray(f.subjects) ? f.subjects : []);
    const nextSubjects = JSON.stringify(computedSubjects);

    let nextStatus = f.status;
    if (f.status !== "On Leave" && f.status !== "Inactive") {
      const target = f.faculty_type === "part-time" ? Number(f.max_units || 12) : 21;
      nextStatus = computedUnits > target ? "Overloaded" : "Active";
    }

    if (
      Number(f.units) !== computedUnits ||
      prevSubjects !== nextSubjects ||
      f.status !== nextStatus
    ) {
      facultyUpdates.push(
        supabase
          .from("faculty_records")
          .update({
            units: computedUnits,
            subjects: computedSubjects,
            status: nextStatus,
          })
          .eq("faculty_id", f.faculty_id),
      );
    }
  }
  if (facultyUpdates.length > 0) {
    await Promise.all(facultyUpdates);
  }

  return latestConflicts || [];
}

async function findSmartRooms(supabase, { termId, day, startHour, endHour, excludeScheduleId }) {
  const [roomsRes, schedulesRes] = await Promise.all([
    supabase.from("room_records").select("*").order("room_name", { ascending: true }),
    supabase
      .from("schedule_records")
      .select("*")
      .eq("term_id", termId)
      .eq("day", day),
  ]);

  if (roomsRes.error) throw roomsRes.error;
  if (schedulesRes.error) throw schedulesRes.error;

  const daySchedules = (schedulesRes.data || []).filter(
    (s) =>
      (!excludeScheduleId ||
        (String(s.schedule_id) !== String(excludeScheduleId) &&
          String(s.schedule_code) !== String(excludeScheduleId))) &&
      hoursOverlap(s.start_hour, s.end_hour, startHour, endHour),
  );

  return (roomsRes.data || [])
    .map((room) => {
      const blocker = daySchedules.find(
        (s) =>
          (s.room_id && Number(s.room_id) === Number(room.room_id)) ||
          String(s.room_name || "").toLowerCase() === String(room.room_name || "").toLowerCase(),
      );
      const isMaintenance = room.status === "Maintenance";
      const freeAtSlot = !isMaintenance && !blocker;
      return {
        id: room.room_code,
        room_id: room.room_id,
        name: room.room_name,
        building: room.building,
        floor: room.floor,
        type: room.room_type,
        capacity: room.capacity,
        equipment: room.equipment,
        status: room.status,
        freeAtSlot,
        reason: isMaintenance
          ? "Under Maintenance"
          : blocker
            ? `Occupied by ${blocker.course_code} (${blocker.section})`
            : "Available for this slot",
      };
    })
    .sort((a, b) => Number(b.freeAtSlot) - Number(a.freeAtSlot));
}

async function ensureTimeSlot(supabase, day, startHour, endHour) {
  const startTime = `${String(startHour).padStart(2, "0")}:00:00`;
  const endTime = `${String(endHour).padStart(2, "0")}:00:00`;
  const existing = await supabase
    .from("timeslots_records")
    .select("time_slot_id")
    .eq("day", day)
    .eq("start_hour", startHour)
    .eq("end_hour", endHour)
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) return existing.data.time_slot_id;

  const nextSlotId = await nextNumericId(supabase, "timeslots_records", "time_slot_id");
  const inserted = await supabase
    .from("timeslots_records")
    .insert({
      time_slot_id: nextSlotId,
      day,
      start_hour: startHour,
      end_hour: endHour,
      start_time: startTime,
      end_time: endTime,
    })
    .select("time_slot_id")
    .single();
  if (inserted.error) throw inserted.error;
  return inserted.data.time_slot_id;
}

function buildConflictRecommendation(conflict, { schedules, rooms, faculty, availabilities }) {
  const schedById = new Map(schedules.map((s) => [Number(s.schedule_id), s]));
  const availByFaculty = new Map(availabilities.map((a) => [a.faculty_id, a]));
  const targetId = conflict.related_schedule_id || conflict.schedule_id;
  const target = targetId ? schedById.get(Number(targetId)) : null;

  if (!target) {
    return {
      strategy: "Chairperson Load Approval / Rebalance",
      confidence: 88,
      canAutoApply: true,
      targetScheduleCode: null,
      targetScheduleId: null,
      summary: "Record Department Chairperson approval or reassign one class to an underloaded faculty member in the same college.",
      before: null,
      after: null,
      reasons: [
        "Final teaching load decisions remain under the Department Chairperson's responsibility.",
        "Recording an official override clears the warning while keeping an audit trail for Dean review.",
        "Optionally, you may also reassign one section via Faculty Management to balance units.",
      ],
      applyPayload: { type: "override" },
    };
  }

  const others = schedules.filter((s) => Number(s.schedule_id) !== Number(target.schedule_id));
  const targetAvail = target.faculty_id ? availByFaculty.get(target.faculty_id) : null;
  const duration = Math.max(1, Number(target.end_hour) - Number(target.start_hour));

  const before = {
    day: target.day,
    start_hour: Number(target.start_hour),
    end_hour: Number(target.end_hour),
    room: target.room_name,
    instructor: target.instructor_name,
  };

  // Helper: check if room is free at day/sh/eh
  const isRoomFree = (roomId, day, sh, eh) =>
    !others.some(
      (o) =>
        o.day === day &&
        hoursOverlap(o.start_hour, o.end_hour, sh, eh) &&
        Number(o.room_id) === Number(roomId),
    );

  // Helper: check if faculty & section are free at day/sh/eh
  const isFacultyFree = (facultyId, day, sh, eh) =>
    !facultyId ||
    !others.some(
      (o) =>
        o.day === day &&
        hoursOverlap(o.start_hour, o.end_hour, sh, eh) &&
        o.faculty_id === facultyId,
    );

  const isSectionFree = (section, day, sh, eh) =>
    !others.some(
      (o) =>
        o.day === day &&
        hoursOverlap(o.start_hour, o.end_hour, sh, eh) &&
        normalizeSection(o.section) === normalizeSection(section),
    );

  const activeRooms = rooms
    .filter((r) => r.status !== "Maintenance")
    .map((r) => ({ ...r, department: inferRoomDepartment(r) }))
    .sort((a, b) => {
      const aSameDept = a.department === target.department ? 1 : 0;
      const bSameDept = b.department === target.department ? 1 : 0;
      if (aSameDept !== bSameDept) return bSameDept - aSameDept;
      return Number(b.status === "Available") - Number(a.status === "Available");
    });

  // Strategy 1: Room Double-Booking or Room Unavailable (when faculty & section have no overlap at the same time)
  if (
    (conflict.category === "Room Double-Booking" || conflict.category === "Room Unavailable") &&
    isFacultyFree(target.faculty_id, target.day, target.start_hour, target.end_hour) &&
    isSectionFree(target.section, target.day, target.start_hour, target.end_hour)
  ) {
    const bestRoom = activeRooms.find(
      (r) =>
        Number(r.room_id) !== Number(target.room_id) &&
        isRoomFree(r.room_id, target.day, target.start_hour, target.end_hour),
    );
    if (bestRoom) {
      const sameDept = bestRoom.department === target.department;
      return {
        strategy: sameDept ? "Relocate to Free Department Room" : "Relocate to Available Campus Room",
        confidence: sameDept ? 98 : 93,
        canAutoApply: true,
        targetScheduleCode: target.schedule_code,
        targetScheduleId: target.schedule_id,
        summary: `Move ${target.course_code} (${target.section}) from ${target.room_name} to ${bestRoom.room_name} keeping ${formatHourRange(target.day, target.start_hour, target.end_hour)}.`,
        before,
        after: { ...before, room: bestRoom.room_name },
        reasons: [
          `Immediately eliminates the ${conflict.category} without changing class day or time.`,
          sameDept
            ? `${bestRoom.room_name} belongs directly to ${target.department} (${bestRoom.building}).`
            : `${bestRoom.room_name} (${bestRoom.building}) is open and available for this exact slot.`,
          `Zero disruption to ${target.instructor_name} and section ${target.section}'s timetable.`,
          `Verified 0 new room, faculty, section, or lunch-break conflicts.`,
        ],
        applyPayload: {
          type: "room",
          schedule_id: target.schedule_id,
          room_id: bestRoom.room_id,
          room_name: bestRoom.room_name,
        },
      };
    }
  }

  // Strategy 2: Reassign to an available faculty member in the SAME department (for Faculty Overlap when keeping slot & room is better)
  if (
    conflict.category === "Faculty Overlap" &&
    isSectionFree(target.section, target.day, target.start_hour, target.end_hour)
  ) {
    const candidateRoom = activeRooms.find((r) =>
      isRoomFree(r.room_id, target.day, target.start_hour, target.end_hour),
    );
    const sameDeptFaculty = faculty
      .filter(
        (f) =>
          f.faculty_id !== target.faculty_id &&
          f.role !== "chair" &&
          f.status !== "Inactive" &&
          f.status !== "On Leave" &&
          f.department === target.department,
      )
      .sort((a, b) => Number(a.units || 0) - Number(b.units || 0));

    for (const altFac of sameDeptFaculty) {
      if (!isFacultyFree(altFac.faculty_id, target.day, target.start_hour, target.end_hour)) continue;
      const altAvail = availByFaculty.get(altFac.faculty_id);
      const probe = {
        ...target,
        faculty_id: altFac.faculty_id,
        instructor_name: altFac.faculty_name,
      };
      if (checkAvailabilityViolation(probe, altAvail)) continue;
      if (Number(altFac.units || 0) + 3 > Number(altFac.max_units || 24)) continue;

      const needRoomMove =
        !isRoomFree(target.room_id, target.day, target.start_hour, target.end_hour);
      const chosenRoom = needRoomMove ? candidateRoom : { room_id: target.room_id, room_name: target.room_name };
      if (!chosenRoom) continue;

      return {
        strategy: "Reassign to Available Department Instructor",
        confidence: 95,
        canAutoApply: true,
        targetScheduleCode: target.schedule_code,
        targetScheduleId: target.schedule_id,
        summary: `Reassign ${target.course_code} (${target.section}) to ${altFac.faculty_name}${needRoomMove ? ` in ${chosenRoom.room_name}` : ""} on ${formatHourRange(target.day, target.start_hour, target.end_hour)}.`,
        before,
        after: {
          ...before,
          instructor: altFac.faculty_name,
          room: chosenRoom.room_name,
        },
        reasons: [
          `Resolves ${target.instructor_name}'s simultaneous class conflict while keeping section ${target.section}'s original time slot.`,
          `${altFac.faculty_name} is in ${target.department} with current load of ${altFac.units}/${altFac.max_units} units (lowest available load).`,
          `Confirmed free on ${formatHourRange(target.day, target.start_hour, target.end_hour)} and aligned with their saved teaching availability.`,
          needRoomMove
            ? `Also moves the class to free room ${chosenRoom.room_name} to eliminate room double-booking simultaneously.`
            : `Keeps the existing room (${chosenRoom.room_name}) conflict-free.`,
        ],
        applyPayload: {
          type: "reschedule",
          schedule_id: target.schedule_id,
          day: target.day,
          start_hour: Number(target.start_hour),
          end_hour: Number(target.end_hour),
          room_id: chosenRoom.room_id,
          room_name: chosenRoom.room_name,
          faculty_id: altFac.faculty_id,
          instructor_name: altFac.faculty_name,
        },
      };
    }
  }

  // Strategy 3: Shift to the cleanest conflict-free time slot (respecting faculty availability, lunch break, same day preferred first)
  const dayOrder = [target.day, ...ALL_DAYS.slice(0, 5).filter((d) => d !== target.day)];
  const hourOrder = [8, 9, 10, 13, 14, 15, 16, 17, 7];

  for (const day of dayOrder) {
    for (const sh of hourOrder) {
      const eh = sh + duration;
      if (eh > 20) continue;
      if (sh < 13 && eh > 12) continue; // Protect mandatory 12-1PM lunch break

      const probe = { ...target, day, start_hour: sh, end_hour: eh };
      if (checkAvailabilityViolation(probe, targetAvail)) continue;
      if (!isFacultyFree(target.faculty_id, day, sh, eh)) continue;
      if (!isSectionFree(target.section, day, sh, eh)) continue;

      const sameRoom = activeRooms.find(
        (r) => Number(r.room_id) === Number(target.room_id) && isRoomFree(r.room_id, day, sh, eh),
      );
      const chosenRoom = sameRoom || activeRooms.find((r) => isRoomFree(r.room_id, day, sh, eh));
      if (!chosenRoom) continue;

      const keptSameDay = day === target.day;
      const keptSameRoom = Number(chosenRoom.room_id) === Number(target.room_id);
      const confidence = 92 + (keptSameDay ? 4 : 0) + (keptSameRoom ? 2 : 0);

      return {
        strategy: keptSameDay
          ? "Shift Time Slot (Same Day & Preferred Hours)"
          : "Reschedule to Conflict-Free Preferred Slot",
        confidence: Math.min(99, confidence),
        canAutoApply: true,
        targetScheduleCode: target.schedule_code,
        targetScheduleId: target.schedule_id,
        summary: `Move ${target.course_code} (${target.section}) to ${formatHourRange(day, sh, eh)} in ${chosenRoom.room_name}.`,
        before,
        after: {
          day,
          start_hour: sh,
          end_hour: eh,
          room: chosenRoom.room_name,
          instructor: target.instructor_name,
        },
        reasons: [
          `Completely resolves the ${conflict.category} with 0 new room, faculty, or section overlaps.`,
          `Avoids the mandatory 12:00 PM – 1:00 PM campus lunch break.`,
          `Matches ${target.instructor_name}'s saved availability days and preferred teaching hours.`,
          keptSameDay
            ? `Stays on ${day} to minimize schedule disruption for students and instructor.`
            : `Selected ${day} as the earliest clean conflict-free day for ${target.instructor_name} and ${target.section}.`,
          keptSameRoom
            ? `Retains assigned room ${chosenRoom.room_name}.`
            : `Assigns available room ${chosenRoom.room_name} (${chosenRoom.department}).`,
        ],
        applyPayload: {
          type: "reschedule",
          schedule_id: target.schedule_id,
          day,
          start_hour: sh,
          end_hour: eh,
          room_id: chosenRoom.room_id,
          room_name: chosenRoom.room_name,
          faculty_id: target.faculty_id,
          instructor_name: target.instructor_name,
        },
      };
    }
  }

  // Fallback: Chairperson override
  return {
    strategy: "Department Chairperson Override",
    confidence: 80,
    canAutoApply: true,
    targetScheduleCode: target.schedule_code,
    targetScheduleId: target.schedule_id,
    summary: `Approve ${target.course_code} (${target.section}) via Chairperson override.`,
    before,
    after: before,
    reasons: [
      "No automatic conflict-free slot was open under current room and availability constraints.",
      "Final scheduling authority rests with the Department Chairperson.",
      "You can also manually adjust day, hour, room, or instructor using Swap Slot.",
    ],
    applyPayload: { type: "override" },
  };
}

async function applyConflictRecommendation(supabase, conflictId) {
  const { data: conflict, error: fetchErr } = await supabase
    .from("schedule_conflicts")
    .select("*")
    .eq("conflict_id", conflictId)
    .maybeSingle();
  if (fetchErr) throw fetchErr;
  if (!conflict) return { found: false };

  const termId = conflict.term_id;
  const [schedulesRes, roomsRes, facultyRes, availRes] = await Promise.all([
    supabase.from("schedule_records").select("*").eq("term_id", termId),
    supabase.from("room_records").select("*"),
    supabase.from("faculty_records").select("*"),
    supabase.from("faculty_availability").select("*"),
  ]);
  for (const r of [schedulesRes, roomsRes, facultyRes, availRes]) {
    if (r.error) throw r.error;
  }

  const rec = buildConflictRecommendation(conflict, {
    schedules: schedulesRes.data || [],
    rooms: roomsRes.data || [],
    faculty: facultyRes.data || [],
    availabilities: availRes.data || [],
  });

  const payload = rec.applyPayload;
  if (payload.type === "override") {
    await supabase
      .from("schedule_conflicts")
      .update({
        resolved: true,
        resolution_note: "Resolved via Department Chairperson override",
        resolved_at: new Date().toISOString(),
      })
      .eq("conflict_id", conflictId);
    await syncTermAudit(supabase, termId);
    return {
      found: true,
      action: "override",
      message: rec.summary,
      recommendation: rec,
    };
  }

  const target = (schedulesRes.data || []).find(
    (s) => Number(s.schedule_id) === Number(payload.schedule_id),
  );
  if (!target) {
    await syncTermAudit(supabase, termId);
    return { found: true, action: "cleaned", message: "Cleared stale conflict.", recommendation: rec };
  }

  if (payload.type === "room") {
    await supabase
      .from("schedule_records")
      .update({ room_id: payload.room_id, room_name: payload.room_name })
      .eq("schedule_id", target.schedule_id);
    if (target.class_id) {
      await supabase
        .from("class_records")
        .update({ room_id: payload.room_id, room_name: payload.room_name })
        .eq("class_id", target.class_id);
    }
    await syncTermAudit(supabase, termId);
    return {
      found: true,
      action: "reassigned_room",
      message: rec.summary,
      recommendation: rec,
      schedule: { ...target, room_id: payload.room_id, room_name: payload.room_name },
    };
  }

  // Full reschedule (day/time/room/instructor)
  const timeSlotId = await ensureTimeSlot(supabase, payload.day, payload.start_hour, payload.end_hour);
  const scheduleText = formatHourRange(payload.day, payload.start_hour, payload.end_hour);

  await supabase
    .from("schedule_records")
    .update({
      day: payload.day,
      start_hour: payload.start_hour,
      end_hour: payload.end_hour,
      time_slot_id: timeSlotId,
      room_id: payload.room_id,
      room_name: payload.room_name,
      faculty_id: payload.faculty_id,
      instructor_name: payload.instructor_name,
    })
    .eq("schedule_id", target.schedule_id);

  if (target.class_id) {
    await supabase
      .from("class_records")
      .update({
        room_id: payload.room_id,
        room_name: payload.room_name,
        faculty_id: payload.faculty_id,
        faculty_name: payload.instructor_name,
        schedule_text: scheduleText,
      })
      .eq("class_id", target.class_id);
  }

  await syncTermAudit(supabase, termId);
  return {
    found: true,
    action: "rescheduled",
    message: rec.summary,
    recommendation: rec,
    schedule: {
      ...target,
      day: payload.day,
      start_hour: payload.start_hour,
      end_hour: payload.end_hour,
      room_id: payload.room_id,
      room_name: payload.room_name,
      faculty_id: payload.faculty_id,
      instructor_name: payload.instructor_name,
    },
  };
}

async function autoResolveConflict(supabase, conflictId) {
  return applyConflictRecommendation(supabase, conflictId);
}

module.exports = {
  DAY_SHORT_TO_FULL,
  inferRoomDepartment,
  formatHour,
  formatHourRange,
  hoursOverlap,
  nextNumericId,
  analyzeSchedules,
  syncTermAudit,
  findSmartRooms,
  ensureTimeSlot,
  buildConflictRecommendation,
  applyConflictRecommendation,
  autoResolveConflict,
};
