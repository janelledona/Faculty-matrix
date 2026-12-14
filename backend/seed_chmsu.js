const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const { createClient } = require("@supabase/supabase-js");
const { syncTermAudit, formatHourRange } = require("./conflictEngine");

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_KEY;

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false },
});

// scrypt("password123", "facultymatrix_seed_v1")
const SEED_PASSWORD_HASH =
  "facultymatrix_seed_v1:0ba302e4d817225c2ee695899fbacdfaf0eaf883ea4e2af148927f3d62f8c495eb72188e4583beb0249ccf3d05c1c9aa6f9daaf2a1371d07ed2d694cc5ab4868";

async function clearTable(table, pkCol) {
  const { data, error } = await supabase.from(table).select(pkCol);
  if (error) throw new Error(`Select ${table}: ${error.message}`);
  if (!data || data.length === 0) return;
  const ids = data.map((r) => r[pkCol]);
  const { error: delErr } = await supabase.from(table).delete().in(pkCol, ids);
  if (delErr) throw new Error(`Delete ${table}: ${delErr.message}`);
}

async function seed() {
  console.log("Seeding complete Carlos Hilado Memorial State University dataset...");

  // 1. Clear child-to-parent tables cleanly
  await clearTable("audit_logs", "log_id");
  await clearTable("notifications", "notification_id");
  await clearTable("published_schedule", "published_id");
  await clearTable("schedule_conflicts", "conflict_id");
  await clearTable("schedule_records", "schedule_id");
  await clearTable("timeslots_records", "time_slot_id");
  await clearTable("class_records", "class_id");
  await clearTable("faculty_availability", "availability_id");
  await clearTable("room_records", "room_id");
  await clearTable("course_records", "course_id");
  await clearTable("faculty_records", "faculty_id");
  await clearTable("academicterm_records", "term_id");
  await clearTable("departments", "department_id");

  // 2. Departments (6 authentic CHMSU Colleges)
  const departments = [
    {
      department_id: 1,
      code: "CCS",
      name: "College of Computer Studies",
      chair_name: "Dr. Elena M. Navarro",
      description: "Alijis & Fortune Towne Campuses — BSIT, BSIS, and computing research programs.",
      status: "Active",
    },
    {
      department_id: 2,
      code: "COE",
      name: "College of Engineering",
      chair_name: "Engr. Ramon L. Villanueva",
      description: "Talisay Main Campus — Civil, Electrical, and Mechanical Engineering tracks.",
      status: "Active",
    },
    {
      department_id: 3,
      code: "CBMA",
      name: "College of Business Management & Accountancy",
      chair_name: "Dr. Clarissa T. Mendoza",
      description: "Fortune Towne Campus — Accountancy, Financial Management, and Entrepreneurship.",
      status: "Active",
    },
    {
      department_id: 4,
      code: "COED",
      name: "College of Education",
      chair_name: "Dr. Marites G. Soriano",
      description: "Talisay & Binalbagan Campuses — Secondary, Elementary, and Technical-Vocational Teacher Education.",
      status: "Active",
    },
    {
      department_id: 5,
      code: "CAS",
      name: "College of Arts and Sciences",
      chair_name: "Dr. Gregorio P. Alcantara",
      description: "Talisay Main Campus — Applied Mathematics, Psychology, Social Sciences, and English.",
      status: "Active",
    },
    {
      department_id: 6,
      code: "CIT",
      name: "College of Industrial Technology",
      chair_name: "Prof. Ernesto D. Magbanua",
      description: "Talisay & Alijis Campuses — Industrial Technology, Automotive, and Electronics Technology.",
      status: "Active",
    },
  ];
  let r = await supabase.from("departments").insert(departments);
  if (r.error) throw r.error;

  // 3. Academic Terms (3 terms: Archived, Active, Upcoming)
  const terms = [
    {
      term_id: 1,
      school_year: "2024-2025",
      semester: "Second Semester",
      term_label: "AY 2024-2025 · Second Semester",
      start_date: "2025-01-13",
      end_date: "2025-05-23",
      term_status: "Archived",
    },
    {
      term_id: 2,
      school_year: "2025-2026",
      semester: "First Semester",
      term_label: "AY 2025-2026 · First Semester",
      start_date: "2025-08-11",
      end_date: "2025-12-19",
      term_status: "Active",
    },
    {
      term_id: 3,
      school_year: "2025-2026",
      semester: "Second Semester",
      term_label: "AY 2025-2026 · Second Semester",
      start_date: "2026-01-12",
      end_date: "2026-05-22",
      term_status: "Upcoming",
    },
  ];
  r = await supabase.from("academicterm_records").insert(terms);
  if (r.error) throw r.error;

  // 4. Faculty Roster (16 CHMSU faculty across all 6 colleges)
  const faculty = [
    { faculty_id: "CHAIR-001", faculty_name: "Dr. Elena M. Navarro", email: "chair@chmsu.edu.ph", role: "chair", department_id: 1, department: "College of Computer Studies", faculty_rank: "Department Chairperson", specialization: "Software Engineering & Academic Systems", employment: "Full-Time", faculty_type: "chair", max_units: 12, status: "Active", initials: "EN", hue: 152 },
    { faculty_id: "FAC-001", faculty_name: "Prof. Mario R. Santos", email: "mario.santos@chmsu.edu.ph", role: "faculty", department_id: 1, department: "College of Computer Studies", faculty_rank: "Instructor III", specialization: "Programming & Data Structures", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "MS", hue: 145 },
    { faculty_id: "FAC-002", faculty_name: "Dr. Rosa L. Cruz", email: "rosa.cruz@chmsu.edu.ph", role: "faculty", department_id: 1, department: "College of Computer Studies", faculty_rank: "Associate Professor II", specialization: "Algorithms & Operating Systems", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "RC", hue: 168 },
    { faculty_id: "FAC-003", faculty_name: "Prof. Carlo V. Bautista", email: "carlo.bautista@chmsu.edu.ph", role: "faculty", department_id: 1, department: "College of Computer Studies", faculty_rank: "Assistant Professor I", specialization: "Database Systems & Cloud Infrastructure", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "CB", hue: 132 },
    { faculty_id: "FAC-004", faculty_name: "Dr. Ana P. Dela Cruz", email: "ana.delacruz@chmsu.edu.ph", role: "faculty", department_id: 1, department: "College of Computer Studies", faculty_rank: "Associate Professor I", specialization: "Cybersecurity & Information Assurance", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "AD", hue: 195 },
    { faculty_id: "FAC-005", faculty_name: "Prof. Jay D. Mercado", email: "jay.mercado@chmsu.edu.ph", role: "faculty", department_id: 1, department: "College of Computer Studies", faculty_rank: "Instructor II", specialization: "Web & Mobile Application Development", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "JM", hue: 180 },
    { faculty_id: "FAC-006", faculty_name: "Engr. Ramon L. Villanueva", email: "ramon.villanueva@chmsu.edu.ph", role: "faculty", department_id: 2, department: "College of Engineering", faculty_rank: "Associate Professor III", specialization: "Structural & Civil Engineering", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "RV", hue: 210 },
    { faculty_id: "FAC-007", faculty_name: "Engr. Paolo S. Gutierrez", email: "paolo.gutierrez@chmsu.edu.ph", role: "faculty", department_id: 2, department: "College of Engineering", faculty_rank: "Assistant Professor II", specialization: "Electrical Circuits & Power Systems", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "PG", hue: 225 },
    { faculty_id: "FAC-008", faculty_name: "Dr. Clarissa T. Mendoza", email: "clarissa.mendoza@chmsu.edu.ph", role: "faculty", department_id: 3, department: "College of Business Management & Accountancy", faculty_rank: "Full Professor I", specialization: "Financial Accounting & Auditing", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "CM", hue: 38 },
    { faculty_id: "FAC-009", faculty_name: "Prof. Miguel A. Tan", email: "miguel.tan@chmsu.edu.ph", role: "faculty", department_id: 3, department: "College of Business Management & Accountancy", faculty_rank: "Instructor III", specialization: "Strategic Management & Operations", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "MT", hue: 28 },
    { faculty_id: "FAC-010", faculty_name: "Dr. Marites G. Soriano", email: "marites.soriano@chmsu.edu.ph", role: "faculty", department_id: 4, department: "College of Education", faculty_rank: "Associate Professor IV", specialization: "Curriculum Development & Pedagogy", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "MS", hue: 275 },
    { faculty_id: "FAC-011", faculty_name: "Prof. Lorna B. Espino", email: "lorna.espino@chmsu.edu.ph", role: "faculty", department_id: 4, department: "College of Education", faculty_rank: "Assistant Professor I", specialization: "Educational Technology & Assessment", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "LE", hue: 290 },
    { faculty_id: "FAC-012", faculty_name: "Prof. Dana K. Lim", email: "dana.lim@chmsu.edu.ph", role: "faculty", department_id: 1, department: "College of Computer Studies", faculty_rank: "Lecturer (Part-Time)", specialization: "Enterprise Information Systems", employment: "Part-Time", faculty_type: "part-time", max_units: 12, status: "Active", initials: "DL", hue: 162 },
    { faculty_id: "FAC-013", faculty_name: "Dr. Gregorio P. Alcantara", email: "gregorio.alcantara@chmsu.edu.ph", role: "faculty", department_id: 5, department: "College of Arts and Sciences", faculty_rank: "Full Professor II", specialization: "Applied Mathematics & Statistics", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "GA", hue: 340 },
    { faculty_id: "FAC-014", faculty_name: "Prof. Sheila M. Ocampo", email: "sheila.ocampo@chmsu.edu.ph", role: "faculty", department_id: 5, department: "College of Arts and Sciences", faculty_rank: "Instructor II", specialization: "Developmental Psychology & Research", employment: "Part-Time", faculty_type: "part-time", max_units: 12, status: "Active", initials: "SO", hue: 320 },
    { faculty_id: "FAC-015", faculty_name: "Prof. Ernesto D. Magbanua", email: "ernesto.magbanua@chmsu.edu.ph", role: "faculty", department_id: 6, department: "College of Industrial Technology", faculty_rank: "Associate Professor I", specialization: "Industrial Electronics & Automation", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "Active", initials: "EM", hue: 16 },
    { faculty_id: "FAC-016", faculty_name: "Dr. Lena F. Reyes", email: "lena.reyes@chmsu.edu.ph", role: "faculty", department_id: 1, department: "College of Computer Studies", faculty_rank: "Full Professor I", specialization: "Artificial Intelligence & Machine Learning", employment: "Full-Time", faculty_type: "full-time", max_units: 24, status: "On Leave", initials: "LR", hue: 46 },
  ].map((f) => ({
    ...f,
    password_hash: SEED_PASSWORD_HASH,
    units: 0,
    subjects: [],
  }));
  r = await supabase.from("faculty_records").insert(faculty);
  if (r.error) throw r.error;

  // 5. Faculty Availability Preferences
  const stdAm = ["8:00 AM", "9:00 AM", "10:00 AM", "11:00 AM"];
  const stdPm = ["1:00 PM", "2:00 PM", "3:00 PM", "4:00 PM", "5:00 PM"];
  const stdDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
  const availabilities = faculty.map((f, idx) => {
    if (f.faculty_id === "FAC-002") {
      // Dr. Rosa Cruz unavailable at 7:00 AM -> triggers live Preference Violation on Tue 7-9AM
      return {
        availability_id: idx + 1,
        faculty_id: f.faculty_id,
        faculty_type: f.faculty_type,
        am_available: true,
        pm_available: true,
        available_days: stdDays,
        preferred_am_hours: stdAm,
        preferred_pm_hours: stdPm,
        notes: "Prefers 8:00 AM onwards; unavailable for 7:00 AM classes.",
      };
    }
    if (f.faculty_id === "FAC-012") {
      // Part-Time: MWF afternoons only
      return {
        availability_id: idx + 1,
        faculty_id: f.faculty_id,
        faculty_type: "part-time",
        am_available: false,
        pm_available: true,
        available_days: ["Monday", "Wednesday", "Friday"],
        preferred_am_hours: [],
        preferred_pm_hours: ["1:00 PM", "2:00 PM", "3:00 PM", "4:00 PM", "5:00 PM", "6:00 PM"],
        notes: "Industry practitioner; available MWF afternoon slots.",
      };
    }
    if (f.faculty_id === "FAC-014") {
      // Part-Time: TTh & Saturday
      return {
        availability_id: idx + 1,
        faculty_id: f.faculty_id,
        faculty_type: "part-time",
        am_available: true,
        pm_available: true,
        available_days: ["Tuesday", "Thursday", "Saturday"],
        preferred_am_hours: ["8:00 AM", "9:00 AM", "10:00 AM", "11:00 AM"],
        preferred_pm_hours: ["1:00 PM", "2:00 PM", "3:00 PM"],
        notes: "Available Tuesday, Thursday, and Saturday.",
      };
    }
    return {
      availability_id: idx + 1,
      faculty_id: f.faculty_id,
      faculty_type: f.faculty_type,
      am_available: true,
      pm_available: true,
      available_days: [...stdDays, "Saturday"],
      preferred_am_hours: ["7:00 AM", ...stdAm],
      preferred_pm_hours: [...stdPm, "6:00 PM"],
      notes: "Standard CHMSU campus teaching availability.",
    };
  });
  r = await supabase.from("faculty_availability").insert(availabilities);
  if (r.error) throw r.error;

  // 6. Course Catalog (20 courses across all 6 CHMSU colleges)
  const courses = [
    { course_id: 1, course_code: "IT101", course_name: "Introduction to Computing", units: 3, hours: 2, course_type: "Lec", department_id: 1, department: "College of Computer Studies", prerequisites: "None", description: "Foundational concepts of computing systems, logic, and IT professionalism.", status: "Active" },
    { course_id: 2, course_code: "IT102", course_name: "Computer Programming 1", units: 3, hours: 3, course_type: "Lab", department_id: 1, department: "College of Computer Studies", prerequisites: "None", description: "Structured programming fundamentals, control flow, arrays, and debugging.", status: "Active" },
    { course_id: 3, course_code: "IT201", course_name: "Data Structures & Algorithms", units: 3, hours: 2, course_type: "Lec", department_id: 1, department: "College of Computer Studies", prerequisites: "IT102", description: "Linear and non-linear data structures, recursion, sorting, and algorithm analysis.", status: "Active" },
    { course_id: 4, course_code: "IT214", course_name: "Web Systems & Technologies", units: 3, hours: 3, course_type: "Lab", department_id: 1, department: "College of Computer Studies", prerequisites: "IT102", description: "Full-stack responsive web applications, REST APIs, and modern frontend engineering.", status: "Active" },
    { course_id: 5, course_code: "IT301", course_name: "Information Management & Databases", units: 3, hours: 3, course_type: "Lab", department_id: 1, department: "College of Computer Studies", prerequisites: "IT201", description: "Relational database design, normalization, PostgreSQL, and transaction management.", status: "Active" },
    { course_id: 6, course_code: "IT312", course_name: "Information Assurance & Security", units: 3, hours: 2, course_type: "Lec", department_id: 1, department: "College of Computer Studies", prerequisites: "IT301", description: "Cybersecurity controls, cryptography, network defense, and risk governance.", status: "Active" },
    { course_id: 7, course_code: "IS101", course_name: "Fundamentals of Information Systems", units: 3, hours: 2, course_type: "Lec", department_id: 1, department: "College of Computer Studies", prerequisites: "None", description: "Enterprise IT architecture, business workflows, and digital transformation.", status: "Active" },
    { course_id: 8, course_code: "IS204", course_name: "Systems Analysis & Design", units: 3, hours: 2, course_type: "Lec", department_id: 1, department: "College of Computer Studies", prerequisites: "IS101", description: "Requirements elicitation, UML modeling, prototyping, and software architecture.", status: "Active" },
    { course_id: 9, course_code: "CE201", course_name: "Engineering Mechanics (Statics)", units: 3, hours: 2, course_type: "Lec", department_id: 2, department: "College of Engineering", prerequisites: "MATH101", description: "Equilibrium of rigid bodies, trusses, centroids, and moments of inertia.", status: "Active" },
    { course_id: 10, course_code: "CE304", course_name: "Structural Theory & Analysis", units: 3, hours: 3, course_type: "Lab", department_id: 2, department: "College of Engineering", prerequisites: "CE201", description: "Analysis of determinate and indeterminate structures, shear, and bending moments.", status: "Active" },
    { course_id: 11, course_code: "EE202", course_name: "Electrical Circuits 1", units: 3, hours: 3, course_type: "Lab", department_id: 2, department: "College of Engineering", prerequisites: "MATH101", description: "DC/AC network theorems, nodal analysis, and laboratory instrumentation.", status: "Active" },
    { course_id: 12, course_code: "ACC101", course_name: "Financial Accounting & Reporting", units: 3, hours: 2, course_type: "Lec", department_id: 3, department: "College of Business Management & Accountancy", prerequisites: "None", description: "Accounting cycle, financial statements, and Philippine Financial Reporting Standards.", status: "Active" },
    { course_id: 13, course_code: "MGT201", course_name: "Operations & Supply Chain Management", units: 3, hours: 2, course_type: "Lec", department_id: 3, department: "College of Business Management & Accountancy", prerequisites: "None", description: "Production planning, quality management, inventory control, and logistics.", status: "Active" },
    { course_id: 14, course_code: "FIN301", course_name: "Corporate Financial Management", units: 3, hours: 2, course_type: "Lec", department_id: 3, department: "College of Business Management & Accountancy", prerequisites: "ACC101", description: "Capital budgeting, cost of capital, valuation, and corporate finance strategy.", status: "Active" },
    { course_id: 15, course_code: "EDUC101", course_name: "The Child & Adolescent Learner", units: 3, hours: 2, course_type: "Lec", department_id: 4, department: "College of Education", prerequisites: "None", description: "Cognitive, socio-emotional, and physical development principles in education.", status: "Active" },
    { course_id: 16, course_code: "EDUC205", course_name: "Technology for Teaching & Learning", units: 3, hours: 2, course_type: "Lab", department_id: 4, department: "College of Education", prerequisites: "EDUC101", description: "Integrating ICT, instructional media, and digital assessment in classrooms.", status: "Active" },
    { course_id: 17, course_code: "MATH101", course_name: "Calculus 1 with Analytic Geometry", units: 3, hours: 2, course_type: "Lec", department_id: 5, department: "College of Arts and Sciences", prerequisites: "None", description: "Limits, continuity, differentiation, optimization, and curve sketching.", status: "Active" },
    { course_id: 18, course_code: "PSY102", course_name: "Psychological Statistics", units: 3, hours: 2, course_type: "Lec", department_id: 5, department: "College of Arts and Sciences", prerequisites: "None", description: "Descriptive and inferential statistics applied to behavioral research.", status: "Active" },
    { course_id: 19, course_code: "IND101", course_name: "Industrial Electronics Fundamentals", units: 3, hours: 3, course_type: "Lab", department_id: 6, department: "College of Industrial Technology", prerequisites: "None", description: "Semiconductors, power supplies, PCB assembly, and industrial diagnostics.", status: "Active" },
    { course_id: 20, course_code: "IND204", course_name: "Programmable Logic Controllers (PLC)", units: 3, hours: 3, course_type: "Lab", department_id: 6, department: "College of Industrial Technology", prerequisites: "IND101", description: "Ladder logic programming, sensors, actuators, and automated factory control.", status: "Active" },
  ];
  r = await supabase.from("course_records").insert(courses);
  if (r.error) throw r.error;

  // 7. Campus Rooms & Laboratories (16 rooms across CHMSU buildings)
  const rooms = [
    { room_id: 1, room_code: "CCS-LAB1", room_name: "CCS Computer Lab 1", building: "CCS Building (Alijis)", floor: "2nd Floor", location: "CCS Building (Alijis) · 2nd Floor", room_type: "Computer Laboratory", capacity: 45, equipment: "45 Workstations, Dual Projector, Fiber LAN, AC", status: "Available" },
    { room_id: 2, room_code: "CCS-LAB2", room_name: "CCS Computer Lab 2", building: "CCS Building (Alijis)", floor: "2nd Floor", location: "CCS Building (Alijis) · 2nd Floor", room_type: "Computer Laboratory", capacity: 45, equipment: "45 Workstations, Smart TV, AC", status: "Occupied" },
    { room_id: 3, room_code: "CCS-301", room_name: "CCS Lecture Room 301", building: "CCS Building (Alijis)", floor: "3rd Floor", location: "CCS Building (Alijis) · 3rd Floor", room_type: "Lecture Room", capacity: 50, equipment: "Projector, Whiteboard, AC", status: "Available" },
    { room_id: 4, room_code: "CCS-302", room_name: "CCS Lecture Room 302", building: "CCS Building (Alijis)", floor: "3rd Floor", location: "CCS Building (Alijis) · 3rd Floor", room_type: "Lecture Room", capacity: 50, equipment: "Projector, Whiteboard, AC", status: "Available" },
    { room_id: 5, room_code: "CCS-NET", room_name: "CCS Networking & Security Lab", building: "CCS Building (Alijis)", floor: "3rd Floor", location: "CCS Building (Alijis) · 3rd Floor", room_type: "Specialized Lab", capacity: 35, equipment: "Cisco Racks, 35 PCs, Smart Board, AC", status: "Available" },
    { room_id: 6, room_code: "ENG-101", room_name: "Engineering Hall 101", building: "Engineering Building (Talisay)", floor: "1st Floor", location: "Engineering Building (Talisay) · 1st Floor", room_type: "Lecture Room", capacity: 55, equipment: "Projector, Drafting Display, AC", status: "Available" },
    { room_id: 7, room_code: "ENG-CAD", room_name: "CAD & Structural Lab", building: "Engineering Building (Talisay)", floor: "2nd Floor", location: "Engineering Building (Talisay) · 2nd Floor", room_type: "Specialized Lab", capacity: 40, equipment: "40 CAD Workstations, Plotter, AC", status: "Available" },
    { room_id: 8, room_code: "ENG-EE", room_name: "Electrical Systems Lab", building: "Engineering Building (Talisay)", floor: "2nd Floor", location: "Engineering Building (Talisay) · 2nd Floor", room_type: "Laboratory", capacity: 35, equipment: "Oscilloscopes, Power Benches, AC", status: "Available" },
    { room_id: 9, room_code: "CBMA-201", room_name: "CBMA Room 201", building: "CBMA Building (Fortune Towne)", floor: "2nd Floor", location: "CBMA Building (Fortune Towne) · 2nd Floor", room_type: "Lecture Room", capacity: 50, equipment: "Projector, Whiteboard, AC", status: "Available" },
    { room_id: 10, room_code: "CBMA-202", room_name: "CBMA Accounting Lab", building: "CBMA Building (Fortune Towne)", floor: "2nd Floor", location: "CBMA Building (Fortune Towne) · 2nd Floor", room_type: "Computer Laboratory", capacity: 45, equipment: "45 PCs, ERP/Accounting Software, AC", status: "Available" },
    { room_id: 11, room_code: "EDUC-104", room_name: "COED Demo Classroom 104", building: "Talisay Main Hall", floor: "1st Floor", location: "Talisay Main Hall · 1st Floor", room_type: "Lecture Room", capacity: 45, equipment: "Interactive Board, Sound System, AC", status: "Available" },
    { room_id: 12, room_code: "EDUC-205", room_name: "EdTech Multimedia Studio", building: "Talisay Main Hall", floor: "2nd Floor", location: "Talisay Main Hall · 2nd Floor", room_type: "Computer Laboratory", capacity: 40, equipment: "40 PCs, AV Capture, Projector, AC", status: "Available" },
    { room_id: 13, room_code: "CAS-301", room_name: "CAS Science & Math 301", building: "Talisay Main Hall", floor: "3rd Floor", location: "Talisay Main Hall · 3rd Floor", room_type: "Lecture Room", capacity: 50, equipment: "Projector, Dual Whiteboards, AC", status: "Available" },
    { room_id: 14, room_code: "AUD-MAIN", room_name: "CHMSU Green Auditorium", building: "Talisay Main Hall", floor: "Ground Floor", location: "Talisay Main Hall · Ground Floor", room_type: "Lecture Hall", capacity: 160, equipment: "Stage, Full AV, Dual Projectors, AC", status: "Available" },
    { room_id: 15, room_code: "CIT-W101", room_name: "CIT Electronics Workshop 1", building: "Alijis Tech Wing", floor: "1st Floor", location: "Alijis Tech Wing · 1st Floor", room_type: "Specialized Lab", capacity: 35, equipment: "PLC Trainers, Soldering Stations, AC", status: "Available" },
    { room_id: 16, room_code: "CIT-W102", room_name: "CIT Automation Lab 2", building: "Alijis Tech Wing", floor: "1st Floor", location: "Alijis Tech Wing · 1st Floor", room_type: "Specialized Lab", capacity: 35, equipment: "Robotics Kits, Pneumatic Trainers", status: "Maintenance" },
  ];
  r = await supabase.from("room_records").insert(rooms);
  if (r.error) throw r.error;

  // 8. Class Offerings for Active Term (Term 2: AY 2025-2026 First Semester)
  // 22 plotted classes + 8 unassigned classes ready for Class Scheduling!
  const classDefs = [
    // Plotted classes (1..22)
    { id: 1, disp: "CLS-001", cid: 1, sec: "BSIT 1-A", prog: "BSIT", yr: 1, fid: "FAC-001", rid: 3, day: "Mon", sh: 8, eh: 10, stu: 42, conf: true, pub: true },
    { id: 2, disp: "CLS-002", cid: 2, sec: "BSIT 1-B", prog: "BSIT", yr: 1, fid: "FAC-001", rid: 1, day: "Tue", sh: 8, eh: 11, stu: 40, conf: true, pub: true },
    { id: 3, disp: "CLS-003", cid: 3, sec: "BSIT 2-A", prog: "BSIT", yr: 2, fid: "FAC-002", rid: 3, day: "Tue", sh: 7, eh: 9, stu: 38, conf: false, pub: false }, // Soft: Preference violation (7AM)
    { id: 4, disp: "CLS-004", cid: 3, sec: "BSIT 2-B", prog: "BSIT", yr: 2, fid: "FAC-002", rid: 4, day: "Mon", sh: 10, eh: 12, stu: 39, conf: true, pub: true },
    { id: 5, disp: "CLS-005", cid: 5, sec: "BSIT 3-A", prog: "BSIT", yr: 3, fid: "FAC-003", rid: 2, day: "Mon", sh: 8, eh: 11, stu: 41, conf: false, pub: false }, // Hard: overlaps CLS-006 (Room + Faculty)
    { id: 6, disp: "CLS-006", cid: 4, sec: "BSIT 2-C", prog: "BSIT", yr: 2, fid: "FAC-003", rid: 2, day: "Mon", sh: 9, eh: 11, stu: 36, conf: false, pub: false }, // Hard: Room Double-Booking + Faculty Overlap
    { id: 7, disp: "CLS-007", cid: 4, sec: "BSIT 2-A", prog: "BSIT", yr: 2, fid: "FAC-005", rid: 1, day: "Thu", sh: 10, eh: 13, stu: 38, conf: false, pub: false }, // Hard: Lunch break 12-1PM violation
    { id: 8, disp: "CLS-008", cid: 6, sec: "BSIT 3-B", prog: "BSIT", yr: 3, fid: "FAC-004", rid: 5, day: "Wed", sh: 10, eh: 12, stu: 33, conf: true, pub: true },
    { id: 9, disp: "CLS-009", cid: 7, sec: "BSIS 1-A", prog: "BSIS", yr: 1, fid: "FAC-012", rid: 4, day: "Mon", sh: 13, eh: 15, stu: 40, conf: true, pub: true },
    { id: 10, disp: "CLS-010", cid: 8, sec: "BSIS 2-A", prog: "BSIS", yr: 2, fid: "FAC-012", rid: 4, day: "Wed", sh: 13, eh: 15, stu: 37, conf: true, pub: true },
    { id: 11, disp: "CLS-011", cid: 9, sec: "BSCE 2-A", prog: "BSCE", yr: 2, fid: "FAC-006", rid: 6, day: "Mon", sh: 8, eh: 10, stu: 48, conf: true, pub: true },
    { id: 12, disp: "CLS-012", cid: 10, sec: "BSCE 3-A", prog: "BSCE", yr: 3, fid: "FAC-006", rid: 7, day: "Wed", sh: 8, eh: 11, stu: 38, conf: true, pub: true },
    { id: 13, disp: "CLS-013", cid: 11, sec: "BSEE 2-A", prog: "BSEE", yr: 2, fid: "FAC-007", rid: 8, day: "Tue", sh: 13, eh: 16, stu: 32, conf: true, pub: true },
    { id: 14, disp: "CLS-014", cid: 12, sec: "BSA 1-A", prog: "BSA", yr: 1, fid: "FAC-008", rid: 9, day: "Mon", sh: 10, eh: 12, stu: 44, conf: true, pub: true },
    { id: 15, disp: "CLS-015", cid: 14, sec: "BSA 3-A", prog: "BSA", yr: 3, fid: "FAC-008", rid: 10, day: "Thu", sh: 13, eh: 15, stu: 40, conf: true, pub: true },
    { id: 16, disp: "CLS-016", cid: 13, sec: "BSBA 2-A", prog: "BSBA", yr: 2, fid: "FAC-009", rid: 9, day: "Tue", sh: 10, eh: 12, stu: 46, conf: true, pub: true },
    { id: 17, disp: "CLS-017", cid: 15, sec: "BSED 1-A", prog: "BSED", yr: 1, fid: "FAC-010", rid: 11, day: "Wed", sh: 8, eh: 10, stu: 42, conf: true, pub: true },
    { id: 18, disp: "CLS-018", cid: 16, sec: "BSED 2-A", prog: "BSED", yr: 2, fid: "FAC-011", rid: 12, day: "Fri", sh: 8, eh: 10, stu: 36, conf: true, pub: true },
    { id: 19, disp: "CLS-019", cid: 17, sec: "BSAM 1-A", prog: "BSAM", yr: 1, fid: "FAC-013", rid: 13, day: "Fri", sh: 10, eh: 12, stu: 44, conf: true, pub: true },
    { id: 20, disp: "CLS-020", cid: 18, sec: "BSPSY 2-A", prog: "BSPSY", yr: 2, fid: "FAC-014", rid: 13, day: "Sat", sh: 8, eh: 10, stu: 39, conf: true, pub: false },
    { id: 21, disp: "CLS-021", cid: 19, sec: "BSIND 1-A", prog: "BSIND", yr: 1, fid: "FAC-015", rid: 15, day: "Thu", sh: 13, eh: 16, stu: 32, conf: true, pub: true },
    { id: 22, disp: "CLS-022", cid: 20, sec: "BSIND 2-A", prog: "BSIND", yr: 2, fid: "FAC-015", rid: 16, day: "Fri", sh: 13, eh: 16, stu: 30, conf: false, pub: false }, // Hard: Room under Maintenance (CIT-W102)
    // Unassigned classes (23..30) — ready to drag-and-drop or Quick-Plot
    { id: 23, disp: "CLS-023", cid: 1, sec: "BSIT 1-C", prog: "BSIT", yr: 1, fid: "FAC-001", rid: null, stu: 40 },
    { id: 24, disp: "CLS-024", cid: 5, sec: "BSIT 3-C", prog: "BSIT", yr: 3, fid: "FAC-003", rid: null, stu: 38 },
    { id: 25, disp: "CLS-025", cid: 6, sec: "BSIT 3-A", prog: "BSIT", yr: 3, fid: "FAC-004", rid: null, stu: 35 },
    { id: 26, disp: "CLS-026", cid: 9, sec: "BSCE 2-B", prog: "BSCE", yr: 2, fid: "FAC-006", rid: null, stu: 46 },
    { id: 27, disp: "CLS-027", cid: 12, sec: "BSA 1-B", prog: "BSA", yr: 1, fid: "FAC-008", rid: null, stu: 42 },
    { id: 28, disp: "CLS-028", cid: 15, sec: "BSED 1-B", prog: "BSED", yr: 1, fid: "FAC-010", rid: null, stu: 40 },
    { id: 29, disp: "CLS-029", cid: 17, sec: "BSCE 1-A", prog: "BSCE", yr: 1, fid: "FAC-013", rid: null, stu: 45 },
    { id: 30, disp: "CLS-030", cid: 7, sec: "BSIS 1-B", prog: "BSIS", yr: 1, fid: "FAC-012", rid: null, stu: 36 },
  ];

  const courseById = new Map(courses.map((c) => [c.course_id, c]));
  const facById = new Map(faculty.map((f) => [f.faculty_id, f]));
  const roomById = new Map(rooms.map((rm) => [rm.room_id, rm]));

  const classRows = classDefs.map((d) => {
    const c = courseById.get(d.cid);
    const f = facById.get(d.fid);
    const rm = d.rid ? roomById.get(d.rid) : null;
    const isPlotted = Boolean(d.day);
    return {
      class_id: d.id,
      display_id: d.disp,
      term_id: 2,
      course_id: c.course_id,
      course_code: c.course_code,
      class_name: c.course_name,
      program_code: d.prog,
      program_name: `${d.prog} Program`,
      year_level: d.yr,
      section: d.sec,
      department: c.department,
      faculty_id: f.faculty_id,
      faculty_name: f.faculty_name,
      room_id: rm?.room_id ?? null,
      room_name: rm?.room_name ?? "Unassigned",
      schedule_text: isPlotted ? formatHourRange(d.day, d.sh, d.eh) : "Not scheduled",
      student_count: d.stu,
      units: c.units,
      course_type: c.course_type,
      hours: c.hours,
      description: c.description,
      class_status: isPlotted ? "Scheduled" : "Unassigned",
    };
  });
  r = await supabase.from("class_records").insert(classRows);
  if (r.error) throw r.error;

  // 9. Unique Time Slots
  const slotMap = new Map();
  let slotSeq = 1;
  for (const d of classDefs.filter((x) => x.day)) {
    const key = `${d.day}:${d.sh}:${d.eh}`;
    if (!slotMap.has(key)) {
      slotMap.set(key, {
        time_slot_id: slotSeq++,
        day: d.day,
        start_hour: d.sh,
        end_hour: d.eh,
        start_time: `${String(d.sh).padStart(2, "0")}:00:00`,
        end_time: `${String(d.eh).padStart(2, "0")}:00:00`,
      });
    }
  }
  r = await supabase.from("timeslots_records").insert([...slotMap.values()]);
  if (r.error) throw r.error;

  // 10. Plotted Schedule Records
  const plottedDefs = classDefs.filter((x) => x.day);
  const scheduleRows = plottedDefs.map((d, idx) => {
    const c = courseById.get(d.cid);
    const f = facById.get(d.fid);
    const rm = roomById.get(d.rid);
    const slot = slotMap.get(`${d.day}:${d.sh}:${d.eh}`);
    return {
      schedule_id: idx + 1,
      schedule_code: `SCH-${String(idx + 1).padStart(3, "0")}`,
      term_id: 2,
      class_id: d.id,
      course_id: c.course_id,
      faculty_id: f.faculty_id,
      room_id: rm.room_id,
      time_slot_id: slot.time_slot_id,
      course_code: c.course_code,
      class_name: c.course_name,
      section: d.sec,
      instructor_name: f.faculty_name,
      room_name: rm.room_name,
      department: c.department,
      day: d.day,
      start_hour: d.sh,
      end_hour: d.eh,
      color_index: idx % 10,
      confirmed: Boolean(d.conf),
      conflict: false,
      schedule_status: d.pub ? "Published" : d.conf ? "Confirmed" : "Draft",
    };
  });
  r = await supabase.from("schedule_records").insert(scheduleRows);
  if (r.error) throw r.error;

  // 11. Official Published Schedules
  const publishedRows = plottedDefs
    .map((d, idx) => ({ d, scheduleId: idx + 1 }))
    .filter(({ d }) => d.pub)
    .map(({ scheduleId }, pIdx) => ({
      published_id: pIdx + 1,
      schedule_id: scheduleId,
      term_id: 2,
      published_by: "CHAIR-001",
      publication_status: "Published",
      notes: "CHMSU Official AY 2025-2026 First Semester Release",
    }));
  r = await supabase.from("published_schedule").insert(publishedRows);
  if (r.error) throw r.error;

  // 12. Notifications & CHMSU University Notices
  const notifications = [
    {
      recipient_faculty_id: null,
      type: "announcement",
      title: "CHMSU AY 2025-2026 First Semester Schedule Released",
      message: "Initial confirmed schedules across CCS, Engineering, CBMA, Education, CAS, and Industrial Technology are now officially published. Please verify your room assignments.",
      related_schedule_id: 1,
      unread: true,
    },
    {
      recipient_faculty_id: "FAC-003",
      type: "conflict",
      title: "Room Double-Booking & Overlap Detected",
      message: "IT301 (BSIT 3-A) and IT214 (BSIT 2-C) overlap in CCS Computer Lab 2 on Monday morning. Pending Chairperson resolution.",
      related_schedule_id: 5,
      unread: true,
    },
    {
      recipient_faculty_id: "FAC-002",
      type: "conflict",
      title: "Availability Preference Notice",
      message: "IT201 (BSIT 2-A) is currently plotted Tuesday 7:00 AM - 9:00 AM, outside your preferred 8:00 AM onwards teaching hours.",
      related_schedule_id: 3,
      unread: true,
    },
    {
      recipient_faculty_id: "FAC-005",
      type: "conflict",
      title: "Lunch Break Overlap Alert",
      message: "IT214 (BSIT 2-A) on Thursday 10:00 AM - 1:00 PM overlaps the mandatory 12:00 PM - 1:00 PM campus lunch break.",
      related_schedule_id: 7,
      unread: true,
    },
    {
      recipient_faculty_id: "FAC-015",
      type: "conflict",
      title: "Room Under Maintenance",
      message: "IND204 (BSIND 2-A) is assigned to CIT Automation Lab 2, which is currently marked for Maintenance. Relocate to CIT Electronics Workshop 1.",
      related_schedule_id: 22,
      unread: true,
    },
    {
      recipient_faculty_id: "FAC-001",
      type: "schedule",
      title: "Teaching Load Published",
      message: "Your IT101 (BSIT 1-A) and IT102 (BSIT 1-B) blocks at Alijis CCS Building have been officially published.",
      related_schedule_id: 1,
      unread: false,
    },
    {
      recipient_faculty_id: null,
      type: "announcement",
      title: "Multi-Campus Faculty Orientation",
      message: "All CHMSU department chairpersons and faculty across Talisay, Alijis, Fortune Towne, and Binalbagan campuses are invited to the Academic Scheduling briefing at CHMSU Green Auditorium.",
      related_schedule_id: null,
      unread: false,
    },
    {
      recipient_faculty_id: null,
      type: "system",
      title: "Faculty Availability Window Open",
      message: "Full-time and part-time faculty may update their AM/PM preferred teaching hours and available days under the Availability module.",
      related_schedule_id: null,
      unread: false,
    },
  ];
  r = await supabase.from("notifications").insert(notifications);
  if (r.error) throw r.error;

  // 13. Activity Audit Logs
  const logs = [
    { actor_id: "CHAIR-001", actor_name: "Dr. Elena M. Navarro", action: "TERM_ACTIVATED", entity_type: "academic_term", entity_id: "2", details: "Activated AY 2025-2026 · First Semester for all 6 CHMSU colleges" },
    { actor_id: "CHAIR-001", actor_name: "Dr. Elena M. Navarro", action: "SCHEDULES_PUBLISHED", entity_type: "published", entity_id: "term-2", details: `Published ${publishedRows.length} confirmed multi-department schedules` },
    { actor_id: "FAC-002", actor_name: "Dr. Rosa L. Cruz", action: "AVAILABILITY_UPDATED", entity_type: "faculty_availability", entity_id: "FAC-002", details: "Updated preferred teaching hours (8:00 AM - 5:00 PM)" },
    { actor_id: "FAC-012", actor_name: "Prof. Dana K. Lim", action: "AVAILABILITY_UPDATED", entity_type: "faculty_availability", entity_id: "FAC-012", details: "Set part-time availability to Mon/Wed/Fri afternoons" },
    { actor_id: "CHAIR-001", actor_name: "Dr. Elena M. Navarro", action: "ROOM_UPDATED", entity_type: "room", entity_id: "CIT-W102", details: "Marked CIT Automation Lab 2 as Maintenance" },
  ];
  r = await supabase.from("audit_logs").insert(logs);
  if (r.error) throw r.error;

  // 14. Run Live Conflict & Workload Audit Engine on Active Term 2
  const detected = await syncTermAudit(supabase, 2);
  console.log(`SUCCESS! Seeded complete CHMSU dataset.`);
  console.log(`  Colleges/Departments: ${departments.length}`);
  console.log(`  Academic Terms:       ${terms.length}`);
  console.log(`  Faculty Accounts:     ${faculty.length}`);
  console.log(`  Courses:              ${courses.length}`);
  console.log(`  Campus Rooms:         ${rooms.length}`);
  console.log(`  Classes:              ${classRows.length} (${plottedDefs.length} plotted, ${classRows.length - plottedDefs.length} unassigned)`);
  console.log(`  Published Schedules:  ${publishedRows.length}`);
  console.log(`  Live Conflicts Synced:${detected.length} (${detected.filter((c) => c.conflict_type === "hard").length} hard, ${detected.filter((c) => c.conflict_type === "soft").length} soft)`);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
