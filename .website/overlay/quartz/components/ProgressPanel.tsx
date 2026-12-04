import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { localeCopy, uiLocale } from "./locale-copy"

const ProgressPanel: QuartzComponent = ({ cfg, fileData, allFiles }: QuartzComponentProps) => {
  const courseId = typeof fileData.frontmatter?.ai_learning_id === "string"
    ? fileData.frontmatter.ai_learning_id.trim()
    : ""
  if (!courseId) return null
  const copy = localeCopy[uiLocale(cfg.locale)].progress
  const rel = fileData.relativePath?.replaceAll("\\", "/") ?? ""
  const courseFolder = rel.split("/")[0] ?? ""
  const lessonSlugs = courseFolder
    ? allFiles
        .filter((file) => {
          const p = file.relativePath?.replaceAll("\\", "/") ?? ""
          return p.startsWith(`${courseFolder}/`) && p.endsWith(".md") && p !== rel && Boolean(file.slug) &&
            !String(file.frontmatter?.title ?? "").startsWith("Folder:")
        })
        .map((file) => String(file.slug))
    : []

  return (
    <section
      class="aae-progress"
      data-aae-progress
      data-course-id={courseId}
      data-course-lessons={JSON.stringify(lessonSlugs)}
      aria-labelledby="aae-progress-title"
    >
      <div class="aae-progress__info">
        <span>{copy.eyebrow}</span>
        <h2 id="aae-progress-title">{copy.title}</h2>
        <p data-aae-progress-message>{copy.localMode}</p>
        {lessonSlugs.length > 0 && (
          <div class="aae-progress__meter" data-aae-course-meter>
            <div class="aae-progress__bar"><span data-aae-course-bar style="width: 0%" /></div>
            <small data-aae-course-ratio data-prefix={copy.lessonCountPrefix} data-unit={copy.lessonCountUnit}>
              {copy.lessonCountPrefix} 0 / {lessonSlugs.length} {copy.lessonCountUnit}
            </small>
          </div>
        )}
      </div>
      <div class="aae-progress__actions" role="group" aria-label={copy.aria}>
        <button type="button" data-progress-status="not_started" aria-pressed="true">{copy.notStarted}</button>
        <button type="button" data-progress-status="in_progress" aria-pressed="false">{copy.inProgress}</button>
        <button type="button" data-progress-status="completed" aria-pressed="false">{copy.completed}</button>
      </div>
      <output data-aae-progress-status aria-live="polite" />
    </section>
  )
}

export default (() => ProgressPanel) satisfies QuartzComponentConstructor
