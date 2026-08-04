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
  const exampleLibrary = allFiles.find((file) => file.frontmatter?.site_page === "example-library")
  const resources = allFiles.find((file) => file.frontmatter?.site_page === "resources")
  const privacy = allFiles.find((file) => file.frontmatter?.site_page === "privacy")
  const current = fileData.slug!
  const relativePath = fileData.relativePath?.replaceAll("\\", "/") ?? ""
  const showDirectoryNavigation = Boolean(relativePath) && fileData.slug !== "index"
  const isExamplePage = relativePath.startsWith("examples/")
  const isLandmarkPage = relativePath.startsWith("landmarks/")
  const counterpart = typeof fileData.frontmatter?.translation_route === "string"
    ? fileData.frontmatter.translation_route
    : locale === "en" ? "zh-CN" : "en"

  return (
    <div class="aae-site-header" data-aae-animate="site-header">
      <a
        class="aae-site-header__brand"
        href={home?.slug ? resolveRelative(current, home.slug) : "."}
        aria-label={copy.header.homeAria}
      >
        <span class="aae-site-header__mark" aria-hidden="true">AAE</span>
        <span class="aae-site-header__wordmark">AI Agent Engineer</span>
      </a>
      <nav class="aae-site-header__nav" aria-label={copy.header.navigationAria}>
        {roadmap?.slug && (
          <a href={resolveRelative(current, roadmap.slug)} class="aae-site-header__link">
            {copy.header.roadmap}
          </a>
        )}
        {landmarkLibrary?.slug && (
          <a href={resolveRelative(current, landmarkLibrary.slug)} class="aae-site-header__link">
            {copy.header.landmarks}
          </a>
        )}
        {exampleLibrary?.slug && (
          <a href={resolveRelative(current, exampleLibrary.slug)} class="aae-site-header__link">
            {copy.header.examples}
          </a>
        )}
        {resources?.slug && (
          <a href={resolveRelative(current, resources.slug)} class="aae-site-header__link">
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
            {isExamplePage
              ? copy.header.projectDirectory
              : isLandmarkPage ? copy.header.landmarkDirectory : copy.header.courses}
          </button>
        )}
        <button
          type="button"
          class="aae-site-header__button aae-site-header__button--primary"
          data-aae-action="search"
        >
          <span>{copy.header.search}</span>
          <kbd>Ctrl K</kbd>
        </button>
        <button
          type="button"
          class="aae-site-header__button aae-site-header__button--compact"
          data-aae-action="account"
          aria-controls="aae-account-dialog"
          aria-haspopup="dialog"
          aria-label={copy.account.open}
        >
          <span aria-hidden="true">◎</span>
        </button>
        <button
          type="button"
          class="aae-site-header__button aae-site-header__button--compact"
          data-aae-action="theme"
          aria-label={copy.header.themeAria}
        >
          <span aria-hidden="true">◐</span>
          <span class="aae-site-header__theme-label">{copy.header.theme}</span>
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
    </div>
  )
}

SiteHeader.css = `${styles}\n${accountStyles}`
SiteHeader.afterDOMLoaded = script

export default (() => SiteHeader) satisfies QuartzComponentConstructor
