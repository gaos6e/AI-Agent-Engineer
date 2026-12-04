import { readFileSync } from "node:fs"

// The Chinese teaching resource is the authority; the English copy is checked
// for equality by the nanobot content audit.
export const NANOBOT_BASELINE = JSON.parse(readFileSync(
  new URL("../../content/example-projects/zh-CN/nanobot/examples/version-lock.json", import.meta.url),
  "utf8",
))

if (!/^\d+\.\d+\.\d+$/.test(NANOBOT_BASELINE.version) ||
    !/^[a-f0-9]{40}$/.test(NANOBOT_BASELINE.commit) ||
    NANOBOT_BASELINE.tag !== `v${NANOBOT_BASELINE.version}`) {
  throw new Error("Invalid nanobot learning version lock")
}
