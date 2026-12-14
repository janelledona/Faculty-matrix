const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const { createClient } = require("@supabase/supabase-js");
const {
  nextNumericId,
  ensureTimeSlot,
  formatHourRange,
  syncTermAudit,
} = require("./conflictEngine");

const supabase = createClient(
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_KEY,
  { auth: { persistSession: false } },
);

async function main() {
  console.log("Expanding authentic CHMSU courses, classes, and schedules for every college...");

  // 1. Additional authentic CHMSU courses across CAS, COE, CBMA, COED, CIT
  const extraCourses = [
    // College of Arts and Sciences (CAS)
    { course_code: "MATH202", course_name: "Linear Algebra & Matrix Theory", units: 3, hours: 2, course_type: "Lec", department_id: 5, department: "College of Arts and Sciences", prerequisites: "MATH101", description: "Vector spaces, linear transformations, eigenvalues, and applied matrix computations.", status: "Active" },
    { course_code: "PSY205", course_name: "Theories of Personality", units: 3, hours: 2, course_type: "Lec", department_id: 5, department: "College of Arts and Sciences", prerequisites: "PSY102", description: "Major classical and contemporary psychological theories of human personality.", status: "Active" },
    { course_code: "ENG101", course_name: "Purposive Communication & Discourse", units: 3, hours: 2, course_type: "Lec", department_id: 5, department: "College of Arts and Sciences", prerequisites: "None", description: "Academic writing, multimodal communication, and critical discourse analysis.", status: "Active" },
    { course_code: "SOC101", course_name: "Philippine Society & Public Governance", units: 3, hours: 2, course_type: "Lec", department_id: 5, department: "College of Arts and Sciences", prerequisites: "None", description: "Social structures, civic institutions, and contemporary public administration.", status: "Active" },
    // College of Engineering (COE)
    { course_code: "ME201", course_name: "Engineering Thermodynamics 1", units: 3, hours: 2, course_type: "Lec", department_id: 2, department: "College of Engineering", prerequisites: "MATH101", description: "Laws of thermodynamics, energy balance, pure substances, and heat cycles.", status: "Active" },
    { course_code: "CE205", course_name: "Elementary & Higher Surveying", units: 3, hours: 3, course_type: "Lab", department_id: 2, department: "College of Engineering", prerequisites: "CE201", description: "Field leveling, traversing, topographic mapping, and total-station surveying.", status: "Active" },
    // College of Business Management & Accountancy (CBMA)
    { course_code: "ENT101", course_name: "The Entrepreneurial Mind & Innovation", units: 3, hours: 2, course_type: "Lec", department_id: 3, department: "College of Business Management & Accountancy", prerequisites: "None", description: "Opportunity recognition, lean canvas design, venture creation, and innovation.", status: "Active" },
    { course_code: "HM102", course_name: "Hospitality & Tourism Operations", units: 3, hours: 3, course_type: "Lab", department_id: 3, department: "College of Business Management & Accountancy", prerequisites: "None", description: "Front-office operations, culinary service standards, and sustainable tourism.", status: "Active" },
    // College of Education (COED)
    { course_code: "EDUC201", course_name: "Facilitating Learner-Centered Teaching", units: 3, hours: 2, course_type: "Lec", department_id: 4, department: "College of Education", prerequisites: "EDUC101", description: "Metacognitive strategies, differentiated instruction, and active classroom learning.", status: "Active" },
    { course_code: "EDUC301", course_name: "Assessment in Learning 1", units: 3, hours: 2, course_type: "Lec", department_id: 4, department: "College of Education", prerequisites: "EDUC201", description: "Rubric construction, test validity, reliability, and classroom evaluation analytics.", status: "Active" },
    { course_code: "BTVT101", course_name: "Foundations of Tech-Voc Education", units: 3, hours: 2, course_type: "Lec", department_id: 4, department: "College of Education", prerequisites: "None", description: "Competency-based TVET pedagogy, TESDA frameworks, and workshop safety.", status: "Active" },
    // College of Industrial Technology (CIT)
    { course_code: "IND105", course_name: "Industrial Drafting & Blueprint Reading", units: 3, hours: 3, course_type: "Lab", department_id: 6, department: "College of Industrial Technology", prerequisites: "None", description: "Orthographic projection, CAD schematics, and industrial technical specifications.", status: "Active" },
    { course_code: "IND210", course_name: "Mechatronics & Pneumatic Control", units: 3, hours: 3, course_type: "Lab", department_id: 6, department: "College of Industrial Technology", prerequisites: "IND101", description: "Electro-pneumatic circuits, sensors, microcontrollers, and industrial automation.", status: "Active" },
  ];

  const { data: existingCourses } = await supabase.from("course_records").select("*");
  const existingCodes = new Set((existingCourses || []).map((c) => c.course_code));
  let nextCourseId = await nextNumericId(supabase, "course_records", "course_id");

  const coursesToInsert = extraCourses
    .filter((c) => !existingCodes.has(c.course_code))
    .map((c) => ({ course_id: nextCourseId++, ...c }));

  if (coursesToInsert.length > 0) {
    const r = await supabase.from("course_records").insert(coursesToInsert);
    if (r.error) throw r.error;
    console.log(`Inserted ${coursesToInsert.length} new department courses.`);
  }

  // Reload full catalogs
  const [coursesRes, facultyRes, roomsRes, classesRes, termsRes] = await Promise.all([
    supabase.from("course_records").select("*"),
    supabase.from("faculty_records").select("*"),
    supabase.from("room_records").select("*"),
    supabase.from("class_records").select("*"),
    supabase.from("academicterm_records").select("*").eq("term_status", "Active").limit(1).maybeSingle(),
  ]);

  const activeTermId = termsRes.data?.term_id ?? 2;
  const courseByCode = new Map((coursesRes.data || []).map((c) => [c.course_code, c]));
  const facById = new Map((facultyRes.data || []).map((f) => [f.faculty_id, f]));
  const roomByCode = new Map((roomsRes.data || []).map((r) => [r.room_code, r]));
  const existingClassKeys = new Set(
    (classesRes.data || []).map((c) => `${c.course_code}::${c.section}`),
  );

  // 2. Additional authentic classes & plotted schedules per department (non-conflicting slots!)
  const extraClasses = [
    // College of Arts and Sciences (CAS)
    { disp: "CLS-031", code: "MATH202", sec: "BSAM 2-A", prog: "BSAM", yr: 2, fid: "FAC-013", rcode: "CAS-301", day: "Mon", sh: 13, eh: 15, stu: 36, conf: true, pub: true },
    { disp: "CLS-032", code: "PSY205",  sec: "BSPSY 2-B", prog: "BSPSY", yr: 2, fid: "FAC-014", rcode: "CAS-301", day: "Tue", sh: 10, eh: 12, stu: 40, conf: true, pub: true },
    { disp: "CLS-033", code: "ENG101",  sec: "BAEL 1-A", prog: "BAEL", yr: 1, fid: "FAC-014", rcode: "AUD-MAIN", day: "Thu", sh: 8, eh: 10, stu: 48, conf: true, pub: true },
    { disp: "CLS-034", code: "SOC101",  sec: "BASS 1-A", prog: "BASS", yr: 1, fid: "FAC-013", rcode: "CAS-301", day: "Wed", sh: 13, eh: 15, stu: 42, conf: true, pub: true },
    { disp: "CLS-035", code: "ENG101",  sec: "BAEL 1-B", prog: "BAEL", yr: 1, fid: "FAC-014", rcode: null, stu: 38 }, // Unassigned CAS
    // College of Engineering (COE)
    { disp: "CLS-036", code: "ME201",   sec: "BSME 2-A", prog: "BSME", yr: 2, fid: "FAC-007", rcode: "ENG-101", day: "Thu", sh: 8, eh: 10, stu: 44, conf: true, pub: true },
    { disp: "CLS-037", code: "CE205",   sec: "BSCE 2-C", prog: "BSCE", yr: 2, fid: "FAC-006", rcode: "ENG-CAD", day: "Thu", sh: 13, eh: 16, stu: 36, conf: true, pub: true },
    // College of Business Management & Accountancy (CBMA)
    { disp: "CLS-038", code: "ENT101",  sec: "BSENT 1-A", prog: "BSENT", yr: 1, fid: "FAC-009", rcode: "CBMA-201", day: "Wed", sh: 10, eh: 12, stu: 45, conf: true, pub: true },
    { disp: "CLS-039", code: "HM102",   sec: "BSHM 1-A", prog: "BSHM", yr: 1, fid: "FAC-009", rcode: "CBMA-202", day: "Fri", sh: 13, eh: 16, stu: 38, conf: true, pub: true },
    // College of Education (COED)
    { disp: "CLS-040", code: "EDUC201", sec: "BSED 2-B", prog: "BSED", yr: 2, fid: "FAC-010", rcode: "EDUC-104", day: "Thu", sh: 10, eh: 12, stu: 41, conf: true, pub: true },
    { disp: "CLS-041", code: "EDUC301", sec: "BEED 3-A", prog: "BEED", yr: 3, fid: "FAC-011", rcode: "EDUC-104", day: "Mon", sh: 13, eh: 15, stu: 39, conf: true, pub: true },
    { disp: "CLS-042", code: "BTVT101", sec: "BTVTED 1-A", prog: "BTVTED", yr: 1, fid: "FAC-011", rcode: "EDUC-205", day: "Tue", sh: 13, eh: 15, stu: 35, conf: true, pub: true },
    // College of Industrial Technology (CIT)
    { disp: "CLS-043", code: "IND105",  sec: "BSIND 1-B", prog: "BSIND", yr: 1, fid: "FAC-015", rcode: "CIT-W101", day: "Mon", sh: 13, eh: 16, stu: 34, conf: true, pub: true },
    { disp: "CLS-044", code: "IND210",  sec: "BSIND 2-B", prog: "BSIND", yr: 2, fid: "FAC-015", rcode: "CIT-W101", day: "Wed", sh: 8, eh: 11, stu: 32, conf: true, pub: true },
  ];

  let nextClsId = await nextNumericId(supabase, "class_records", "class_id");
  let nextSchId = await nextNumericId(supabase, "schedule_records", "schedule_id");
  let nextPubId = await nextNumericId(supabase, "published_schedule", "published_id");
  let addedClasses = 0;

  for (const item of extraClasses) {
    const key = `${item.code}::${item.sec}`;
    if (existingClassKeys.has(key)) continue;

    const c = courseByCode.get(item.code);
    const f = facById.get(item.fid);
    const rm = item.rcode ? roomByCode.get(item.rcode) : null;
    if (!c || !f) continue;

    const classId = nextClsId++;
    const isPlotted = Boolean(item.day && rm);
    const clsRes = await supabase.from("class_records").insert({
      class_id: classId,
      display_id: item.disp,
      term_id: activeTermId,
      course_id: c.course_id,
      course_code: c.course_code,
      class_name: c.course_name,
      program_code: item.prog,
      program_name: `${item.prog} Program`,
      year_level: item.yr,
      section: item.sec,
      department: c.department,
      faculty_id: f.faculty_id,
      faculty_name: f.faculty_name,
      room_id: rm?.room_id ?? null,
      room_name: rm?.room_name ?? "Unassigned",
      schedule_text: isPlotted ? formatHourRange(item.day, item.sh, item.eh) : "Not scheduled",
      student_count: item.stu,
      units: c.units,
      course_type: c.course_type,
      hours: c.hours,
      description: c.description,
      class_status: isPlotted ? "Scheduled" : "Unassigned",
    });
    if (clsRes.error) throw clsRes.error;
    addedClasses++;

    if (isPlotted) {
      const slotId = await ensureTimeSlot(supabase, item.day, item.sh, item.eh);
      const schId = nextSchId++;
      const schRes = await supabase.from("schedule_records").insert({
        schedule_id: schId,
        schedule_code: `SCH-${String(schId).padStart(3, "0")}`,
        term_id: activeTermId,
        class_id: classId,
        course_id: c.course_id,
        faculty_id: f.faculty_id,
        room_id: rm.room_id,
        time_slot_id: slotId,
        course_code: c.course_code,
        class_name: c.course_name,
        section: item.sec,
        instructor_name: f.faculty_name,
        room_name: rm.room_name,
        department: c.department,
        day: item.day,
        start_hour: item.sh,
        end_hour: item.eh,
        color_index: schId % 10,
        confirmed: Boolean(item.conf),
        conflict: false,
        schedule_status: item.pub ? "Published" : "Confirmed",
      });
      if (schRes.error) throw schRes.error;

      if (item.pub) {
        const pubRes = await supabase.from("published_schedule").insert({
          published_id: nextPubId++,
          schedule_id: schId,
          term_id: activeTermId,
          published_by: "CHAIR-001",
          publication_status: "Published",
          notes: `CHMSU Official Release — ${c.department}`,
        });
        if (pubRes.error) throw pubRes.error;
      }
    }
  }

  // Re-run audit so workloads & conflicts stay 100% synced
  await syncTermAudit(supabase, activeTermId);

  // Print per-department summary
  const [finalCourses, finalClasses] = await Promise.all([
    supabase.from("course_records").select("department"),
    supabase.from("class_records").select("department"),
  ]);
  const counts = {};
  for (const c of finalCourses.data || []) {
    counts[c.department] = counts[c.department] || { courses: 0, classes: 0 };
    counts[c.department].courses++;
  }
  for (const c of finalClasses.data || []) {
    counts[c.department] = counts[c.department] || { courses: 0, classes: 0 };
    counts[c.department].classes++;
  }
  console.log(`Added ${addedClasses} department-aligned classes/schedules.`);
  console.table(counts);
}

main().catch((err) => {
  console.error("Expand failed:", err);
  process.exit(1);
});
