import { useState } from 'react'
import { loginAccount, type AcademicTerm, type AuthenticatedUser } from '../lib/api'

export default function Login({
  onSignIn,
  onCreateAccount,
}: {
  onSignIn: (user: AuthenticatedUser, activeTerm: AcademicTerm | null) => void
  onCreateAccount: () => void
}) {
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submitCredentials(targetEmail: string, targetPass: string) {
    if (!targetEmail.trim() || !targetPass.trim()) {
      setError('Please enter your CHMSU institutional email and password.')
      return
    }

    setError('')
    setSubmitting(true)
    try {
      const result = await loginAccount(targetEmail.trim(), targetPass)
      onSignIn(result.user, result.activeTerm)
    } catch (loginError) {
      setError(
        loginError instanceof Error
          ? loginError.message
          : 'Unable to sign in. Check your credentials and database connection.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  function handleSignIn() {
    void submitCredentials(email, pass)
  }

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-[#F3F7F4]">
      {/* LEFT: CHMSU INSTITUTIONAL HERO */}
      <div className="relative lg:w-[54%] chmsu-hero-pattern text-white flex flex-col justify-between p-8 lg:p-14 overflow-hidden">
        <div className="absolute inset-0 chmsu-grid-overlay pointer-events-none" />
        {/* Watermark seal */}
        <img
          src="/chmsu-logo.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none absolute -right-24 -bottom-24 w-[420px] h-[420px] opacity-[0.06] object-contain"
        />

        {/* Top University Identity */}
        <div className="relative z-10 flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-white/95 p-1 shadow-xl ring-2 ring-amber-400/80 shrink-0">
            <img
              src="/chmsu-logo.png"
              alt="Carlos Hilado Memorial State University Seal"
              className="w-full h-full object-contain"
            />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-amber-300">
              Republic of the Philippines · Est. 1954
            </div>
            <div className="font-display text-base sm:text-lg font-extrabold tracking-tight text-white leading-snug">
              Carlos Hilado Memorial State University
            </div>
            <div className="text-xs text-emerald-200/90">
              Negros Occidental · Leading GREEN Institution
            </div>
          </div>
        </div>

        {/* Center Hero Copy */}
        <div className="relative z-10 my-10 lg:my-0 max-w-xl">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 backdrop-blur-sm text-xs font-semibold text-amber-200 mb-5">
            <span className="w-2 h-2 rounded-full bg-amber-400" />
            Official Multi-Department Academic Scheduling Portal
          </div>

          <h1 className="font-display text-3xl sm:text-4xl xl:text-5xl font-extrabold tracking-tight leading-[1.12] text-white">
            CHMSU <span className="text-amber-300">FacultyMatrix</span>
          </h1>

          <p className="text-sm sm:text-base text-emerald-100/90 mt-4 leading-relaxed">
            A unified class plotting, conflict validation, and schedule visualization platform built for Department Chairpersons and Faculty across CHMSU colleges and campuses.
          </p>

          {/* Feature Highlights */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-8">
            {[
              { title: 'Multi-Department Plotting', desc: 'CCS, COE, CBMA, COED, CAS & CIT in one timetable' },
              { title: 'Real-Time Conflict Audit', desc: 'Room, faculty, section, lunch & preference checks' },
              { title: 'Faculty Load & Availability', desc: 'Live unit tracking & preferred teaching hours' },
              { title: 'Official Schedule Publishing', desc: 'Instant release, notifications & PDF/CSV export' },
            ].map((feat) => (
              <div
                key={feat.title}
                className="rounded-2xl p-4 bg-white/[0.07] border border-white/10 backdrop-blur-sm"
              >
                <div className="text-xs font-bold text-amber-300">{feat.title}</div>
                <div className="text-[11px] text-emerald-100/80 mt-1 leading-relaxed">
                  {feat.desc}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom Campus Strip */}
        <div className="relative z-10 pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-[11px] text-emerald-200/80">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-white">Campuses:</span>
            {['Talisay (Main)', 'Alijis', 'Fortune Towne', 'Binalbagan'].map((c) => (
              <span key={c} className="px-2.5 py-0.5 rounded-full bg-white/10 text-emerald-100">
                {c}
              </span>
            ))}
          </div>
          <span className="text-amber-300/90 font-medium">GREEN CHMSU</span>
        </div>
      </div>

      {/* RIGHT: SIGN-IN PORTAL CARD */}
      <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 lg:p-14">
        <div className="w-full max-w-md bg-white rounded-3xl border border-[#DCE7E0] shadow-xl overflow-hidden">
          <div className="h-1.5 w-full chmsu-gold-bar" />

          <div className="p-7 sm:p-8">
            <div className="flex items-center gap-3 mb-6">
              <img
                src="/chmsu-logo.png"
                alt="CHMSU"
                className="w-11 h-11 object-contain"
              />
              <div>
                <h2 className="font-display text-xl font-extrabold text-slate-900">
                  Portal Sign In
                </h2>
                <p className="text-xs text-slate-500">
                  Access your CHMSU scheduling workspace
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Institutional Email
                </label>
                <input
                  type="email"
                  placeholder="name@chmsu.edu.ph"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    setError('')
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSignIn()
                  }}
                  className="w-full text-sm px-4 py-3 rounded-xl outline-none bg-[#F7FAF8] text-slate-900 border transition-all focus:bg-white focus:ring-2 focus:ring-emerald-200 focus:border-emerald-700"
                  style={{ borderColor: error ? '#DC2626' : '#CBD8D0' }}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password
                </label>
                <input
                  type="password"
                  placeholder="Enter your password"
                  value={pass}
                  onChange={(e) => {
                    setPass(e.target.value)
                    setError('')
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSignIn()
                  }}
                  className="w-full text-sm px-4 py-3 rounded-xl outline-none bg-[#F7FAF8] text-slate-900 border transition-all focus:bg-white focus:ring-2 focus:ring-emerald-200 focus:border-emerald-700"
                  style={{ borderColor: error ? '#DC2626' : '#CBD8D0' }}
                />
              </div>

              {error && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <button
                onClick={handleSignIn}
                disabled={submitting}
                className="w-full py-3 rounded-xl text-sm font-bold text-white shadow-md hover:opacity-95 transition-all disabled:opacity-60 chmsu-gradient cursor-pointer"
              >
                {submitting ? 'Signing In...' : 'Sign In to FacultyMatrix'}
              </button>

              <div className="flex items-center justify-between pt-2 text-xs border-t border-slate-100 mt-2">
                <span className="text-slate-500">New faculty or chairperson?</span>
                <button
                  type="button"
                  onClick={onCreateAccount}
                  className="font-bold text-emerald-800 hover:text-emerald-950 hover:underline bg-transparent border-none cursor-pointer"
                >
                  Create CHMSU Account →
                </button>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center gap-2.5 text-[11px] text-slate-500">
              <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
              <span>
                Secured with live Supabase authentication. Sign in using your registered institutional credentials.
              </span>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 text-center mt-6">
          © Carlos Hilado Memorial State University · FacultyMatrix Class Plotting System
        </p>
      </div>
    </div>
  )
}
