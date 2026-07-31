const ERROR_KEYS = ["error", "error_code", "error_description", "error_reason"]

function firstValue(sources, key) {
  for (const source of sources) {
    const value = source.get(key)
    if (value) return value
  }
  return ""
}

export function parseAuthRedirectError(href) {
  const url = new URL(href)
  const hashParams = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash)
  const hashHasAuthError = ERROR_KEYS.some((key) => hashParams.has(key))
  const sources = hashHasAuthError ? [url.searchParams, hashParams] : [url.searchParams]
  const error = firstValue(sources, "error").toLowerCase()
  const code = firstValue(sources, "error_code").toLowerCase()
  const description = firstValue(sources, "error_description")
  if (!description && !code && error !== "access_denied" && error !== "server_error") return null

  for (const source of sources) {
    for (const key of ERROR_KEYS) source.delete(key)
  }
  if (hashHasAuthError) {
    const nextHash = hashParams.toString()
    url.hash = nextHash ? `#${nextHash}` : ""
  }

  return {
    kind: error === "access_denied" || code === "access_denied" ? "denied" : "failed",
    href: url.toString(),
  }
}
