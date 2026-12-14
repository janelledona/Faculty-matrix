import { createRequire } from "node:module";
// Explicit static imports ensure Vercel's file tracer bundles all Express/Supabase deps
import "express";
import "cors";
import "dotenv";
import "@supabase/supabase-js";

const require = createRequire(import.meta.url);

let app = null;
let bootError = null;

try {
  app = require("../backend/server.js");
} catch (err) {
  bootError = err;
  console.error("Vercel API boot error:", err);
}

export default function handler(req, res) {
  if (bootError || !app) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        status: "boot_error",
        schemaReady: false,
        error: bootError?.message || "Failed to initialize FacultyMatrix API.",
      }),
    );
    return;
  }

  // Ensure req.url always has the /api prefix when routed via vercel.json rewrite
  if (req.url && !req.url.startsWith("/api")) {
    req.url = `/api${req.url.startsWith("/") ? "" : "/"}${req.url}`;
  }

  return app(req, res);
}
