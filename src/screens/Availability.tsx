import { useEffect, useState } from 'react'
import { apiRequest, emitDataChanged, listRecords } from '../lib/api'

type FacultyType = 'chair' | 'full-time' | 'part-time'

type AvailabilityProps = {
  facultyType: FacultyType
  facultyId: string
  onSave?: () => void
}

type AvailabilityRecord = {
  faculty_id: string
  faculty_type?: FacultyType
  am_available: boolean
  pm_available: boolean
  available_days: string[]
  preferred_am_hours: string[]
  preferred_pm_hours: string[]
  notes?: string
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const AM_HOURS = ['7:00 AM', '8:00 AM', '9:00 AM', '10:00 AM', '11:00 AM']
const PM_HOURS = ['1:00 PM', '2:00 PM', '3:00 PM', '4:00 PM', '5:00 PM', '6:00 PM', '7:00 PM', '8:00 PM']

export default function Availability({
  facultyType,
  facultyId,
  onSave,
}: AvailabilityProps) {
  const [am, setAm] = useState(true)
  const [pm, setPm] = useState(true)
  const [days, setDays] = useState<Record<string, boolean>>({})
  const [selectedAmHours, setSelectedAmHours] = useState<string[]>([])
  const [selectedPmHours, setSelectedPmHours] = useState<string[]>([])
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    async function loadData() {
      try {
        const records = await listRecords<AvailabilityRecord>('faculty_availability')
        if (!active) return
        const record = records.find((item) => item.faculty_id === facultyId)
        const initialDays = Object.fromEntries(DAYS.map((d) => [d, d !== 'Saturday']))

        if (!record) {
          setDays(initialDays)
          setLoading(false)
          return
        }

        setAm(record.am_available ?? true)
        setPm(record.pm_available ?? true)
        setSelectedAmHours(record.preferred_am_hours || [])
        setSelectedPmHours(record.preferred_pm_hours || [])
        setNotes(record.notes || '')
        setDays(
          Object.fromEntries(
            DAYS.map((day) => [day, record.available_days?.includes(day) || false]),
          ),
        )
        setError(null)
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Error loading availability')
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadData()
    return () => {
      active = false
    }
  }, [facultyId])

  function toggleDay(day: string) {
    setDays((prev) => ({ ...prev, [day]: !prev[day] }))
  }

  function toggleHour(hour: string, type: 'AM' | 'PM') {
    if (type === 'AM') {
      setSelectedAmHours((prev) =>
        prev.includes(hour) ? prev.filter((h) => h !== hour) : [...prev, hour],
      )
    } else {
      setSelectedPmHours((prev) =>
        prev.includes(hour) ? prev.filter((h) => h !== hour) : [...prev, hour],
      )
    }
  }

  async function saveAvailability() {
    try {
      setError(null)
      await apiRequest('/faculty_availability', {
        method: 'POST',
        body: JSON.stringify({
          faculty_id: facultyId,
          faculty_type: facultyType,
          am_available: am,
          pm_available: pm,
          available_days: DAYS.filter((day) => days[day]),
          preferred_am_hours: selectedAmHours,
          preferred_pm_hours: selectedPmHours,
          notes,
        }),
      })
      emitDataChanged()
      setSavedNotice('Preferences saved and synced with real-time conflict checking.')
      onSave?.()
    } catch (saveError) {
      const msg = saveError instanceof Error ? saveError.message : 'Failed to save availability.'
      setError(msg)
    }
  }

  if (loading) return <div className="p-10 text-center text-slate-500">Loading preferences...</div>

  return (
    <div className="flex-1 overflow-y-auto bg-[#F3F7F4]">
      <div className="max-w-4xl mx-auto px-6 py-7">
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Database sync error: {error}
          </div>
        )}
        {savedNotice && (
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {savedNotice}
          </div>
        )}

        <div className="mb-6">
          <h1 className="text-xl font-bold text-slate-900">Teaching Availability &amp; Preferences</h1>
          <p className="text-sm text-slate-500 mt-1">
            Select your available teaching days and preferred hours. The 12:00 PM–1:00 PM lunch break is automatically protected.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Faculty Type</p>
              <div className="mt-2 inline-flex px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900">
                {facultyType === 'chair' ? 'Department Chairperson' : facultyType === 'full-time' ? 'Full-Time Faculty' : 'Part-Time Faculty'}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input type="checkbox" checked={am} onChange={(e) => setAm(e.target.checked)} className="rounded accent-emerald-700" />
                AM Available
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input type="checkbox" checked={pm} onChange={(e) => setPm(e.target.checked)} className="rounded accent-emerald-700" />
                PM Available
              </label>
            </div>
          </div>

          {facultyType !== 'part-time' && (
            <div className="mb-7">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-bold text-slate-800">Morning (AM)</h2>
                <span className="text-xs text-emerald-700 font-medium">{selectedAmHours.length} selected</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                {AM_HOURS.map((hour) => (
                  <button
                    key={hour}
                    type="button"
                    onClick={() => toggleHour(hour, 'AM')}
                    className="py-2 px-3 rounded-lg border text-sm transition-all"
                    style={{
                      borderColor: selectedAmHours.includes(hour) ? '#15803D' : '#DCE7E0',
                      background: selectedAmHours.includes(hour) ? '#ECFDF5' : '#FFFFFF',
                      color: selectedAmHours.includes(hour) ? '#0B5D36' : '#475569',
                    }}
                  >
                    {hour}
                  </button>
                ))}
              </div>

              <div className="my-5 text-center">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest bg-slate-100 px-3 py-1 rounded-full">
                  Mandatory Lunch Break · 12:00–1:00 PM
                </span>
              </div>

              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-bold text-slate-800">Afternoon (PM)</h2>
                <span className="text-xs text-emerald-700 font-medium">{selectedPmHours.length} selected</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {PM_HOURS.map((hour) => (
                  <button
                    key={hour}
                    type="button"
                    onClick={() => toggleHour(hour, 'PM')}
                    className="py-2 px-3 rounded-lg border text-sm transition-all"
                    style={{
                      borderColor: selectedPmHours.includes(hour) ? '#15803D' : '#DCE7E0',
                      background: selectedPmHours.includes(hour) ? '#ECFDF5' : '#FFFFFF',
                      color: selectedPmHours.includes(hour) ? '#0B5D36' : '#475569',
                    }}
                  >
                    {hour}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 pt-6 border-t border-slate-100">
            <h2 className="text-sm font-bold text-slate-800 mb-3">Available Days</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {DAYS.map((day) => (
                <button
                  key={day}
                  type="button"
                  onClick={() => toggleDay(day)}
                  className="p-3 rounded-xl border text-left transition-all"
                  style={{
                    borderColor: days[day] ? '#15803D' : '#DCE7E0',
                    background: days[day] ? '#ECFDF5' : '#FFFFFF',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <div
                      className="w-4 h-4 rounded border flex items-center justify-center"
                      style={{
                        background: days[day] ? '#15803D' : '#FFFFFF',
                        borderColor: days[day] ? '#15803D' : '#CBD5E1',
                      }}
                    >
                      {days[day] && <span className="text-white text-[10px]">✓</span>}
                    </div>
                    <span className="text-sm font-medium text-slate-700">{day}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-6">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Scheduling Notes (Optional)</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Research hours on Friday morning"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-emerald-700"
            />
          </div>

          <div className="flex justify-end mt-7 pt-5 border-t border-slate-100">
            <button
              onClick={() => void saveAvailability()}
              className="px-6 py-2.5 rounded-xl text-sm font-semibold text-white hover:opacity-90 w-full sm:w-auto"
              style={{ background: 'linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)' }}
            >
              Save Preferences
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
