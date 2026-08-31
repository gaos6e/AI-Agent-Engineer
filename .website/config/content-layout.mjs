import path from "node:path"

import { DEFAULT_LOCALE, getSiteLocale } from "./site-locales.mjs"

export const CONTENT_DIRECTORY = "content"
export const EXAMPLE_RESOURCES_DIRECTORY = "example-resources"
export const EXAMPLE_PROJECTS_DIRECTORY = "example-projects"
export const LANDMARKS_DIRECTORY = "landmarks"

export function contentLanguageDirectory(locale = DEFAULT_LOCALE) {
  return locale === DEFAULT_LOCALE ? "zh-CN" : "en"
}

export function structuredContentRoots(projectRoot, locale = DEFAULT_LOCALE) {
  const language = contentLanguageDirectory(locale)
  const root = path.join(projectRoot, CONTENT_DIRECTORY)
  return [
    {
      kind: "example-resource",
      root: path.join(root, EXAMPLE_RESOURCES_DIRECTORY, language),
      publicPath: (relativePath) => relativePath,
    },
    {
      kind: "example-project",
      root: path.join(root, EXAMPLE_PROJECTS_DIRECTORY, language),
      publicPath: (relativePath) => `examples/${relativePath}`,
    },
    {
      kind: "landmark",
      root: path.join(root, LANDMARKS_DIRECTORY, language),
      publicPath: (relativePath) => `landmarks/${relativePath}`,
    },
  ]
}

export function isExampleResourcePublicPath(relativePath) {
  const normalized = String(relativePath).replaceAll("\\", "/")
  return !normalized.startsWith("examples/") && normalized.split("/").includes("examples")
}

export function repositoryPathForPublishedPath(locale, relativePath) {
  const normalized = String(relativePath).replaceAll("\\", "/").replace(/^\/+/, "")
  const language = contentLanguageDirectory(locale)
  if (normalized.startsWith("examples/")) {
    return `${CONTENT_DIRECTORY}/${EXAMPLE_PROJECTS_DIRECTORY}/${language}/${normalized.slice("examples/".length)}`
  }
  if (normalized.startsWith("landmarks/")) {
    return `${CONTENT_DIRECTORY}/${LANDMARKS_DIRECTORY}/${language}/${normalized.slice("landmarks/".length)}`
  }
  if (isExampleResourcePublicPath(normalized)) {
    return `${CONTENT_DIRECTORY}/${EXAMPLE_RESOURCES_DIRECTORY}/${language}/${normalized}`
  }
  return `${getSiteLocale(locale).sourceDirectory}/${normalized}`
}

export function publicPathForRepositoryPath(locale, repositoryPath) {
  const normalized = String(repositoryPath).replaceAll("\\", "/").replace(/^\/+/, "")
  const language = contentLanguageDirectory(locale)
  const mappings = [
    [`${CONTENT_DIRECTORY}/${EXAMPLE_RESOURCES_DIRECTORY}/${language}/`, ""],
    [`${CONTENT_DIRECTORY}/${EXAMPLE_PROJECTS_DIRECTORY}/${language}/`, "examples/"],
    [`${CONTENT_DIRECTORY}/${LANDMARKS_DIRECTORY}/${language}/`, "landmarks/"],
    [`${getSiteLocale(locale).sourceDirectory}/`, ""],
  ]
  for (const [prefix, replacement] of mappings) {
    if (normalized.startsWith(prefix)) return `${replacement}${normalized.slice(prefix.length)}`
  }
  return undefined
}

export function rewriteStructuredRepositoryReferences(markdown, locale = DEFAULT_LOCALE) {
  const language = contentLanguageDirectory(locale)
  const mappings = [
    [`${CONTENT_DIRECTORY}/${EXAMPLE_RESOURCES_DIRECTORY}/${language}/`, ""],
    [`${CONTENT_DIRECTORY}/${EXAMPLE_PROJECTS_DIRECTORY}/${language}/`, "examples/"],
    [`${CONTENT_DIRECTORY}/${LANDMARKS_DIRECTORY}/${language}/`, "landmarks/"],
  ]
  let rewritten = String(markdown)
  for (const [prefix, replacement] of mappings) {
    rewritten = rewritten
      .replaceAll(`Knowledge/AI Agent Engineer/${prefix}`, replacement)
      .replaceAll(prefix, replacement)
  }
  return rewritten
}
