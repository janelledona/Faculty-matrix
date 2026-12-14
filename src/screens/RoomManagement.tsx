import { toast } from '../lib/toast'
import { useMemo, useState } from "react"
import { usePersistentCollection, type AcademicTerm } from "../lib/api"

type RoomStatus = "Available" | "Occupied" | "Maintenance"

type Room = {
  id: string
  name: string
  building: string
  floor: string
  department?: string
  type: string
  capacity: number
  equipment: string
  status: RoomStatus
}

const STATUS_STYLES: Record<RoomStatus, string> = {
  Available: "bg-green-100 text-green-700",
  Occupied: "bg-emerald-100 text-emerald-800",
  Maintenance: "bg-orange-100 text-orange-700",
}

export default function RoomManagement({
  activeTerm,
  userDepartment,
}: {
  activeTerm?: AcademicTerm | null
  userDepartment?: string
}) {
  const deptQuery = userDepartment
    ? `department=${encodeURIComponent(userDepartment)}`
    : undefined
  const { records: rooms, save, remove, error } = usePersistentCollection<Room>(
    "rooms",
    "id",
    [],
    deptQuery,
  )

  const [search, setSearch] = useState("")
  const [buildingFilter, setBuildingFilter] = useState("All")
  const [statusFilter, setStatusFilter] = useState("All")
  const [showForm, setShowForm] = useState(false)
  const [editingRoom, setEditingRoom] = useState<Room | null>(null)

  const [form, setForm] = useState({
    id: "",
    name: "",
    building: "",
    floor: "1st Floor",
    type: "Lecture Room",
    capacity: "40",
    equipment: "",
    status: "Available" as RoomStatus,
  })

  const buildingOptions = useMemo(() => {
    return [...new Set(rooms.map((r) => r.building).filter(Boolean))].sort()
  }, [rooms])

  const filteredRooms = useMemo(() => {
    const searchValue = search.toLowerCase().trim()
    return rooms.filter((room) => {
      const matchesSearch =
        !searchValue ||
        room.id.toLowerCase().includes(searchValue) ||
        room.name.toLowerCase().includes(searchValue) ||
        room.type.toLowerCase().includes(searchValue) ||
        room.equipment.toLowerCase().includes(searchValue)

      const matchesBuilding = buildingFilter === "All" || room.building === buildingFilter
      const matchesStatus = statusFilter === "All" || room.status === statusFilter
      return matchesSearch && matchesBuilding && matchesStatus
    })
  }, [rooms, search, buildingFilter, statusFilter])

  const availableCount = rooms.filter((r) => r.status === "Available").length
  const occupiedCount = rooms.filter((r) => r.status === "Occupied").length
  const maintenanceCount = rooms.filter((r) => r.status === "Maintenance").length

  function resetForm() {
    setForm({
      id: "",
      name: "",
      building: buildingOptions[0] || "",
      floor: "1st Floor",
      type: "Lecture Room",
      capacity: "40",
      equipment: "",
      status: "Available",
    })
    setEditingRoom(null)
  }

  function openAddForm() {
    resetForm()
    setShowForm(true)
  }

  function openEditForm(room: Room) {
    setEditingRoom(room)
    setForm({
      id: room.id,
      name: room.name,
      building: room.building,
      floor: room.floor,
      type: room.type,
      capacity: String(room.capacity),
      equipment: room.equipment,
      status: room.status,
    })
    setShowForm(true)
  }

  async function saveRoom() {
    if (!form.id.trim() || !form.name.trim()) {
      toast.error("Please enter the room ID and room name.")
      return
    }
    const capacity = Number(form.capacity)
    if (!Number.isFinite(capacity) || capacity <= 0) {
      toast.error("Please enter a valid room capacity.")
      return
    }

    const updatedRoom: Room = {
      id: form.id.trim().toUpperCase(),
      name: form.name.trim(),
      building: form.building,
      floor: form.floor,
      department: userDepartment || editingRoom?.department || "",
      type: form.type,
      capacity,
      equipment: form.equipment.trim(),
      status: form.status,
    }

    if (!editingRoom && rooms.some((r) => r.id.toLowerCase() === updatedRoom.id.toLowerCase())) {
      toast.error("A room with this ID already exists.")
      return
    }

    try {
      await save(updatedRoom, editingRoom?.id)
      setShowForm(false)
      resetForm()
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Failed to save room.")
    }
  }

  async function deleteRoom(room: Room) {
    if (!window.confirm(`Are you sure you want to remove ${room.name}?`)) return
    try {
      await remove(room.id)
    } catch (removeError) {
      toast.error(removeError instanceof Error ? removeError.message : "Failed to remove room.")
    }
  }

  async function changeStatus(room: Room, status: RoomStatus) {
    try {
      await save({ ...room, status }, room.id)
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "Failed to update room.")
    }
  }

  return (
    <div className="flex-1 overflow-auto p-6" style={{ background: "#F3F7F4" }}>
      {error && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Database sync error: {error}
        </div>
      )}

      <div className="flex items-start justify-between mb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">Room Management</h1>
            {userDepartment && (
              <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                {userDepartment}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            {userDepartment
              ? `Classrooms, laboratories, and facilities assigned to ${userDepartment} (synced with conflict checking)`
              : "Manage classrooms, laboratories, facilities, and room availability (synced with conflict checking)"}
          </p>
        </div>

        <button
          onClick={openAddForm}
          className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm"
          style={{ background: "linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)" }}
        >
          <span className="text-base leading-none">+</span>
          Add Room
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <SummaryCard label="Total Rooms" value={rooms.length} icon="▦" background="#ECFDF5" text="#0B5D36" />
        <SummaryCard label="Available" value={availableCount} icon="✓" background="#F0FDF4" text="#047857" />
        <SummaryCard label="Occupied" value={occupiedCount} icon="●" background="#ECFDF5" text="#15803D" />
        <SummaryCard label="Maintenance" value={maintenanceCount} icon="!" background="#FFF7ED" text="#C2410C" />
      </div>

      <div className="bg-white rounded-2xl overflow-hidden" style={{ border: "1px solid #DCE7E0" }}>
        <div className="p-4 border-b" style={{ borderColor: "#F1F5F9" }}>
          <div className="flex flex-col lg:flex-row gap-3">
            <div className="relative flex-1">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-4-4" />
              </svg>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search room, ID, type, or equipment..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border text-xs outline-none focus:ring-2 focus:ring-emerald-100"
                style={{ borderColor: "#DCE7E0" }}
              />
            </div>

            <select value={buildingFilter} onChange={(e) => setBuildingFilter(e.target.value)} className="px-3 py-2.5 rounded-xl border text-xs text-slate-600 outline-none" style={{ borderColor: "#DCE7E0" }}>
              <option value="All">All Buildings</option>
              {buildingOptions.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>

            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2.5 rounded-xl border text-xs text-slate-600 outline-none" style={{ borderColor: "#DCE7E0" }}>
              <option value="All">All Status</option>
              <option value="Available">Available</option>
              <option value="Occupied">Occupied</option>
              <option value="Maintenance">Maintenance</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ background: "#F3F7F4" }}>
                {["Room", "Room ID", "Building", "Floor", "Type", "Capacity", "Facilities", "Status", "Actions"].map((h) => (
                  <th key={h} className="text-left px-5 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {filteredRooms.map((room, index) => (
                <tr key={room.id} className="border-t hover:bg-[#F3F7F4]/70 transition-colors" style={{ borderColor: "#F1F5F9" }}>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold text-white shrink-0" style={{ background: `hsl(${index * 45 + 210},58%,43%)` }}>
                        {room.id.slice(-3)}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 text-xs">{room.name}</div>
                        <div className="text-[10px] text-slate-400">{room.type}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">{room.id}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">{room.building}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">{room.floor}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">{room.type}</td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <span className="font-mono text-xs font-bold text-slate-700">{room.capacity}</span>
                    <span className="text-[10px] text-slate-400 ml-1">seats</span>
                  </td>
                  <td className="px-5 py-3.5 max-w-[220px]">
                    <span className="text-xs text-slate-600">{room.equipment || "—"}</span>
                  </td>
                  <td className="px-5 py-3.5">
                    <select
                      value={room.status}
                      onChange={(e) => void changeStatus(room, e.target.value as RoomStatus)}
                      className={`text-[10px] px-2.5 py-1 rounded-full font-bold border-0 outline-none cursor-pointer ${STATUS_STYLES[room.status]}`}
                    >
                      <option>Available</option>
                      <option>Occupied</option>
                      <option>Maintenance</option>
                    </select>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex gap-1.5">
                      <button onClick={() => openEditForm(room)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-slate-600 hover:bg-slate-100" style={{ borderColor: "#DCE7E0" }}>
                        Edit
                      </button>
                      <button onClick={() => void deleteRoom(room)} className="text-[10px] px-2.5 py-1.5 rounded-lg border font-medium text-red-600 hover:bg-red-50" style={{ borderColor: "#FECACA" }}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredRooms.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-5 py-12 text-center">
                    <div className="text-sm font-semibold text-slate-600">No rooms found</div>
                    <div className="text-xs text-slate-400 mt-1">Try changing your search or filters.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3 border-t flex items-center justify-between" style={{ borderColor: "#F1F5F9" }}>
          <span className="text-[10px] text-slate-400">Showing {filteredRooms.length} of {rooms.length} rooms</span>
          <span className="text-[10px] text-slate-400">{activeTerm?.term_label || "No active term"}</span>
        </div>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => { setShowForm(false); resetForm() }} />
          <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b flex items-center justify-between" style={{ borderColor: "#DCE7E0" }}>
              <div>
                <h2 className="text-base font-bold text-slate-900">{editingRoom ? "Edit Room" : "Add Room"}</h2>
                <p className="text-xs text-slate-500 mt-0.5">Enter the room details below.</p>
              </div>
              <button onClick={() => { setShowForm(false); resetForm() }} className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-400 text-lg">×</button>
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField label="Room ID">
                <input value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} placeholder="e.g. RM-101" className="form-input" />
              </FormField>
              <FormField label="Room Name">
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Lecture Room 101" className="form-input" />
              </FormField>
              <FormField label="Building">
                <input
                  list="room-buildings-list"
                  value={form.building}
                  onChange={(e) => setForm({ ...form, building: e.target.value })}
                  placeholder="Select or enter building name"
                  className="form-input"
                />
                <datalist id="room-buildings-list">
                  {buildingOptions.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </FormField>
              <FormField label="Floor">
                <select value={form.floor} onChange={(e) => setForm({ ...form, floor: e.target.value })} className="form-input">
                  <option>Ground Floor</option>
                  <option>1st Floor</option>
                  <option>2nd Floor</option>
                  <option>3rd Floor</option>
                  <option>4th Floor</option>
                  <option>5th Floor</option>
                </select>
              </FormField>
              <FormField label="Room Type">
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="form-input">
                  <option>Lecture Room</option>
                  <option>Computer Laboratory</option>
                  <option>Lecture Hall</option>
                  <option>Seminar Room</option>
                  <option>Specialized Lab</option>
                </select>
              </FormField>
              <FormField label="Capacity">
                <input type="number" min="1" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} className="form-input" />
              </FormField>
              <FormField label="Facilities / Equipment">
                <input value={form.equipment} onChange={(e) => setForm({ ...form, equipment: e.target.value })} placeholder="e.g. Projector, Whiteboard, AC" className="form-input" />
              </FormField>
              <FormField label="Status">
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as RoomStatus })} className="form-input">
                  <option>Available</option>
                  <option>Occupied</option>
                  <option>Maintenance</option>
                </select>
              </FormField>
              {userDepartment && (
                <div className="md:col-span-2">
                  <FormField label="Assigned College / Department">
                    <input value={userDepartment} disabled className="form-input bg-emerald-50/70 text-emerald-900 font-semibold" />
                  </FormField>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t flex justify-end gap-2" style={{ borderColor: "#DCE7E0" }}>
              <button onClick={() => { setShowForm(false); resetForm() }} className="px-4 py-2 rounded-xl border text-xs font-semibold text-slate-600 hover:bg-[#F3F7F4]" style={{ borderColor: "#DCE7E0" }}>
                Cancel
              </button>
              <button onClick={() => void saveRoom()} className="px-4 py-2 rounded-xl text-xs font-bold text-white" style={{ background: "linear-gradient(135deg,#093822,#0B5D36 55%,#15803D)" }}>
                {editingRoom ? "Save Changes" : "Add Room"}
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .form-input { width: 100%; padding: 9px 11px; border: 1px solid #DCE7E0; border-radius: 10px; font-size: 12px; color: #334155; outline: none; background: white; }
        .form-input:focus { border-color: #93C5FD; box-shadow: 0 0 0 3px rgba(59,130,246,0.10); }
      `}</style>
    </div>
  )
}

function SummaryCard({ label, value, icon, background, text }: { label: string; value: number; icon: string; background: string; text: string }) {
  return (
    <div className="bg-white rounded-2xl p-5 flex items-center gap-4" style={{ border: "1px solid #DCE7E0" }}>
      <div className="w-11 h-11 rounded-xl flex items-center justify-center text-lg font-bold" style={{ background, color: text }}>{icon}</div>
      <div>
        <div className="text-2xl font-bold" style={{ color: text }}>{value}</div>
        <div className="text-xs text-slate-500 mt-0.5">{label}</div>
      </div>
    </div>
  )
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">{label}</div>
      {children}
    </label>
  )
}
