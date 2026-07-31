import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { localeCopy, uiLocale } from "./locale-copy"

const ProgressPanel: QuartzComponent = ({ cfg, fileData }: QuartzComponentProps) => {
  const courseId = typeof fileData.frontmatter?.ai_learning_id === "string"
    ? fileData.frontmatter.ai_learning_id.trim()
    : ""
  if (!courseId) return null
  const copy = localeCopy[uiLocale(cfg.locale)].progress

  return (
    <section class="aae-progress" data-aae-progress data-course-id={courseId} aria-labelledby="aae-progress-title">
      <div>
        <span>{copy.eyebrow}</span>
        <h2 id="aae-progress-title">{copy.title}</h2>
        <p data-aae-progress-message>{copy.signedOut}</p>
      </div>
      <div class="aae-progress__actions" role="group" aria-label={copy.aria} hidden>
        <button type="button" data-progress-status="not_started" aria-pressed="false">{copy.notStarted}</button>
        <button type="button" data-progress-status="in_progress" aria-pressed="false">{copy.inProgress}</button>
        <button type="button" data-progress-status="completed" aria-pressed="false">{copy.completed}</button>
      </div>
      <output data-aae-progress-status aria-live="polite" />
    </section>
  )
}

export default (() => ProgressPanel) satisfies QuartzComponentConstructor
