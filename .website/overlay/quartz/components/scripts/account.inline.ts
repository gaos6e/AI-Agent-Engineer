import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js"
import { parseAuthRedirectError } from "./oauth-redirect.mjs"

type Config = { enabled: boolean; url: string; key: string; magicLinkEnabled: boolean }

const copy = document.documentElement.lang.toLowerCase().startsWith("en")
  ? {
    signedOut: "Course content is public. Sign in to save personal progress.",
    unavailable: "Account service is unavailable. Public courses remain readable.",
    working: "Working…",
    saved: "Saved.",
    linkSent: "Sign-in link sent. Check the local Mailpit inbox.",
    cleared: "Learning progress cleared.",
    exported: "Progress exported.",
    deleted: "Account deleted.",
    offline: "You appear to be offline. Try again after reconnecting.",
    sessionExpired: "Your session expired. Sign in again.",
    oauthDenied: "GitHub authorization was cancelled. You can try again when ready.",
    oauthFailed: "GitHub sign-in did not complete. Try again later or contact the site maintainer if it keeps happening.",
    failed: "The request could not be completed. Try again.",
    clearConfirm: "Clear your role preference and all course progress?",
  }
  : {
    signedOut: "课程正文公开可读；登录后可保存个人进度。",
    unavailable: "账户服务暂不可用；公开课程仍可阅读。",
    working: "正在处理…",
    saved: "已保存。",
    linkSent: "登录链接已发送，请检查本地 Mailpit 收件箱。",
    cleared: "学习进度已清空。",
    exported: "进度已导出。",
    deleted: "账户已删除。",
    offline: "当前似乎已离线，请联网后重试。",
    sessionExpired: "会话已过期，请重新登录。",
    oauthDenied: "已取消 GitHub 授权；需要时可以重新登录。",
    oauthFailed: "GitHub 登录未完成，请稍后重试；若持续出现，请联系站点维护者。",
    failed: "操作未完成，请稍后重试。",
    clearConfirm: "确认清空角色偏好和全部课程进度吗？",
  }

let supabase: SupabaseClient | undefined
let authSubscription: { unsubscribe: () => void } | undefined
let session: Session | null = null
let configKey = ""
let busy = false
let privateStateLoading = false
let privateStateRevision = 0

function currentConfig(): Config {
  const node = document.querySelector<HTMLElement>("[data-aae-account-config]")
  return {
    enabled: node?.dataset.supabaseEnabled === "true",
    url: node?.dataset.supabaseUrl ?? "",
    key: node?.dataset.supabaseKey ?? "",
    magicLinkEnabled: node?.dataset.magicLinkEnabled === "true",
  }
}

function localeHomeUrl() {
  const postscript = [...document.scripts].find((item) => item.src.split("?")[0].endsWith("/postscript.js"))
  if (postscript) return new URL(".", postscript.src).href
  const locale = document.documentElement.lang.toLowerCase().startsWith("en") ? "en" : "zh-CN"
  const prefix = window.location.pathname.match(new RegExp(`^(.*?/${locale}/)`))?.[1] ?? `/${locale}/`
  return new URL(prefix, window.location.origin).href
}

function status(message = "", error = false) {
  const node = document.querySelector<HTMLElement>("[data-aae-auth-status]")
  if (node) {
    node.textContent = message
    if (error) node.dataset.state = "error"
    else delete node.dataset.state
  }
}

function consumeAuthRedirectError() {
  const result = parseAuthRedirectError(window.location.href)
  if (!result) return false
  window.history.replaceState(window.history.state, "", result.href)
  status(result.kind === "denied" ? copy.oauthDenied : copy.oauthFailed, true)
  return true
}

function progressStatus(message = "", error = false) {
  const node = document.querySelector<HTMLOutputElement>("[data-aae-progress-status]")
  if (node) {
    node.textContent = message
    if (error) node.dataset.state = "error"
    else delete node.dataset.state
  }
}

function requestStatus(error: unknown) {
  if (!error || typeof error !== "object") return undefined
  const candidate = error as { status?: number; context?: { status?: number } }
  return candidate.status ?? candidate.context?.status
}

function withStatus(error: unknown, status?: number) {
  if (error && typeof error === "object" && typeof status === "number") Object.assign(error, { status })
  return error
}

function failure(error?: unknown) {
  if (!navigator.onLine) return copy.offline
  if (requestStatus(error) === 401) return copy.sessionExpired
  return copy.failed
}

function updateDisabledState() {
  const disabled = busy || privateStateLoading
  document.querySelectorAll<HTMLButtonElement>("[data-aae-auth-action], [data-progress-status]").forEach((button) => {
    if (button.dataset.aaeAuthAction === "delete") {
      const confirmation = document.querySelector<HTMLInputElement>("[data-aae-delete-confirm]")?.value
      button.disabled = disabled || confirmation !== "DELETE"
    } else {
      button.disabled = disabled
    }
  })
  document.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
    "[data-aae-magic-form] input, [data-aae-magic-form] button",
  ).forEach((control) => {
    control.disabled = disabled
  })
  document.querySelector("[data-aae-account-config]")?.setAttribute("aria-busy", String(disabled))
  document.querySelector("[data-aae-progress]")?.setAttribute("aria-busy", String(disabled))
}

function setBusy(value: boolean) {
  busy = value
  updateDisabledState()
}

function setPrivateStateLoading(value: boolean) {
  privateStateLoading = value
  updateDisabledState()
}

function clearLocalSession() {
  privateStateRevision += 1
  setPrivateStateLoading(false)
  const config = currentConfig()
  if (supabase) supabase.auth.stopAutoRefresh()
  authSubscription?.unsubscribe()
  authSubscription = undefined
  if (config.url) {
    const host = new URL(config.url).hostname.split(".")[0]
    localStorage.removeItem(`sb-${host}-auth-token`)
  }
  supabase = undefined
  configKey = ""
  session = null
}

async function work(action: (restoreFocus: FocusIntent) => Promise<void>, report = status) {
  if (busy || privateStateLoading) return
  const focusedControl = focusedMagicControl()
  const focusedPrivateControl = privateControlWithFocus()
  setBusy(true)
  const restoreFocus = focusIntent(focusedPrivateControl)
  const displacedFocus = focusedControl && document.activeElement !== focusedControl
    ? document.activeElement
    : null
  report(copy.working)
  try {
    await action(restoreFocus)
  } catch (error) {
    if (requestStatus(error) === 401) {
      clearLocalSession()
      renderSession()
      restoreFocusAfterSignOut(restoreFocus)
    }
    report(failure(error), true)
  } finally {
    setBusy(false)
    restoreDisabledControl(focusedControl, displacedFocus)
  }
}

function renderSession() {
  const config = currentConfig()
  const signedIn = Boolean(session)
  const unavailable = document.querySelector<HTMLElement>("[data-aae-auth-unavailable]")
  const signedOut = document.querySelector<HTMLElement>("[data-aae-auth-signed-out]")
  const signedInNode = document.querySelector<HTMLElement>("[data-aae-auth-signed-in]")
  if (unavailable) unavailable.hidden = config.enabled
  if (signedOut) signedOut.hidden = !config.enabled || signedIn
  if (signedInNode) signedInNode.hidden = !config.enabled || !signedIn

  const panel = document.querySelector<HTMLElement>("[data-aae-progress]")
  const actions = panel?.querySelector<HTMLElement>(".aae-progress__actions")
  const message = panel?.querySelector<HTMLElement>("[data-aae-progress-message]")
  if (actions) actions.hidden = !config.enabled || !signedIn
  if (message) message.textContent = !config.enabled ? copy.unavailable : signedIn ? "" : copy.signedOut
}

function privateControlWithFocus(): HTMLElement | null {
  const active = document.activeElement
  return active instanceof HTMLElement && active.closest("[data-aae-auth-signed-in], .aae-progress__actions")
    ? active
    : null
}

type FocusIntent = { control: HTMLElement | null; displacedFocus: Element | null }
type MagicControl = HTMLInputElement | HTMLButtonElement

function focusIntent(control: HTMLElement | null): FocusIntent {
  return {
    control,
    displacedFocus: control && document.activeElement !== control ? document.activeElement : null,
  }
}

function focusedMagicControl(): MagicControl | null {
  const active = document.activeElement
  if (!(active instanceof HTMLInputElement || active instanceof HTMLButtonElement)) return null
  return active.closest("[data-aae-magic-form]") ? active : null
}

function restoreDisabledControl(control: MagicControl | null, displacedFocus: Element | null) {
  if (!control || !displacedFocus) return
  requestAnimationFrame(() => {
    const dialog = control.closest<HTMLDialogElement>("dialog")
    if (document.activeElement !== displacedFocus || !control.isConnected || control.disabled ||
        control.closest("[hidden]") || (dialog && !dialog.open)) return
    control.focus()
  })
}

function restoreFocusAfterSignOut(intent: FocusIntent) {
  if (!intent.control) return
  requestAnimationFrame(() => {
    if (!intent.control?.isConnected || (intent.displacedFocus
      ? document.activeElement !== intent.displacedFocus
      : document.activeElement !== intent.control)) return
    const dialog = document.querySelector<HTMLDialogElement>("#aae-account-dialog")
    const target = dialog?.open
      ? dialog.querySelector<HTMLElement>("[data-aae-auth-action='github']")
      : document.querySelector<HTMLElement>("[data-aae-action='account']")
    target?.focus()
  })
}

async function loadPrivateState() {
  renderSession()
  if (!supabase || !session) return
  const focusedControl = privateControlWithFocus()
  const revision = ++privateStateRevision
  const client = supabase
  const userId = session.user.id
  const role = document.querySelector<HTMLSelectElement>("[data-aae-role-track]")
  const panel = document.querySelector<HTMLElement>("[data-aae-progress]")
  const courseId = panel?.dataset.courseId
  setPrivateStateLoading(true)
  const restoreFocus = focusIntent(focusedControl)
  try {
    let roleError: unknown
    let roleValue: string | undefined
    if (role) {
      const result = await client.from("user_preferences").select("role_track").maybeSingle()
      if (result.error) roleError = withStatus(result.error, result.status)
      else roleValue = result.data?.role_track ?? ""
    }
    let progressError: unknown
    let selectedStatus: string | undefined
    if (panel && courseId) {
      const result = await client.from("course_progress").select("status").eq("course_id", courseId).maybeSingle()
      if (result.error) progressError = withStatus(result.error, result.status)
      else selectedStatus = result.data?.status ?? "not_started"
    }

    const currentPanel = document.querySelector<HTMLElement>("[data-aae-progress]")
    if (revision !== privateStateRevision || client !== supabase || userId !== session?.user.id ||
        role !== document.querySelector("[data-aae-role-track]") || panel !== currentPanel ||
        courseId !== currentPanel?.dataset.courseId) return

    const expired = [roleError, progressError].find((error) => requestStatus(error) === 401)
    if (expired) {
      clearLocalSession()
      renderSession()
      restoreFocusAfterSignOut(restoreFocus)
      status(failure(expired), true)
      progressStatus(failure(expired), true)
      return
    }
    if (roleError) status(failure(roleError), true)
    else if (role && roleValue !== undefined) role.value = roleValue
    if (progressError) progressStatus(failure(progressError), true)
    else if (panel && courseId) {
      progressStatus()
      panel.querySelectorAll<HTMLButtonElement>("[data-progress-status]").forEach((button) => {
        button.setAttribute("aria-pressed", String(button.dataset.progressStatus === selectedStatus))
      })
    }
  } finally {
    if (revision === privateStateRevision) setPrivateStateLoading(false)
  }
}

async function initializeClient() {
  const config = currentConfig()
  renderSession()
  if (!config.enabled) return
  const nextKey = `${config.url}\n${config.key}`
  if (!supabase || configKey !== nextKey) {
    authSubscription?.unsubscribe()
    configKey = nextKey
    supabase = createClient(config.url, config.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
    authSubscription = supabase.auth.onAuthStateChange((_event, nextSession) => {
      const signedOut = Boolean(session) && !nextSession
      const focusedControl = signedOut ? privateControlWithFocus() : null
      session = nextSession
      if (signedOut) {
        renderSession()
        restoreFocusAfterSignOut(focusIntent(focusedControl))
      }
      setTimeout(() => void loadPrivateState().catch((error) => status(failure(error), true)), 0)
    }).data.subscription
  }
  const restored = await supabase.auth.getSession()
  if (restored.error) throw restored.error
  session = restored.data.session
  if (session) {
    const verified = await supabase.auth.getUser()
    if (verified.error && requestStatus(verified.error) !== 401) throw verified.error
    if (verified.error || !verified.data.user) {
      const focusedControl = privateControlWithFocus()
      clearLocalSession()
      status(copy.sessionExpired, true)
      renderSession()
      restoreFocusAfterSignOut(focusIntent(focusedControl))
      return
    }
  }
  await loadPrivateState()
}

async function saveRole() {
  if (!supabase || !session) return
  const role = document.querySelector<HTMLSelectElement>("[data-aae-role-track]")?.value ?? ""
  const result = role
    ? await supabase.from("user_preferences").upsert({ user_id: session.user.id, role_track: role })
    : await supabase.from("user_preferences").delete().eq("user_id", session.user.id)
  if (result.error) throw withStatus(result.error, result.status)
  status(copy.saved)
}

async function saveProgress(next: string) {
  if (!supabase || !session) return
  const panel = document.querySelector<HTMLElement>("[data-aae-progress]")
  const courseId = panel?.dataset.courseId
  if (!panel || !courseId) return
  const result = next === "not_started"
    ? await supabase.from("course_progress").delete().eq("course_id", courseId)
    : await supabase.from("course_progress").upsert({ user_id: session.user.id, course_id: courseId, status: next })
  if (result.error) throw withStatus(result.error, result.status)
  panel.querySelectorAll<HTMLButtonElement>("[data-progress-status]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.progressStatus === next))
  })
  progressStatus(copy.saved)
}

type ProgressExportRow = { course_id: string; status: string; updated_at: string }
type ProgressExport = { exported_at: string; role_track: string | null; courses: ProgressExportRow[] }

function parseProgressExport(value: unknown): ProgressExport {
  if (!value || typeof value !== "object") throw new Error("invalid progress export")
  const candidate = value as Partial<ProgressExport>
  if (typeof candidate.exported_at !== "string" ||
      (candidate.role_track !== null && typeof candidate.role_track !== "string") ||
      !Array.isArray(candidate.courses) || candidate.courses.some((row) =>
        !row || typeof row.course_id !== "string" || typeof row.status !== "string" ||
        typeof row.updated_at !== "string")) {
    throw new Error("invalid progress export")
  }
  return candidate as ProgressExport
}

async function exportProgress() {
  if (!supabase || !session) return
  const result = await supabase.rpc("export_my_learning_data")
  if (result.error) throw withStatus(result.error, result.status)
  const snapshot = parseProgressExport(result.data)
  const blob = new Blob([`${JSON.stringify({
    schema_version: 1,
    ...snapshot,
  }, null, 2)}\n`], { type: "application/json" })
  const href = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = href
  anchor.download = `aae-learning-progress-${new Date().toISOString().slice(0, 10)}.json`
  anchor.click()
  URL.revokeObjectURL(href)
  status(copy.exported)
}

async function clearProgress() {
  if (!supabase || !session) return
  if (!window.confirm(copy.clearConfirm)) {
    status()
    return
  }
  const result = await supabase.rpc("clear_my_learning_data")
  if (result.error) throw withStatus(result.error, result.status)
  status(copy.cleared)
  progressStatus("")
  await loadPrivateState()
}

async function activeClient() {
  if (!supabase) await initializeClient()
  if (!supabase) throw new Error("unavailable")
  return supabase
}

function initAccount() {
  privateStateRevision += 1
  setPrivateStateLoading(false)
  let returnFocus: HTMLElement | null = null
  const dialog = document.querySelector<HTMLDialogElement>("#aae-account-dialog")
  const authRedirectError = consumeAuthRedirectError()
  const onClick = (event: MouseEvent) => {
    const target = event.target as Element | null
    const pageAction = target?.closest<HTMLElement>("[data-aae-action]")?.dataset.aaeAction
    if (pageAction === "account") {
      event.preventDefault()
      returnFocus = target?.closest<HTMLElement>("button") ?? null
      dialog?.showModal()
      dialog?.querySelector<HTMLElement>("button:not([disabled])")?.focus()
      return
    }
    if (pageAction === "close-account") {
      event.preventDefault()
      dialog?.close()
      return
    }
    if (dialog && target === dialog) dialog.close()

    const progress = target?.closest<HTMLButtonElement>("[data-progress-status]")?.dataset.progressStatus
    if (progress) {
      event.preventDefault()
      void work(() => saveProgress(progress), progressStatus)
      return
    }
    const action = target?.closest<HTMLButtonElement>("[data-aae-auth-action]")?.dataset.aaeAuthAction
    if (!action) return
    event.preventDefault()
    void work(async (restoreFocus) => {
      const client = await activeClient()
      if (action === "github") {
        const result = await client.auth.signInWithOAuth({ provider: "github", options: { redirectTo: localeHomeUrl() } })
        if (result.error) throw result.error
      } else if (action === "save-role") await saveRole()
      else if (action === "export") await exportProgress()
      else if (action === "clear") await clearProgress()
      else if (action === "sign-out") {
        const result = await client.auth.signOut()
        if (result.error) throw result.error
        session = null
        status("")
        renderSession()
        restoreFocusAfterSignOut(restoreFocus)
      } else if (action === "delete") {
        const confirmation = document.querySelector<HTMLInputElement>("[data-aae-delete-confirm]")?.value
        if (confirmation !== "DELETE") return
        const result = await client.functions.invoke("delete-account", { body: { confirmation } })
        if (result.error) throw result.error
        clearLocalSession()
        status(copy.deleted)
        renderSession()
        restoreFocusAfterSignOut(restoreFocus)
      }
    })
  }
  const onSubmit = (event: SubmitEvent) => {
    const form = (event.target as Element | null)?.closest<HTMLFormElement>("[data-aae-magic-form]")
    if (!form) return
    event.preventDefault()
    const email = new FormData(form).get("email")
    void work(async () => {
      if (!currentConfig().magicLinkEnabled || typeof email !== "string") throw new Error("unavailable")
      const client = await activeClient()
      const result = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: localeHomeUrl() } })
      if (result.error) throw result.error
      form.reset()
      status(copy.linkSent)
    })
  }
  const onInput = (event: Event) => {
    if (!(event.target instanceof HTMLInputElement) || !event.target.matches("[data-aae-delete-confirm]")) return
    const button = document.querySelector<HTMLButtonElement>("[data-aae-auth-action='delete']")
    if (button) button.disabled = busy || privateStateLoading || event.target.value !== "DELETE"
  }
  const onClose = () => returnFocus?.focus()
  document.addEventListener("click", onClick)
  document.addEventListener("submit", onSubmit)
  document.addEventListener("input", onInput)
  dialog?.addEventListener("close", onClose)
  void initializeClient().catch((error) => status(failure(error), true))
  if (authRedirectError && dialog && !dialog.open) {
    returnFocus = document.querySelector<HTMLElement>("[data-aae-action='account']")
    dialog.showModal()
    dialog.querySelector<HTMLElement>("button:not([disabled])")?.focus()
  }
  window.addCleanup(() => {
    privateStateRevision += 1
    setPrivateStateLoading(false)
    dialog?.close()
    document.removeEventListener("click", onClick)
    document.removeEventListener("submit", onSubmit)
    document.removeEventListener("input", onInput)
    dialog?.removeEventListener("close", onClose)
  })
}

document.addEventListener("nav", initAccount)
