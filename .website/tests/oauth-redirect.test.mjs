import assert from "node:assert/strict"
import test from "node:test"

import { parseAuthRedirectError } from "../overlay/quartz/components/scripts/oauth-redirect.mjs"

test("OAuth callback errors are consumed without reflecting provider details", () => {
  const result = parseAuthRedirectError(
    "https://example.test/zh-CN/?keep=1&error=server_error&error_code=unexpected_failure&error_description=provider+detail#section",
  )

  assert.equal(result?.kind, "failed")
  assert.equal(result?.href, "https://example.test/zh-CN/?keep=1#section")
})

test("cancelled OAuth consent is distinguished from configuration failure", () => {
  const result = parseAuthRedirectError(
    "https://example.test/en/#error=access_denied&error_description=cancelled&keep=1",
  )

  assert.equal(result?.kind, "denied")
  assert.equal(result?.href, "https://example.test/en/#keep=1")
})

test("unrelated query parameters and anchors are left alone", () => {
  assert.equal(parseAuthRedirectError("https://example.test/zh-CN/?error=validation#section"), null)
  assert.equal(parseAuthRedirectError("https://example.test/zh-CN/#section"), null)
})
