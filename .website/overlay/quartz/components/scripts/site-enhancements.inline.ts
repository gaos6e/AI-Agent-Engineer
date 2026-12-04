import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import "./account.inline"

gsap.registerPlugin(ScrollTrigger)

let motionMedia: ReturnType<typeof gsap.matchMedia> | undefined
let refreshFrame: number | undefined
let routeScrollFrame: number | undefined
let previousPath = window.location.pathname

const PROGRESS_STORAGE_KEY = "aae_learning_progress_v1"
const SHELL_PREF_KEY = "aae_shell_pref"

const COPY_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`
const CHECK_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`
const ZOOM_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35M11 8v6M8 11h6"/></svg>`

type LocalProgress = {
  lessons: Record<string, true>
  courses: Record<string, "in_progress" | "completed">
  roleTrack: string
  lastVisited?: { href: string; title: string; slug: string; updatedAt: string }
}

const isEnglish = () => document.documentElement.lang.toLowerCase().startsWith("en")
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

const interactionCopy = () => isEnglish()
  ? {
    asset: "asset",
    assetPreview: "asset preview",
    closePreview: "Close",
    loading: "Loading preview…",
    download: "Download original file",
    tooLarge: "This resource exceeds the online preview limit. Download it with the button below to inspect it.",
    truncated: "…Preview truncated. Download the original file to inspect the full content.",
    failed: "Unable to load the online preview:",
    savedLocal: "Saved locally in this browser.",
    exportedLocal: "Local progress exported.",
    clearedLocal: "Local learning progress cleared.",
    clearLocalConfirm: "Clear all browser-local learning progress?",
    shellBash: "Bash (macOS / Linux)",
    shellPs: "PowerShell (Windows)",
    copy: "Copy",
    copied: "Copied",
    zoom: "Zoom",
    diagramLabel: "ARCHITECTURE DIAGRAM",
    lightboxHint: "Scroll to zoom · Drag to pan · Double-click to fit · Esc to close",
    fitWidth: "Fit",
    readableSize: "Readable",
    scrollHint: "Scroll horizontally or zoom",
    reset: "Fit",
    qaExpandAll: "Expand all answers",
    qaCollapseAll: "Collapse all answers",
    backToTop: "Back to top",
    catalogShowing: "Showing",
    catalogUnit: "courses",
    shortcutsEyebrow: "KEYBOARD SHORTCUTS",
    shortcutsTitle: "Navigate faster",
    shortcuts: [
      ["Ctrl K / /", "Open global search"],
      ["[ / ]", "Previous / Next lesson"],
      ["M", "Mark current lesson complete"],
      ["Z", "Toggle focus reading mode"],
      ["D", "Toggle light / dark theme"],
      ["?", "Show / hide shortcuts"],
    ] as Array<[string, string]>,
  }
  : {
    asset: "资源",
    assetPreview: "资源预览",
    closePreview: "关闭",
    loading: "正在加载预览…",
    download: "下载原文件",
    tooLarge: "该资源超过在线预览上限，请使用下方按钮下载后查看。",
    truncated: "…预览已截断，请下载原文件查看完整内容。",
    failed: "无法加载在线预览：",
    savedLocal: "已保存到本地浏览器。",
    exportedLocal: "已导出本地学习进度。",
    clearedLocal: "已清空本地学习进度。",
    clearLocalConfirm: "确认清空本机浏览器中的全部学习进度吗？",
    shellBash: "Bash (macOS / Linux)",
    shellPs: "PowerShell (Windows)",
    copy: "复制",
    copied: "已复制",
    zoom: "放大查看",
    diagramLabel: "架构图 · MERMAID",
    lightboxHint: "滚轮缩放 · 拖拽平移 · 双击适应 · Esc 关闭",
    fitWidth: "适应全览",
    readableSize: "清晰比例",
    scrollHint: "可横向滚动或放大查看",
    reset: "适应",
    qaExpandAll: "展开全部参考答案",
    qaCollapseAll: "收起全部参考答案",
    backToTop: "返回顶部",
    catalogShowing: "显示",
    catalogUnit: "门课程",
    shortcutsEyebrow: "KEYBOARD SHORTCUTS",
    shortcutsTitle: "键盘快捷键",
    shortcuts: [
      ["Ctrl K / /", "打开全站搜索"],
      ["[ / ]", "跳转上一篇 / 下一篇"],
      ["M", "切换本篇完成状态"],
      ["Z", "切换专注阅读模式"],
      ["D", "切换浅色 / 深色主题"],
      ["?", "打开 / 关闭快捷键面板"],
    ] as Array<[string, string]>,
  }

function readLocalProgress(): LocalProgress {
  try {
    const raw = window.localStorage.getItem(PROGRESS_STORAGE_KEY)
    if (!raw) return { lessons: {}, courses: {}, roleTrack: "agent_app" }
    const parsed = JSON.parse(raw) as Partial<LocalProgress>
    return {
      lessons: parsed.lessons && typeof parsed.lessons === "object" ? parsed.lessons : {},
      courses: parsed.courses && typeof parsed.courses === "object" ? parsed.courses : {},
      roleTrack: typeof parsed.roleTrack === "string" && parsed.roleTrack ? parsed.roleTrack : "agent_app",
      lastVisited: parsed.lastVisited,
    }
  } catch {
    return { lessons: {}, courses: {}, roleTrack: "agent_app" }
  }
}

function writeLocalProgress(data: LocalProgress) {
  try {
    window.localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(data))
  } catch {
    // Ignore storage quota / private mode failures cleanly
  }
}

function renderLocalProgressUI() {
  const data = readLocalProgress()
  const lessonCount = Object.keys(data.lessons).length
  const completedCourses = Object.values(data.courses).filter((v) => v === "completed").length
  const hasActivity = lessonCount > 0 || completedCourses > 0 || Boolean(data.lastVisited)

  const headerDot = document.querySelector<HTMLElement>("[data-aae-header-dot]")
  if (headerDot) headerDot.hidden = !(lessonCount > 0 || completedCourses > 0)

  document.querySelectorAll<HTMLButtonElement>("[data-aae-lesson-toggle]").forEach((btn) => {
    const slug = btn.dataset.aaeLessonToggle ?? ""
    const done = Boolean(slug && data.lessons[slug])
    btn.setAttribute("aria-pressed", String(done))
    btn.classList.toggle("is-done", done)
    const icon = btn.querySelector(".aae-lesson-toggle__icon")
    const text = btn.querySelector(".aae-lesson-toggle__text")
    if (icon) icon.textContent = done ? "✓" : "○"
    if (text) text.textContent = done ? (btn.dataset.labelDone ?? "Done") : (btn.dataset.labelMark ?? "Mark complete")
  })

  const panel = document.querySelector<HTMLElement>("[data-aae-progress]")
  if (panel) {
    const courseId = panel.dataset.courseId ?? ""
    const rawLessons = panel.dataset.courseLessons ?? "[]"
    let courseLessons: string[] = []
    try { courseLessons = JSON.parse(rawLessons) as string[] } catch { courseLessons = [] }
    const doneCount = courseLessons.filter((slug) => Boolean(data.lessons[slug])).length
    const bar = panel.querySelector<HTMLElement>("[data-aae-course-bar]")
    const ratio = panel.querySelector<HTMLElement>("[data-aae-course-ratio]")
    if (bar && courseLessons.length > 0) {
      bar.style.width = `${Math.round((doneCount / courseLessons.length) * 100)}%`
    }
    if (ratio && courseLessons.length > 0) {
      ratio.textContent = `${ratio.dataset.prefix ?? ""} ${doneCount} / ${courseLessons.length} ${ratio.dataset.unit ?? ""}`.trim()
    }
    const status = data.courses[courseId] ?? (doneCount === courseLessons.length && courseLessons.length > 0
      ? "completed"
      : doneCount > 0 ? "in_progress" : "not_started")
    panel.querySelectorAll<HTMLButtonElement>("[data-progress-status]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.progressStatus === status))
    })
  }

  document.querySelectorAll<HTMLElement>("[data-aae-lesson-link]").forEach((anchor) => {
    const slug = anchor.dataset.aaeLessonLink ?? ""
    anchor.classList.toggle("is-completed", Boolean(slug && data.lessons[slug]))
  })
  document.querySelectorAll<HTMLElement>("[data-aae-course-link]").forEach((anchor) => {
    const cid = anchor.dataset.aaeCourseLink ?? ""
    anchor.dataset.courseProgress = data.courses[cid] ?? ""
  })
  document.querySelectorAll<HTMLElement>("[data-nav-course-item]").forEach((item) => {
    const cid = item.dataset.navCourseItem ?? ""
    item.dataset.courseProgress = data.courses[cid] ?? ""
  })

  const dash = document.querySelector<HTMLElement>("[data-aae-home-dashboard]")
  if (dash) {
    dash.hidden = !hasActivity
    const lessonsEl = dash.querySelector("[data-aae-dash-lessons]")
    const coursesEl = dash.querySelector("[data-aae-dash-courses]")
    if (lessonsEl) lessonsEl.textContent = String(lessonCount)
    if (coursesEl) {
      const total = coursesEl.textContent?.split("/")[1]?.trim() ?? "33"
      coursesEl.textContent = `${completedCourses} / ${total}`
    }
    const resume = dash.querySelector<HTMLAnchorElement>("[data-aae-dash-resume]")
    const resumeTitle = dash.querySelector<HTMLElement>("[data-aae-dash-resume-title]")
    if (resume && data.lastVisited?.href) {
      resume.hidden = false
      resume.setAttribute("href", data.lastVisited.href)
      if (resumeTitle) resumeTitle.textContent = data.lastVisited.title
    }
  }
}

function recordCurrentLessonVisit() {
  const meta = document.querySelector<HTMLElement>("[data-aae-lesson-meta]")
  if (!meta) return
  const slug = meta.dataset.lessonSlug ?? ""
  if (!slug) return
  const heading = document.querySelector<HTMLElement>(".article-title, article h1")?.textContent?.trim() || document.title
  const data = readLocalProgress()
  data.lastVisited = {
    href: window.location.pathname,
    title: heading,
    slug,
    updatedAt: new Date().toISOString(),
  }
  writeLocalProgress(data)
}

/* ============================================================================
   Homepage Interactive Blueprint Hero, Role Explorer & Live Course Map Filter
   ============================================================================ */

function initBlueprintHero() {
  const blueprint = document.querySelector<HTMLElement>("[data-aae-blueprint]")
  if (!blueprint) return
  const tabs = Array.from(blueprint.querySelectorAll<HTMLButtonElement>("[data-aae-bp-tab]"))
  const panels = Array.from(blueprint.querySelectorAll<HTMLElement>("[data-aae-bp-panel]"))
  if (tabs.length === 0) return

  const activate = (id: string) => {
    tabs.forEach((t) => {
      const active = t.dataset.aaeBpTab === id
      t.classList.toggle("is-active", active)
      t.setAttribute("aria-selected", String(active))
    })
    panels.forEach((p) => {
      const show = p.dataset.aaeBpPanel === id
      p.hidden = !show
      if (show && !reducedMotion()) {
        gsap.fromTo(p, { y: 6, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.24, ease: "power2.out", overwrite: "auto" })
      }
    })
  }

  const onClick = (event: MouseEvent) => {
    const btn = (event.target as Element | null)?.closest<HTMLButtonElement>("[data-aae-bp-tab]")
    if (btn?.dataset.aaeBpTab) activate(btn.dataset.aaeBpTab)
  }
  blueprint.addEventListener("click", onClick)
  window.addCleanup(() => blueprint.removeEventListener("click", onClick))
}

function initRoleExplorer() {
  const explorer = document.querySelector<HTMLElement>("[data-aae-role-explorer]")
  if (!explorer) return
  const tabs = Array.from(explorer.querySelectorAll<HTMLButtonElement>("[data-aae-role-select]"))
  const panels = Array.from(explorer.querySelectorAll<HTMLElement>("[data-aae-role-panel]"))
  if (tabs.length === 0) return

  const selectRole = (roleId: string, persist = true, animate = false) => {
    tabs.forEach((tab) => {
      const active = tab.dataset.aaeRoleSelect === roleId
      tab.classList.toggle("is-selected", active)
      tab.setAttribute("aria-selected", String(active))
    })
    panels.forEach((panel) => {
      const show = panel.dataset.aaeRolePanel === roleId
      panel.hidden = !show
      if (show && animate && !reducedMotion()) {
        gsap.fromTo(panel, { y: 8, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.26, ease: "power2.out", overwrite: "auto" })
      }
    })
    if (persist) {
      const data = readLocalProgress()
      data.roleTrack = roleId
      writeLocalProgress(data)
    }
  }

  const savedRole = readLocalProgress().roleTrack
  if (savedRole && tabs.some((t) => t.dataset.aaeRoleSelect === savedRole)) {
    selectRole(savedRole, false, false)
  }

  const onTabClick = (event: MouseEvent) => {
    const btn = (event.target as Element | null)?.closest<HTMLButtonElement>("[data-aae-role-select]")
    if (!btn?.dataset.aaeRoleSelect) return
    selectRole(btn.dataset.aaeRoleSelect, true, true)
  }
  explorer.addEventListener("click", onTabClick)
  window.addCleanup(() => explorer.removeEventListener("click", onTabClick))
}

function initCatalogFilter() {
  const section = document.querySelector<HTMLElement>("[data-aae-catalog-section]")
  if (!section) return
  const queryInput = section.querySelector<HTMLInputElement>("[data-aae-catalog-query]")
  const diffBtns = Array.from(section.querySelectorAll<HTMLButtonElement>("[data-aae-catalog-diff]"))
  const progBtns = Array.from(section.querySelectorAll<HTMLButtonElement>("[data-aae-catalog-progress]"))
  const countEl = section.querySelector<HTMLElement>("[data-aae-catalog-count]")
  const emptyEl = section.querySelector<HTMLElement>("[data-aae-catalog-empty]")
  const domains = Array.from(section.querySelectorAll<HTMLElement>("[data-aae-catalog-domain]"))
  const items = Array.from(section.querySelectorAll<HTMLAnchorElement>("[data-aae-catalog-item]"))
  if (items.length === 0) return

  let activeDiff = "all"
  let activeProg = "all"

  const applyFilter = () => {
    const q = (queryInput?.value ?? "").trim().toLowerCase()
    const copy = interactionCopy()
    let visibleTotal = 0

    domains.forEach((domainEl) => {
      let domainVisible = 0
      domainEl.querySelectorAll<HTMLAnchorElement>("[data-aae-catalog-item]").forEach((card) => {
        const searchText = card.dataset.searchText ?? ""
        const diff = card.dataset.difficulty ?? ""
        const done = card.dataset.courseProgress === "completed"
        const matchQuery = !q || searchText.includes(q)
        const matchDiff = activeDiff === "all" || diff === activeDiff
        const matchProg = activeProg === "all" || (activeProg === "done" ? done : !done)
        const show = matchQuery && matchDiff && matchProg
        card.hidden = !show
        if (show) {
          domainVisible += 1
          visibleTotal += 1
        }
      })
      domainEl.hidden = domainVisible === 0
    })

    if (countEl) {
      countEl.textContent = `${copy.catalogShowing} ${visibleTotal} / ${items.length} ${copy.catalogUnit}`
    }
    if (emptyEl) emptyEl.hidden = visibleTotal > 0
  }

  const onInput = () => applyFilter()
  const onClick = (event: MouseEvent) => {
    const target = event.target as Element | null
    const dBtn = target?.closest<HTMLButtonElement>("[data-aae-catalog-diff]")
    if (dBtn?.dataset.aaeCatalogDiff) {
      activeDiff = dBtn.dataset.aaeCatalogDiff
      diffBtns.forEach((b) => b.classList.toggle("is-active", b === dBtn))
      applyFilter()
      return
    }
    const pBtn = target?.closest<HTMLButtonElement>("[data-aae-catalog-progress]")
    if (pBtn?.dataset.aaeCatalogProgress) {
      activeProg = pBtn.dataset.aaeCatalogProgress
      progBtns.forEach((b) => b.classList.toggle("is-active", b === pBtn))
      applyFilter()
    }
  }

  queryInput?.addEventListener("input", onInput)
  section.addEventListener("click", onClick)
  window.addCleanup(() => {
    queryInput?.removeEventListener("input", onInput)
    section.removeEventListener("click", onClick)
  })
}

/* ============================================================================
   Code Blocks Chrome, Copy Feedback & Bash/PowerShell Automatic Tabs
   ============================================================================ */

async function copyTextWithFeedback(btn: HTMLButtonElement, text: string) {
  const copy = interactionCopy()
  try {
    await navigator.clipboard.writeText(text)
    btn.classList.add("is-copied")
    btn.innerHTML = `${CHECK_SVG}<span>${copy.copied}</span>`
    window.setTimeout(() => {
      btn.classList.remove("is-copied")
      btn.innerHTML = `${COPY_SVG}<span>${copy.copy}</span>`
    }, 1800)
  } catch {
    // Fallback ignored cleanly if clipboard unavailable
  }
}

function extractCodeText(container: HTMLElement): string {
  const code = container.querySelector("code")
  if (!code) return container.textContent ?? ""
  const lines = Array.from(code.querySelectorAll("[data-line]"))
  if (lines.length > 0) return lines.map((l) => l.textContent ?? "").join("\n")
  return code.textContent ?? ""
}

function initShellCommandTabs() {
  const article = document.querySelector<HTMLElement>("article")
  if (!article) return
  const copy = interactionCopy()
  const blocks = Array.from(article.querySelectorAll<HTMLElement>("figure[data-rehype-pretty-code-figure], pre"))
  const visited = new Set<Element>()
  const langOf = (el: HTMLElement) => {
    if (el.querySelector("code.mermaid")) return ""
    const code = el.querySelector<HTMLElement>("code[data-language]") ?? el.querySelector<HTMLElement>("code")
    const raw = (code?.dataset.language ?? code?.className ?? "").toLowerCase()
    if (/(?:^|language-)(?:bash|sh|zsh|shell)\b/.test(raw)) return "bash"
    if (/(?:^|language-)(?:powershell|pwsh|ps1)\b/.test(raw)) return "powershell"
    return ""
  }

  const isShellLabel = (node: Element | null) => {
    if (!node || !/^(?:P|H[3-6])$/.test(node.tagName)) return false
    const text = (node.textContent ?? "").trim()
    return text.length > 0 && text.length <= 80 && /(?:bash|powershell|pwsh|macos|linux|windows)/i.test(text)
  }

  let savedPref = "bash"
  try { savedPref = window.localStorage.getItem(SHELL_PREF_KEY) || "bash" } catch { savedPref = "bash" }

  for (const el of blocks) {
    if (visited.has(el) || el.closest(".aae-cmd-tabs") || el.closest(".aae-code-block")) continue
    if (el.tagName === "PRE" && el.parentElement?.matches("figure[data-rehype-pretty-code-figure]")) continue
    const firstLang = langOf(el)
    if (!firstLang) continue
    let candidate = el.nextElementSibling as HTMLElement | null
    let betweenLabel: HTMLElement | null = null
    if (candidate && isShellLabel(candidate)) {
      betweenLabel = candidate
      candidate = candidate.nextElementSibling as HTMLElement | null
    }
    if (!candidate) continue
    const secondLang = langOf(candidate)
    if (!secondLang || secondLang === firstLang) continue
    visited.add(el)
    visited.add(candidate)

    const leadingLabel = isShellLabel(el.previousElementSibling) ? (el.previousElementSibling as HTMLElement) : null
    const bashEl = firstLang === "bash" ? el : candidate
    const psEl = firstLang === "powershell" ? el : candidate
    const wrapper = document.createElement("div")
    wrapper.className = "aae-cmd-tabs"
    wrapper.innerHTML = `
      <div class="aae-cmd-tabs__bar">
        <div class="aae-cmd-tabs__group" role="tablist">
          <button type="button" role="tab" data-shell="bash" aria-selected="${savedPref === "bash"}">${copy.shellBash}</button>
          <button type="button" role="tab" data-shell="powershell" aria-selected="${savedPref === "powershell"}">${copy.shellPs}</button>
        </div>
        <button type="button" class="aae-code-copy" data-aae-copy-shell>${COPY_SVG}<span>${copy.copy}</span></button>
      </div>
      <div class="aae-cmd-tabs__pane" data-shell-pane="bash"></div>
      <div class="aae-cmd-tabs__pane" data-shell-pane="powershell"></div>
    `
    el.parentNode?.insertBefore(wrapper, el)
    wrapper.querySelector("[data-shell-pane='bash']")!.append(bashEl)
    wrapper.querySelector("[data-shell-pane='powershell']")!.append(psEl)
    betweenLabel?.remove()
    leadingLabel?.remove()

    wrapper.querySelectorAll<HTMLElement>("[data-shell-pane]").forEach((pane) => {
      pane.hidden = pane.dataset.shellPane !== savedPref
    })
  }

  const onShellClick = (event: MouseEvent) => {
    const target = event.target as Element | null
    const copyBtn = target?.closest<HTMLButtonElement>("[data-aae-copy-shell]")
    if (copyBtn) {
      const tabs = copyBtn.closest<HTMLElement>(".aae-cmd-tabs")
      const activePane = tabs?.querySelector<HTMLElement>("[data-shell-pane]:not([hidden])")
      if (activePane) void copyTextWithFeedback(copyBtn, extractCodeText(activePane))
      return
    }
    const btn = target?.closest<HTMLButtonElement>(".aae-cmd-tabs [role='tab']")
    if (!btn?.dataset.shell) return
    const pref = btn.dataset.shell
    try { window.localStorage.setItem(SHELL_PREF_KEY, pref) } catch { /* ignore */ }
    document.querySelectorAll<HTMLElement>(".aae-cmd-tabs").forEach((tabs) => {
      tabs.querySelectorAll<HTMLButtonElement>("[role='tab']").forEach((t) => {
        t.setAttribute("aria-selected", String(t.dataset.shell === pref))
      })
      tabs.querySelectorAll<HTMLElement>("[data-shell-pane]").forEach((p) => {
        p.hidden = p.dataset.shellPane !== pref
      })
    })
  }
  article.addEventListener("click", onShellClick)
  window.addCleanup(() => article.removeEventListener("click", onShellClick))
}

function initCodeBlockChrome() {
  const article = document.querySelector<HTMLElement>("article")
  if (!article) return
  const copy = interactionCopy()
  const figures = Array.from(article.querySelectorAll<HTMLElement>("figure[data-rehype-pretty-code-figure]"))

  for (const fig of figures) {
    if (fig.closest(".aae-cmd-tabs") || fig.closest(".aae-code-block") || fig.closest(".aae-mermaid-frame")) continue
    if (fig.querySelector("code.mermaid")) continue
    const code = fig.querySelector<HTMLElement>("code[data-language]") ?? fig.querySelector<HTMLElement>("code")
    const rawLang = (code?.dataset.language ?? "").trim()
    const langLabel = rawLang ? rawLang.toUpperCase() : "CODE"

    const wrapper = document.createElement("div")
    wrapper.className = "aae-code-block"
    wrapper.innerHTML = `
      <div class="aae-code-block__bar">
        <span class="aae-code-block__lang"></span>
        <button type="button" class="aae-code-copy" data-aae-copy-code>${COPY_SVG}<span>${copy.copy}</span></button>
      </div>
    `
    wrapper.querySelector(".aae-code-block__lang")!.textContent = langLabel
    fig.parentNode?.insertBefore(wrapper, fig)
    wrapper.append(fig)
  }

  const onCopyClick = (event: MouseEvent) => {
    const btn = (event.target as Element | null)?.closest<HTMLButtonElement>("[data-aae-copy-code]")
    if (!btn) return
    const block = btn.closest<HTMLElement>(".aae-code-block")
    if (block) void copyTextWithFeedback(btn, extractCodeText(block))
  }
  article.addEventListener("click", onCopyClick)
  window.addCleanup(() => article.removeEventListener("click", onCopyClick))
}

/* ============================================================================
   Mermaid Architectural Frame, Smart Sizing & Interactive Zoom / Pan Lightbox
   ============================================================================ */

function parseSvgNaturalSize(svg: SVGSVGElement): { width: number; height: number } | null {
  const dataW = Number(svg.dataset.aaeVbW)
  const dataH = Number(svg.dataset.aaeVbH)
  if (Number.isFinite(dataW) && Number.isFinite(dataH) && dataW > 0 && dataH > 0) {
    return { width: dataW, height: dataH }
  }
  const vb = (svg.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number)
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) {
    return { width: vb[2], height: vb[3] }
  }
  const rect = svg.getBoundingClientRect()
  if (rect.width > 0 && rect.height > 0) {
    return { width: rect.width, height: rect.height }
  }
  return null
}

function cloneMermaidSvgForLightbox(svgElement: SVGSVGElement): SVGSVGElement {
  const clone = svgElement.cloneNode(true) as SVGSVGElement
  const origId = svgElement.getAttribute("id")
  if (origId) {
    const suffix = `lb-${Date.now().toString(36)}`
    const newId = `${origId}-${suffix}`
    clone.setAttribute("id", newId)
    const escapedOrig = origId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const idPattern = new RegExp(`#${escapedOrig}(?=[\\s,.:\\[{>+~)]|$)`, "g")
    clone.querySelectorAll("style").forEach((styleEl) => {
      if (styleEl.textContent) {
        styleEl.textContent = styleEl.textContent.replace(idPattern, `#${newId}`)
      }
    })
    const idMap = new Map<string, string>()
    clone.querySelectorAll<Element>("[id]").forEach((el) => {
      const oldChildId = el.getAttribute("id")
      if (!oldChildId) return
      const mapped = `${oldChildId}-${suffix}`
      idMap.set(oldChildId, mapped)
      el.setAttribute("id", mapped)
    })
    if (idMap.size > 0) {
      const urlAttrs = ["marker-start", "marker-mid", "marker-end", "clip-path", "mask", "fill", "stroke", "filter"]
      clone.querySelectorAll<Element>("*").forEach((el) => {
        for (const attr of urlAttrs) {
          const val = el.getAttribute(attr)
          if (!val || !val.includes("url(#")) continue
          el.setAttribute(
            attr,
            val.replace(/url\(#([^)]+)\)/g, (full, refId) =>
              idMap.has(refId) ? `url(#${idMap.get(refId)})` : full,
            ),
          )
        }
      })
    }
  }
  clone.removeAttribute("style")
  clone.removeAttribute("height")
  return clone
}

function openMermaidLightbox(svgElement: SVGSVGElement) {
  const copy = interactionCopy()
  document.querySelector(".aae-mermaid-lightbox")?.remove()
  const dialog = document.createElement("dialog")
  dialog.className = "aae-mermaid-lightbox"
  dialog.setAttribute("aria-label", copy.diagramLabel)
  dialog.innerHTML = `
    <div class="aae-mermaid-lightbox__head">
      <span>${copy.diagramLabel} · ${copy.lightboxHint}</span>
      <div class="aae-mermaid-lightbox__controls">
        <span class="aae-mermaid-lightbox__pct" data-zoom-pct>100%</span>
        <button type="button" data-zoom="out" aria-label="Zoom out">−</button>
        <button type="button" data-zoom="fit">${copy.reset}</button>
        <button type="button" data-zoom="actual">100%</button>
        <button type="button" data-zoom="in" aria-label="Zoom in">+</button>
        <button type="button" data-zoom="close" aria-label="${copy.closePreview}">×</button>
      </div>
    </div>
    <div class="aae-mermaid-lightbox__stage">
      <div class="aae-mermaid-lightbox__canvas"></div>
    </div>
  `
  const stage = dialog.querySelector<HTMLElement>(".aae-mermaid-lightbox__stage")!
  const canvas = dialog.querySelector<HTMLElement>(".aae-mermaid-lightbox__canvas")!
  const pctEl = dialog.querySelector<HTMLElement>("[data-zoom-pct]")!
  const natural = parseSvgNaturalSize(svgElement) ?? { width: 800, height: 480 }
  const clone = cloneMermaidSvgForLightbox(svgElement)
  clone.setAttribute("width", String(Math.round(natural.width)))
  clone.setAttribute("height", String(Math.round(natural.height)))
  clone.style.width = `${Math.round(natural.width)}px`
  clone.style.height = `${Math.round(natural.height)}px`
  canvas.append(clone)

  let fitScale = 1
  let scale = 1
  let tx = 0
  let ty = 0
  let dragging = false
  let sx = 0
  let sy = 0

  const applyTransform = () => {
    canvas.style.transform = `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px)) scale(${scale})`
    pctEl.textContent = `${Math.round(scale * 100)}%`
  }

  const computeFitScale = () => {
    const availW = Math.max(240, stage.clientWidth - 64)
    const availH = Math.max(200, stage.clientHeight - 64)
    return Math.max(0.25, Math.min(1.4, Math.min(availW / natural.width, availH / natural.height)))
  }

  const fitToStage = () => {
    fitScale = computeFitScale()
    scale = fitScale
    tx = 0
    ty = 0
    applyTransform()
  }

  const setScale = (next: number) => {
    scale = Math.max(0.25, Math.min(5, next))
    applyTransform()
  }

  dialog.addEventListener("click", (e) => {
    const target = e.target as Element | null
    if (target === dialog) {
      dialog.close()
      return
    }
    const action = target?.closest<HTMLButtonElement>("[data-zoom]")?.dataset.zoom
    if (action === "in") setScale(scale * 1.25)
    else if (action === "out") setScale(scale / 1.25)
    else if (action === "fit") fitToStage()
    else if (action === "actual") { scale = 1; tx = 0; ty = 0; applyTransform() }
    else if (action === "close") dialog.close()
  })

  stage.addEventListener("dblclick", () => {
    if (Math.abs(scale - fitScale) < 0.08) {
      scale = Math.min(2.5, Math.max(1, fitScale * 1.65))
      tx = 0
      ty = 0
      applyTransform()
    } else {
      fitToStage()
    }
  })

  stage.addEventListener("wheel", (e) => {
    e.preventDefault()
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
    setScale(scale * factor)
  }, { passive: false })

  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return
    dragging = true
    sx = e.clientX - tx
    sy = e.clientY - ty
    stage.classList.add("is-dragging")
    stage.setPointerCapture(e.pointerId)
  })
  stage.addEventListener("pointermove", (e) => {
    if (!dragging) return
    tx = e.clientX - sx
    ty = e.clientY - sy
    applyTransform()
  })
  const stopDrag = () => {
    dragging = false
    stage.classList.remove("is-dragging")
  }
  stage.addEventListener("pointerup", stopDrag)
  stage.addEventListener("pointercancel", stopDrag)
  dialog.addEventListener("close", () => dialog.remove())

  document.body.append(dialog)
  dialog.showModal()
  fitToStage()
}

function initMermaidFrames() {
  const article = document.querySelector<HTMLElement>("article")
  if (!article) return
  const copy = interactionCopy()

  const syncFrameLayout = (frame: HTMLElement) => {
    const viewport = frame.querySelector<HTMLElement>("[data-aae-mermaid-viewport]")
    const svg = frame.querySelector<SVGSVGElement>("code.mermaid > svg")
    const modeBtn = frame.querySelector<HTMLButtonElement>("[data-aae-mermaid-mode]")
    const hintEl = frame.querySelector<HTMLElement>("[data-aae-mermaid-hint]")
    if (!viewport || !svg) return

    const size = parseSvgNaturalSize(svg)
    if (!size) return

    const availW = Math.max(220, viewport.clientWidth - 32)
    const fitScale = availW / size.width
    const isUltraWide = fitScale < 0.62

    if (!isUltraWide) {
      svg.style.width = `${Math.round(Math.min(size.width, availW))}px`
      svg.style.maxWidth = "100%"
      svg.style.height = "auto"
      viewport.classList.remove("is-scrollable")
      if (modeBtn) modeBtn.hidden = true
      if (hintEl) hintEl.hidden = true
      return
    }

    const mode = frame.dataset.mermaidFit === "fit" ? "fit" : "readable"
    if (mode === "fit") {
      svg.style.width = "100%"
      svg.style.maxWidth = `${Math.round(size.width)}px`
      svg.style.height = "auto"
      viewport.classList.remove("is-scrollable")
      if (modeBtn) {
        modeBtn.hidden = false
        modeBtn.textContent = copy.readableSize
      }
      if (hintEl) hintEl.hidden = true
    } else {
      const readableW = Math.round(Math.min(size.width, Math.max(availW, size.width * 0.78)))
      svg.style.width = `${readableW}px`
      svg.style.maxWidth = "none"
      svg.style.height = "auto"
      viewport.classList.add("is-scrollable")
      if (modeBtn) {
        modeBtn.hidden = false
        modeBtn.textContent = copy.fitWidth
      }
      if (hintEl) hintEl.hidden = false
    }
  }

  const syncAllFrames = () => {
    article.querySelectorAll<HTMLElement>(".aae-mermaid-frame").forEach(syncFrameLayout)
  }

  const wrapDiagrams = () => {
    const codes = Array.from(article.querySelectorAll<HTMLElement>("pre > code.mermaid"))
    for (const code of codes) {
      const pre = code.parentElement as HTMLElement | null
      if (!pre || pre.closest(".aae-mermaid-frame")) continue
      const frame = document.createElement("div")
      frame.className = "aae-mermaid-frame"
      frame.innerHTML = `
        <div class="aae-mermaid-frame__bar">
          <div class="aae-mermaid-frame__meta">
            <span class="aae-mermaid-frame__label">${copy.diagramLabel}</span>
            <span class="aae-mermaid-frame__hint" data-aae-mermaid-hint hidden>${copy.scrollHint}</span>
          </div>
          <div class="aae-mermaid-frame__actions">
            <button type="button" class="aae-mermaid-mode-btn" data-aae-mermaid-mode hidden>${copy.fitWidth}</button>
            <button type="button" class="aae-mermaid-zoom-btn" data-aae-mermaid-zoom>${ZOOM_SVG}<span>${copy.zoom}</span></button>
          </div>
        </div>
        <div class="aae-mermaid-frame__viewport" data-aae-mermaid-viewport></div>
      `
      pre.parentNode?.insertBefore(frame, pre)
      frame.querySelector("[data-aae-mermaid-viewport]")!.append(pre)
    }
    syncAllFrames()
  }

  wrapDiagrams()

  let dragViewport: HTMLElement | null = null
  let dragStartX = 0
  let dragStartScroll = 0
  let suppressNextClick = false

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    const target = event.target as Element | null
    const viewport = target?.closest<HTMLElement>("[data-aae-mermaid-viewport].is-scrollable")
    if (!viewport) return
    dragViewport = viewport
    dragStartX = event.clientX
    dragStartScroll = viewport.scrollLeft
    suppressNextClick = false
  }

  const onPointerMove = (event: PointerEvent) => {
    if (!dragViewport) return
    const dx = event.clientX - dragStartX
    if (Math.abs(dx) > 5) {
      suppressNextClick = true
      dragViewport.classList.add("is-panning")
      dragViewport.scrollLeft = dragStartScroll - dx
    }
  }

  const onPointerUp = () => {
    if (!dragViewport) return
    dragViewport.classList.remove("is-panning")
    dragViewport = null
  }

  const onMermaidClick = (event: MouseEvent) => {
    const target = event.target as Element | null
    const frame = target?.closest<HTMLElement>(".aae-mermaid-frame")
    if (!frame) return

    const modeBtn = target?.closest<HTMLButtonElement>("[data-aae-mermaid-mode]")
    if (modeBtn) {
      frame.dataset.mermaidFit = frame.dataset.mermaidFit === "fit" ? "readable" : "fit"
      syncFrameLayout(frame)
      return
    }

    const isZoomBtn = Boolean(target?.closest("[data-aae-mermaid-zoom]"))
    const isDiagramSvg = Boolean(target?.closest("code.mermaid > svg"))
    if (!isZoomBtn && !isDiagramSvg) return
    if (isDiagramSvg && suppressNextClick) {
      suppressNextClick = false
      return
    }
    const svg = frame.querySelector<SVGSVGElement>("code.mermaid > svg")
    if (svg) openMermaidLightbox(svg)
  }

  const onMermaidRendered = () => {
    wrapDiagrams()
    syncAllFrames()
  }

  let resizeTimer = 0
  const onResize = () => {
    window.clearTimeout(resizeTimer)
    resizeTimer = window.setTimeout(syncAllFrames, 120)
  }

  let resizeObserver: ResizeObserver | undefined
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(onResize)
    resizeObserver.observe(article)
  }

  article.addEventListener("pointerdown", onPointerDown)
  window.addEventListener("pointermove", onPointerMove)
  window.addEventListener("pointerup", onPointerUp)
  window.addEventListener("pointercancel", onPointerUp)
  article.addEventListener("click", onMermaidClick)
  document.addEventListener("aae:mermaid-rendered", onMermaidRendered)
  window.addEventListener("resize", onResize)

  window.addCleanup(() => {
    resizeObserver?.disconnect()
    article.removeEventListener("pointerdown", onPointerDown)
    window.removeEventListener("pointermove", onPointerMove)
    window.removeEventListener("pointerup", onPointerUp)
    window.removeEventListener("pointercancel", onPointerUp)
    article.removeEventListener("click", onMermaidClick)
    document.removeEventListener("aae:mermaid-rendered", onMermaidRendered)
    window.removeEventListener("resize", onResize)
    window.clearTimeout(resizeTimer)
    document.querySelector<HTMLDialogElement>(".aae-mermaid-lightbox")?.close()
  })
}

/* ============================================================================
   Self-Check Q&A Expand/Collapse All, TOC Scrollspy & Floating Back-to-Top
   ============================================================================ */

function initQaToggleAll() {
  const article = document.querySelector<HTMLElement>("article")
  if (!article) return
  const detailsList = Array.from(article.querySelectorAll<HTMLDetailsElement>(":scope > details, section > details"))
  if (detailsList.length < 2 || article.querySelector(".aae-qa-toolbar")) return
  const copy = interactionCopy()
  const bar = document.createElement("div")
  bar.className = "aae-qa-toolbar"
  const btn = document.createElement("button")
  btn.type = "button"
  btn.className = "aae-qa-toggle-all"
  btn.textContent = copy.qaExpandAll
  bar.append(btn)
  detailsList[0].parentNode?.insertBefore(bar, detailsList[0])

  const onClick = () => {
    const allOpen = detailsList.every((d) => d.open)
    detailsList.forEach((d) => { d.open = !allOpen })
    btn.textContent = allOpen ? copy.qaExpandAll : copy.qaCollapseAll
  }
  btn.addEventListener("click", onClick)
  window.addCleanup(() => btn.removeEventListener("click", onClick))
}

function initTocScrollspy() {
  const tocLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>(".sidebar.right .toc-content a[href^='#']"))
  if (tocLinks.length === 0) return
  const headingPairs = tocLinks
    .map((link) => {
      const rawId = decodeURIComponent(link.getAttribute("href")?.slice(1) ?? "")
      const heading = rawId ? document.getElementById(rawId) : null
      return heading ? { link, heading } : null
    })
    .filter((item): item is { link: HTMLAnchorElement; heading: HTMLElement } => Boolean(item))
  if (headingPairs.length === 0) return

  let raf = 0
  const update = () => {
    raf = 0
    const offset = 128
    let active = headingPairs[0]
    for (const pair of headingPairs) {
      if (pair.heading.getBoundingClientRect().top <= offset) active = pair
      else break
    }
    headingPairs.forEach((pair) => {
      pair.link.classList.toggle("aae-toc-active", pair === active)
    })
  }
  const onScroll = () => { if (!raf) raf = requestAnimationFrame(update) }
  update()
  window.addEventListener("scroll", onScroll, { passive: true })
  window.addCleanup(() => {
    window.removeEventListener("scroll", onScroll)
    if (raf) cancelAnimationFrame(raf)
  })
}

function initReadingProgressAndBackToTop() {
  const bar = document.querySelector<HTMLElement>("[data-aae-reading-progress]")
  const isHome = Boolean(document.querySelector(".aae-home"))
  if (bar && isHome) bar.style.transform = "scaleX(0)"

  document.querySelector(".aae-back-to-top")?.remove()
  const copy = interactionCopy()
  const btn = document.createElement("button")
  btn.type = "button"
  btn.className = "aae-back-to-top"
  btn.setAttribute("aria-label", copy.backToTop)
  btn.title = copy.backToTop
  const radius = 20
  const circumference = 2 * Math.PI * radius
  btn.innerHTML = `
    <svg class="aae-back-to-top__ring" viewBox="0 0 46 46" aria-hidden="true">
      <circle cx="23" cy="23" r="${radius}" stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${circumference.toFixed(1)}" />
    </svg>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 19V5M5 12l7-7 7 7"/>
    </svg>
  `
  const ringCircle = btn.querySelector<SVGCircleElement>("circle")!
  document.body.append(btn)

  let raf = 0
  const update = () => {
    raf = 0
    const scrollable = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
    const ratio = Math.max(0, Math.min(1, window.scrollY / scrollable))
    if (bar && !isHome) bar.style.transform = `scaleX(${ratio})`
    btn.classList.toggle("is-visible", window.scrollY > 360)
    ringCircle.style.strokeDashoffset = String((circumference * (1 - ratio)).toFixed(1))
  }
  const onScroll = () => { if (!raf) raf = requestAnimationFrame(update) }
  const onClick = () => window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" })

  update()
  window.addEventListener("scroll", onScroll, { passive: true })
  btn.addEventListener("click", onClick)
  window.addCleanup(() => {
    window.removeEventListener("scroll", onScroll)
    btn.removeEventListener("click", onClick)
    btn.remove()
    if (raf) cancelAnimationFrame(raf)
  })
}

function openShortcutsDialog() {
  const existing = document.querySelector<HTMLDialogElement>(".aae-shortcuts-dialog")
  if (existing) {
    existing.close()
    return
  }
  const copy = interactionCopy()
  const dialog = document.createElement("dialog")
  dialog.className = "aae-shortcuts-dialog"
  dialog.setAttribute("aria-label", copy.shortcutsTitle)
  const itemsHtml = copy.shortcuts
    .map(([key, label]) => `<li><span>${label}</span><kbd>${key}</kbd></li>`)
    .join("")
  dialog.innerHTML = `
    <div class="aae-shortcuts-dialog__head">
      <div><span>${copy.shortcutsEyebrow}</span><strong>${copy.shortcutsTitle}</strong></div>
      <button type="button" data-close-shortcuts aria-label="${copy.closePreview}">×</button>
    </div>
    <ul class="aae-shortcuts-list">${itemsHtml}</ul>
  `
  dialog.addEventListener("click", (e) => {
    const target = e.target as Element | null
    if (target === dialog || target?.closest("[data-close-shortcuts]")) dialog.close()
  })
  dialog.addEventListener("close", () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
}

function initSidebarFilter() {
  const input = document.querySelector<HTMLInputElement>("[data-aae-nav-filter]")
  const nav = document.querySelector<HTMLElement>("#aae-course-nav")
  if (!input || !nav) return
  const onInput = () => {
    const q = input.value.trim().toLowerCase()
    const stages = nav.querySelectorAll<HTMLDetailsElement>(".aae-course-nav__stage")
    stages.forEach((stage) => {
      let stageMatch = false
      const courseItems = stage.querySelectorAll<HTMLLIElement>("[data-nav-course-item]")
      courseItems.forEach((li) => {
        const text = li.textContent?.toLowerCase() ?? ""
        const matched = !q || text.includes(q)
        li.hidden = !matched
        if (matched) stageMatch = true
        const details = li.querySelector<HTMLDetailsElement>("details")
        if (details && q && matched) details.open = true
      })
      stage.hidden = !stageMatch
      if (q && stageMatch) stage.open = true
    })
  }
  input.addEventListener("input", onInput)
  window.addCleanup(() => input.removeEventListener("input", onInput))
}

/* ============================================================================
   GSAP Motion Choreography (Hero, KPI Count-Up & Scroll Reveals)
   ============================================================================ */

function teardownMotion() {
  if (refreshFrame !== undefined) cancelAnimationFrame(refreshFrame)
  if (routeScrollFrame !== undefined) cancelAnimationFrame(routeScrollFrame)
  refreshFrame = undefined
  routeScrollFrame = undefined
  motionMedia?.revert()
  motionMedia = undefined
}

function resetScrollOnRouteChange() {
  const currentPath = window.location.pathname
  const routeChanged = currentPath !== previousPath
  previousPath = currentPath
  if (!routeChanged || window.location.hash) return

  routeScrollFrame = requestAnimationFrame(() => {
    routeScrollFrame = undefined
    const root = document.documentElement
    const previousBehavior = root.style.scrollBehavior
    root.style.scrollBehavior = "auto"
    window.scrollTo(0, 0)
    if (previousBehavior) root.style.scrollBehavior = previousBehavior
    else root.style.removeProperty("scroll-behavior")
  })
}

function initMotion() {
  teardownMotion()
  motionMedia = gsap.matchMedia()
  motionMedia.add("(prefers-reduced-motion: no-preference)", () => {
    const hero = document.querySelector(".aae-home")
    if (hero) {
      const timeline = gsap.timeline({ defaults: { overwrite: "auto" } })
      timeline
        .from("[data-aae-hero='eyebrow']", { y: 10, autoAlpha: 0, duration: 0.34, ease: "power3.out" }, 0.04)
        .from("[data-aae-hero='title']", { y: 18, autoAlpha: 0, duration: 0.48, ease: "power4.out" }, 0.1)
        .from("[data-aae-hero='lead']", { y: 12, autoAlpha: 0, duration: 0.38, ease: "power3.out" }, 0.22)
        .from("[data-aae-hero='actions']", { y: 10, autoAlpha: 0, duration: 0.34, ease: "power3.out" }, 0.3)
        .from("[data-aae-hero='trust']", { y: 8, autoAlpha: 0, duration: 0.3, ease: "power2.out" }, 0.36)
        .from("[data-aae-hero='board']", { y: 18, scale: 0.98, autoAlpha: 0, duration: 0.52, ease: "power3.out" }, 0.18)

      // Smooth KPI stat count-up
      const statsWrap = document.querySelector("[data-aae-stats]")
      if (statsWrap) {
        const counters = Array.from(statsWrap.querySelectorAll<HTMLElement>("[data-aae-count-target]"))
        ScrollTrigger.create({
          trigger: statsWrap,
          start: "top 92%",
          once: true,
          onEnter: () => {
            counters.forEach((el) => {
              const target = Number(el.dataset.aaeCountTarget)
              if (!Number.isFinite(target) || target <= 0) return
              const pad = target < 100 ? 2 : 0
              const state = { val: 0 }
              gsap.to(state, {
                val: target,
                duration: 0.95,
                ease: "power2.out",
                onUpdate: () => {
                  const n = Math.round(state.val)
                  el.textContent = pad ? String(n).padStart(pad, "0") : String(n)
                },
              })
            })
          },
        })
      }

      ScrollTrigger.batch("[data-aae-reveal]", {
        start: "top 90%",
        once: true,
        interval: 0.07,
        batchMax: 6,
        onEnter: (elements) => {
          gsap.from(elements, { y: 16, autoAlpha: 0, duration: 0.42, stagger: 0.05, ease: "power3.out", overwrite: "auto" })
        },
      })
    }
  }, document.body)

  refreshFrame = requestAnimationFrame(() => {
    refreshFrame = undefined
    ScrollTrigger.refresh()
  })
}

/* ============================================================================
   Read-Only Asset Preview & Core Header / Keyboard / Drawer Interactions
   ============================================================================ */

const previewable = /\.(?:py|json|csv|ipynb|jsonl|sh|txt)(?:$|[?#])/i

function ensureSearchPortal() {
  const existing = document.querySelector<HTMLElement>(".aae-search-portal")
  const source = document.querySelector<HTMLElement>(".page .search") ?? existing
  if (!source) return undefined
  if (existing && existing !== source) existing.remove()
  source.classList.add("aae-search-portal")
  if (source.parentElement !== document.body) document.body.append(source)
  return source.querySelector<HTMLElement>(".search-button, [data-search-button]") ?? undefined
}

function notebookToText(raw: string) {
  try {
    const notebook = JSON.parse(raw) as { cells?: Array<{ cell_type?: string; source?: string[] | string }> }
    if (!Array.isArray(notebook.cells)) return raw
    return notebook.cells
      .map((cell, index) => {
        const source = Array.isArray(cell.source) ? cell.source.join("") : String(cell.source ?? "")
        return `# Cell ${index + 1} · ${cell.cell_type ?? "unknown"}\n\n${source}`
      })
      .join("\n\n")
  } catch {
    return raw
  }
}

async function openAssetPreview(url: URL, label: string) {
  const copy = interactionCopy()
  document.querySelector(".aae-asset-dialog")?.remove()
  const dialog = document.createElement("dialog")
  dialog.className = "aae-asset-dialog"
  dialog.setAttribute("aria-label", `${label} ${copy.assetPreview}`)
  dialog.innerHTML = `
    <div class="aae-asset-dialog__head">
      <div><span>READ-ONLY ASSET</span><strong></strong></div>
      <button type="button" aria-label="${copy.closePreview}">${copy.closePreview}</button>
    </div>
    <div class="aae-asset-dialog__body"><p>${copy.loading}</p></div>
    <div class="aae-asset-dialog__foot"><a>${copy.download}</a></div>
  `
  const title = dialog.querySelector("strong")!
  const body = dialog.querySelector(".aae-asset-dialog__body")!
  const close = dialog.querySelector("button")!
  const download = dialog.querySelector("a")!
  title.textContent = label
  download.setAttribute("href", url.href)
  download.setAttribute("download", "")
  download.dataset.routerIgnore = ""
  close.addEventListener("click", () => dialog.close())
  dialog.addEventListener("close", () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()

  try {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const declaredLength = Number(response.headers.get("content-length") ?? 0)
    if (declaredLength > 1_500_000) {
      body.textContent = copy.tooLarge
      return
    }
    let text = await response.text()
    if (url.pathname.toLowerCase().endsWith(".ipynb")) text = notebookToText(text)
    if (text.length > 400_000) text = `${text.slice(0, 400_000)}\n\n${copy.truncated}`
    const pre = document.createElement("pre")
    const code = document.createElement("code")
    code.textContent = text
    pre.append(code)
    body.replaceChildren(pre)
  } catch (error) {
    body.textContent = `${copy.failed} ${error instanceof Error ? error.message : String(error)}`
  }
}

function initInteractions() {
  ensureSearchPortal()
  const courseDrawer = document.querySelector<HTMLElement>("#aae-course-nav")
  const coursePanel = courseDrawer?.querySelector<HTMLElement>("[data-aae-course-panel]")
  const courseTrigger = document.querySelector<HTMLButtonElement>("[data-aae-action='courses']")
  const courseMedia = window.matchMedia("(max-width: 960px)")
  let returnFocusTarget: HTMLElement | undefined

  const courseDrawerOpen = () => courseDrawer?.classList.contains("is-mobile-open") ?? false
  const setCourseDrawer = (open: boolean, restoreFocus = true) => {
    if (!courseDrawer || !courseMedia.matches) return
    if (open) {
      returnFocusTarget = courseTrigger ?? undefined
      courseDrawer.inert = false
      courseDrawer.removeAttribute("aria-hidden")
      courseDrawer.classList.add("is-mobile-open")
      courseTrigger?.setAttribute("aria-expanded", "true")
      document.body.classList.add("aae-course-drawer-open")
      requestAnimationFrame(() => {
        courseDrawer.querySelector<HTMLButtonElement>("[data-aae-action='close-courses']")?.focus()
      })
      return
    }
    courseDrawer.classList.remove("is-mobile-open")
    courseTrigger?.setAttribute("aria-expanded", "false")
    courseDrawer.setAttribute("aria-hidden", "true")
    courseDrawer.inert = true
    document.body.classList.remove("aae-course-drawer-open")
    if (restoreFocus) returnFocusTarget?.focus()
  }

  const syncCourseDrawerMode = () => {
    if (!courseDrawer) return
    if (courseMedia.matches) {
      if (!courseDrawerOpen()) {
        courseDrawer.setAttribute("aria-hidden", "true")
        courseDrawer.inert = true
      }
      return
    }
    courseDrawer.classList.remove("is-mobile-open")
    courseDrawer.removeAttribute("aria-hidden")
    courseDrawer.inert = false
    courseTrigger?.setAttribute("aria-expanded", "false")
    document.body.classList.remove("aae-course-drawer-open")
  }

  syncCourseDrawerMode()
  courseMedia.addEventListener("change", syncCourseDrawerMode)
  document.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((anchor) => {
    if (previewable.test(anchor.href)) anchor.dataset.routerIgnore = ""
  })

  const onClick = (event: MouseEvent) => {
    const target = event.target as Element | null
    const copy = interactionCopy()

    const lessonBtn = target?.closest<HTMLButtonElement>("[data-aae-lesson-toggle]")
    if (lessonBtn?.dataset.aaeLessonToggle) {
      event.preventDefault()
      const slug = lessonBtn.dataset.aaeLessonToggle
      const courseId = lessonBtn.dataset.courseId ?? ""
      const data = readLocalProgress()
      if (data.lessons[slug]) delete data.lessons[slug]
      else {
        data.lessons[slug] = true
        if (courseId && !data.courses[courseId]) data.courses[courseId] = "in_progress"
      }
      writeLocalProgress(data)
      renderLocalProgressUI()
      return
    }

    const courseProgressBtn = target?.closest<HTMLButtonElement>("[data-progress-status]")
    if (courseProgressBtn?.dataset.progressStatus) {
      const panel = document.querySelector<HTMLElement>("[data-aae-progress]")
      const courseId = panel?.dataset.courseId
      if (courseId) {
        const next = courseProgressBtn.dataset.progressStatus
        const data = readLocalProgress()
        if (next === "not_started") delete data.courses[courseId]
        else if (next === "in_progress" || next === "completed") data.courses[courseId] = next
        writeLocalProgress(data)
        renderLocalProgressUI()
        const out = document.querySelector<HTMLOutputElement>("[data-aae-progress-status]")
        if (out) out.textContent = copy.savedLocal
      }
    }

    const localAction = target?.closest<HTMLButtonElement>("[data-aae-local-action]")?.dataset.aaeLocalAction
    if (localAction === "export") {
      event.preventDefault()
      const snapshot = { schema_version: 2, exported_at: new Date().toISOString(), ...readLocalProgress() }
      const blob = new Blob([`${JSON.stringify(snapshot, null, 2)}\n`], { type: "application/json" })
      const href = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = href
      a.download = `aae-local-progress-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(href)
      const statusEl = document.querySelector<HTMLElement>("[data-aae-auth-status]")
      if (statusEl) statusEl.textContent = copy.exportedLocal
      return
    }
    if (localAction === "clear") {
      event.preventDefault()
      if (!window.confirm(copy.clearLocalConfirm)) return
      writeLocalProgress({ lessons: {}, courses: {}, roleTrack: "agent_app" })
      renderLocalProgressUI()
      const statusEl = document.querySelector<HTMLElement>("[data-aae-auth-status]")
      if (statusEl) statusEl.textContent = copy.clearedLocal
      return
    }

    const action = target?.closest<HTMLElement>("[data-aae-action]")?.dataset.aaeAction
    if (action === "courses") {
      event.preventDefault()
      setCourseDrawer(true)
      return
    }
    if (action === "close-courses") {
      event.preventDefault()
      setCourseDrawer(false)
      return
    }
    if (action === "search") {
      event.preventDefault()
      ensureSearchPortal()?.click()
      return
    }
    if (action === "theme") {
      event.preventDefault()
      document.querySelector<HTMLElement>(".darkmode, .darkmode button")?.click()
      return
    }
    if (action === "focus-mode") {
      event.preventDefault()
      document.body.classList.toggle("aae-focus-mode")
      return
    }
    if (action === "shortcuts") {
      event.preventDefault()
      openShortcutsDialog()
      return
    }

    const anchor = target?.closest<HTMLAnchorElement>("a[href]")
    if (anchor && courseDrawer?.contains(anchor) && courseMedia.matches) {
      setCourseDrawer(false, false)
    }
    if (!anchor || anchor.hasAttribute("download") || !previewable.test(anchor.href) ||
        event.button !== 0 || event.metaKey || event.ctrlKey) return
    const url = new URL(anchor.href, window.location.href)
    if (url.origin !== window.location.origin) return
    anchor.dataset.routerIgnore = ""
    event.preventDefault()
    event.stopPropagation()
    event.stopImmediatePropagation()
    void openAssetPreview(url, anchor.textContent?.trim() || url.pathname.split("/").at(-1) || copy.asset)
  }

  const onKeydown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && courseDrawerOpen()) {
      event.preventDefault()
      setCourseDrawer(false)
      return
    }
    if (event.key === "Tab" && courseDrawerOpen() && coursePanel) {
      const focusable = Array.from(
        coursePanel.querySelectorAll<HTMLElement>(
          "a[href], button:not([disabled]), summary, input, [tabindex]:not([tabindex='-1'])",
        ),
      ).filter((element) => element.offsetParent !== null && !element.inert)
      if (focusable.length > 0) {
        const first = focusable[0]
        const last = focusable.at(-1)!
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
      return
    }

    const active = document.activeElement
    const typing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement || (active as HTMLElement | null)?.isContentEditable
    if (typing) return

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault()
      ensureSearchPortal()?.click()
      return
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (document.querySelector("dialog[open]")) return

    if (event.key === "/") {
      event.preventDefault()
      ensureSearchPortal()?.click()
    } else if (event.key === "?") {
      event.preventDefault()
      openShortcutsDialog()
    } else if (event.key.toLowerCase() === "z" && !document.querySelector(".aae-home")) {
      event.preventDefault()
      document.body.classList.toggle("aae-focus-mode")
    } else if (event.key.toLowerCase() === "d") {
      event.preventDefault()
      document.querySelector<HTMLElement>(".darkmode, .darkmode button")?.click()
    } else if (event.key.toLowerCase() === "m") {
      const toggle = document.querySelector<HTMLButtonElement>("[data-aae-lesson-toggle]")
      if (toggle) {
        event.preventDefault()
        toggle.click()
      }
    } else if (event.key === "[") {
      const prev = document.querySelector<HTMLAnchorElement>(".aae-lesson-pager__card--prev")
      if (prev) { event.preventDefault(); prev.click() }
    } else if (event.key === "]") {
      const next = document.querySelector<HTMLAnchorElement>(".aae-lesson-pager__card--next")
      if (next) { event.preventDefault(); next.click() }
    }
  }

  document.addEventListener("click", onClick, true)
  document.addEventListener("keydown", onKeydown)
  window.addCleanup(() => {
    document.removeEventListener("click", onClick, true)
    document.removeEventListener("keydown", onKeydown)
    courseMedia.removeEventListener("change", syncCourseDrawerMode)
    document.body.classList.remove("aae-course-drawer-open")
    document.body.classList.remove("aae-focus-mode")
    document.querySelector<HTMLDialogElement>(".aae-asset-dialog")?.close()
    document.querySelector<HTMLDialogElement>(".aae-shortcuts-dialog")?.close()
  })
}

document.addEventListener("nav", () => {
  resetScrollOnRouteChange()
  recordCurrentLessonVisit()
  renderLocalProgressUI()
  initBlueprintHero()
  initRoleExplorer()
  initCatalogFilter()
  initShellCommandTabs()
  initCodeBlockChrome()
  initMermaidFrames()
  initQaToggleAll()
  initTocScrollspy()
  initReadingProgressAndBackToTop()
  initSidebarFilter()
  initMotion()
  initInteractions()
})
