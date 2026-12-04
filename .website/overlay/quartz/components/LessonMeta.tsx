import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { localeCopy, uiLocale } from "./locale-copy"

function normalizedPath(file: QuartzComponentProps["fileData"]) {
  return file.relativePath?.replaceAll("\\", "/") ?? ""
}

function resolveCourseId(file: QuartzComponentProps["fileData"], allFiles: QuartzComponentProps["allFiles"]) {
  if (typeof file.frontmatter?.ai_learning_id === "string" && file.frontmatter.ai_learning_id.trim()) {
    return file.frontmatter.ai_learning_id.trim()
  }
  const rel = normalizedPath(file)
  const top = rel.split("/")[0]
  if (!top) return ""
  const idx = allFiles.find((candidate) => {
    const p = normalizedPath(candidate)
    return p.startsWith(`${top}/`) && p.split("/").length === 2 && typeof candidate.frontmatter?.ai_learning_id === "string"
  })
  return typeof idx?.frontmatter?.ai_learning_id === "string" ? idx.frontmatter.ai_learning_id.trim() : ""
}

const LessonMeta: QuartzComponent = ({ cfg, fileData, allFiles }: QuartzComponentProps) => {
  const rel = normalizedPath(fileData)
  const sitePage = String(fileData.frontmatter?.site_page ?? "")
  if (!rel || fileData.slug === "index" || sitePage === "home" || sitePage === "roadmap" ||
      sitePage === "resources" || sitePage === "third-party-notices" || sitePage === "privacy") {
    return null
  }
  const locale = uiLocale(cfg.locale)
  const copy = localeCopy[locale]
  const difficultyRaw = String(fileData.frontmatter?.difficulty ?? "").toLowerCase()
  const difficulty = difficultyRaw in copy.lessonMeta.difficulty
    ? copy.lessonMeta.difficulty[difficultyRaw as keyof typeof copy.lessonMeta.difficulty]
    : ""
  const minutes = Number(fileData.frontmatter?.estimated_minutes)
  const hours = typeof fileData.frontmatter?.estimated_hours === "string"
    ? fileData.frontmatter.estimated_hours.trim()
    : ""
  const checked = typeof fileData.frontmatter?.source_checked === "string"
    ? fileData.frontmatter.source_checked.trim()
    : ""
  const courseId = resolveCourseId(fileData, allFiles)
  const lessonSlug = String(fileData.slug ?? "")

  return (
    <div
      class="aae-lesson-meta"
      data-aae-lesson-meta
      data-lesson-slug={lessonSlug}
      data-course-id={courseId}
    >
      <div class="aae-lesson-meta__badges">
        {difficulty && (
          <span class={`aae-chip aae-chip--${difficultyRaw}`}>{difficulty}</span>
        )}
        {Number.isFinite(minutes) && minutes > 0 && (
          <span class="aae-chip">~{minutes} {copy.lessonMeta.minutesSuffix}</span>
        )}
        {!Number.isFinite(minutes) && hours && (
          <span class="aae-chip">{hours} h</span>
        )}
        {checked && (
          <span class="aae-chip aae-chip--muted">{copy.lessonMeta.checkedPrefix} {checked}</span>
        )}
      </div>
      {lessonSlug && (
        <button
          type="button"
          class="aae-lesson-toggle"
          data-aae-lesson-toggle={lessonSlug}
          data-course-id={courseId}
          data-label-mark={copy.progress.lessonMark}
          data-label-done={copy.progress.lessonDone}
          aria-pressed="false"
        >
          <span class="aae-lesson-toggle__icon" aria-hidden="true">○</span>
          <span class="aae-lesson-toggle__text">{copy.progress.lessonMark}</span>
        </button>
      )}
    </div>
  )
}

export default (() => LessonMeta) satisfies QuartzComponentConstructor
