import { useEffect, useState } from 'react'
import type { FacultyType } from './FacultyProfileDetails'
import { apiRequest, emitDataChanged, listRecords } from '../lib/api'

type PreferenceRecord = {
  faculty_id: string
  faculty_type: FacultyType
  am_available: boolean
  pm_available: boolean
  available_days: string[]
  preferred_am_hours: string[]
  preferred_pm_hours: string[]
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const AM_HOURS = ['7:00 AM', '8:00 AM', '9:00 AM', '10:00 AM', '11:00 AM']
const PM_HOURS = ['1:00 PM', '2:00 PM', '3:00 PM', '4:00 PM', '5:00 PM', '6:00 PM', '7:00 PM', '8:00 PM']

export default function Preferences({
  facultyId,
  facultyType,
  onSave,
}: {
  facultyId: string
  facultyType: FacultyType
  onSave: () => void
}) {
  const [am, setAm] = useState<string[]>(['8:00 AM', '9:00 AM', '10:00 AM', '11:00 AM'])
  const [pm, setPm] = useState<string[]>(['1:00 PM', '2:00 PM', '3:00 PM', '4:00 PM'])
  const [days, setDays] = useState<string[]>(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const isPartTime = facultyType === 'part-time'

  useEffect(() => {
    listRecords<PreferenceRecord>('faculty_availability')
      .then((records) => {
        const pref = records.find((item) => item.faculty_id === facultyId)
        if (!pref) return
        if (pref.preferred_am_hours?.length) setAm(pref.preferred_am_hours)
        if (pref.preferred_pm_hours?.length) setPm(pref.preferred_pm_hours)
        if (pref.available_days?.length) setDays(pref.available_days)
      })
      .catch(() => {})
  }, [facultyId])

  async function savePreferences() {
    setSaving(true)
    setError(null)
    try {
      await apiRequest('/faculty_availability', {
        method: 'POST',
        body: JSON.stringify({
          faculty_id: facultyId,
          faculty_type: facultyType,
          am_available: isPartTime ? true : am.length > 0,
          pm_available: isPartTime ? true : pm.length > 0,
          available_days: days,
          preferred_am_hours: am,
          preferred_pm_hours: pm,
        }),
      })
      emitDataChanged()
      onSave()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Failed to save teaching preferences.')
    } finally {
      setSaving(false)
    }
  }

  function toggle(list: string[], setList: (value: string[]) => void, value: string) {
    setList(list.includes(value) ? list.filter((item) => item !== value) : [...list, value])
  }

  return (
    <div className="min-h-screen w-full bg-[#F3F7F4] overflow-y-auto">
      <div className="h-1.5 w-full chmsu-gold-bar" />
      <div className="max-w-3xl mx-auto px-5 py-8">
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Database sync error: {error}
          </div>
        )}

        <div className="mb-6">
          <h1 className="text-2xl font-bold text-slate-900">Teaching Preferences</h1>
          <p className="text-sm text-slate-500 mt-1">
            {isPartTime
              ? 'Select the day or days when you are available to teach.'
              : 'Select your preferred teaching hours. The 12:00 PM–1:00 PM lunch break is unavailable.'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          {!isPartTime ? (
            <>
              <section>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-800">Morning (AM)</h2>
                    <p className="text-xs text-slate-400">Choose all preferred morning hours.</p>
                  </div>
                  <span className="text-xs font-semibold text-blue-700">{am.length} selected</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                  {AM_HOURS.map((time) => (
                    <button
                      key={time}
                      type="button"
                      onClick={() => toggle(am, setAm, time)}
                      className="py-3 rounded-xl border text-xs font-semibold transition-colors"
                      style={
                        am.includes(time)
                          ? { background: '#ECFDF5', borderColor: '#0B5D36', color: '#0B5D36' }
                          : { background: '#fff', borderColor: '#E2E8F0', color: '#64748B' }
                      }
                    >
                      {time}
                    </button>
                  ))}
                </div>
              </section>

              <div className="my-6 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-100" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Mandatory Lunch Break · 12:00–1:00 PM
                </span>
                <div className="h-px flex-1 bg-slate-100" />
              </div>

              <section>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-800">Afternoon (PM)</h2>
                    <p className="text-xs text-slate-400">The lunch break is automatically excluded.</p>
                  </div>
                  <span className="text-xs font-semibold text-blue-700">{pm.length} selected</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {PM_HOURS.map((time) => (
                    <button
                      key={time}
                      type="button"
                      onClick={() => toggle(pm, setPm, time)}
                      className="py-3 rounded-xl border text-xs font-semibold transition-colors"
                      style={
                        pm.includes(time)
                          ? { background: '#ECFDF5', borderColor: '#0B5D36', color: '#0B5D36' }
                          : { background: '#fff', borderColor: '#E2E8F0', color: '#64748B' }
                      }
                    >
                      {time}
                    </button>
                  ))}
                </div>
              </section>
            </>
          ) : (
            <section>
              <div className="mb-4">
                <h2 className="text-sm font-bold text-slate-800">Available Teaching Days</h2>
                <p className="text-xs text-slate-400 mt-1">Select every day you are available to teach.</p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {DAYS.map((day) => (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggle(days, setDays, day)}
                    className="py-4 rounded-xl border text-sm font-semibold transition-colors"
                    style={
                      days.includes(day)
                        ? { background: '#ECFDF5', borderColor: '#0B5D36', color: '#0B5D36' }
                        : { background: '#fff', borderColor: '#E2E8F0', color: '#64748B' }
                    }
                  >
                    {day}
                  </button>
                ))}
              </div>
            </section>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={() => void savePreferences()}
            className="w-full mt-8 py-3 rounded-xl text-sm font-bold text-white hover:opacity-95 transition-opacity disabled:opacity-60 chmsu-gradient"
          >
            {saving ? 'Saving Preferences...' : 'Save & Continue to CHMSU Dashboard'}
          </button>
        </div>
      </div>
    </div>
  )
}
