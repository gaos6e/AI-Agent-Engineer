import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { resolveRelative } from "../util/path"
import { localeCopy, uiLocale } from "./locale-copy"

type PageFile = QuartzComponentProps["allFiles"][number]

function normalizedPath(file: PageFile) {
  return file.relativePath?.replaceAll("\\", "/") ?? ""
}

function displayTitle(file: PageFile) {
  const title = file.frontmatter?.title
  if (typeof title === "string" && title.trim()) return title.trim()
  return (normalizedPath(file).split("/").at(-1) ?? "Document").replace(/\.md$/i, "")
}

function sectionPrefix(relativePath: string) {
  const parts = relativePath.split("/")
  if (parts.length < 2) return ""
  if (parts[0] === "examples" && parts.length >= 3) return `${parts[0]}/${parts[1]}/`
  if (parts[0] === "landmarks") return "landmarks/"
  return `${parts[0]}/`
}

function isSectionIndex(relativePath: string, prefix: string) {
  const rest = relativePath.slice(prefix.length)
  return rest === "index.md" || rest === "00-目录.md" || rest === "00-index.md"
}

const LessonPager: QuartzComponent = ({ cfg, fileData, allFiles }: QuartzComponentProps) => {
  const currentPath = normalizedPath(fileData)
  const prefix = sectionPrefix(currentPath)
  if (!prefix || !fileData.slug || fileData.slug === "index") return null

  const locale = uiLocale(cfg.locale)
  const copy = localeCopy[locale]
  const collator = new Intl.Collator(locale === "en" ? "en" : "zh-CN", { numeric: true, sensitivity: "base" })

  const siblings = allFiles
    .filter((file) => {
      const p = normalizedPath(file)
      if (!p.startsWith(prefix) || !p.endsWith(".md") || !file.slug) return false
      if (file.frontmatter?.third_party_stub === true) return false
      if (String(file.frontmatter?.title ?? "").startsWith("Folder:")) return false
      return true
    })
    .sort((a, b) => {
      const pa = normalizedPath(a)
      const pb = normalizedPath(b)
      const ia = isSectionIndex(pa, prefix)
      const ib = isSectionIndex(pb, prefix)
      if (ia !== ib) return ia ? -1 : 1
      return collator.compare(pa, pb)
    })

  const index = siblings.findIndex((file) => file.slug === fileData.slug)
  if (index === -1 || siblings.length <= 1) return null

  const prev = index > 0 ? siblings[index - 1] : undefined
  const next = index < siblings.length - 1 ? siblings[index + 1] : undefined
  if (!prev && !next) return null

  return (
    <nav class="aae-lesson-pager" aria-label={copy.lessonMeta.pagerAria}>
      {prev?.slug ? (
        <a class="aae-lesson-pager__card aae-lesson-pager__card--prev" href={resolveRelative(fileData.slug, prev.slug)}>
          <span>← {copy.lessonMeta.prevLabel}</span>
          <strong>{displayTitle(prev)}</strong>
        </a>
      ) : (
        <div class="aae-lesson-pager__spacer" />
      )}
      {next?.slug ? (
        <a class="aae-lesson-pager__card aae-lesson-pager__card--next" href={resolveRelative(fileData.slug, next.slug)}>
          <span>{copy.lessonMeta.nextLabel} →</span>
          <strong>{displayTitle(next)}</strong>
        </a>
      ) : (
        <div class="aae-lesson-pager__spacer" />
      )}
    </nav>
  )
}

export default (() => LessonPager) satisfies QuartzComponentConstructor
