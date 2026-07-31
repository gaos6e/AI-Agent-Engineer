import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { createClient } from "@supabase/supabase-js"

const url = process.env.SUPABASE_URL
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const functionsUrl = process.env.SUPABASE_FUNCTIONS_URL
const mailpitUrl = process.env.SUPABASE_MAILPIT_URL

function client(key) {
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

async function must(result, label) {
  assert.equal(result.error, null, `${label}: ${result.error?.message ?? "unknown error"}`)
  return result.data
}

test("local Auth, RLS, RPC, cascade deletion, and retry semantics", async () => {
  assert.ok(url && publishableKey && serviceRoleKey && functionsUrl, "Start Supabase and provide its local environment")
  const admin = client(serviceRoleKey)
  const suffix = randomUUID()
  const password = `Local-${randomUUID()}-9a!`
  const users = []

  try {
    for (const label of ["a", "b"]) {
      const created = await must(await admin.auth.admin.createUser({
        email: `aae-${label}-${suffix}@example.test`,
        password,
        email_confirm: true,
      }), `create user ${label}`)
      users.push(created.user)
    }
    const [userA, userB] = users
    const anonymousExport = await client(publishableKey).rpc("export_my_learning_data")
    const serviceExport = await admin.rpc("export_my_learning_data")
    assert.ok(anonymousExport.error, "anonymous callers must not execute export")
    assert.ok(serviceExport.error, "service-role callers do not need browser export access")
    const sessionA = await must(await client(publishableKey).auth.signInWithPassword({
      email: userA.email,
      password,
    }), "sign in user A")
    const sessionB = await must(await client(publishableKey).auth.signInWithPassword({
      email: userB.email,
      password,
    }), "sign in user B")
    const a = client(publishableKey)
    const b = client(publishableKey)
    await must(await a.auth.setSession(sessionA.session), "set session A")
    await must(await b.auth.setSession(sessionB.session), "set session B")

    const beforeWrite = Date.now()
    const preferenceA = await must(await a.from("user_preferences").insert({
      user_id: userA.id,
      role_track: "agent_app",
      updated_at: "2000-01-01T00:00:00Z",
    }).select().single(), "insert preference A")
    assert.ok(Date.parse(preferenceA.updated_at) >= beforeWrite - 1000, "updated_at must be server controlled")
    await must(await b.from("user_preferences").insert({
      user_id: userB.id,
      role_track: "rag",
    }), "insert preference B")
    await must(await a.from("course_progress").insert({
      user_id: userA.id,
      course_id: "python-foundations",
      status: "in_progress",
    }), "insert progress A")
    await must(await b.from("course_progress").insert({
      user_id: userB.id,
      course_id: "rag-foundations",
      status: "completed",
    }), "insert progress B")

    const visibleToA = await must(await a.from("course_progress").select("user_id,course_id,status"), "read A")
    const visibleToB = await must(await b.from("course_progress").select("user_id,course_id,status"), "read B")
    assert.deepEqual(visibleToA.map((row) => row.user_id), [userA.id])
    assert.deepEqual(visibleToB.map((row) => row.user_id), [userB.id])
    assert.deepEqual((await must(await a.from("user_preferences").select("user_id"), "read preferences A")).map((row) => row.user_id), [userA.id])
    assert.deepEqual((await must(await b.from("user_preferences").select("user_id"), "read preferences B")).map((row) => row.user_id), [userB.id])

    const crossInsert = await a.from("course_progress").insert({
      user_id: userB.id,
      course_id: "forbidden",
      status: "completed",
    })
    assert.ok(crossInsert.error, "cross-user insert must fail")
    const crossUpdate = await must(await a.from("course_progress")
      .update({ status: "in_progress" }).eq("user_id", userB.id).select(), "cross-user update")
    const crossDelete = await must(await a.from("course_progress")
      .delete().eq("user_id", userB.id).select(), "cross-user delete")
    const crossPreferenceUpdate = await must(await a.from("user_preferences")
      .update({ role_track: "agent_platform" }).eq("user_id", userB.id).select(), "cross-user preference update")
    const crossPreferenceDelete = await must(await a.from("user_preferences")
      .delete().eq("user_id", userB.id).select(), "cross-user preference delete")
    assert.deepEqual(crossUpdate, [])
    assert.deepEqual(crossDelete, [])
    assert.deepEqual(crossPreferenceUpdate, [])
    assert.deepEqual(crossPreferenceDelete, [])

    const upserted = await must(await a.from("course_progress").upsert({
      user_id: userA.id,
      course_id: "python-foundations",
      status: "completed",
      updated_at: "2000-01-01T00:00:00Z",
    }).select().single(), "upsert progress A")
    assert.equal(upserted.status, "completed")
    assert.ok(Date.parse(upserted.updated_at) >= beforeWrite - 1000)
    const invalidRole = await a.from("user_preferences").update({ role_track: "administrator" }).eq("user_id", userA.id)
    assert.ok(invalidRole.error, "invalid role track must fail")

    await must(await a.from("course_progress").delete().eq("user_id", userA.id), "clear A before bulk export")
    const bulkProgress = Array.from({ length: 1005 }, (_, index) => ({
      user_id: userA.id,
      course_id: `bulk-${String(index).padStart(4, "0")}`,
      status: index % 2 === 0 ? "in_progress" : "completed",
    }))
    for (let offset = 0; offset < bulkProgress.length; offset += 200) {
      await must(await a.from("course_progress").insert(bulkProgress.slice(offset, offset + 200)), `insert export page ${offset / 200}`)
    }
    const exportedA = await must(await a.rpc("export_my_learning_data"), "export A snapshot")
    const exportedB = await must(await b.rpc("export_my_learning_data"), "export B snapshot")
    assert.equal(exportedA.role_track, "agent_app")
    assert.ok(Date.parse(exportedA.exported_at))
    assert.equal(exportedA.courses.length, 1005)
    assert.equal(new Set(exportedA.courses.map((row) => row.course_id)).size, 1005)
    assert.deepEqual(
      exportedA.courses.map((row) => row.course_id),
      [...exportedA.courses.map((row) => row.course_id)].sort(),
    )
    assert.equal(exportedB.role_track, "rag")
    assert.deepEqual(exportedB.courses.map((row) => row.course_id), ["rag-foundations"])

    await must(await a.rpc("clear_my_learning_data"), "clear A")
    await must(await a.rpc("clear_my_learning_data"), "repeat clear A")
    assert.deepEqual(await must(await a.from("course_progress").select("course_id"), "verify clear A"), [])
    assert.equal((await must(await b.from("course_progress").select("course_id"), "verify B remains")).length, 1)
    assert.equal((await must(await b.from("user_preferences").select("role_track"), "verify B preference remains")).length, 1)

    await must(await a.from("user_preferences").insert({
      user_id: userA.id,
      role_track: "agent_app",
    }), "restore A preference before deletion")
    await must(await a.from("course_progress").insert({
      user_id: userA.id,
      course_id: "retry-safe",
      status: "in_progress",
    }), "restore A before deletion")
    const invoke = (method, confirmation, token = sessionA.session.access_token, origin = "http://127.0.0.1:8080") => fetch(
      `${functionsUrl}/delete-account`,
      {
        method,
        headers: {
          apikey: publishableKey,
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          ...(origin ? { origin } : {}),
        },
        body: method === "POST" ? JSON.stringify({ confirmation }) : undefined,
      },
    )
    assert.equal((await invoke("POST", "DELETE", sessionA.session.access_token, "")).status, 403)
    assert.equal((await invoke("GET", "DELETE")).status, 405)
    assert.equal((await invoke("POST", "wrong")).status, 400)
    assert.ok((await admin.auth.admin.getUserById(userA.id)).data.user, "failed confirmation must not delete")

    assert.equal((await invoke("POST", "DELETE")).status, 200)
    assert.equal((await invoke("POST", "DELETE")).status, 401)
    const deletedUser = await admin.auth.admin.getUserById(userA.id)
    assert.ok(deletedUser.error || !deletedUser.data.user, "account must be deleted")
    assert.deepEqual(await must(await admin.from("course_progress").select("course_id").eq("user_id", userA.id), "verify progress cascade"), [])
    assert.deepEqual(await must(await admin.from("user_preferences").select("role_track").eq("user_id", userA.id), "verify preference cascade"), [])
    assert.ok((await admin.auth.admin.getUserById(userB.id)).data.user, "other account must remain")
  } finally {
    for (const user of users) await admin.auth.admin.deleteUser(user.id)
  }
})

test("local magic link reaches Mailpit and restores a verified session", async () => {
  assert.ok(url && publishableKey && serviceRoleKey && mailpitUrl, "Start Supabase and provide its local environment")
  const admin = client(serviceRoleKey)
  const email = `aae-magic-${randomUUID()}@example.test`
  let user

  try {
    user = (await must(await admin.auth.admin.createUser({ email, email_confirm: true }), "create magic-link user")).user
    const cleared = await fetch(`${mailpitUrl}/api/v1/messages`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: "{}",
    })
    assert.ok(cleared.ok, "Mailpit inbox must be clearable")

    const browser = client(publishableKey)
    await must(await browser.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: "http://127.0.0.1:8080/AI-Agent-Engineer/zh-CN/" },
    }), "request magic link")

    let message
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const latest = await fetch(`${mailpitUrl}/api/v1/message/latest`)
      if (latest.ok) {
        message = await latest.json()
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    assert.ok(message, "Mailpit must receive the magic-link email")
    const source = `${message.Text ?? ""}\n${message.HTML ?? ""}`.replaceAll("&amp;", "&")
    const link = source.match(/https?:\/\/[^\s"'<>]+\/auth\/v1\/verify\?[^\s"'<>]+/)?.[0]
    assert.ok(link, "email must contain an Auth verification URL")

    const verified = await fetch(link, { redirect: "manual" })
    assert.ok([302, 303].includes(verified.status), `verification must redirect, got ${verified.status}`)
    const location = verified.headers.get("location")
    assert.ok(location, "verification redirect must include a location")
    const callback = new URL(location)
    assert.equal(callback.origin, "http://127.0.0.1:8080")
    assert.equal(callback.pathname, "/AI-Agent-Engineer/zh-CN/")
    const fragment = new URLSearchParams(callback.hash.slice(1))
    const session = await must(await browser.auth.setSession({
      access_token: fragment.get("access_token"),
      refresh_token: fragment.get("refresh_token"),
    }), "restore magic-link session")
    assert.equal(session.user.id, user.id)
    assert.equal((await must(await browser.auth.getUser(), "verify magic-link user")).user.id, user.id)
  } finally {
    if (user) await admin.auth.admin.deleteUser(user.id)
  }
})
