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

/** @param {string} text @param {number} max */
export function clipText(text, max) {
  if (text.length <= max) return text
  const end = /[\uD800-\uDBFF]/.test(text[max - 2] ?? '') ? max - 2 : max - 1
  return `${text.slice(0, end)}…`
}

/** @param {string} raw */
export function normalizeRepo(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/g, '')
  return REPO_PATTERN.test(cleaned) ? cleaned : null
}

/** @param {unknown} raw */
export function normalizeEvents(raw) {
  if (!Array.isArray(raw)) return [...DEFAULT_EVENTS]
  const valid = raw
    .map((item) => (typeof item === 'string' ? item.trim().toLowerCase() : ''))
    .filter((item) => /^[a-z0-9_]+$/.test(item))
  return valid.length > 0 ? [...new Set(valid)] : [...DEFAULT_EVENTS]
}

/**
 * @param {string | undefined | null} authorAssociation
 * @param {Set<string>} ownerGithubIds
 * @param {string} authorId
 */
export function mapAuthorRole(authorAssociation, ownerGithubIds, authorId) {
  if (authorId && ownerGithubIds.has(authorId)) return 'owner'
  if (authorAssociation && MAINTAINER_ASSOCIATIONS.has(authorAssociation.toUpperCase())) {
    return 'maintainer'
  }
  return 'other'
}

/**
 * @param {{ type?: string; login?: string } | null | undefined} user
 * @param {string} [appSlug]
 */
export function isBotUser(user, appSlug) {
  if (!user?.login) return false
  const loginLower = user.login.toLowerCase()
  if (user.type === 'Bot' || loginLower.endsWith('[bot]')) return true
  if (appSlug && loginLower === `${appSlug.toLowerCase()}[bot]`) return true
  return false
}

/** @param {string} text */
export function stripCode(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
}

/**
 * Extracts a Bot trigger handle from text using slash/bang commands (`/kettu <handle>`, `/<handle>`, `!<handle>`).
 * Deliberately ignores `@user` mentions so GitHub accounts are never mistaken for Bot commands.
 * @param {string} text
 * @param {string[]} [knownHandles]
 */
export function extractMentionHandle(text, knownHandles = []) {
  const cleaned = stripCode(text)
  for (const raw of knownHandles) {
    const handle = raw.trim().replace(/^[@/!]+/, '')
    if (!handle) continue
    const escaped = handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(?:^|\\s)(?:/kettu\\s+|/|!)${escaped}(?:$|[^A-Za-z0-9_-])`, 'i')
    if (re.test(cleaned)) return handle.toLowerCase()
  }
  const prefixed = /(?:^|\s)\/kettu\s+([A-Za-z0-9][A-Za-z0-9_-]{0,38})(?:$|[^A-Za-z0-9_-])/i.exec(cleaned)
  if (prefixed) return prefixed[1].toLowerCase()
  const generic = /(?:^|\s)(?:\/|!)([A-Za-z0-9][A-Za-z0-9_-]{0,38})(?:$|[^A-Za-z0-9_-])/.exec(cleaned)
  return generic ? generic[1].toLowerCase() : null
}

/** @param {unknown} raw */
function extractLabels(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => (typeof item?.name === 'string' ? clipText(item.name, 48) : ''))
    .filter(Boolean)
}

/**
 * Compacts any supported GitHub webhook payload into a bounded envelope (<=16 KB).
 * @param {{
 *   deliveryId: string
 *   event: string
 *   payload: Record<string, any>
 *   ownerGithubIds?: Set<string>
 *   appSlug?: string
 * }} params
 */
export function compactWebhookEvent(params) {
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
  let labels = []
  let commentId = null
  let summary = ''
  let url = typeof payload?.repository?.html_url === 'string' ? payload.repository.html_url : ''
  let authorObj = sender
  let authorAssoc = undefined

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

  const isIssueOrPr = event === 'issues' || event === 'pull_request'
  const addedLabel =
    isIssueOrPr && action === 'labeled' && typeof payload?.label?.name === 'string' && payload.label.name.trim()
      ? clipText(payload.label.name.trim(), 60)
      : null
  const removedLabel =
    isIssueOrPr && action === 'unlabeled' && typeof payload?.label?.name === 'string' && payload.label.name.trim()
      ? clipText(payload.label.name.trim(), 60)
      : null
  const assignee =
    isIssueOrPr &&
    (action === 'assigned' || action === 'unassigned') &&
    typeof payload?.assignee?.login === 'string' &&
    payload.assignee.login.trim()
      ? clipText(payload.assignee.login.trim(), 60)
      : null

  const envelope = {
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
    ...(addedLabel ? { addedLabel } : {}),
    ...(removedLabel ? { removedLabel } : {}),
    ...(assignee ? { assignee } : {}),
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

  while (Buffer.byteLength(JSON.stringify(envelope), 'utf8') > MAX_DELIVERY_BYTES && envelope.summary.length > 0) {
    envelope.summary = clipText(envelope.summary, Math.floor(envelope.summary.length * 0.7))
  }
  return envelope
}

/**
 * Checks whether a registered Bot connection matches a delivery.
 * @param {{ repos: string[]; events: string[] }} bot
 * @param {{ repo: string; event: string }} delivery
 */
export function botMatchesDelivery(bot, delivery) {
  const wantRepo = delivery.repo.toLowerCase()
  const repoMatch =
    bot.repos.length === 0 || bot.repos.some((r) => r.toLowerCase() === wantRepo)
  if (!repoMatch) return false

  const eventMatch =
    bot.events.length === 0 || bot.events.some((ev) => ev.toLowerCase() === delivery.event.toLowerCase())
  return eventMatch
}
