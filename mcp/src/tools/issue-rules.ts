// ============================================================================
// issue-rules.ts — pure issue detection engine, no I/O
// ============================================================================

import { parse as parseDomain } from 'tldts'
import type { HtmlSignals } from './html-signals.js'
import type { RedirectHop } from '../utils/redirect-trace.js'

export interface SeoIssue {
  field: string
  severity: 'error' | 'warning' | 'info'
  message: string
}

export interface IssueSummary {
  errors: number
  warnings: number
  infos: number
}

function registrableDomain(url: string): string | null {
  try {
    return parseDomain(url).domain ?? null
  } catch {
    return null
  }
}

export function runIssueRules(signals: HtmlSignals, finalUrl: string, chain: RedirectHop[] = []): SeoIssue[] {
  const issues: SeoIssue[] = []

  // ── Redirect chain rules ──────────────────────────────────────────────────

  if (chain.length > 0) {
    // redirect_loop — the chain revisits a URL (a hop lands on, or starts from, one already seen)
    const seen = new Set<string>()
    for (const hop of chain) {
      const revisited = seen.has(hop.from) ? hop.from : (seen.add(hop.from), seen.has(hop.to) ? hop.to : null)
      if (revisited) {
        issues.push({ field: 'redirect_loop', severity: 'error', message: `Redirect loop: ${revisited} was visited twice` })
        break
      }
    }

    // redirect.chain_too_long — more than 3 hops
    if (chain.length > 3) {
      issues.push({
        field: 'redirect.chain_too_long',
        severity: 'warning',
        message: `Redirect chain is ${chain.length} hops long (max recommended: 3)`,
      })
    }

    // redirect.non_permanent — any 302 in chain
    if (chain.some((h) => h.status === 302)) {
      issues.push({
        field: 'redirect.non_permanent',
        severity: 'info',
        message: 'Redirect chain contains a 302 (temporary) redirect; use 301 for SEO-safe permanent redirects',
      })
    }

    // redirect.cross_domain — final eTLD+1 differs from start eTLD+1
    const startUrl = chain[0]?.from ?? finalUrl
    const startDomain = registrableDomain(startUrl)
    const finalDomain = registrableDomain(finalUrl)
    if (startDomain && finalDomain && startDomain !== finalDomain) {
      issues.push({
        field: 'redirect.cross_domain',
        severity: 'warning',
        message: `Redirect crosses domain boundary: ${startDomain} → ${finalDomain}`,
      })
    }
  }

  // ── Title ─────────────────────────────────────────────────────────────────

  if (!signals.title) {
    issues.push({ field: 'title', severity: 'error', message: 'Page is missing a <title> tag' })
  } else {
    if (signals.title_length < 10) {
      issues.push({
        field: 'title',
        severity: 'warning',
        message: `Title is too short (${signals.title_length} chars, minimum 10)`,
      })
    } else if (signals.title_length > 70 || signals.title_estimated_pixels > 580) {
      issues.push({
        field: 'title',
        severity: 'warning',
        message: `Title may be truncated in SERPs (${signals.title_length} chars / ~${signals.title_estimated_pixels}px, max 70 chars or 580px)`,
      })
    }
  }

  // ── Description ───────────────────────────────────────────────────────────

  if (!signals.description) {
    issues.push({ field: 'description', severity: 'warning', message: 'Page is missing a meta description' })
  } else if (signals.description_length > 160 || signals.description_estimated_pixels > 920) {
    issues.push({
      field: 'description',
      severity: 'warning',
      message: `Meta description may be truncated (${signals.description_length} chars / ~${signals.description_estimated_pixels}px, max 160 chars or 920px)`,
    })
  }

  // ── Canonical ─────────────────────────────────────────────────────────────

  if (!signals.canonical) {
    issues.push({ field: 'canonical', severity: 'warning', message: 'Page is missing a canonical link tag' })
  } else {
    try {
      const canonUrl = new URL(signals.canonical)
      const pageUrl = new URL(finalUrl)
      const canonEtld = registrableDomain(signals.canonical)
      const pageEtld = registrableDomain(finalUrl)

      if (!canonEtld || !pageEtld) {
        issues.push({
          field: 'canonical',
          severity: 'warning',
          message: `Canonical URL appears invalid: ${signals.canonical}`,
        })
      } else if (canonEtld !== pageEtld) {
        issues.push({
          field: 'canonical',
          severity: 'error',
          message: `Canonical points to different domain: ${signals.canonical}`,
        })
      } else if (canonUrl.hostname !== pageUrl.hostname) {
        issues.push({
          field: 'canonical',
          severity: 'warning',
          message: `Canonical points to different subdomain: ${canonUrl.hostname} vs ${pageUrl.hostname}`,
        })
      } else if (canonUrl.protocol !== pageUrl.protocol) {
        issues.push({
          field: 'canonical',
          severity: 'warning',
          message: `Canonical uses different scheme (${canonUrl.protocol.replace(':', '')} vs ${pageUrl.protocol.replace(':', '')})`,
        })
      } else if (canonUrl.pathname !== pageUrl.pathname) {
        issues.push({
          field: 'canonical',
          severity: 'info',
          message: `Canonical points to different path: ${signals.canonical} (intentional, e.g. pagination)`,
        })
      }
      // same host + path → no issue
    } catch {
      issues.push({
        field: 'canonical',
        severity: 'warning',
        message: `Canonical URL appears invalid: ${signals.canonical}`,
      })
    }
  }

  // ── Robots noindex ────────────────────────────────────────────────────────

  if (signals.noindex) {
    issues.push({
      field: 'robots',
      severity: 'error',
      message: `Page has noindex directive: ${signals.robots}`,
    })
  }

  // ── H1 ────────────────────────────────────────────────────────────────────

  if (signals.h1_count === 0) {
    issues.push({ field: 'h1', severity: 'warning', message: 'Page has no <h1> tag' })
  } else if (signals.h1_count > 1) {
    issues.push({
      field: 'h1',
      severity: 'warning',
      message: `Page has multiple <h1> tags (${signals.h1_count})`,
    })
  }

  // ── OG image ──────────────────────────────────────────────────────────────

  if (!signals.og.image) {
    issues.push({ field: 'og:image', severity: 'info', message: 'Page is missing og:image meta tag' })
  }

  return issues
}

export function summarizeIssues(issues: SeoIssue[]): IssueSummary {
  return {
    errors: issues.filter((i) => i.severity === 'error').length,
    warnings: issues.filter((i) => i.severity === 'warning').length,
    infos: issues.filter((i) => i.severity === 'info').length,
  }
}
