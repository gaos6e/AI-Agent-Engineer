import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { resolveRelative } from "../util/path"
import styles from "./styles/site-header.scss"
import accountStyles from "./styles/account.scss"
import { localeCopy, uiLocale } from "./locale-copy"
// @ts-ignore This build-only module validates public environment variables.
import { readPublicAuthConfig } from "../../../config/public-auth.mjs"
// @ts-ignore Quartz's esbuild loader imports `.inline.ts` files as source text.
import script from "./scripts/site-enhancements.inline"

const authConfig = readPublicAuthConfig()

function pageByRelativePath(allFiles: QuartzComponentProps["allFiles"], target: string) {
  return allFiles.find((file) => file.relativePath?.replaceAll("\\", "/") === target)
}

function siteHref(cfg: QuartzComponentProps["cfg"], route: string) {
  const configured = new URL(`https://${cfg.baseUrl ?? "example.com"}`)
  const root = configured.pathname.replace(/\/(?:zh-CN|en)\/?$/, "").replace(/\/$/, "")
  const normalizedRoute = route.replace(/^\/+/, "")
  const homepageRoute = /^(?:zh-CN|en)$/.test(normalizedRoute)
    ? `${normalizedRoute}/`
    : normalizedRoute
  return `${root}/${homepageRoute}` || "/"
}

const SiteHeader: QuartzComponent = ({ cfg, fileData, allFiles }: QuartzComponentProps) => {
  const locale = uiLocale(cfg.locale)
  const copy = localeCopy[locale]
  const home = pageByRelativePath(allFiles, "index.md")
  const roadmap = allFiles.find((file) => file.frontmatter?.site_page === "roadmap")
  const landmarkLibrary = allFiles.find((file) => file.frontmatter?.site_page === "landmark-library")
  const exampleLibrary =
    pageByRelativePath(allFiles, "examples/agentforge/index.md") ??
    allFiles.find((file) => file.frontmatter?.site_page === "example-library")
  const resources = allFiles.find((file) => file.frontmatter?.site_page === "resources")
  const privacy = allFiles.find((file) => file.frontmatter?.site_page === "privacy")
  const current = fileData.slug!
  const relativePath = fileData.relativePath?.replaceAll("\\", "/") ?? ""
  const isHome = fileData.slug === "index"
  const showDirectoryNavigation = Boolean(relativePath) && !isHome
  const isExamplePage = relativePath.startsWith("examples/")
  const isLandmarkPage = relativePath.startsWith("landmarks/")
  const isRoadmapPage = fileData.frontmatter?.site_page === "roadmap"
  const isResourcesPage = fileData.frontmatter?.site_page === "resources"
  const counterpart = typeof fileData.frontmatter?.translation_route === "string"
    ? fileData.frontmatter.translation_route
    : locale === "en" ? "zh-CN" : "en"

  return (
    <div class="aae-site-header" data-aae-animate="site-header">
      <div class="aae-reading-progress" data-aae-reading-progress aria-hidden="true" />
      <a
        class="aae-site-header__brand"
        href={home?.slug ? resolveRelative(current, home.slug) : "."}
        aria-label={copy.header.homeAria}
      >
        <span class="aae-site-header__mark" aria-hidden="true">
          <svg viewBox="0 0 64 64" fill="none">
            <defs>
              <linearGradient id="aae-logo-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#171E33" />
                <stop offset="100%" stop-color="#0D111D" />
              </linearGradient>
              <linearGradient id="aae-logo-right" x1="32" y1="12" x2="50" y2="50" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#818CF8" />
                <stop offset="100%" stop-color="#4F46E5" />
              </linearGradient>
              <linearGradient id="aae-logo-core" x1="27" y1="36" x2="37" y2="50" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#6EE7B7" />
                <stop offset="100%" stop-color="#10B981" />
              </linearGradient>
            </defs>
            <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#aae-logo-bg)" />
            <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="15.25" stroke="rgba(165,180,252,0.22)" stroke-width="1.5" />
            <path d="M32 12L14.5 50H23.2L32 30.3V12Z" fill="#F8FAFC" />
            <path d="M32 12L49.5 50H40.8L32 30.3V12Z" fill="url(#aae-logo-right)" />
            <path d="M32 36.2L37.2 43.2L32 50.2L26.8 43.2L32 36.2Z" fill="url(#aae-logo-core)" />
          </svg>
        </span>
        <span class="aae-site-header__wordmark">AI Agent Engineer</span>
        <span class="aae-site-header__version" aria-hidden="true">v3.0</span>
      </a>
      <nav class="aae-site-header__nav" aria-label={copy.header.navigationAria}>
        {roadmap?.slug && (
          <a
            href={resolveRelative(current, roadmap.slug)}
            class={`aae-site-header__link${isRoadmapPage ? " is-active" : ""}`}
            aria-current={isRoadmapPage ? "page" : undefined}
          >
            {copy.header.roadmap}
          </a>
        )}
        {landmarkLibrary?.slug && (
          <a
            href={resolveRelative(current, landmarkLibrary.slug)}
            class={`aae-site-header__link${isLandmarkPage ? " is-active" : ""}`}
            aria-current={isLandmarkPage ? "page" : undefined}
          >
            {copy.header.landmarks}
          </a>
        )}
        {exampleLibrary?.slug && (
          <a
            href={resolveRelative(current, exampleLibrary.slug)}
            class={`aae-site-header__link${isExamplePage ? " is-active" : ""}`}
            aria-current={isExamplePage ? "page" : undefined}
          >
            {copy.header.examples}
          </a>
        )}
        {resources?.slug && (
          <a
            href={resolveRelative(current, resources.slug)}
            class={`aae-site-header__link${isResourcesPage ? " is-active" : ""}`}
            aria-current={isResourcesPage ? "page" : undefined}
          >
            {copy.header.resources}
          </a>
        )}
        {showDirectoryNavigation && (
          <button
            type="button"
            class="aae-site-header__button aae-site-header__button--courses"
            data-aae-action="courses"
            aria-controls="aae-course-nav"
            aria-expanded="false"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true">
              <path d="M4 6h16M4 12h12M4 18h16" />
            </svg>
            <span>
              {isExamplePage
                ? copy.header.projectDirectory
                : isLandmarkPage ? copy.header.landmarkDirectory : copy.header.courses}
            </span>
          </button>
        )}
        <button
          type="button"
          class="aae-site-header__button aae-site-header__button--search"
          data-aae-action="search"
          aria-label={copy.header.search}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.6-3.6" />
          </svg>
          <span>{copy.header.search}</span>
          <kbd>Ctrl K</kbd>
        </button>
        {showDirectoryNavigation && (
          <button
            type="button"
            class="aae-site-header__button aae-site-header__button--icon aae-site-header__button--focus"
            data-aae-action="focus-mode"
            aria-label={copy.header.focusMode}
            title={`${copy.header.focusMode} (Z)`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" />
            </svg>
          </button>
        )}
        <button
          type="button"
          class="aae-site-header__button aae-site-header__button--icon aae-site-header__button--shortcuts"
          data-aae-action="shortcuts"
          aria-label={copy.header.shortcuts}
          title={`${copy.header.shortcuts} (?)`}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="14" rx="2.5" />
            <path d="M7 10h.01M11 10h.01M15 10h.01M17 10h.01M8 14h8" />
          </svg>
        </button>
        <button
          type="button"
          class="aae-site-header__button aae-site-header__button--icon"
          data-aae-action="account"
          aria-controls="aae-account-dialog"
          aria-haspopup="dialog"
          aria-label={copy.account.open}
          title={copy.account.open}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z" />
            <path d="M5 20a7 7 0 0 1 14 0" />
          </svg>
          <span class="aae-site-header__sync-dot" data-aae-header-dot hidden aria-hidden="true" />
        </button>
        <button
          type="button"
          class="aae-site-header__button aae-site-header__button--icon aae-site-header__button--theme"
          data-aae-action="theme"
          aria-label={copy.header.themeAria}
          title={`${copy.header.themeAria} (D)`}
        >
          <svg class="aae-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2.2M12 19.8V22M4.93 4.93l1.56 1.56M17.51 17.51l1.56 1.56M2 12h2.2M19.8 12H22M4.93 19.07l1.56-1.56M17.51 6.49l1.56-1.56" />
          </svg>
          <svg class="aae-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
          </svg>
        </button>
        <a
          class="aae-site-header__link aae-site-header__language"
          href={siteHref(cfg, counterpart)}
          aria-label={copy.header.switchAria}
          data-router-ignore
        >
          {copy.header.switch}
        </a>
      </nav>
      <dialog
        id="aae-account-dialog"
        class="aae-account"
        aria-labelledby="aae-account-title"
        data-aae-account-config
        data-supabase-enabled={authConfig.enabled ? "true" : "false"}
        data-supabase-url={authConfig.url}
        data-supabase-key={authConfig.key}
        data-magic-link-enabled={authConfig.magicLinkEnabled ? "true" : "false"}
      >
        <div class="aae-account__head">
          <div><span>{copy.progress.eyebrow}</span><h2 id="aae-account-title">{copy.account.title}</h2></div>
          <button type="button" data-aae-action="close-account" aria-label={copy.account.close}>×</button>
        </div>
        <p class="aae-account__unavailable" data-aae-auth-unavailable hidden>{copy.account.unavailable}</p>
        <section data-aae-local-controls>
          <div class="aae-account__actions">
            <button type="button" data-aae-local-action="export">{copy.account.export}</button>
            <button type="button" data-aae-local-action="clear">{copy.account.clear}</button>
          </div>
        </section>
        <section data-aae-auth-signed-out>
          <p>{copy.account.signedOut}</p>
          <button type="button" data-aae-auth-action="github">{copy.account.github}</button>
          {authConfig.magicLinkEnabled && (
            <form data-aae-magic-form>
              <label for="aae-magic-email">{copy.account.magicLabel}</label>
              <div><input id="aae-magic-email" name="email" type="email" required autoComplete="email" placeholder={copy.account.magicPlaceholder} /><button type="submit">{copy.account.magicSend}</button></div>
            </form>
          )}
        </section>
        <section data-aae-auth-signed-in hidden>
          <p>{copy.account.signedIn}</p>
          <label for="aae-role-track">{copy.account.roleLabel}</label>
          <div class="aae-account__row">
            <select id="aae-role-track" data-aae-role-track>
              <option value="">{copy.account.roleNone}</option>
              {copy.roles.map(([id, label]) => <option value={id}>{label}</option>)}
            </select>
            <button type="button" data-aae-auth-action="save-role">{copy.account.saveRole}</button>
          </div>
          <div class="aae-account__actions">
            <button type="button" data-aae-auth-action="export">{copy.account.export}</button>
            <button type="button" data-aae-auth-action="clear">{copy.account.clear}</button>
            <button type="button" data-aae-auth-action="sign-out">{copy.account.signOut}</button>
          </div>
          <fieldset>
            <legend>{copy.account.deleteTitle}</legend>
            <p>{copy.account.deleteHelp}</p>
            <label for="aae-delete-confirm">{copy.account.deleteLabel}</label>
            <div class="aae-account__row"><input id="aae-delete-confirm" data-aae-delete-confirm autoComplete="off" /><button type="button" data-aae-auth-action="delete" disabled>{copy.account.delete}</button></div>
          </fieldset>
        </section>
        <p class="aae-account__status" data-aae-auth-status role="status" aria-live="polite" />
        {privacy?.slug && <p class="aae-account__privacy"><a href={resolveRelative(current, privacy.slug)}>{copy.account.privacy}</a></p>}
      </dialog>
      {showDirectoryNavigation && (
        <button type="button" class="aae-focus-exit" data-aae-action="focus-mode">
          <span>✕ {copy.header.focusExit} (Z)</span>
        </button>
      )}
    </div>
  )
}

SiteHeader.css = `${styles}\n${accountStyles}`
SiteHeader.afterDOMLoaded = script

export default (() => SiteHeader) satisfies QuartzComponentConstructor
