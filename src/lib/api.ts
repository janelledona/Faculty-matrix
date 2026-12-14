import { useCallback, useEffect, useState } from "react"

const API_BASE = "/api"
const TOKEN_KEY = "facultymatrix_auth_token"

export type UserRole = "faculty" | "chair"
export type UserFacultyType = "chair" | "full-time" | "part-time"

export type AuthenticatedUser = {
  id: string
  facultyId: string
  name: string
  email: string
  role: UserRole
  department_id?: number | null
  department: string
  rank: string
  specialization: string
  employment: "Full-Time" | "Part-Time"
  facultyType: UserFacultyType
  units: number
  max_units: number
  status: string
  initials: string
  hue: number
  subjects: string[]
}

export type AcademicTerm = {
  term_id: number
  school_year: string
  semester: string
  term_label: string
  start_date?: string | null
  end_date?: string | null
  term_status: "Active" | "Upcoming" | "Archived"
}

export type DepartmentRecord = {
  department_id: number
  code: string
  name: string
  chair_name: string
  description: string
  status: "Active" | "Inactive"
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setAuthToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function emitDataChanged() {
  window.dispatchEvent(new CustomEvent("facultymatrix:data-changed"))
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken()
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  })

  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(body?.error || `Request failed (${response.status})`)
  }

  return response.json() as Promise<T>
}

export async function checkHealth(): Promise<{
  status: string
  schemaReady?: boolean
  error?: string
}> {
  const response = await fetch(`${API_BASE}/health`)
  return response.json().catch(() => ({
    status: "error",
    schemaReady: false,
    error: `Health check failed (${response.status})`,
  }))
}

export async function loginAccount(email: string, password: string) {
  const result = await apiRequest<{
    token: string
    user: AuthenticatedUser
    activeTerm: AcademicTerm | null
  }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  })
  setAuthToken(result.token)
  return result
}

export async function registerAccount(payload: {
  name: string
  facultyId: string
  email: string
  password: string
  department: string
  rank: string
  facultyType: UserFacultyType
  specialization: string
}) {
  const result = await apiRequest<{
    token: string
    user: AuthenticatedUser
    activeTerm: AcademicTerm | null
  }>("/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  })
  setAuthToken(result.token)
  emitDataChanged()
  return result
}

export async function fetchCurrentSession() {
  return apiRequest<{
    user: AuthenticatedUser
    activeTerm: AcademicTerm | null
  }>("/auth/me")
}

export async function updateCurrentProfile(payload: {
  name?: string
  email?: string
  department?: string
  rank?: string
  specialization?: string
  newPassword?: string
}) {
  const result = await apiRequest<{ user: AuthenticatedUser }>("/profile", {
    method: "PUT",
    body: JSON.stringify(payload),
  })
  emitDataChanged()
  return result
}

export async function listRecords<T>(collection: string, query?: string): Promise<T[]> {
  const suffix = query ? `?${query}` : ""
  return apiRequest<T[]>(`/${collection}${suffix}`)
}

export async function createRecord<T>(collection: string, record: unknown): Promise<T> {
  const created = await apiRequest<T>(`/${collection}`, {
    method: "POST",
    body: JSON.stringify(record),
  })
  emitDataChanged()
  return created
}

export async function updateRecord<T>(
  collection: string,
  id: string | number,
  record: unknown,
): Promise<T> {
  const updated = await apiRequest<T>(`/${collection}/${encodeURIComponent(String(id))}`, {
    method: "PUT",
    body: JSON.stringify(record),
  })
  emitDataChanged()
  return updated
}

export async function deleteRecord(collection: string, id: string | number): Promise<void> {
  await apiRequest<{ success: boolean }>(
    `/${collection}/${encodeURIComponent(String(id))}`,
    { method: "DELETE" },
  )
  emitDataChanged()
}

export function usePersistentCollection<T extends object>(
  collection: string,
  key: keyof T,
  initialRecords: T[],
  query?: string,
) {
  const [records, setRecords] = useState<T[]>(initialRecords)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      const data = await listRecords<T>(collection, query)
      setRecords(data)
      setError(null)
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : "Unable to load records.",
      )
    } finally {
      setLoading(false)
    }
  }, [collection, query])

  useEffect(() => {
    void reload()
  }, [reload])

  const save = useCallback(
    async (record: T, originalId?: string) => {
      try {
        const existing = originalId
          ? records.some((item) => String(item[key]) === originalId)
          : false
        const saved =
          originalId && existing
            ? await updateRecord<T>(collection, originalId, record)
            : await createRecord<T>(collection, record)

        setRecords((current) => {
          if (!originalId || !existing) return [...current, saved]
          return current.map((item) =>
            String(item[key]) === originalId ? saved : item,
          )
        })
        setError(null)
        return saved
      } catch (saveError) {
        setError(
          saveError instanceof Error ? saveError.message : "Unable to save record.",
        )
        throw saveError
      }
    },
    [collection, key, records],
  )

  const remove = useCallback(
    async (id: string) => {
      try {
        await deleteRecord(collection, id)
        setRecords((current) =>
          current.filter((item) => String(item[key]) !== id),
        )
        setError(null)
      } catch (removeError) {
        setError(
          removeError instanceof Error
            ? removeError.message
            : "Unable to delete record.",
        )
        throw removeError
      }
    },
    [collection, key],
  )

  return { records, setRecords, loading, reload, save, remove, error }
}
