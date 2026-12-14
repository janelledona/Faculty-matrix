import { useState } from 'react'
import { apiRequest, emitDataChanged, type AcademicTerm } from '../lib/api'
import { toast } from '../lib/toast'

type ImportEntity = 'classes' | 'courses' | 'faculty' | 'rooms'

const ENTITY_CONFIG: Record<
  ImportEntity,
  {
    label: string
    desc: string
    headers: string[]
    required: string[]
    sampleRows: (dept: string) => string[][]
  }
> = {
  classes: {
    label: 'Class Offerings',
    desc: 'Import unassigned sections ready to drag-and-drop or Auto-Plot in Class Scheduling.',
    headers: ['course_code', 'section', 'faculty', 'students', 'units', 'course_type', 'hours'],
    required: ['course_code', 'section'],
    sampleRows: () => [
      ['ENG101', 'BAELS 1-C', 'Prof. Hannah S. Mercado', '36', '3', 'Lec', '2'],
      ['MATH101', 'BSPSYCH 1-B', 'Prof. Gabriel E. Navarro', '38', '3', 'Lec', '2'],
    ],
  },
  courses: {
    label: 'Course Catalog',
    desc: 'Bulk-add new or legacy curriculum subjects into your department catalog.',
    headers: ['course_code', 'course_name', 'units', 'hours', 'course_type', 'prerequisites', 'description'],
    required: ['course_code', 'course_name'],
    sampleRows: () => [
      ['HUM204', 'Philippine Contemporary Arts', '3', '2', 'Lec', 'None', '[Current Curriculum · 2024-2026] Regional arts and culture.'],
      ['STAT302', 'Multivariate Data Analysis', '3', '3', 'Lab', 'STAT201', '[Current Curriculum · 2024-2026] Applied statistical computing lab.'],
    ],
  },
  faculty: {
    label: 'Faculty Roster',
    desc: 'Bulk-register professors (default password: password123) with standard availability.',
    headers: ['faculty_id', 'faculty_name', 'email', 'rank', 'employment', 'specialization', 'max_units'],
    required: ['faculty_id', 'faculty_name'],
    sampleRows: () => [
      ['FAC-101', 'Prof. Elena R. Bautista', 'elena.bautista@chmsu.edu.ph', 'Instructor II', 'Full-Time', 'Applied Linguistics', '24'],
      ['FAC-102', 'Prof. Marco D. Villanueva', 'marco.villanueva@chmsu.edu.ph', 'Lecturer', 'Part-Time', 'General Mathematics', '12'],
    ],
  },
  rooms: {
    label: 'Room Directory',
    desc: 'Import classrooms, laboratories, and seminar venues assigned to your college.',
    headers: ['room_code', 'room_name', 'building', 'floor', 'room_type', 'capacity', 'equipment', 'status'],
    required: ['room_code', 'room_name'],
    sampleRows: () => [
      ['CAS-401', 'CAS Seminar Room 401', 'CAS Academic Wing', '4th Floor', 'Seminar Room', '42', 'Smart TV, Whiteboard, AC', 'Available'],
      ['CAS-402', 'CAS Speech Lab 402', 'CAS Academic Wing', '4th Floor', 'Specialized Lab', '35', '35 Audio Booths, Projector', 'Available'],
    ],
  },
}

// RFC-4180 compliant CSV parser supporting quoted fields with commas
function parseCsvText(raw: string): { headers: string[]; rows: Record<string, string>[] } {
  const lines: string[][] = []
  let cur: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    const next = raw[i + 1]
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      cur.push(field.trim())
      field = ''
    } else if (ch === '\r' && next === '\n') {
      cur.push(field.trim())
      if (cur.some(Boolean)) lines.push(cur)
      cur = []
      field = ''
      i++
    } else if (ch === '\n' || ch === '\r') {
      cur.push(field.trim())
      if (cur.some(Boolean)) lines.push(cur)
      cur = []
      field = ''
    } else {
      field += ch
    }
  }
  cur.push(field.trim())
  if (cur.some(Boolean)) lines.push(cur)

  if (lines.length === 0) return { headers: [], rows: [] }
  const headers = lines[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'))
  const rows = lines.slice(1).map((cols) => {
    const obj: Record<string, string> = {}
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? ''
    })
    return obj
  })
  return { headers, rows }
}

export default function BulkImport({
  activeTerm,
  userDepartment,
}: {
  activeTerm: AcademicTerm | null
  userDepartment?: string
}) {
  const [entity, setEntity] = useState<ImportEntity>('classes')
  const [csvText, setCsvText] = useState('')
  const [parsedHeaders, setParsedHeaders] = useState<string[]>([])
  const [parsedRows, setParsedRows] = useState<Record<string, string>[]>([])
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState<{
    importedCount: number
    skippedCount: number
    errors: string[]
    message: string
  } | null>(null)

  const cfg = ENTITY_CONFIG[entity]

  function handleParse(text: string) {
    setCsvText(text)
    setResult(null)
    const { headers, rows } = parseCsvText(text)
    setParsedHeaders(headers)
    setParsedRows(rows)
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      handleParse(String(reader.result || ''))
      toast.info(`Loaded ${file.name} for validation preview.`)
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  function downloadTemplate() {
    const rows = [cfg.headers, ...cfg.sampleRows(userDepartment || 'CHMSU')]
    const csv = rows
      .map((line) => line.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `CHMSU-${entity}-template.csv`
    link.click()
    URL.revokeObjectURL(url)
    toast.success(`Downloaded CHMSU-${entity}-template.csv`)
  }

  function loadSampleIntoEditor() {
    const rows = [cfg.headers, ...cfg.sampleRows(userDepartment || 'CHMSU')]
    const csv = rows
      .map((line) => line.map((v) => (v.includes(',') ? `"${v}"` : v)).join(','))
      .join('\n')
    handleParse(csv)
  }

  const rowValidation = parsedRows.map((row) => {
    const missing = cfg.required.filter((reqKey) => !String(row[reqKey] || '').trim())
    return { valid: missing.length === 0, missing }
  })
  const validCount = rowValidation.filter((v) => v.valid).length

  async function executeImport() {
    if (parsedRows.length === 0) {
      toast.warning('Upload or paste CSV rows first.')
      return
    }
    setImporting(true)
    try {
      const res = await apiRequest<{
        importedCount: number
        skippedCount: number
        errors: string[]
        message: string
      }>(`/import/${entity}`, {
        method: 'POST',
        body: JSON.stringify({
          rows: parsedRows,
          department: userDepartment,
          term_id: activeTerm?.term_id,
        }),
      })
      setResult(res)
      emitDataChanged()
      if (res.importedCount > 0) {
        toast.success(res.message, 'Bulk Import Complete')
      } else {
        toast.warning(res.message, 'No New Records Inserted')
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk import failed.')
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="flex-1 overflow-y-auto p-6" style={{ background: '#F3F7F4' }}>
      <div className="max-w-6xl mx-auto space-y-5">
        {/* HEADER */}
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-slate-900">Bulk CSV / Excel Importer</h1>
              {userDepartment && (
                <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                  {userDepartment}
                </span>
              )}
            </div>
            <p className="text-sm text-slate-500 mt-0.5">
              Upload Registrar or department spreadsheets (.csv) to batch-encode classes, courses, faculty, or rooms directly into Supabase.
            </p>
          </div>
          <button
            onClick={downloadTemplate}
            className="px-4 py-2 rounded-xl border border-emerald-300 bg-white text-xs font-bold text-emerald-900 hover:bg-emerald-50 cursor-pointer shrink-0"
          >
            ⬇ Download {cfg.label} CSV Template
          </button>
        </div>

        {/* ENTITY SELECTOR CARDS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(['classes', 'courses', 'faculty', 'rooms'] as ImportEntity[]).map((key) => {
            const item = ENTITY_CONFIG[key]
            const active = entity === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setEntity(key)
                  setCsvText('')
                  setParsedHeaders([])
                  setParsedRows([])
                  setResult(null)
                }}
                className={`text-left p-4 rounded-2xl border-2 transition-all cursor-pointer ${
                  active
                    ? 'border-emerald-700 bg-emerald-50/80 shadow-sm'
                    : 'border-[#DCE7E0] bg-white hover:border-emerald-400'
                }`}
              >
                <div className="text-xs font-extrabold text-slate-900">{item.label}</div>
                <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">{item.desc}</div>
              </button>
            )
          })}
        </div>

        {/* UPLOAD & PASTE PANEL */}
        <div className="bg-white rounded-2xl border border-[#DCE7E0] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">1. Upload CSV File or Paste Spreadsheet Rows</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Expected columns: <code className="font-mono text-emerald-800">{cfg.headers.join(', ')}</code>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadSampleIntoEditor}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Load Sample Rows
              </button>
              <label className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-white cursor-pointer" style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}>
                Upload .CSV File
                <input type="file" accept=".csv,text/csv" onChange={handleFileUpload} className="hidden" />
              </label>
            </div>
          </div>

          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => handleParse(e.target.value)}
            placeholder={`Paste CSV content here (header row first)...\n${cfg.headers.join(',')}`}
            className="w-full p-3.5 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] font-mono text-xs text-slate-800 outline-none focus:bg-white focus:border-emerald-700"
          />

          {result && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950 space-y-1.5">
              <div className="font-bold">{result.message}</div>
              {result.errors.length > 0 && (
                <ul className="list-disc pl-5 text-[11px] text-amber-800 space-y-0.5">
                  {result.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* VALIDATION PREVIEW TABLE */}
        {parsedRows.length > 0 && (
          <div className="bg-white rounded-2xl border border-[#DCE7E0] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  2. Live Validation Preview ({validCount} of {parsedRows.length} rows ready)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  All imported rows will automatically be assigned to <strong>{userDepartment || 'your college'}</strong>
                  {entity === 'classes' && activeTerm ? ` for ${activeTerm.term_label}` : ''}.
                </p>
              </div>
              <button
                onClick={() => void executeImport()}
                disabled={importing || validCount === 0}
                className="px-5 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-50 cursor-pointer"
                style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
              >
                {importing ? 'Importing into Supabase...' : `Import ${validCount} Valid Rows into Supabase`}
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F3F7F4] border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5 text-[10px] font-bold text-slate-500 uppercase">Status</th>
                    {parsedHeaders.map((h) => (
                      <th key={h} className="px-4 py-2.5 text-[10px] font-bold text-slate-500 uppercase whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parsedRows.slice(0, 50).map((row, idx) => {
                    const v = rowValidation[idx]
                    return (
                      <tr key={idx} className="border-b border-slate-100">
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {v.valid ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                              ✓ Ready
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                              Missing: {v.missing.join(', ')}
                            </span>
                          )}
                        </td>
                        {parsedHeaders.map((h) => (
                          <td key={h} className="px-4 py-2.5 text-slate-700 whitespace-nowrap max-w-[220px] truncate">
                            {row[h] || '—'}
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
