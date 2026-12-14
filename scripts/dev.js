import { spawn } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../", import.meta.url))
const vite = spawn(
  process.execPath,
  [
    path.join(root, "node_modules", "vite", "bin", "vite.js"),
    "--host",
    "localhost",
    ...process.argv.slice(2),
  ],
  { cwd: root, stdio: "inherit" },
)
let backend
let shuttingDown = false

function shutdown(exitCode = 0) {
  if (shuttingDown) return
  shuttingDown = true
  process.exitCode = exitCode
  if (backend?.exitCode === null && !backend.killed) {
    backend.kill("SIGTERM")
  }
  if (vite.exitCode === null && !vite.killed) vite.kill("SIGTERM")
}

vite.on("error", (error) => {
  console.error("Could not start Vite:", error.message)
  shutdown(1)
})
vite.on("exit", (code) => {
  if (!shuttingDown) shutdown(code ?? 1)
})

async function startBackend() {
  try {
    const response = await fetch("http://localhost:5000/api/health", {
      signal: AbortSignal.timeout(1500),
    })
    const health = response.ok ? await response.json() : null
    if (health?.status === "Connected to the application tables in Supabase.") {
      console.log("Reusing the API already running at http://localhost:5000")
      return
    }
    console.warn(
      `An incompatible API responded on port 5000 (HTTP ${response.status}).`,
    )
  } catch {
    // No API is listening yet; start the local backend below.
  }

  backend = spawn(
    process.execPath,
    [path.join(root, "backend", "server.js")],
    { cwd: root, stdio: "inherit" },
  )
  backend.on("error", (error) => {
    console.error("Could not start the API backend:", error.message)
  })
  backend.on("exit", (code) => {
    if (!shuttingDown && code !== 0) {
      console.error(`API backend exited with code ${code ?? "unknown"}. Vite remains available.`)
    }
  })
}

void startBackend()

process.on("SIGINT", () => shutdown(0))
process.on("SIGTERM", () => shutdown(0))
