import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { resolveRelative } from "../util/path"
import styles from "./styles/homepage.scss"
import { localeCopy, uiLocale } from "./locale-copy"

type CourseTrackRole = "agent_app" | "rag" | "agent_platform" | "multimodal_realtime"
type CourseTrackKind = "core" | "recommended" | "optional"
type CourseTrack = { order: number; kind: CourseTrackKind }
type Course = {
  id: string
  name: string
  title: string
  domain: string
  catalogOrder: number
  difficulty: string
  estimatedHours: string
  tracks: Partial<Record<CourseTrackRole, CourseTrack>>
  slug: NonNullable<QuartzComponentProps["fileData"]["slug"]>
}

const trackRoles: CourseTrackRole[] = ["agent_app", "rag", "agent_platform", "multimodal_realtime"]
const FEATURED_LANDMARK_NUMS = new Set(["01", "13", "14", "15", "16", "18"])

function courseIndexName(file: QuartzComponentProps["fileData"]) {
  const segments = file.relativePath?.replaceAll("\\", "/").split("/")
  return segments?.length === 2 && segments[1].endsWith(".md") ? segments[0] : undefined
}

function getCourses(allFiles: QuartzComponentProps["allFiles"]): Course[] {
  return allFiles.flatMap((file) => {
    const name = courseIndexName(file)
    const schema = Number(file.frontmatter?.ai_learning_schema)
    const id = String(file.frontmatter?.ai_learning_id ?? "").trim()
    const domain = String(file.frontmatter?.ai_learning_domain ?? "").trim()
    const catalogOrder = Number(file.frontmatter?.ai_learning_catalog_order)
    if (!name || schema !== 2 || !id || !domain || !Number.isSafeInteger(catalogOrder) || !file.slug) return []
    const tracks: Partial<Record<CourseTrackRole, CourseTrack>> = {}
    for (const role of trackRoles) {
      const order = Number(file.frontmatter?.[`ai_learning_track_${role}_order`])
      const kind = String(file.frontmatter?.[`ai_learning_track_${role}_kind`] ?? "") as CourseTrackKind
      if (Number.isSafeInteger(order) && order > 0 && ["core", "recommended", "optional"].includes(kind)) {
        tracks[role] = { order, kind }
      }
    }
    const title = typeof file.frontmatter?.title === "string" && file.frontmatter.title.trim()
      ? file.frontmatter.title.trim()
      : name
    const difficulty = typeof file.frontmatter?.difficulty === "string" ? file.frontmatter.difficulty.trim().toLowerCase() : ""
    const estimatedHours = typeof file.frontmatter?.estimated_hours === "string" ? file.frontmatter.estimated_hours.trim() : ""
    return [{ id, name, title, domain, catalogOrder, difficulty, estimatedHours, tracks, slug: file.slug }]
  }).sort((left, right) => left.catalogOrder - right.catalogOrder)
}

function getLandmarks(allFiles: QuartzComponentProps["allFiles"]) {
  return allFiles
    .flatMap((file) => {
      const rel = file.relativePath?.replaceAll("\\", "/") ?? ""
      if (!rel.startsWith("landmarks/") || rel === "landmarks/index.md" || !rel.endsWith(".md") || !file.slug) return []
      const base = rel.slice("landmarks/".length, -3)
      const numMatch = base.match(/^(\d{2})-/)
      if (!numMatch) return []
      const num = numMatch[1]
      const title = typeof file.frontmatter?.title === "string" && file.frontmatter.title.trim()
        ? file.frontmatter.title.trim()
        : base
      const shortTitle = title.replace(/^\d{2}\s*[-：:·]\s*/, "")
      return [{ num, title: shortTitle, slug: file.slug }]
    })
    .sort((a, b) => Number(a.num) - Number(b.num))
}

function formatCatalogOrder(order: number) {
  const display = order / 100
  return Number.isInteger(display) ? String(display).padStart(2, "0") : String(display)
}

function numericStat(value: unknown, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function renderRoleIcon(roleId: CourseTrackRole) {
  if (roleId === "agent_app") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="4 17 10 11 4 5" />
        <line x1="12" y1="19" x2="20" y2="19" />
      </svg>
    )
  }
  if (roleId === "rag") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <ellipse cx="12" cy="5" rx="8" ry="3" />
        <path d="M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
        <path d="M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6" />
      </svg>
    )
  }
  if (roleId === "agent_platform") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="M9 12l2 2 4-4" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="22" />
    </svg>
  )
}

const Homepage: QuartzComponent = ({ cfg, fileData, allFiles }: QuartzComponentProps) => {
  if (fileData.slug !== "index") return null
  const locale = uiLocale(cfg.locale)
  const copy = localeCopy[locale]
  const domains = copy.domains.map(([id, label, description]) => ({ id, label, description }))
  const roles = copy.roles.map(([id, label, description]) => ({ id: id as CourseTrackRole, label, description }))
  const current = fileData.slug
  const courses = getCourses(allFiles)
  const coursesById = new Map(courses.map((c) => [c.id, c]))
  const visibleDomains = domains.filter((domain) => courses.some((course) => course.domain === domain.id))
  const roadmap = allFiles.find((file) => file.frontmatter?.site_page === "roadmap")
  const landmarkLibrary = allFiles.find((file) => file.frontmatter?.site_page === "landmark-library")
  const landmarks = getLandmarks(allFiles)
  const featuredLandmarks = landmarks.filter((item) => FEATURED_LANDMARK_NUMS.has(item.num))
  const projectPages = copy.projects
    .map((proj) => {
      const file = allFiles.find((candidate) => candidate.relativePath?.replaceAll("\\", "/") === `examples/${proj.id}/index.md`)
      return file?.slug ? { ...proj, slug: file.slug } : null
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
  const flagship = projectPages.find((p) => p.id === "agentforge") ?? projectPages[0]
  const notices = allFiles.find((file) => file.frontmatter?.site_page === "third-party-notices")
  const privacy = allFiles.find((file) => file.frontmatter?.site_page === "privacy")
  const discoveredDocuments = allFiles.filter((file) => file.relativePath?.endsWith(".md")).length
  const fullDocuments = numericStat(fileData.frontmatter?.site_full_document_count, discoveredDocuments)
  const assets = numericStat(fileData.frontmatter?.site_asset_count, 0)

  return (
    <main class="aae-home">
      {/* 1. Engineering Blueprint Interactive Hero */}
      <section class="aae-hero" aria-labelledby="aae-home-title">
        <div class="aae-hero__content">
          <p class="aae-hero__badge" data-aae-hero="eyebrow">
            <span class="aae-hero__pulse" aria-hidden="true" />
            <span>{copy.home.eyebrow}</span>
          </p>
          <h1 id="aae-home-title" data-aae-hero="title">
            {copy.home.titlePrefix} <em>{copy.home.titleAccent}</em>
          </h1>
          <p class="aae-hero__lead" data-aae-hero="lead">
            {copy.home.lead} <strong>{courses.length}</strong> {copy.home.leadAfter} <strong>{visibleDomains.length}</strong> {copy.home.leadEnd}
          </p>
          <div class="aae-hero__actions" data-aae-hero="actions">
            {roadmap?.slug && (
              <a class="aae-button aae-button--primary" href={resolveRelative(current, roadmap.slug)}>
                <span>{copy.home.roadmap}</span>
                <span aria-hidden="true">→</span>
              </a>
            )}
            {flagship?.slug && (
              <a class="aae-button aae-button--accent" href={resolveRelative(current, flagship.slug)}>
                <span>{copy.home.flagship}</span>
              </a>
            )}
            <button class="aae-button aae-button--secondary" type="button" data-aae-action="search">
              <span>{copy.home.search}</span>
            </button>
          </div>
          <p class="aae-hero__trust" data-aae-hero="trust">{copy.home.trustLine}</p>
        </div>

        <div class="aae-blueprint" data-aae-hero="board" data-aae-blueprint>
          <div class="aae-blueprint__chrome">
            <div class="aae-blueprint__dots" aria-hidden="true">
              <span /><span /><span />
            </div>
            <span class="aae-blueprint__filename">{copy.home.blueprintTitle}</span>
            <span class="aae-blueprint__pill">{copy.home.blueprintBadge}</span>
          </div>

          <div class="aae-blueprint__pipeline" role="tablist" aria-label={copy.home.blueprintBadge}>
            {copy.home.blueprintStages.map((stage, index) => (
              <button
                type="button"
                role="tab"
                class={`aae-bp-node${index === 0 ? " is-active" : ""}`}
                aria-selected={index === 0 ? "true" : "false"}
                aria-controls={`aae-bp-panel-${stage.id}`}
                data-aae-bp-tab={stage.id}
              >
                <span class="aae-bp-node__step">{stage.step}</span>
                <strong>{stage.title}</strong>
                <small>{stage.tag}</small>
              </button>
            ))}
          </div>

          <div class="aae-blueprint__panels">
            {copy.home.blueprintStages.map((stage, index) => {
              const targetCourse = coursesById.get(stage.courseId)
              return (
                <div
                  id={`aae-bp-panel-${stage.id}`}
                  role="tabpanel"
                  class="aae-bp-panel"
                  data-aae-bp-panel={stage.id}
                  hidden={index !== 0}
                >
                  <div class="aae-bp-panel__top">
                    <span class="aae-bp-panel__metric">{stage.metric}</span>
                    {targetCourse && (
                      <a class="aae-bp-panel__link" href={resolveRelative(current, targetCourse.slug)}>
                        {copy.home.blueprintCta} ↗
                      </a>
                    )}
                  </div>
                  <p class="aae-bp-panel__summary">{stage.summary}</p>
                  <pre class="aae-bp-panel__code"><code>{stage.snippet.join("\n")}</code></pre>
                </div>
              )
            })}
          </div>
          <p class="aae-blueprint__hint">{copy.home.blueprintHint}</p>
        </div>
      </section>

      {/* 2. Telemetry KPI Strip */}
      <aside class="aae-marquee" aria-label={copy.home.statsAria} data-aae-stats>
        <dl>
          <div><dt data-aae-count-target={String(visibleDomains.length)}>{String(visibleDomains.length).padStart(2, "0")}</dt><dd>{copy.home.stats[0]}</dd></div>
          <div><dt data-aae-count-target={String(courses.length)}>{String(courses.length).padStart(2, "0")}</dt><dd>{copy.home.stats[1]}</dd></div>
          <div><dt data-aae-count-target={String(fullDocuments)}>{fullDocuments}</dt><dd>{copy.home.stats[2]}</dd></div>
          <div><dt data-aae-count-target={String(assets)}>{assets}</dt><dd>{copy.home.stats[3]}</dd></div>
        </dl>
      </aside>

      {/* 3. Local-First Personal Learning Dashboard */}
      <section class="aae-home-dashboard" data-aae-home-dashboard hidden aria-label={copy.home.dashboardEyebrow}>
        <div class="aae-home-dashboard__meta">
          <span class="aae-eyebrow">{copy.home.dashboardEyebrow}</span>
          <div class="aae-home-dashboard__stats">
            <div><strong data-aae-dash-lessons>0</strong><span>{copy.home.dashboardCompleted}</span></div>
            <div><strong data-aae-dash-courses>0 / {courses.length}</strong><span>{copy.home.dashboardCourses}</span></div>
          </div>
        </div>
        <a class="aae-button aae-button--primary" data-aae-dash-resume href="#" hidden>
          <span>{copy.home.dashboardResume}</span>
          <small data-aae-dash-resume-title />
          <span aria-hidden="true">→</span>
        </a>
      </section>

      {/* 4. Interactive 4-Role Track Explorer */}
      <section class="aae-home-section aae-role-system" aria-labelledby="aae-role-title" data-aae-role-explorer>
        <div class="aae-section-heading">
          <div>
            <p class="aae-eyebrow">{copy.home.roleEyebrow}</p>
            <h2 id="aae-role-title">{copy.home.roleTitle}</h2>
          </div>
          <p>{copy.home.roleDescription}</p>
        </div>
        <div class="aae-role-grid" role="tablist" aria-label={copy.home.roleEyebrow}>
          {roles.map((role, index) => {
            const roleCourses = courses.filter((course) => course.tracks[role.id])
            const core = roleCourses.filter((course) => course.tracks[role.id]?.kind === "core").length
            const recommended = roleCourses.filter((course) => course.tracks[role.id]?.kind === "recommended").length
            const optional = roleCourses.filter((course) => course.tracks[role.id]?.kind === "optional").length
            return (
              <button
                type="button"
                role="tab"
                class={`aae-role-tab${index === 0 ? " is-selected" : ""}`}
                aria-selected={index === 0 ? "true" : "false"}
                aria-controls={`aae-role-panel-${role.id}`}
                data-aae-role-select={role.id}
                data-aae-reveal="role"
              >
                <span class="aae-role-tab__top">
                  <span class="aae-role-tab__icon">{renderRoleIcon(role.id)}</span>
                  <span class="aae-role-tab__num">{String(index + 1).padStart(2, "0")}</span>
                </span>
                <strong>{role.label}</strong>
                <p>{role.description}</p>
                <small>{core} {copy.home.core} · {recommended} {copy.home.recommended} · {optional} {copy.home.optional}</small>
              </button>
            )
          })}
        </div>

        <div class="aae-role-panels">
          {roles.map((role, index) => {
            const roleCourses = courses
              .filter((course) => course.tracks[role.id])
              .sort((a, b) => a.tracks[role.id]!.order - b.tracks[role.id]!.order)
            return (
              <div
                id={`aae-role-panel-${role.id}`}
                class="aae-role-panel"
                role="tabpanel"
                data-aae-role-panel={role.id}
                hidden={index !== 0}
              >
                <header class="aae-role-panel__head">
                  <div>
                    <span>{copy.home.roleFilterHint} · {roleCourses.length} {copy.home.courseCount}</span>
                    <h3>{role.label}</h3>
                  </div>
                  {roadmap?.slug && (
                    <a class="aae-button aae-button--secondary aae-button--sm" href={resolveRelative(current, roadmap.slug)}>
                      {copy.home.roleShowAll} ↗
                    </a>
                  )}
                </header>
                <ol class="aae-role-panel__list">
                  {roleCourses.map((course, idx) => {
                    const placement = course.tracks[role.id]!
                    return (
                      <li>
                        <a href={resolveRelative(current, course.slug)} data-aae-course-link={course.id}>
                          <span class="aae-role-panel__step">{String(idx + 1).padStart(2, "0")}</span>
                          <strong>{course.title}</strong>
                          <span class="aae-role-panel__meta">
                            {course.estimatedHours && <small>{course.estimatedHours}h</small>}
                            <em data-track-kind={placement.kind}>{copy.trackKinds[placement.kind]}</em>
                          </span>
                        </a>
                      </li>
                    )
                  })}
                </ol>
              </div>
            )
          })}
        </div>
      </section>

      {/* 5. 8 Knowledge Domains Architectural Bento */}
      <section class="aae-home-section aae-stage-system" aria-labelledby="aae-stage-title">
        <div class="aae-section-heading">
          <div>
            <p class="aae-eyebrow">{copy.home.systemEyebrow}</p>
            <h2 id="aae-stage-title">{visibleDomains.length} {copy.home.systemTitleSuffix}</h2>
          </div>
          <p>{copy.home.systemDescription}</p>
        </div>
        <div class="aae-stage-grid">
          {visibleDomains.map((domain, index) => {
            const domainCourses = courses.filter((course) => course.domain === domain.id)
            const first = domainCourses[0]
            return (
              <a class="aae-stage-card" data-aae-reveal="stage" data-stage={String(index + 1)} href={resolveRelative(current, first.slug)}>
                <div class="aae-stage-card__head">
                  <span class="aae-stage-card__number">{String(index + 1).padStart(2, "0")}</span>
                  <span class="aae-stage-card__count">{domainCourses.length} {copy.home.courseCount}</span>
                </div>
                <span class="aae-stage-card__body"><strong>{domain.label}</strong><span>{domain.description}</span></span>
                <span class="aae-stage-card__arrow" aria-hidden="true">↗</span>
              </a>
            )
          })}
        </div>
      </section>

      {/* 6. Complete 33-Course Catalog with Live Filter Bar */}
      <section class="aae-home-section aae-course-map" aria-labelledby="aae-course-title" data-aae-catalog-section>
        <div class="aae-section-heading">
          <div>
            <p class="aae-eyebrow">{copy.home.coursesEyebrow}</p>
            <h2 id="aae-course-title">{copy.home.coursesTitle}</h2>
          </div>
          <p>{copy.home.coursesDescription}</p>
        </div>

        <div class="aae-catalog-controls" data-aae-catalog-filter>
          <div class="aae-catalog-controls__search">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.6-3.6" />
            </svg>
            <input
              type="search"
              data-aae-catalog-query
              placeholder={copy.home.catalogFilterPlaceholder}
              aria-label={copy.home.catalogFilterPlaceholder}
              autoComplete="off"
            />
          </div>
          <div class="aae-catalog-controls__pills" role="group" aria-label="Difficulty filter">
            <button type="button" class="is-active" data-aae-catalog-diff="all">{copy.home.catalogAll}</button>
            <button type="button" data-aae-catalog-diff="beginner">{copy.lessonMeta.difficulty.beginner}</button>
            <button type="button" data-aae-catalog-diff="intermediate">{copy.lessonMeta.difficulty.intermediate}</button>
            <button type="button" data-aae-catalog-diff="advanced">{copy.lessonMeta.difficulty.advanced}</button>
          </div>
          <div class="aae-catalog-controls__pills" role="group" aria-label="Progress filter">
            <button type="button" class="is-active" data-aae-catalog-progress="all">{copy.home.catalogProgressAll}</button>
            <button type="button" data-aae-catalog-progress="todo">{copy.home.catalogProgressTodo}</button>
            <button type="button" data-aae-catalog-progress="done">{copy.home.catalogProgressDone}</button>
          </div>
          <span class="aae-catalog-controls__count" data-aae-catalog-count>
            {copy.home.catalogShowing} {courses.length} / {courses.length} {copy.home.catalogUnit}
          </span>
        </div>

        <div class="aae-course-map__stages">
          {visibleDomains.map((domain, domainIndex) => (
            <section class="aae-course-stage" data-aae-catalog-domain={domain.id} data-aae-reveal="course-stage">
              <header>
                <span>{String(domainIndex + 1).padStart(2, "0")}</span>
                <h3>{domain.label}</h3>
              </header>
              <div class="aae-course-stage__links">
                {courses.filter((course) => course.domain === domain.id).map((course) => {
                  const diffLabel = course.difficulty in copy.lessonMeta.difficulty
                    ? copy.lessonMeta.difficulty[course.difficulty as keyof typeof copy.lessonMeta.difficulty]
                    : ""
                  return (
                    <a
                      href={resolveRelative(current, course.slug)}
                      data-aae-course-link={course.id}
                      data-aae-catalog-item
                      data-difficulty={course.difficulty || "intermediate"}
                      data-search-text={`${course.title} ${course.name} ${course.id} ${domain.label}`.toLowerCase()}
                    >
                      <span class="aae-course-stage__num">{formatCatalogOrder(course.catalogOrder)}</span>
                      <span class="aae-course-stage__title">
                        <strong>{course.title}</strong>
                        <small>
                          {diffLabel && <em class={`aae-diff-dot aae-diff-dot--${course.difficulty}`}>{diffLabel}</em>}
                          {course.estimatedHours && <span>{course.estimatedHours}h</span>}
                        </small>
                      </span>
                      <i aria-hidden="true">↗</i>
                    </a>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
        <p class="aae-catalog-empty" data-aae-catalog-empty hidden>{copy.home.catalogEmpty}</p>
      </section>

      {/* 7. Three Flagship Engineering Projects */}
      {projectPages.length > 0 && (
        <section class="aae-home-section aae-projects-section" aria-labelledby="aae-examples-title">
          <div class="aae-section-heading">
            <div>
              <p class="aae-eyebrow">{copy.home.examplesEyebrow}</p>
              <h2 id="aae-examples-title">{copy.home.examplesTitle}</h2>
            </div>
            <p>{copy.home.examplesDescription}</p>
          </div>
          <div class="aae-projects-grid">
            {projectPages.map((project, index) => (
              <a
                class={`aae-project-card aae-project-card--${index}`}
                data-aae-reveal="stage"
                href={resolveRelative(current, project.slug)}
              >
                <div class="aae-project-card__head">
                  <span class="aae-project-card__badge">{project.badge}</span>
                  <span class="aae-project-card__arrow" aria-hidden="true">↗</span>
                </div>
                <h3>{project.title}</h3>
                <p>{project.description}</p>
                <div class="aae-project-card__foot">
                  <span>{project.meta}</span>
                  <strong>{copy.home.examplesEnter} →</strong>
                </div>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* 8. 18 Landmark Readings Curated Showcase */}
      {landmarkLibrary?.slug && (
        <section class="aae-home-section aae-landmarks-section" aria-labelledby="aae-landmarks-title">
          <div class="aae-section-heading">
            <div>
              <p class="aae-eyebrow">{copy.home.landmarksEyebrow}</p>
              <h2 id="aae-landmarks-title">{copy.home.landmarksTitle}</h2>
            </div>
            <p>{copy.home.landmarksDescription}</p>
          </div>

          {featuredLandmarks.length > 0 && (
            <div class="aae-landmarks-featured">
              {featuredLandmarks.map((item) => (
                <a class="aae-landmark-card" data-aae-reveal="stage" href={resolveRelative(current, item.slug)}>
                  <span class="aae-landmark-card__num">#{item.num}</span>
                  <strong>{item.title}</strong>
                  <span class="aae-landmark-card__arrow" aria-hidden="true">↗</span>
                </a>
              ))}
            </div>
          )}

          {landmarks.length > 0 && (
            <div class="aae-landmarks-strip" aria-label={copy.home.landmarksCardTitle}>
              {landmarks.map((item) => (
                <a class="aae-landmark-pill" href={resolveRelative(current, item.slug)}>
                  <span>{item.num}</span>
                  <span>{item.title}</span>
                </a>
              ))}
            </div>
          )}

          <div class="aae-landmarks-cta">
            <a class="aae-button aae-button--secondary" href={resolveRelative(current, landmarkLibrary.slug)}>
              <span>{copy.home.landmarksAllCta}</span>
              <span aria-hidden="true">→</span>
            </a>
          </div>
        </section>
      )}

      {/* 9. Open Engineering Standards Banner */}
      <aside class="aae-publishing-note" data-aae-reveal="note">
        <div>
          <span class="aae-publishing-note__label">{copy.home.publicationEyebrow}</span>
          <h2>{copy.home.publicationTitle}</h2>
        </div>
        <div>
          <p>{copy.home.publicationLead}<strong>{fullDocuments}</strong>{copy.home.publicationMiddle}<strong>{assets}</strong>{copy.home.publicationEnd}</p>
          <div class="aae-publishing-note__actions">
            {notices?.slug && (
              <a class="aae-button aae-button--inverse" href={resolveRelative(current, notices.slug)}>{copy.home.notices}</a>
            )}
            {privacy?.slug && (
              <a class="aae-button aae-button--ghost-dark" href={resolveRelative(current, privacy.slug)}>{copy.home.privacy}</a>
            )}
          </div>
        </div>
      </aside>
    </main>
  )
}

Homepage.css = styles

export default (() => Homepage) satisfies QuartzComponentConstructor
