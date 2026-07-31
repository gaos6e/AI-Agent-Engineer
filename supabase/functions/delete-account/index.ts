import { createClient } from "@supabase/supabase-js"

const allowedOrigins = new Set([
  "https://gaos6e.github.io",
  "http://127.0.0.1:8080",
  "http://localhost:8080",
])

function response(origin: string, status: number, body?: Record<string, unknown>) {
  return new Response(body ? JSON.stringify(body) : null, {
    status,
    headers: {
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Origin": origin,
      "Content-Type": "application/json",
      "Vary": "Origin",
    },
  })
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin") ?? ""
  if (!allowedOrigins.has(origin)) return new Response(null, { status: 403 })
  if (request.method === "OPTIONS") return response(origin, 204)
  if (request.method !== "POST") return response(origin, 405, { error: "method_not_allowed" })

  let payload: unknown
  try {
    payload = await request.json()
  } catch {
    return response(origin, 400, { error: "invalid_json" })
  }
  if (!payload || typeof payload !== "object" || (payload as { confirmation?: unknown }).confirmation !== "DELETE") {
    return response(origin, 400, { error: "confirmation_required" })
  }

  const authorization = request.headers.get("authorization") ?? ""
  if (!authorization.startsWith("Bearer ")) return response(origin, 401, { error: "unauthorized" })
  const token = authorization.slice("Bearer ".length)
  const url = Deno.env.get("SUPABASE_URL")
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY")
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
  if (!url || !publishableKey || !serviceRoleKey) return response(origin, 500, { error: "server_misconfigured" })

  const authClient = createClient(url, publishableKey, { auth: { persistSession: false } })
  const { data: { user }, error: userError } = await authClient.auth.getUser(token)
  if (userError || !user) return response(origin, 401, { error: "unauthorized" })

  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false } })
  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id)
  if (deleteError) return response(origin, 503, { error: "delete_failed" })
  return response(origin, 200, { deleted: true })
})
