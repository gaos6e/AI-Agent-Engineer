export function supabaseJwtRole(value) {
  const parts = value.split(".")
  if (parts.length !== 3) return null
  try {
    const role = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")).role
    return typeof role === "string" ? role : null
  } catch {
    return null
  }
}

function serviceRoleJwt(value) {
  return supabaseJwtRole(value) === "service_role"
}

export function readPublicAuthConfig(env = process.env) {
  const url = String(env.PUBLIC_SUPABASE_URL ?? "").trim()
  const key = String(env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "").trim()
  const magicRaw = String(env.PUBLIC_MAGIC_LINK_ENABLED ?? "false").trim().toLowerCase()
  if (!new Set(["true", "false"]).has(magicRaw)) throw new Error("PUBLIC_MAGIC_LINK_ENABLED must be true or false")
  if (!url && !key) return { enabled: false, url: "", key: "", magicLinkEnabled: false }
  if (!url || !key) throw new Error("PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_PUBLISHABLE_KEY must be set together")

  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error("PUBLIC_SUPABASE_URL must be an absolute URL")
  }
  const local = new Set(["127.0.0.1", "localhost"]).has(parsed.hostname)
  if ((parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("PUBLIC_SUPABASE_URL must be HTTPS, except for an uncredentialed local URL")
  }
  if (/^sb_secret_/i.test(key) || serviceRoleJwt(key)) {
    throw new Error("A Supabase secret or service-role key cannot enter the public build")
  }
  const publishable = /^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key)
  if (!publishable && supabaseJwtRole(key) !== "anon") {
    throw new Error("PUBLIC_SUPABASE_PUBLISHABLE_KEY must be a publishable key or legacy anon JWT")
  }
  return { enabled: true, url: parsed.href.replace(/\/$/, ""), key, magicLinkEnabled: magicRaw === "true" }
}

export { serviceRoleJwt as isSupabaseServiceRoleJwt }
