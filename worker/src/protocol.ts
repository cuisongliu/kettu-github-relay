export const RELAY_VERSION = '0.1.0'
export const MAX_DELIVERY_BYTES = 16 * 1024
export const MAX_SUMMARY_CHARS = 8_000
export const DEFAULT_EVENTS = [
  'issues',
  'issue_comment',
  'pull_request',
  'pull_request_review',
  'pull_request_review_comment',
  'check_run',
  'workflow_run',
]

const MAINTAINER_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/

export type AuthorRole = 'owner' | 'maintainer' | 'other'

export interface BotRegistration {
  botId: string
  handle: string
  name: string
  repos: string[]
  events: string[]
}

export interface DeliveryEnvelope {
  type: 'delivery'
  deliveryId: string
  event: string
  action: string
  installationId: number | null
  repo: string
  number: number
  title: string
  state: string
  labels: string[]
  commentId: number | null
  authorId: string
  authorLogin: string
  authorRole: AuthorRole
  fromBot: boolean
  mentionHandle: string | null
  summary: string
  url: string
  createdAt: string
}

export interface RecentEventSummary {
  deliveryId: string
  event: string
  action: string
  repo: string
  number: number
  authorLogin: string
  status: 'delivered' | 'queued' | 'acked' | 'rejected' | 'ignored'
  createdAt: string
}

export function clipText(text: string, max: number): string {
  if (text.length <= max) return text
  const end = /[\uD800-\uDBFF]/.test(text[max - 2] ?? '') ? max - 2 : max - 1
  return `${text.slice(0, end)}…`
}

export function normalizeRepo(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/g, '')
  return REPO_PATTERN.test(cleaned) ? cleaned : null
}

export function normalizeEvents(raw?: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_EVENTS]
  const valid = raw
    .map((item) => (typeof item === 'string' ? item.trim().toLowerCase() : ''))
    .filter((item) => /^[a-z0-9_]+$/.test(item))
  return valid.length > 0 ? [...new Set(valid)] : [...DEFAULT_EVENTS]
}

export function mapAuthorRole(
  authorAssociation: string | undefined | null,
  ownerGithubIds: Set<string>,
  authorId: string,
): AuthorRole {
  if (authorId && ownerGithubIds.has(authorId)) return 'owner'
  if (authorAssociation && MAINTAINER_ASSOCIATIONS.has(authorAssociation.toUpperCase())) {
    return 'maintainer'
  }
  return 'other'
}

export function isBotUser(user: { type?: string; login?: string } | null | undefined, appSlug?: string): boolean {
  if (!user?.login) return false
  const loginLower = user.login.toLowerCase()
  if (user.type === 'Bot' || loginLower.endsWith('[bot]')) return true
  if (appSlug && loginLower === `${appSlug.toLowerCase()}[bot]`) return true
  return false
}

export function stripCode(text: string): string {
  return text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ')
}

/**
 * Extracts a mentioned handle from comment/issue text (ignoring fenced/inline code).
 * If `knownHandles` is provided, returns the first matching registered bot handle.
 */
export function extractMentionHandle(text: string, knownHandles: string[] = []): string | null {
  const cleaned = stripCode(text)
  for (const raw of knownHandles) {
    const handle = raw.trim().replace(/^@/, '')
    if (!handle) continue
    const escaped = handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(?:^|[^A-Za-z0-9_-])@${escaped}(?:$|[^A-Za-z0-9_-])`, 'i')
    if (re.test(cleaned)) return handle.toLowerCase()
  }
  const generic = /(?:^|[^A-Za-z0-9_-])@([A-Za-z0-9][A-Za-z0-9_-]{0,38})(?:$|[^A-Za-z0-9_-])/.exec(cleaned)
  return generic ? generic[1].toLowerCase() : null
}

/**
 * Compacts any supported GitHub webhook payload into a bounded DeliveryEnvelope (≤16 KB)
 * so WebSocket frames stay far below Kettu's 256 KB message limit.
 */
export function compactWebhookEvent(params: {
  deliveryId: string
  event: string
  payload: Record<string, any>
  ownerGithubIds?: Set<string>
  appSlug?: string
}): DeliveryEnvelope | null {
  const { deliveryId, event, payload, ownerGithubIds = new Set(), appSlug } = params
  const repoFull = typeof payload?.repository?.full_name === 'string' ? payload.repository.full_name : ''
  const repo = normalizeRepo(repoFull)
  if (!repo) return null

  const action = typeof payload?.action === 'string' ? payload.action : 'event'
  const installationId =
    typeof payload?.installation?.id === 'number' ? payload.installation.id : null
  const sender = payload?.sender ?? null
  const createdAt =
    typeof payload?.comment?.created_at === 'string'
      ? payload.comment.created_at
      : typeof payload?.review?.submitted_at === 'string'
        ? payload.review.submitted_at
        : typeof payload?.issue?.updated_at === 'string'
          ? payload.issue.updated_at
          : typeof payload?.pull_request?.updated_at === 'string'
            ? payload.pull_request.updated_at
            : new Date().toISOString()

  let number = 0
  let title = ''
  let state = 'open'
  let labels: string[] = []
  let commentId: number | null = null
  let summary = ''
  let url = typeof payload?.repository?.html_url === 'string' ? payload.repository.html_url : ''
  let authorObj = sender
  let authorAssoc: string | undefined

  if (event === 'issues' && payload.issue) {
    const issue = payload.issue
    number = Number(issue.number ?? 0)
    title = String(issue.title ?? '')
    state = String(issue.state ?? 'open')
    labels = extractLabels(issue.labels)
    summary = String(issue.body ?? '')
    url = String(issue.html_url ?? url)
    authorObj = issue.user ?? sender
    authorAssoc = issue.author_association
  } else if (event === 'issue_comment' && payload.issue && payload.comment) {
    const issue = payload.issue
    const comment = payload.comment
    number = Number(issue.number ?? 0)
    title = String(issue.title ?? '')
    state = String(issue.state ?? 'open')
    labels = extractLabels(issue.labels)
    commentId = Number(comment.id ?? 0) || null
    summary = String(comment.body ?? '')
    url = String(comment.html_url ?? issue.html_url ?? url)
    authorObj = comment.user ?? sender
    authorAssoc = comment.author_association
  } else if (event === 'pull_request' && payload.pull_request) {
    const pr = payload.pull_request
    number = Number(pr.number ?? payload.number ?? 0)
    title = String(pr.title ?? '')
    state = pr.merged ? 'merged' : String(pr.state ?? 'open')
    labels = extractLabels(pr.labels)
    summary = String(pr.body ?? '')
    url = String(pr.html_url ?? url)
    authorObj = pr.user ?? sender
    authorAssoc = pr.author_association
  } else if ((event === 'pull_request_review' || event === 'pull_request_review_comment') && payload.pull_request) {
    const pr = payload.pull_request
    const item = payload.review ?? payload.comment
    number = Number(pr.number ?? 0)
    title = String(pr.title ?? '')
    state = String(pr.state ?? 'open')
    labels = extractLabels(pr.labels)
    if (event === 'pull_request_review_comment' && item?.id) {
      commentId = Number(item.id) || null
    }
    const reviewState = event === 'pull_request_review' && item?.state ? `[${item.state}] ` : ''
    summary = `${reviewState}${String(item?.body ?? '')}`.trim()
    url = String(item?.html_url ?? pr.html_url ?? url)
    authorObj = item?.user ?? sender
    authorAssoc = item?.author_association
  } else if (event === 'check_run' && payload.check_run) {
    const run = payload.check_run
    const firstPr = Array.isArray(run.pull_requests) ? run.pull_requests[0] : null
    number = Number(firstPr?.number ?? 0)
    title = String(run.name ?? 'check_run')
    state = String(run.conclusion ?? run.status ?? action)
    summary = `Check "${title}" ${state}: ${String(run.output?.title ?? '')}`.trim()
    url = String(run.html_url ?? url)
  } else if (event === 'workflow_run' && payload.workflow_run) {
    const wf = payload.workflow_run
    const firstPr = Array.isArray(wf.pull_requests) ? wf.pull_requests[0] : null
    number = Number(firstPr?.number ?? 0)
    title = String(wf.name ?? 'workflow_run')
    state = String(wf.conclusion ?? wf.status ?? action)
    summary = `Workflow "${title}" ${state} on ${String(wf.head_branch ?? '')}`.trim()
    url = String(wf.html_url ?? url)
  } else {
    return null
  }

  const authorId = authorObj?.id !== undefined ? String(authorObj.id) : ''
  const authorLogin = typeof authorObj?.login === 'string' ? authorObj.login : 'unknown'
  const fromBot = isBotUser(authorObj, appSlug)
  const authorRole = mapAuthorRole(authorAssoc, ownerGithubIds, authorId)

  const envelope: DeliveryEnvelope = {
    type: 'delivery',
    deliveryId,
    event,
    action,
    installationId,
    repo,
    number,
    title: clipText(title, 200),
    state: clipText(state, 40),
    labels: labels.slice(0, 20),
    commentId,
    authorId,
    authorLogin,
    authorRole,
    fromBot,
    mentionHandle: extractMentionHandle(summary),
    summary: clipText(summary.trim(), MAX_SUMMARY_CHARS),
    url,
    createdAt,
  }

  // Enforce strict 16 KB ceiling even with multi-byte Unicode text.
  const encoder = new TextEncoder()
  while (encoder.encode(JSON.stringify(envelope)).byteLength > MAX_DELIVERY_BYTES && envelope.summary.length > 0) {
    envelope.summary = clipText(envelope.summary, Math.floor(envelope.summary.length * 0.7))
  }
  return envelope
}

function extractLabels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => (typeof item?.name === 'string' ? clipText(item.name, 48) : ''))
    .filter(Boolean)
}

/**
 * Checks whether a registered Bot connection should receive the given delivery.
 */
export function botMatchesDelivery(bot: BotRegistration, delivery: DeliveryEnvelope): boolean {
  const wantRepo = delivery.repo.toLowerCase()
  const repoMatch =
    bot.repos.length === 0 || bot.repos.some((r) => r.toLowerCase() === wantRepo)
  if (!repoMatch) return false

  const eventMatch =
    bot.events.length === 0 || bot.events.some((ev) => ev.toLowerCase() === delivery.event.toLowerCase())
  if (!eventMatch) return false

  return true
}
