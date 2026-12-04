import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createPreviewServer, resolvePreviewPath } from "../scripts/preview-static.mjs"

function withFixture(callback) {
  const root = mkdtempSync(path.join(tmpdir(), "aae-preview-"))
  try {
    mkdirSync(path.join(root, "RAG"), { recursive: true })
    mkdirSync(path.join(root, "深度学习"), { recursive: true })
    writeFileSync(path.join(root, "index.html"), "home")
    writeFileSync(path.join(root, "RAG.html"), "rag")
    writeFileSync(path.join(root, "RAG", "00-目录.html"), "course")
    writeFileSync(path.join(root, "深度学习", "04-02.3-线性代数.html"), "numbered lesson")
    return callback(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test("preview resolves the base homepage and extensionless Quartz routes", () => {
  withFixture((root) => {
    assert.equal(
      resolvePreviewPath(root, "/AI-Agent-Engineer", "/AI-Agent-Engineer/"),
      path.join(root, "index.html"),
    )
    assert.equal(
      resolvePreviewPath(root, "/AI-Agent-Engineer", "/AI-Agent-Engineer/RAG"),
      path.join(root, "RAG.html"),
    )
    assert.equal(
      resolvePreviewPath(
        root,
        "/AI-Agent-Engineer",
        "/AI-Agent-Engineer/RAG/00-%E7%9B%AE%E5%BD%95",
      ),
      path.join(root, "RAG", "00-目录.html"),
    )
    assert.equal(
      resolvePreviewPath(
        root,
        "/AI-Agent-Engineer",
        "/AI-Agent-Engineer/%E6%B7%B1%E5%BA%A6%E5%AD%A6%E4%B9%A0/04-02.3-%E7%BA%BF%E6%80%A7%E4%BB%A3%E6%95%B0",
      ),
      path.join(root, "深度学习", "04-02.3-线性代数.html"),
    )
  })
})

test("preview rejects paths outside the configured site base", () => {
  withFixture((root) => {
    assert.equal(resolvePreviewPath(root, "/AI-Agent-Engineer", "/other/RAG"), null)
    assert.equal(
      resolvePreviewPath(root, "/AI-Agent-Engineer", "/AI-Agent-Engineer/%2e%2e/secret"),
      null,
    )
    assert.equal(
      resolvePreviewPath(root, "/AI-Agent-Engineer", "/AI-Agent-Engineer/RAG%5csecret"),
      null,
    )
  })
})

test("language switches to directory indexes redirect before resolving relative assets", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "aae-preview-locale-"))
  const server = createPreviewServer({ publicRoot: root, basePath: "/site" })
  try {
    mkdirSync(path.join(root, "en/examples/nanobot"), { recursive: true })
    writeFileSync(path.join(root, "en/examples/nanobot/index.html"), '<link href="../../index.css">')
    writeFileSync(path.join(root, "en/index.css"), "body { color: black }")
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
    const origin = `http://127.0.0.1:${server.address().port}`
    const route = `${origin}/site/en/examples/nanobot?from=zh-CN`
    const response = await fetch(route, { redirect: "manual" })
    assert.equal(response.status, 301)
    assert.equal(response.headers.get("location"), "/site/en/examples/nanobot/?from=zh-CN")
    const page = await fetch(route)
    assert.equal(page.status, 200)
    const stylesheet = await fetch(new URL("../../index.css", page.url))
    assert.equal(stylesheet.status, 200)
    assert.match(stylesheet.headers.get("content-type"), /^text\/css/)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    rmSync(root, { recursive: true, force: true })
  }
})
