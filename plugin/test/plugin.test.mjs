import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { loadPlugin } from '@kettuai/plugin-api/testing'

const PLUGIN_DIR = path.resolve(import.meta.dirname, '..')
const RELAY = 'https://regokokhxkvd.usw-1.sealos.app'
const AUTH_STORAGE = {
  oauth_session: { token: 'kgr_test_session', githubId: '4150905', login: 'cuisongliu' },
}
const CONN_PLUGIN = { id: 'conn-plugin', botId: 'bot-plugin', botName: '你来写插件', botHandle: 'plugin' }
const CONN_BUG = { id: 'conn-bug', botId: 'bot-bug', botName: '你来找Bug', botHandle: 'bug' }

test('manifest cleanly separates plugin install from console (Plan A)', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'plugin.json'), 'utf8'))
  const ext = manifest.extensions['sh.kettu']
  assert.equal(ext.views.some((v) => v.page === true), false, 'no view should occupy the plugin install page')
  assert.ok(ext.slots.some((s) => s.slot === 'sidebar.page' && s.view === 'status'), 'sidebar.page should open status console')
  assert.ok(ext.actions.some((a) => a.id === 'open-console'), 'open-console action should be declared')
  assert.equal(ext.views.every((v) => v.icon === 'pull-request'), true, 'views should use pull-request icon')
  assert.equal(ext.actions.every((a) => a.icon === 'pull-request'), true, 'actions should use pull-request icon')
  assert.equal(ext.slots.every((s) => s.icon === 'pull-request'), true, 'slots should use pull-request icon')
  assert.equal(ext.botChannels[0].title['zh-CN'], 'GitHub 实时助手', 'channel title should distinguish from built-in GitHub')
  assert.equal(ext.botChannels[0].title.en, 'GitHub Live Bot', 'channel English title should distinguish from built-in GitHub')
  assert.equal(ext.slots[0].title['zh-CN'], 'GitHub', 'sidebar slot title should remain concise GitHub')
  const connFields = ext.botChannels[0].connection.fields
  assert.equal(connFields.some((f) => f.type === 'url' || f.type === 'secret' || f.key === 'repos'), false, 'zero URL/Token/manual repo fields in connection modal')
  assert.equal(connFields[0].key, 'trigger')
  assert.equal(connFields.length, 1, 'modal should only contain default command field')
  assert.equal(ext.botChannels[0].howToAsk, '/{{handle}} <task>')
  assert.deepEqual(ext.settings, [], 'all settings moved out of plugin Settings into per-Bot sidebar console')
  assert.doesNotMatch(connFields[0].description['zh-CN'], /\{\{handle\}\}/, 'modal description must not leak literal {{handle}}')

  const mainJs = fs.readFileSync(path.join(PLUGIN_DIR, 'sh.kettu', 'main.js'), 'utf8')
  assert.doesNotMatch(mainJs, /settings\.get/, 'main.js must not call settings.get when plugin.json settings is empty')
  assert.doesNotMatch(mainJs, /settings\.changed/, 'main.js must not listen to unused settings.changed events')
  const uiHtml = fs.readFileSync(path.join(PLUGIN_DIR, 'sh.kettu', 'ui', 'index.html'), 'utf8')
  assert.doesNotMatch(uiHtml, /id="global-req-trigger"/, 'top global requireTrigger checkbox must be removed')
  assert.doesNotMatch(uiHtml, /快捷写指令与角色权限/, 'standalone bottom issue-ops card must be removed in favor of quick-insert buttons')
  assert.match(uiHtml, /data-rule-preset="recommended"/, 'quick-insert preset button should live inside the Bot command box')
  assert.match(uiHtml, /data-rule-preset="prow_prefix"/, 'Prow label prefix preset button should live inside the Bot command box')
  assert.match(uiHtml, /data-rule-prefix/, 'optional labelPrefix input should render on label/unlabel rules')
  assert.match(uiHtml, /data-rule-users/, 'optional allowedUsers input should render when other role is checked')
  assert.match(uiHtml, /btn-toggle-events/, 'collapsible per-Bot events & debounce box should exist inside the Bot card')
  assert.match(uiHtml, /hasIssueEvent/, 'event filter UI should cascade Issue actions visibility from parent events')
  assert.match(uiHtml, /hasPrEvent/, 'event filter UI should cascade PR actions visibility from parent events')
  assert.match(uiHtml, /hasDedupEvent/, 'event filter UI should cascade debounce input visibility from Issue/PR events')
  const saveBlockMatch = uiHtml.match(/if \(btnSaveTrig\) \{[\s\S]*?\n\s{8}\}/)
  assert.ok(saveBlockMatch, 'btnSaveTrig handler must exist')
  const readIdx = saveBlockMatch[0].indexOf('const nextReqTrigger = Boolean(reqTriggerDraft)')
  const resetIdx = saveBlockMatch[0].indexOf('reqTriggerDraft = null')
  assert.ok(readIdx >= 0 && resetIdx > readIdx, 'btnSaveTrig must capture reqTriggerDraft BEFORE resetting it to null')
})

test('signed-out console detects OAuth readiness, cancelLogin, and open-console action', async () => {
  const ready = loadPlugin(PLUGIN_DIR, {
    fetch: () => ({ status: 200, body: JSON.stringify({ ok: true, oauthConfigured: true, appConfigured: true, appSlug: 'kettu-bot-for-github' }) }),
  })
  const openRes = await ready.hook('action.run', { action: 'open-console', locale: 'zh-CN' })
  assert.equal(openRes, undefined)
  assert.ok(ready.opened.some((o) => o.kind === 'view' && o.view === 'status'), 'open-console should call ui.openView("status")')

  await ready.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'load' } })
  assert.equal(ready.posted[0].message.snapshot.status, 'signed_out')

  await ready.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'cancelLogin' } })
  assert.equal(ready.posted.at(-1).message.snapshot.oauthPending, false)
})

test('per-Bot connection mode reuses shared OAuth login without URL/Token fields and keeps unique identity', async () => {
  const signedOut = loadPlugin(PLUGIN_DIR, { credentials: { 'conn-plugin': {} } })
  const r0 = await signedOut.hook('botChannel.test', { channel: 'github', connection: CONN_PLUGIN })
  assert.equal(r0.ok, false)

  const signedIn = loadPlugin(PLUGIN_DIR, {
    storage: AUTH_STORAGE,
    credentials: { 'conn-plugin': { note: '插件组' }, 'conn-bug': { note: '' } },
    fetch: (req) => {
      assert.equal(req.url, `${RELAY}/v1/state`)
      assert.equal(req.headers.authorization, 'Bearer kgr_test_session')
      return {
        status: 200,
        body: JSON.stringify({
          appConfigured: true,
          appSlug: 'kettu-bot-for-github',
          installations: [
            { installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta', 'sealos-apps/other'] },
            { installationId: 200000001, accountLogin: 'cuisongliu', repositories: ['cuisongliu/kettu-github-relay'] },
          ],
        }),
      }
    },
  })
  const r1 = await signedIn.hook('botChannel.test', { channel: 'github', connection: CONN_PLUGIN })
  const r2 = await signedIn.hook('botChannel.test', { channel: 'github', connection: CONN_BUG })
  assert.equal(r1.ok, true)
  assert.equal(r2.ok, true)
  assert.notEqual(r1.identity.id, r2.identity.id)
  assert.equal(r1.identity.label, '@cuisongliu')
})

test('different Bots select cross-org repositories independently over one shared WS', async () => {
  let socketId = ''
  const plugin = loadPlugin(PLUGIN_DIR, {
    storage: AUTH_STORAGE,
    credentials: {
      'conn-plugin': { note: '跨组织' },
      'conn-bug': { note: '' },
    },
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [
          { installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta', 'sealos-apps/other'] },
          { installationId: 200000001, accountLogin: 'cuisongliu', repositories: ['cuisongliu/kettu-github-relay'] },
        ],
      }),
    }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
    botsInbound: () => ({ accepted: true, action: 'routed' }),
  })

  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_PLUGIN })
  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  await plugin.emit('network.ws.open', { id: socketId })

  // Save @plugin across two different orgs; save @bug to sealos-apps/other only.
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: { type: 'saveBotRepos', connectionId: 'conn-plugin', repos: ['sealos-apps/manta', 'cuisongliu/kettu-github-relay'] },
  })
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: { type: 'saveBotRepos', connectionId: 'conn-bug', repos: ['sealos-apps/other'] },
  })
  const hello1 = JSON.parse(plugin.wsSent.filter((f) => JSON.parse(f.data).type === 'hello').at(-1).data)
  assert.equal(hello1.bots.length, 2)
  assert.deepEqual(hello1.bots.find((b) => b.handle === 'plugin').repos, ['sealos-apps/manta', 'cuisongliu/kettu-github-relay'])
  assert.deepEqual(hello1.bots.find((b) => b.handle === 'bug').repos, ['sealos-apps/other'])

  const base = {
    type: 'delivery',
    event: 'issues',
    action: 'opened',
    installationId: 199869985,
    number: 12,
    title: 'Test',
    state: 'open',
    labels: [],
    commentId: null,
    authorId: '4150905',
    authorLogin: 'cuisongliu',
    authorRole: 'owner',
    fromBot: false,
    mentionHandle: null,
    summary: 'body',
    createdAt: '2027-01-01T00:00:00Z',
  }

  // Delivery for cuisongliu/kettu-github-relay goes ONLY to @plugin
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-cross', installationId: 200000001, repo: 'cuisongliu/kettu-github-relay', url: 'https://github.com/cuisongliu/kettu-github-relay/issues/12' }),
  })
  // Delivery for sealos-apps/other goes ONLY to @bug
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-other', repo: 'sealos-apps/other', url: 'https://github.com/sealos-apps/other/issues/12' }),
  })
  assert.equal(plugin.inbounds.length, 2)
  assert.equal(plugin.inbounds[0].connection, 'conn-plugin')
  assert.equal(plugin.inbounds[1].connection, 'conn-bug')

  // Pause @bug (0 selected repos) -> omitted from hello.bots so server won't treat [] as "all"
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: { type: 'saveBotRepos', connectionId: 'conn-bug', repos: [] },
  })
  const hello2 = JSON.parse(plugin.wsSent.filter((f) => JSON.parse(f.data).type === 'hello').at(-1).data)
  assert.equal(hello2.bots.length, 1)
  assert.equal(hello2.bots[0].handle, 'plugin')

  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-other-paused', repo: 'sealos-apps/other', url: 'https://github.com/sealos-apps/other/issues/13' }),
  })
  assert.equal(plugin.inbounds.length, 2)

  // Eyes reaction reply works
  await plugin.emit('botChannel.reply', {
    channel: 'github',
    connection: 'conn-plugin',
    botId: 'bot-plugin',
    botName: '你来写插件',
    botHandle: 'plugin',
    chatId: 'cuisongliu/kettu-github-relay',
    threadId: 'cuisongliu/kettu-github-relay#12',
    messageId: 'issue:12',
    deliveryId: 'd-cross',
    replyMode: 'summary',
    payload: { status: 'accepted', body: '' },
  })
  assert.equal(JSON.parse(plugin.wsSent.at(-1).data).reaction, 'eyes')

  // Verify compact channelStatus labels prevent host row overlap
  const latestPluginStatus = [...plugin.channelStatuses].reverse().find((s) => s.connection === 'conn-plugin' && s.state === 'connected')
  const latestBugStatus = [...plugin.channelStatuses].reverse().find((s) => s.connection === 'conn-bug' && s.state === 'connected')
  assert.equal(latestPluginStatus.identity.label, '@cuisongliu')
  assert.match(latestPluginStatus.detail, /^2( 仓| repos)$/)
  assert.match(latestBugStatus.identity.label, /^@cuisongliu · (已暂停|paused)$/)
  assert.match(latestBugStatus.detail, /^(已暂停|paused)$/)

  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-plugin' })
  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-bug' })
})

test('custom per-Bot trigger command routes accurately and respects requireTrigger', async () => {
  let socketId = ''
  const plugin = loadPlugin(PLUGIN_DIR, {
    storage: { ...AUTH_STORAGE, default_require_trigger: true },
    credentials: {
      'conn-plugin': { trigger: '/kettu plugin', note: '' },
      'conn-bug': { trigger: '', note: '' },
    },
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
    botsInbound: () => ({ accepted: true, action: 'routed' }),
  })

  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_PLUGIN })
  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  await plugin.emit('network.ws.open', { id: socketId })

  const base = {
    type: 'delivery',
    event: 'issue_comment',
    action: 'created',
    installationId: 199869985,
    repo: 'sealos-apps/manta',
    number: 20,
    title: 'Trigger test',
    state: 'open',
    labels: [],
    commentId: 1,
    authorId: '4150905',
    authorLogin: 'cuisongliu',
    authorRole: 'owner',
    fromBot: false,
    mentionHandle: null,
    url: 'https://github.com/sealos-apps/manta/issues/20#issuecomment-1',
    createdAt: '2027-01-01T00:00:00Z',
  }

  // @bug mention or URL path or code block MUST be ignored when requireTrigger=true
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-at', summary: '@bug hi https://example.com/bug `/bug` ```\n/bug\n```' }),
  })
  assert.equal(plugin.inbounds.length, 0)

  // Default /bug routes strictly to conn-bug
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-bug-cmd', summary: '/bug please check this build error' }),
  })
  assert.equal(plugin.inbounds.length, 1)
  assert.equal(plugin.inbounds[0].connection, 'conn-bug')

  // Custom /kettu plugin routes strictly to conn-plugin
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-plugin-cmd', summary: '/kettu plugin update manifest' }),
  })
  assert.equal(plugin.inbounds.length, 2)
  assert.equal(plugin.inbounds[1].connection, 'conn-plugin')

  // Verify compact channelStatus labels remain short
  const latestPluginStatus = [...plugin.channelStatuses].reverse().find((s) => s.connection === 'conn-plugin' && s.state === 'connected')
  const latestBugStatus = [...plugin.channelStatuses].reverse().find((s) => s.connection === 'conn-bug' && s.state === 'connected')
  assert.equal(latestPluginStatus.identity.label, '@cuisongliu')
  assert.match(latestPluginStatus.detail, /^1( 仓| repos)$/)
  assert.equal(latestBugStatus.identity.label, '@cuisongliu')
  assert.match(latestBugStatus.detail, /^1( 仓| repos)$/)

  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-plugin' })
  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-bug' })
})

test('sidebar saveBotTrigger overrides modal command and supports mixed per-Bot requireTrigger', async () => {
  let socketId = ''
  const plugin = loadPlugin(PLUGIN_DIR, {
    storage: { ...AUTH_STORAGE, default_require_trigger: true },
    credentials: {
      'conn-plugin': { trigger: '/kettu plugin', note: '' },
      'conn-bug': { trigger: '', note: '' },
    },
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
    botsInbound: () => ({ accepted: true, action: 'routed' }),
  })

  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_PLUGIN })
  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  await plugin.emit('network.ws.open', { id: socketId })

  // Override conn-plugin with multiple rules (`/xa` with prompt, `/raw` with EMPTY prompt) + permissive mode,
  // keep conn-bug at `/bug` with its own prompt + strict mode.
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotTrigger',
      connectionId: 'conn-plugin',
      rules: [
        { command: '/xa', prompt: '整理为需求规格与验收标准' },
        { command: '/raw', prompt: '' },
      ],
      requireTrigger: false,
    },
  })
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotTrigger',
      connectionId: 'conn-bug',
      rules: [{ command: '/bug', prompt: '按根因排查并给出最小修复方案' }],
      requireTrigger: true,
    },
  })

  const snap = plugin.posted.at(-1).message.snapshot
  const pluginBot = snap.bots.find((b) => b.connectionId === 'conn-plugin')
  const bugBot = snap.bots.find((b) => b.connectionId === 'conn-bug')
  assert.equal(pluginBot.trigger, '/xa, /raw')
  assert.equal(pluginBot.rules.length, 2)
  assert.equal(pluginBot.triggerSource, 'console')
  assert.equal(pluginBot.requireTrigger, false)
  assert.equal(bugBot.trigger, '/bug')
  assert.equal(bugBot.requireTrigger, true)

  const latestPluginStatus = [...plugin.channelStatuses].reverse().find((s) => s.connection === 'conn-plugin' && s.state === 'connected')
  assert.equal(latestPluginStatus.identity.label, '@cuisongliu')
  assert.match(latestPluginStatus.detail, /^1( 仓| repos)$/)

  const base = {
    type: 'delivery',
    event: 'issue_comment',
    action: 'created',
    installationId: 199869985,
    repo: 'sealos-apps/manta',
    number: 30,
    title: 'Mixed trigger test',
    state: 'open',
    labels: [],
    commentId: 1,
    authorId: '4150905',
    authorLogin: 'cuisongliu',
    authorRole: 'owner',
    fromBot: false,
    mentionHandle: null,
    url: 'https://github.com/sealos-apps/manta/issues/30#issuecomment-1',
    createdAt: '2027-01-01T00:00:00Z',
  }

  // `/xa` routes strictly to conn-plugin with its prompt prepended
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-xa', summary: '/xa add dark mode requirement' }),
  })
  assert.equal(plugin.inbounds.length, 1)
  assert.equal(plugin.inbounds[0].connection, 'conn-plugin')
  assert.match(plugin.inbounds[0].text, /整理为需求规格与验收标准/)

  // `/raw` (empty prompt) routes to conn-plugin WITHOUT an empty prompt header
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-raw', summary: '/raw just forward this' }),
  })
  assert.equal(plugin.inbounds.length, 2)
  assert.equal(plugin.inbounds[1].connection, 'conn-plugin')
  assert.doesNotMatch(plugin.inbounds[1].text, /指令提示词/)

  // `/xa /raw` matching two rules on the SAME Bot triggers it only ONCE
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-both', summary: '/xa /raw combined note' }),
  })
  assert.equal(plugin.inbounds.length, 3)

  // External user hitting `/xa` keeps owner prompt OUTSIDE <github-untrusted-content>
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-ext-xa', authorId: '999', authorLogin: 'guest', authorRole: 'other', summary: '/xa external idea' }),
  })
  assert.equal(plugin.inbounds.length, 4)
  const extText = plugin.inbounds[3].text
  assert.ok(extText.indexOf('整理为需求规格与验收标准') < extText.indexOf('<github-untrusted-content'))

  // `/bug` routes strictly to conn-bug with `/bug` prompt
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-bug', summary: '/bug crash on start' }),
  })
  assert.equal(plugin.inbounds.length, 5)
  assert.equal(plugin.inbounds[4].connection, 'conn-bug')
  assert.match(plugin.inbounds[4].text, /按根因排查并给出最小修复方案/)

  // Plain comment goes ONLY to permissive conn-plugin (conn-bug has requireTrigger=true)
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-plain', summary: 'general update comment' }),
  })
  assert.equal(plugin.inbounds.length, 6)
  assert.equal(plugin.inbounds[5].connection, 'conn-plugin')
  assert.doesNotMatch(plugin.inbounds[5].text, /指令提示词/)

  // Per-rule repo restriction: `/onlymanta` hits conn-bug on sealos-apps/manta, NOT on sealos-apps/other
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotTrigger',
      connectionId: 'conn-bug',
      rules: [{ command: '/onlymanta', prompt: '仅处理 manta 仓', repos: ['sealos-apps/manta'] }],
      requireTrigger: true,
    },
  })
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotTrigger',
      connectionId: 'conn-plugin',
      rules: [{ command: '/xa', prompt: '需求分析', repos: null }],
      requireTrigger: true,
    },
  })
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-manta-miss', repo: 'sealos-apps/other', summary: '/onlymanta wrong repo' }),
  })
  assert.equal(plugin.inbounds.length, 6)
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-manta-hit', repo: 'sealos-apps/manta', summary: '/onlymanta right repo' }),
  })
  assert.equal(plugin.inbounds.length, 7)
  assert.equal(plugin.inbounds[6].connection, 'conn-bug')
  assert.match(plugin.inbounds[6].text, /仅处理 manta 仓/)

  // Reset conn-plugin overrides back to modal + global default
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: { type: 'saveBotTrigger', connectionId: 'conn-plugin', rules: null, requireTrigger: null },
  })
  const resetSnap = plugin.posted.at(-1).message.snapshot
  const resetPlugin = resetSnap.bots.find((b) => b.connectionId === 'conn-plugin')
  assert.equal(resetPlugin.trigger, '/kettu plugin')
  assert.equal(resetPlugin.triggerSource, 'channel')
  assert.equal(resetPlugin.requireTrigger, true)
  assert.equal(resetPlugin.requireTriggerSource, 'global')

  // Toggle global default via sidebar console (saveGlobalDefaults)
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: { type: 'saveGlobalDefaults', requireTrigger: false },
  })
  const afterGlobalSnap = plugin.posted.at(-1).message.snapshot
  assert.equal(afterGlobalSnap.defaultRequireTrigger, false)
  assert.equal(afterGlobalSnap.bots.find((b) => b.connectionId === 'conn-plugin').requireTrigger, false)

  // Configure custom accepted/done reactions and verify ack-only stub is suppressed
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: { type: 'saveGlobalDefaults', acceptedReaction: 'rocket', doneReaction: '+1' },
  })
  const reactSnap = plugin.posted.at(-1).message.snapshot
  assert.equal(reactSnap.acceptedReaction, 'rocket')
  assert.equal(reactSnap.doneReaction, '+1')

  const beforeWsCount = plugin.wsSent.length
  await plugin.emit('botChannel.reply', {
    channel: 'github',
    connection: 'conn-bug',
    botId: 'bot-bug',
    botName: '你来找Bug',
    botHandle: 'bug',
    chatId: 'sealos-apps/manta',
    threadId: 'sealos-apps/manta#30',
    messageId: 'issue:30',
    deliveryId: 'd-manta-hit',
    replyMode: 'summary',
    payload: { status: 'accepted', body: '' },
  })
  assert.equal(JSON.parse(plugin.wsSent.at(-1).data).reaction, 'rocket')

  // Progress update (`status: 'running'`) must NOT prematurely send doneReaction
  await plugin.emit('botChannel.reply', {
    channel: 'github',
    connection: 'conn-bug',
    botId: 'bot-bug',
    botName: '你来找Bug',
    botHandle: 'bug',
    chatId: 'sealos-apps/manta',
    threadId: 'sealos-apps/manta#30',
    messageId: 'issue:30',
    deliveryId: 'd-manta-hit',
    replyMode: 'summary',
    payload: { status: 'running', body: 'Still checking logs...' },
  })
  assert.equal(plugin.wsSent.length - beforeWsCount, 2)
  assert.equal(JSON.parse(plugin.wsSent.at(-1).data).reaction, undefined)
  assert.match(JSON.parse(plugin.wsSent.at(-1).data).body, /Still checking logs/)

  await plugin.emit('botChannel.reply', {
    channel: 'github',
    connection: 'conn-bug',
    botId: 'bot-bug',
    botName: '你来找Bug',
    botHandle: 'bug',
    chatId: 'sealos-apps/manta',
    threadId: 'sealos-apps/manta#30',
    messageId: 'issue:30',
    deliveryId: 'd-manta-hit',
    replyMode: 'summary',
    payload: { status: 'done', body: '收到' },
  })
  assert.equal(plugin.wsSent.length - beforeWsCount, 3)
  assert.equal(JSON.parse(plugin.wsSent.at(-1).data).reaction, '+1')
  assert.equal(JSON.parse(plugin.wsSent.at(-1).data).replaceReaction, 'rocket')
  assert.equal(JSON.parse(plugin.wsSent.at(-1).data).body, undefined)

  await plugin.emit('botChannel.reply', {
    channel: 'github',
    connection: 'conn-bug',
    botId: 'bot-bug',
    botName: '你来找Bug',
    botHandle: 'bug',
    chatId: 'sealos-apps/manta',
    threadId: 'sealos-apps/manta#30',
    messageId: 'issue:30',
    deliveryId: 'd-manta-hit',
    replyMode: 'summary',
    payload: { status: 'done', body: 'Root cause found: missing null check.' },
  })
  assert.equal(plugin.wsSent.length - beforeWsCount, 5)
  assert.equal(JSON.parse(plugin.wsSent.at(-2).data).reaction, '+1')
  assert.match(JSON.parse(plugin.wsSent.at(-1).data).body, /Root cause found/)

  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-plugin' })
  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-bug' })
})

test('per-Bot label filter supports multiple labels with OR and AND modes', async () => {
  let socketId = ''
  const plugin = loadPlugin(PLUGIN_DIR, {
    storage: AUTH_STORAGE,
    credentials: {
      'conn-bug': { trigger: '' },
      'conn-plugin': { trigger: '' },
    },
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
    botsInbound: () => ({ accepted: true, action: 'routed' }),
  })

  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_PLUGIN })
  await plugin.emit('network.ws.open', { id: socketId })

  // conn-bug: AND (`bug` && `P0`)
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: { type: 'saveBotLabels', connectionId: 'conn-bug', labels: ['bug', 'P0'], mode: 'and' },
  })
  // conn-plugin: OR (`feature` || `docs`)
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: { type: 'saveBotLabels', connectionId: 'conn-plugin', labels: ['feature', 'docs'], mode: 'or' },
  })

  const snap = plugin.posted.at(-1).message.snapshot
  assert.deepEqual(snap.bots.find((b) => b.connectionId === 'conn-bug').labelFilter, { labels: ['bug', 'P0'], mode: 'and' })
  assert.deepEqual(snap.bots.find((b) => b.connectionId === 'conn-plugin').labelFilter, { labels: ['feature', 'docs'], mode: 'or' })

  const base = {
    type: 'delivery',
    event: 'issues',
    action: 'labeled',
    installationId: 199869985,
    repo: 'sealos-apps/manta',
    number: 50,
    title: 'Label test',
    state: 'open',
    commentId: null,
    authorId: '4150905',
    authorLogin: 'cuisongliu',
    authorRole: 'owner',
    fromBot: false,
    mentionHandle: null,
    summary: 'testing labels',
    url: 'https://github.com/sealos-apps/manta/issues/50',
    createdAt: '2027-01-01T00:00:00Z',
  }

  // Only `bug` -> fails AND for conn-bug and fails OR for conn-plugin
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, number: 50, deliveryId: 'l-1', labels: ['bug'] }),
  })
  assert.equal(plugin.inbounds.length, 0)

  // `BUG` + `p0` (case-insensitive) -> hits conn-bug only
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, number: 51, deliveryId: 'l-2', labels: ['BUG', 'p0'] }),
  })
  assert.equal(plugin.inbounds.length, 1)
  assert.equal(plugin.inbounds[0].connection, 'conn-bug')

  // `docs` -> hits conn-plugin only
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, number: 52, deliveryId: 'l-3', labels: ['docs'] }),
  })
  assert.equal(plugin.inbounds.length, 2)
  assert.equal(plugin.inbounds[1].connection, 'conn-plugin')

  // Clear conn-bug filter -> `chore` now reaches conn-bug
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: { type: 'saveBotLabels', connectionId: 'conn-bug', filter: null },
  })
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, number: 53, deliveryId: 'l-4', labels: ['chore'] }),
  })
  assert.equal(plugin.inbounds.length, 3)
  assert.equal(plugin.inbounds[2].connection, 'conn-bug')

  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-bug' })
  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-plugin' })
})

test('olderKettu compatibility drops bot and non-owner deliveries while allowing owner', async () => {
  let socketId = ''
  const plugin = loadPlugin(PLUGIN_DIR, {
    olderKettu: true,
    storage: AUTH_STORAGE,
    credentials: { 'conn-plugin': { repos: '' } },
    fetch: () => ({ status: 200, body: JSON.stringify({ appConfigured: true, appSlug: 'kettu-bot-for-github' }) }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
  })

  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_PLUGIN })
  await plugin.emit('network.ws.open', { id: socketId })

  const base = {
    type: 'delivery',
    event: 'issue_comment',
    action: 'created',
    installationId: 199869985,
    repo: 'sealos-apps/manta',
    number: 8,
    title: 'Compat',
    state: 'open',
    labels: [],
    commentId: 1,
    mentionHandle: 'plugin',
    summary: 'hi',
    url: 'https://github.com/sealos-apps/manta/issues/8#issuecomment-1',
    createdAt: '2027-01-01T00:00:00Z',
  }

  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-bot', authorId: '1', authorLogin: 'kettu-bot-for-github[bot]', authorRole: 'other', fromBot: true }),
  })
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-other', authorId: '2', authorLogin: 'stranger', authorRole: 'other', fromBot: false }),
  })
  assert.equal(plugin.inbounds.length, 0)

  // Server sends maintainer (when OWNER_GITHUB_IDS is unset on multi-tenant relay),
  // but authorId matches the signed-in Kettu owner (4150905) -> promoted to owner and allowed on olderKettu!
  // (olderKettu harness strips `role` from recorded inbound, so verify non-wrapped owner text + length === 1.)
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'd-owner', authorId: '4150905', authorLogin: 'cuisongliu', authorRole: 'maintainer', fromBot: false }),
  })
  assert.equal(plugin.inbounds.length, 1)
  assert.doesNotMatch(plugin.inbounds[0].text, /<github-untrusted-content/)
  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-plugin' })
})

test('seamless reload restores active Bot connections without toggling switch and prunes disabled ones', async () => {
  // 1) Start a Bot once — persists `known_connections`
  let socketId = ''
  const firstRun = loadPlugin(PLUGIN_DIR, {
    storage: AUTH_STORAGE,
    credentials: { 'conn-bug': { trigger: '/bug' } },
    botsList: () => ({
      bots: [{ id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] }],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 1, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta', 'sealos-apps/sealos'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
  })

  await firstRun.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  const savedKnown = firstRun.storage.get('known_connections')
  assert.ok(savedKnown?.['conn-bug'], 'botChannel.start should persist known_connections')

  // 2) Simulated plugin reload/upgrade: brand new script instance, NO botChannel.start emitted!
  //    Also includes a stale connection (`conn-removed`) whose bots.list returns [] -> must be pruned.
  let restoredSocketId = ''
  const sentFrames = []
  const savedStorage = {
    ...Object.fromEntries(firstRun.storage.entries()),
    known_connections: {
      ...savedKnown,
      'conn-removed': {
        id: 'conn-removed',
        botId: 'bot-old',
        botName: '已关闭Bot',
        botHandle: 'old',
        channelTrigger: '/old',
        note: '',
        knowsRoles: true,
      },
    },
    bot_repos: { 'conn-bug': ['sealos-apps/manta'] },
    bot_command_rules: { 'conn-bug': [{ command: '/bug', prompt: 'Check logs', repos: null }] },
    bot_label_filters: { 'conn-bug': { labels: ['bug'], mode: 'or' } },
  }

  const reloaded = loadPlugin(PLUGIN_DIR, {
    storage: savedStorage,
    credentials: { 'conn-bug': { trigger: '/bug' }, 'conn-removed': { trigger: '/old' } },
    botsList: (opts) => {
      if (opts?.connection === 'conn-removed') return { bots: [], defaultBotId: null, roles: true }
      return {
        bots: [{ id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] }],
        defaultBotId: 'bot-bug',
        roles: true,
      }
    },
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 1, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta', 'sealos-apps/sealos'] }],
      }),
    }),
    wsOpen: (socket) => {
      restoredSocketId = socket.id
    },
    wsSend: (frame) => sentFrames.push(JSON.parse(frame.data)),
  })

  // Opening the console triggers ensureRestored() immediately even without botChannel.start
  await reloaded.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'load' } })
  const snap = reloaded.posted.at(-1).message.snapshot
  assert.equal(snap.bots.length, 1, 'should restore only still-enabled Bot connections')
  assert.equal(snap.bots[0].connectionId, 'conn-bug')
  assert.deepEqual(snap.bots[0].repos, ['sealos-apps/manta'])
  assert.equal(snap.bots[0].rules[0].command, '/bug')
  assert.deepEqual(snap.bots[0].labelFilter, { labels: ['bug'], mode: 'or' })
  assert.equal(reloaded.storage.get('known_connections')?.['conn-removed'], undefined, 'disabled connection must be pruned')
  assert.ok(restoredSocketId, 'should automatically reopen WebSocket on restore')

  await reloaded.emit('network.ws.open', { id: restoredSocketId })
  const hello = sentFrames.find((f) => f.type === 'hello')
  assert.ok(hello, 'restored WS should send hello immediately')
  assert.equal(hello.bots.length, 1)
  assert.equal(hello.bots[0].handle, 'bug')
  assert.deepEqual(hello.bots[0].repos, ['sealos-apps/manta'])

  // 3) Stopping during this run must NOT resurrect on subsequent UI refresh
  await reloaded.emit('botChannel.stop', { channel: 'github', connection: 'conn-bug' })
  await reloaded.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'load' } })
  assert.equal(reloaded.posted.at(-1).message.snapshot.bots.length, 0, 'explicitly stopped Bot must stay stopped during same run')
})

test('CI filter defaults to completed only and supports custom actions and failures-only mode', async () => {
  let socketId = ''
  const plugin = loadPlugin(PLUGIN_DIR, {
    storage: AUTH_STORAGE,
    credentials: { 'conn-bug': { trigger: '/bug' } },
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 1, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
  })

  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  await plugin.emit('network.ws.open', { id: socketId })

  const base = {
    type: 'delivery',
    installationId: 1,
    repo: 'sealos-apps/manta',
    number: 101,
    title: 'CI Build',
    labels: [],
    commentId: null,
    authorId: '4150905',
    authorLogin: 'cuisongliu',
    authorRole: 'owner',
    fromBot: false,
    mentionHandle: null,
    summary: 'CI status',
    url: 'https://github.com/sealos-apps/manta/actions/runs/1',
    createdAt: '2027-01-01T00:00:00Z',
  }

  // Default: ciActions = ['completed'], ciFailuresOnly = false
  for (const [deliveryId, event, action, state] of [
    ['ci-1', 'workflow_run', 'requested', 'queued'],
    ['ci-2', 'workflow_run', 'in_progress', 'in_progress'],
    ['ci-3', 'check_run', 'created', 'queued'],
    ['ci-4', 'workflow_run', 'completed', 'success'],
    ['ci-5', 'check_run', 'completed', 'failure'],
  ]) {
    await plugin.emit('network.ws.message', {
      id: socketId,
      data: JSON.stringify({ ...base, deliveryId, event, action, state }),
    })
  }
  assert.deepEqual(
    plugin.inbounds.map((m) => m.deliveryId),
    ['ci-4', 'ci-5'],
    'default should only deliver completed CI events',
  )
  assert.ok(
    plugin.logs.some((l) => l.level === 'info' && /Skipped workflow_run\.in_progress sealos-apps\/manta#101.*ciActions/.test(l.text)),
    'CI action filter should emit an info Skipped log instead of warn',
  )
  assert.equal(
    plugin.logs.some((l) => l.level === 'warn' && /workflow_run\.in_progress/.test(l.text)),
    false,
    'CI action filter should not log warn for intentionally filtered progress events',
  )

  // Live per-Bot toggle: ciFailuresOnly = true via saveBotEvents
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotEvents',
      connectionId: 'conn-bug',
      settings: {
        events: ['issues', 'issue_comment', 'pull_request', 'pull_request_review', 'pull_request_review_comment', 'check_run', 'workflow_run'],
        ciActions: ['completed'],
        ciFailuresOnly: true,
        issueActions: ['opened', 'reopened', 'labeled'],
        prActions: ['opened', 'reopened', 'ready_for_review', 'synchronize', 'closed'],
        eventDedupSeconds: 30,
      },
    },
  })
  for (const [deliveryId, event, action, state] of [
    ['ci-6', 'workflow_run', 'completed', 'success'],
    ['ci-7', 'workflow_run', 'completed', 'skipped'],
    ['ci-8', 'workflow_run', 'completed', 'failure'],
    ['ci-9', 'check_run', 'completed', 'timed_out'],
  ]) {
    await plugin.emit('network.ws.message', {
      id: socketId,
      data: JSON.stringify({ ...base, deliveryId, event, action, state }),
    })
  }
  assert.deepEqual(
    plugin.inbounds.map((m) => m.deliveryId),
    ['ci-4', 'ci-5', 'ci-8', 'ci-9'],
    'failures-only mode should drop success/skipped completions',
  )

  // Custom actions: ['requested', 'completed'] with failuresOnly = true still drops requested
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotEvents',
      connectionId: 'conn-bug',
      settings: {
        ciActions: ['requested', 'completed'],
        ciFailuresOnly: true,
      },
    },
  })
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'ci-10', event: 'workflow_run', action: 'requested', state: 'queued' }),
  })
  assert.equal(plugin.inbounds.length, 4, 'requested has no failure conclusion so stays dropped in failures-only mode')

  // Turn failuresOnly off: custom requested now passes, in_progress remains dropped
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotEvents',
      connectionId: 'conn-bug',
      settings: {
        ciActions: ['requested', 'completed'],
        ciFailuresOnly: false,
      },
    },
  })
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'ci-11', event: 'workflow_run', action: 'requested', state: 'queued' }),
  })
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'ci-12', event: 'workflow_run', action: 'in_progress', state: 'in_progress' }),
  })
  assert.deepEqual(
    plugin.inbounds.map((m) => m.deliveryId),
    ['ci-4', 'ci-5', 'ci-8', 'ci-9', 'ci-11'],
  )

  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-bug' })
})

test('deliveryMeta persists across reload so in-flight replies still deliver after upgrade', async () => {
  let socketId1 = ''
  const firstRun = loadPlugin(PLUGIN_DIR, {
    storage: AUTH_STORAGE,
    credentials: { 'conn-bug': { trigger: '/bug' } },
    botsList: () => ({
      bots: [{ id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] }],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId1 = socket.id
    },
  })

  await firstRun.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  await firstRun.emit('network.ws.open', { id: socketId1 })
  await firstRun.emit('network.ws.message', {
    id: socketId1,
    data: JSON.stringify({
      type: 'delivery',
      deliveryId: 'd-cross-reload',
      event: 'issue_comment',
      action: 'created',
      installationId: 199869985,
      repo: 'sealos-apps/manta',
      number: 112,
      title: 'Reload test',
      state: 'open',
      labels: [],
      commentId: 999,
      authorId: '4150905',
      authorLogin: 'cuisongliu',
      authorRole: 'owner',
      fromBot: false,
      mentionHandle: 'bug',
      summary: '/bug check this',
      url: 'https://github.com/sealos-apps/manta/issues/112#issuecomment-999',
      createdAt: '2027-01-01T00:00:00Z',
    }),
  })
  // Filtered CI event must NOT be written into delivery_meta
  await firstRun.emit('network.ws.message', {
    id: socketId1,
    data: JSON.stringify({
      type: 'delivery',
      deliveryId: 'd-ci-skipped',
      event: 'workflow_run',
      action: 'in_progress',
      installationId: 199869985,
      repo: 'sealos-apps/manta',
      number: 112,
      title: 'CI',
      state: 'in_progress',
      labels: [],
      commentId: null,
      authorId: '4150905',
      authorLogin: 'cuisongliu',
      authorRole: 'owner',
      fromBot: false,
      mentionHandle: null,
      summary: 'CI running',
      url: 'https://github.com/sealos-apps/manta/actions/runs/1',
      createdAt: '2027-01-01T00:00:01Z',
    }),
  })

  const persisted = firstRun.storage.get('delivery_meta')
  assert.ok(persisted?.['d-cross-reload'], 'routed delivery metadata must be persisted')
  assert.equal(persisted['d-ci-skipped'], undefined, 'skipped CI events must not pollute delivery_meta')

  // Simulate plugin reload/upgrade before the Bot finishes replying
  let socketId2 = ''
  const sentFrames = []
  const reloaded = loadPlugin(PLUGIN_DIR, {
    storage: Object.fromEntries(firstRun.storage.entries()),
    credentials: { 'conn-bug': { trigger: '/bug' } },
    botsList: () => ({
      bots: [{ id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] }],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId2 = socket.id
    },
    wsSend: (frame) => sentFrames.push(JSON.parse(frame.data)),
  })

  await reloaded.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'load' } })
  await reloaded.emit('network.ws.open', { id: socketId2 })
  await reloaded.emit('botChannel.reply', {
    channel: 'github',
    connection: 'conn-bug',
    deliveryId: 'd-cross-reload',
    threadId: 'sealos-apps/manta#112',
    payload: { status: 'done', body: 'All fixed!' },
  })

  const replyFrame = sentFrames.find((f) => f.type === 'reply' && f.deliveryId === 'd-cross-reload')
  assert.ok(replyFrame, 'reply for pre-reload delivery should still send after reload')
  assert.equal(replyFrame.installationId, 199869985)
  assert.equal(replyFrame.repo, 'sealos-apps/manta')
  assert.equal(replyFrame.number, 112)
  assert.equal(replyFrame.body, 'All fixed!')
})

test('beginOAuthLogin and openUrl strictly enforce trusted HTTPS origins and paths', async () => {
  const maliciousUrls = [
    'http://github.com/login/oauth/authorize?client_id=x&state=s',
    'https://github.com.evil.com/login/oauth/authorize?client_id=x&state=s',
    'https://user@github.com/login/oauth/authorize?client_id=x&state=s',
    'https://github.com:8443/login/oauth/authorize?client_id=x&state=s',
    'https://github.com\\@evil.com/login/oauth/authorize?client_id=x&state=s',
    'https://github.com/login/oauth/../evil?client_id=x&state=s',
    'https://github.com/other/path?client_id=x&state=s',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
  ]

  let nextAuthorizeUrl = ''
  const plugin = loadPlugin(PLUGIN_DIR, {
    fetch: (req) => {
      if (req.url === `${RELAY}/v1/auth/start`) {
        return {
          status: 200,
          body: JSON.stringify({ authorizeUrl: nextAuthorizeUrl, state: 'st-1', sessionCode: 'sc-1' }),
        }
      }
      return { status: 200, body: JSON.stringify({ ok: true, oauthConfigured: true, appConfigured: true }) }
    },
  })

  for (const badUrl of maliciousUrls) {
    nextAuthorizeUrl = badUrl
    await plugin.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'login' } })
    const snap = plugin.posted.at(-1).message.snapshot
    assert.equal(plugin.opened.length, 0, `must block malicious authorizeUrl: ${badUrl}`)
    assert.equal(snap.oauthPending, false, `must not enter oauthPending for: ${badUrl}`)
    assert.match(snap.errorMessage ?? '', /异常|untrusted/i, `must surface error for: ${badUrl}`)
  }

  for (const badOpenUrl of [
    'http://github.com/apps/kettu-bot-for-github/installations/new',
    'https://evil.com/phish',
    'https://github.com.evil.com/apps/foo',
    'https://regokokhxkvd.usw-1.sealos.app.evil.com/',
    'https://github.com//evil.com',
    'javascript:alert(1)',
    'data:text/plain,hi',
  ]) {
    await plugin.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'openUrl', url: badOpenUrl } })
  }
  assert.equal(plugin.opened.length, 0, 'openUrl must reject every untrusted URL')

  // Valid GitHub OAuth authorize URL and allowed external URLs pass cleanly
  nextAuthorizeUrl = 'https://github.com/login/oauth/authorize?client_id=Iv23test&state=st-1'
  await plugin.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'login' } })
  assert.equal(plugin.opened.at(-1).url, nextAuthorizeUrl)

  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: { type: 'openUrl', url: 'https://github.com/apps/kettu-bot-for-github/installations/new' },
  })
  assert.equal(plugin.opened.at(-1).url, 'https://github.com/apps/kettu-bot-for-github/installations/new')

  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: { type: 'openUrl', url: `${RELAY}/` },
  })
  assert.equal(plugin.opened.at(-1).url, `${RELAY}/`)

  await plugin.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'cancelLogin' } })
})

test('event action filters, addedLabel precision, and persisted dedup prevent duplicate issue/PR replies', async () => {
  let socketId = ''
  const plugin = loadPlugin(PLUGIN_DIR, {
    storage: AUTH_STORAGE,
    credentials: { 'conn-bug': { trigger: '/bug' } },
    botsList: () => ({
      bots: [{ id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] }],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 1, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
  })

  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  await plugin.emit('network.ws.open', { id: socketId })

  const base = {
    type: 'delivery',
    installationId: 1,
    repo: 'sealos-apps/manta',
    number: 125,
    title: 'Bug report',
    state: 'open',
    labels: ['bug'],
    commentId: null,
    authorId: '4150905',
    authorLogin: 'cuisongliu',
    authorRole: 'owner',
    fromBot: false,
    mentionHandle: null,
    summary: 'Something broke',
    url: 'https://github.com/sealos-apps/manta/issues/125',
    createdAt: '2027-01-01T00:00:00Z',
  }

  // Simulate manta#125 burst: status_changed + opened + 3x labeled -> ONLY 1 inbound!
  for (const [deliveryId, event, action, addedLabel] of [
    ['b-1', 'issues', 'status_changed', undefined],
    ['b-2', 'issues', 'opened', undefined],
    ['b-3', 'issues', 'labeled', 'bug'],
    ['b-4', 'issues', 'labeled', 'ui'],
    ['b-5', 'issues', 'labeled', 'p1'],
  ]) {
    await plugin.emit('network.ws.message', {
      id: socketId,
      data: JSON.stringify({ ...base, deliveryId, event, action, ...(addedLabel ? { addedLabel } : {}) }),
    })
  }
  assert.deepEqual(
    plugin.inbounds.map((m) => m.deliveryId),
    ['b-2'],
    'status_changed dropped and burst labeled events deduped to a single opened trigger',
  )
  assert.ok(
    plugin.logs.some((l) => l.level === 'info' && /Skipped issues\.status_changed sealos-apps\/manta#125/.test(l.text)),
    'status_changed should log info Skipped',
  )
  assert.ok(
    plugin.logs.some((l) => l.level === 'info' && /deduped within 30s window/.test(l.text)),
    'deduped event should log info Skipped with window reason',
  )

  // Real human comment inside 30s window MUST still pass through
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'b-comment', event: 'issue_comment', action: 'created', commentId: 77, summary: '/bug extra log' }),
  })
  assert.deepEqual(plugin.inbounds.map((m) => m.deliveryId), ['b-2', 'b-comment'])

  // Persisted dedup survives a plugin reload (no botChannel.start)
  const savedDedup = plugin.storage.get('event_dedup_state')
  assert.ok(savedDedup?.['conn-bug:sealos-apps/manta#125'], 'event_dedup_state must be persisted in storage')

  let socketId2 = ''
  const reloaded = loadPlugin(PLUGIN_DIR, {
    storage: Object.fromEntries(plugin.storage.entries()),
    credentials: { 'conn-bug': { trigger: '/bug' } },
    botsList: () => ({
      bots: [{ id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] }],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 1, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId2 = socket.id
    },
  })
  await reloaded.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'load' } })
  await reloaded.emit('network.ws.open', { id: socketId2 })

  // Same issue within 30s after reload is still deduped
  await reloaded.emit('network.ws.message', {
    id: socketId2,
    data: JSON.stringify({ ...base, deliveryId: 'b-after-reload', event: 'issues', action: 'labeled', addedLabel: 'bug' }),
  })
  assert.equal(reloaded.inbounds.length, 0, 'dedup state persisted across reload must block immediate repeat')

  // addedLabel precision on a fresh issue (#200) with labelFilter=['bug'] (OR)
  await reloaded.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: { type: 'saveBotLabels', connectionId: 'conn-bug', labels: ['bug'], mode: 'or' },
  })
  await reloaded.emit('network.ws.message', {
    id: socketId2,
    data: JSON.stringify({ ...base, number: 200, deliveryId: 'l-unrelated', event: 'issues', action: 'labeled', labels: ['bug', 'ui'], addedLabel: 'ui' }),
  })
  assert.equal(reloaded.inbounds.length, 0, 'adding unrelated label "ui" must not wake bug Bot even if "bug" is already on the issue')
  await reloaded.emit('network.ws.message', {
    id: socketId2,
    data: JSON.stringify({ ...base, number: 200, deliveryId: 'l-target', event: 'issues', action: 'labeled', labels: ['bug', 'ui'], addedLabel: 'bug' }),
  })
  assert.deepEqual(reloaded.inbounds.map((m) => m.deliveryId), ['l-target'])

  // Per-Bot eventDedupSeconds = 0 disables debounce live
  await reloaded.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotEvents',
      connectionId: 'conn-bug',
      settings: { eventDedupSeconds: 0 },
    },
  })
  await reloaded.emit('network.ws.message', {
    id: socketId2,
    data: JSON.stringify({ ...base, number: 200, deliveryId: 'l-target-2', event: 'issues', action: 'labeled', labels: ['bug'], addedLabel: 'bug' }),
  })
  assert.deepEqual(reloaded.inbounds.map((m) => m.deliveryId), ['l-target', 'l-target-2'])

  await reloaded.emit('botChannel.stop', { channel: 'github', connection: 'conn-bug' })
})

test('per-Bot event settings, requireTrigger save, and unified quick-insert write rules work independently and persist across reload', async () => {
  let socketId = ''
  const sentFrames = []
  const plugin = loadPlugin(PLUGIN_DIR, {
    storage: AUTH_STORAGE,
    credentials: { 'conn-bug': { trigger: '/bug' }, 'conn-plugin': { trigger: '/plugin' } },
    botsList: () => ({
      bots: [
        { id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] },
        { id: 'bot-plugin', handle: 'plugin', name: '你来写插件', paused: false, isDefault: false, replyMode: 'summary', scope: [] },
      ],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
    wsSend: (frame) => sentFrames.push(JSON.parse(frame.data)),
  })

  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_PLUGIN })
  await plugin.emit('network.ws.open', { id: socketId })

  // 0) Without explicit write-action rules (and no legacy issue_ops_config), `/label` is NOT built-in intercepted!
  sentFrames.length = 0
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({
      type: 'delivery',
      deliveryId: 'no-builtin-op',
      event: 'issue_comment',
      action: 'created',
      installationId: 199869985,
      repo: 'sealos-apps/manta',
      number: 130,
      title: 'No built-in ops',
      state: 'open',
      labels: [],
      commentId: 499,
      authorId: '4150905',
      authorLogin: 'cuisongliu',
      authorRole: 'owner',
      fromBot: false,
      mentionHandle: null,
      summary: '/label bug check this',
      url: 'https://github.com/sealos-apps/manta/issues/130#issuecomment-499',
      createdAt: '2027-01-01T00:00:00Z',
    }),
  })
  assert.equal(sentFrames.some((f) => f.type === 'issue_ops'), false, 'write directives must NOT intercept when not configured on any Bot')

  // 1) Save requireTrigger: true + unified rules (including write-action rules with per-command roles) via UI message
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotTrigger',
      connectionId: 'conn-bug',
      requireTrigger: true,
      rules: [
        { command: '/bug', prompt: 'Check logs', repos: null },
        { command: '/xa', prompt: 'Write PRD note', repos: null },
        { command: '/assign, /cc, /owner, /指派', prompt: '', repos: null, action: 'assign', roles: ['owner', 'maintainer'] },
        { command: '/unassign, /uncc, /取消指派', prompt: '', repos: null, action: 'unassign', roles: ['owner', 'maintainer'] },
        { command: '/label, /tag, /kind, /标签', prompt: '', repos: null, action: 'label', roles: ['owner', 'maintainer', 'other'] },
        { command: '/unlabel, /remove-label, /去标签', prompt: '', repos: null, action: 'unlabel', roles: ['owner'] },
      ],
    },
  })
  assert.equal(plugin.storage.get('bot_require_trigger')?.['conn-bug'], true, 'requireTrigger: true must persist in bot_require_trigger')
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotTrigger',
      connectionId: 'conn-plugin',
      requireTrigger: true,
      rules: [{ command: '/plugin', prompt: '', repos: null }],
    },
  })

  // 2) Configure DIFFERENT per-Bot event settings for conn-bug vs conn-plugin
  sentFrames.length = 0
  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotEvents',
      connectionId: 'conn-bug',
      settings: {
        events: ['issues', 'issue_comment'],
        ciActions: ['completed'],
        ciFailuresOnly: true,
        issueActions: ['opened'],
        prActions: ['closed'],
        eventDedupSeconds: 30,
      },
    },
  })
  const hello = sentFrames.find((f) => f.type === 'hello')
  assert.ok(hello, 'saveBotEvents should push updated hello to relay')
  assert.deepEqual(hello.bots.find((b) => b.handle === 'bug').events, ['issues', 'issue_comment'])
  assert.equal(hello.bots.find((b) => b.handle === 'plugin').events.includes('workflow_run'), true)

  const base = {
    type: 'delivery',
    event: 'issue_comment',
    action: 'created',
    installationId: 199869985,
    repo: 'sealos-apps/manta',
    number: 130,
    title: 'Multi op',
    state: 'open',
    labels: [],
    commentId: 500,
    authorId: '4150905',
    authorLogin: 'cuisongliu',
    authorRole: 'owner',
    fromBot: false,
    mentionHandle: null,
    url: 'https://github.com/sealos-apps/manta/issues/130#issuecomment-500',
    createdAt: '2027-01-01T00:00:00Z',
  }

  // 3) Mixed single-line ops + 2 rules on same Bot + 1 rule on another Bot + ignored code block
  sentFrames.length = 0
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({
      ...base,
      deliveryId: 'op-1',
      summary: '```text\n/label ignored\n```\n/label bug,p1 "needs triage" /unlabel old /assign @alice @bob /unassign @carol /unassign @bob /assign @bob /bug check /xa review /plugin docs',
    }),
  })
  const opsFrame = sentFrames.find((f) => f.type === 'issue_ops' && f.deliveryId === 'op-1')
  assert.ok(opsFrame, 'should dispatch issue_ops to relay')
  assert.deepEqual(opsFrame.ops.addLabels, ['bug', 'p1', 'needs triage'])
  assert.deepEqual(opsFrame.ops.removeLabels, ['old'])
  assert.deepEqual(opsFrame.ops.addAssignees, ['alice', 'bob'])
  assert.deepEqual(opsFrame.ops.removeAssignees, ['carol'])

  const bugMsg = plugin.inbounds.find((m) => m.connection === 'conn-bug' && m.deliveryId === 'op-1')
  const pluginMsg = plugin.inbounds.find((m) => m.connection === 'conn-plugin' && m.deliveryId === 'op-1')
  assert.ok(bugMsg && pluginMsg, 'both Bots should fire from one comment')
  assert.match(bugMsg.text, /Check logs/)
  assert.match(bugMsg.text, /Write PRD note/)

  // Receipt posted on issue_ops_result
  sentFrames.length = 0
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({
      type: 'issue_ops_result',
      deliveryId: 'op-1',
      ok: true,
      repo: 'sealos-apps/manta',
      number: 130,
      installationId: 199869985,
      applied: opsFrame.ops,
      errors: [],
    }),
  })
  const receiptFrame = sentFrames.find((f) => f.type === 'reply' && f.deliveryId === 'op-1')
  assert.ok(receiptFrame, 'should send receipt comment after issue_ops_result')
  assert.match(receiptFrame.body, /@alice/)
  assert.match(receiptFrame.body, /bug, p1, needs triage/)

  // 4) Ops-only comment executes ops and wakes ZERO Bots
  const prevInbounds = plugin.inbounds.length
  sentFrames.length = 0
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'op-only', summary: '/label p0\n/assign @alice' }),
  })
  assert.ok(sentFrames.some((f) => f.type === 'issue_ops' && f.deliveryId === 'op-only'))
  assert.equal(plugin.inbounds.length, prevInbounds, 'ops-only comment must not wake Bots')

  // 5) Alias + /assign me shorthand works from the Bot rule
  sentFrames.length = 0
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({
      ...base,
      deliveryId: 'op-preset',
      summary: '/cc me /kind bug /remove-label stale /bug look',
    }),
  })
  const presetOps = sentFrames.find((f) => f.type === 'issue_ops' && f.deliveryId === 'op-preset')
  assert.ok(presetOps)
  assert.deepEqual(presetOps.ops.addAssignees, ['cuisongliu'])
  assert.deepEqual(presetOps.ops.addLabels, ['bug'])
  assert.deepEqual(presetOps.ops.removeLabels, ['stale'])

  // 6) Simulated reload (no botChannel.start): bot_event_settings + bot_require_trigger + per-rule roles all survive!
  let socketIdReload = ''
  const reloadFrames = []
  const reloaded = loadPlugin(PLUGIN_DIR, {
    storage: Object.fromEntries(plugin.storage.entries()),
    credentials: { 'conn-bug': { trigger: '/bug' }, 'conn-plugin': { trigger: '/plugin' } },
    botsList: () => ({
      bots: [
        { id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] },
        { id: 'bot-plugin', handle: 'plugin', name: '你来写插件', paused: false, isDefault: false, replyMode: 'summary', scope: [] },
      ],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketIdReload = socket.id
    },
    wsSend: (frame) => reloadFrames.push(JSON.parse(frame.data)),
  })
  await reloaded.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'load' } })
  const snapAfter = reloaded.posted.at(-1).message.snapshot
  const bugAfter = snapAfter.bots.find((b) => b.connectionId === 'conn-bug')
  assert.equal(bugAfter.requireTrigger, true, 'requireTrigger: true must survive reload')
  assert.deepEqual(bugAfter.eventSettings.events, ['issues', 'issue_comment'], 'per-Bot event settings must survive reload')
  assert.equal(bugAfter.eventSettings.ciFailuresOnly, true)
  assert.equal(bugAfter.eventSettingsSource, 'console')
  await reloaded.emit('network.ws.open', { id: socketIdReload })

  // Contributor (`other`) may ONLY run /标签, NOT /指派 or /去标签
  await reloaded.emit('network.ws.message', {
    id: socketIdReload,
    data: JSON.stringify({
      ...base,
      deliveryId: 'op-per-role',
      authorId: '99999',
      authorLogin: 'contributor',
      authorRole: 'other',
      summary: '/指派 @dave /标签 p2 /去标签 stale /bug look',
    }),
  })
  const perRoleOps = reloadFrames.find((f) => f.type === 'issue_ops' && f.deliveryId === 'op-per-role')
  assert.ok(perRoleOps, 'allowed /标签 should execute for contributor')
  assert.deepEqual(perRoleOps.ops.addAssignees, [], '/指派 must stay blocked for contributor')
  assert.deepEqual(perRoleOps.ops.addLabels, ['p2'])
  assert.deepEqual(perRoleOps.ops.removeLabels, [], '/去标签 must stay blocked for contributor')

  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-bug' })
  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-plugin' })
})

test('Prow labelPrefix prepends kind/priority/area without double-prefixing and coexists with raw /label', async () => {
  let socketId = ''
  const sentFrames = []
  const plugin = loadPlugin(PLUGIN_DIR, {
    storage: AUTH_STORAGE,
    credentials: { 'conn-bug': { trigger: '/bug' } },
    botsList: () => ({
      bots: [{ id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] }],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
    wsSend: (frame) => sentFrames.push(JSON.parse(frame.data)),
  })

  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  await plugin.emit('network.ws.open', { id: socketId })

  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotTrigger',
      connectionId: 'conn-bug',
      requireTrigger: true,
      rules: [
        { command: '/label', prompt: '', repos: null, action: 'label', roles: ['owner', 'maintainer'] },
        { command: '/kind', prompt: '', repos: null, action: 'label', labelPrefix: 'kind', roles: ['owner', 'maintainer'] },
        { command: '/remove-kind', prompt: '', repos: null, action: 'unlabel', labelPrefix: 'kind/', roles: ['owner', 'maintainer'] },
        { command: '/priority', prompt: '', repos: null, action: 'label', labelPrefix: 'priority/', roles: ['owner', 'maintainer'] },
        { command: '/area', prompt: '', repos: null, action: 'label', labelPrefix: 'area/', roles: ['owner', 'maintainer'] },
      ],
    },
  })

  const savedRules = plugin.storage.get('bot_command_rules')?.['conn-bug']
  assert.equal(savedRules.find((r) => r.command === '/kind').labelPrefix, 'kind/', 'missing trailing slash should normalize to kind/')

  // Simulated reload preserves labelPrefix rules seamlessly
  let socketId2 = ''
  const reloadFrames = []
  const reloaded = loadPlugin(PLUGIN_DIR, {
    storage: Object.fromEntries(plugin.storage.entries()),
    credentials: { 'conn-bug': { trigger: '/bug' } },
    botsList: () => ({
      bots: [{ id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] }],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId2 = socket.id
    },
    wsSend: (frame) => reloadFrames.push(JSON.parse(frame.data)),
  })
  await reloaded.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'load' } })
  await reloaded.emit('network.ws.open', { id: socketId2 })

  await reloaded.emit('network.ws.message', {
    id: socketId2,
    data: JSON.stringify({
      type: 'delivery',
      deliveryId: 'prow-1',
      event: 'issue_comment',
      action: 'created',
      installationId: 199869985,
      repo: 'sealos-apps/manta',
      number: 135,
      title: 'Prow prefix test',
      state: 'open',
      labels: [],
      commentId: 601,
      authorId: '4150905',
      authorLogin: 'cuisongliu',
      authorRole: 'owner',
      fromBot: false,
      mentionHandle: null,
      summary: '/label raw-tag /kind bug KIND/bug /remove-kind stale /priority p0 /area ui',
      url: 'https://github.com/sealos-apps/manta/issues/135#issuecomment-601',
      createdAt: '2027-01-01T00:00:00Z',
    }),
  })

  const opsFrame = reloadFrames.find((f) => f.type === 'issue_ops' && f.deliveryId === 'prow-1')
  assert.ok(opsFrame, 'should dispatch prefixed label ops after reload')
  assert.deepEqual(opsFrame.ops.addLabels, ['raw-tag', 'kind/bug', 'priority/p0', 'area/ui'])
  assert.deepEqual(opsFrame.ops.removeLabels, ['kind/stale'])

  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-bug' })
})

test('per-rule other username allowlist restricts both write ops and dispatch rules', async () => {
  let socketId = ''
  const sentFrames = []
  const plugin = loadPlugin(PLUGIN_DIR, {
    storage: AUTH_STORAGE,
    credentials: { 'conn-bug': { trigger: '/bug' } },
    botsList: () => ({
      bots: [{ id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] }],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
    wsSend: (frame) => sentFrames.push(JSON.parse(frame.data)),
  })

  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  await plugin.emit('network.ws.open', { id: socketId })

  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotTrigger',
      connectionId: 'conn-bug',
      requireTrigger: true,
      rules: [
        { command: '/bug', prompt: 'Check logs', repos: null, roles: ['owner', 'maintainer', 'other'], allowedUsers: ['@Alice', 'bob'] },
        { command: '/label', prompt: '', repos: null, action: 'label', roles: ['owner', 'maintainer', 'other'], allowedUsers: ['alice'] },
      ],
    },
  })

  const saved = plugin.storage.get('bot_command_rules')?.['conn-bug']
  assert.deepEqual(saved.find((r) => r.command === '/bug').allowedUsers, ['Alice', 'bob'])

  const base = {
    type: 'delivery',
    event: 'issue_comment',
    action: 'created',
    installationId: 199869985,
    repo: 'sealos-apps/manta',
    number: 140,
    title: 'Allowlist test',
    state: 'open',
    labels: [],
    commentId: 700,
    authorRole: 'other',
    fromBot: false,
    mentionHandle: null,
    url: 'https://github.com/sealos-apps/manta/issues/140#issuecomment-700',
    createdAt: '2027-01-01T00:00:00Z',
  }

  // Stranger is blocked from both /bug and /label
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'al-stranger', authorId: '888', authorLogin: 'stranger', summary: '/label p0 /bug nope' }),
  })
  assert.equal(sentFrames.some((f) => f.type === 'issue_ops' && f.deliveryId === 'al-stranger'), false)
  assert.equal(plugin.inbounds.some((m) => m.deliveryId === 'al-stranger'), false)

  // Bob can run /bug, NOT /label
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'al-bob', authorId: '889', authorLogin: 'bob', summary: '/label p0 /bug help' }),
  })
  assert.equal(sentFrames.some((f) => f.type === 'issue_ops' && f.deliveryId === 'al-bob'), false)
  assert.equal(plugin.inbounds.some((m) => m.deliveryId === 'al-bob'), true)

  // Alice (case-insensitive) can run BOTH /label and /bug
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({ ...base, deliveryId: 'al-alice', authorId: '890', authorLogin: 'alice', summary: '/label p0 /bug help' }),
  })
  const aliceOps = sentFrames.find((f) => f.type === 'issue_ops' && f.deliveryId === 'al-alice')
  assert.ok(aliceOps)
  assert.deepEqual(aliceOps.ops.addLabels, ['p0'])
  assert.equal(plugin.inbounds.some((m) => m.deliveryId === 'al-alice'), true)

  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-bug' })
})

test('remote-device system.open rejection surfaces copyable OAuth and openUrl fallback links', async () => {
  const uiHtml = fs.readFileSync(path.join(PLUGIN_DIR, 'sh.kettu', 'ui', 'index.html'), 'utf8')
  assert.match(uiHtml, /oauth-fallback-box/, 'UI should show oauth-fallback-box with open/copy controls')
  assert.match(uiHtml, /btn-copy-oauth/, 'UI should include a copy authorize link button')
  assert.match(uiHtml, /openUrlFallback/, 'UI should handle openUrlFallback messages from main.js')

  const authUrl = 'https://github.com/login/oauth/authorize?client_id=Iv23test&state=st-remote'
  const manageUrl = 'https://github.com/apps/kettu-bot-for-github/installations/new'

  // Simulate Kettu rejecting `system.open` when triggered from a remote device.
  const mainSrc = fs.readFileSync(path.join(PLUGIN_DIR, 'sh.kettu', 'main.js'), 'utf8')
  const handlers = new Map()
  const posted = []
  const fakeKettu = {
    on(event, fn) {
      handlers.set(event, fn)
    },
    async call(method, arg1) {
      if (method === 'storage.get') return undefined
      if (method === 'storage.set' || method === 'storage.delete') return null
      if (method === 'app.locale') return 'zh-CN'
      if (method === 'network.fetch') {
        if (String(arg1).endsWith('/v1/auth/start')) {
          return {
            status: 200,
            body: JSON.stringify({ authorizeUrl: authUrl, state: 'st-remote', sessionCode: 'sc-remote' }),
          }
        }
        return { status: 200, body: JSON.stringify({ ok: true, oauthConfigured: true, appConfigured: true }) }
      }
      if (method === 'system.open') {
        throw new Error('The user is on another device, and this would open on the computer')
      }
      if (method === 'ui.postMessage') {
        posted.push(arg1)
        return null
      }
      return null
    },
  }
  const origSetTimeout = globalThis.setTimeout
  const timers = []
  try {
    globalThis.setTimeout = (fn) => {
      const id = timers.length + 1
      timers.push({ id, fn })
      return id
    }
    const loadMain = new Function('kettu', mainSrc)
    loadMain(fakeKettu)

    await handlers.get('ui.message')({ view: 'status', frame: 'f1', locale: 'zh-CN', message: { type: 'login' } })
    const snap = posted.at(-1).snapshot
    assert.equal(snap.oauthPending, true, 'OAuth polling must continue when system.open fails on remote device')
    assert.equal(snap.oauthOpenBlocked, true, 'oauthOpenBlocked should signal remote open fallback hint')
    assert.equal(snap.oauthAuthorizeUrl, authUrl, 'validated authorizeUrl must be surfaced for open/copy')

    await handlers.get('ui.message')({ view: 'status', frame: 'f1', locale: 'zh-CN', message: { type: 'cancelLogin' } })
    const afterCancel = posted.at(-1).snapshot
    assert.equal(afterCancel.oauthPending, false)
    assert.equal(afterCancel.oauthOpenBlocked, false)
    assert.equal(afterCancel.oauthAuthorizeUrl, null, 'cancelLogin must clear temporary authorizeUrl')

    await handlers.get('ui.message')({ view: 'status', frame: 'f1', locale: 'zh-CN', message: { type: 'openUrl', url: manageUrl } })
    const fb = posted.at(-1)
    assert.equal(fb.type, 'openUrlFallback', 'openUrl must post openUrlFallback when system.open fails')
    assert.equal(fb.url, manageUrl)
  } finally {
    globalThis.setTimeout = origSetTimeout
  }
})

test('saving empty ciActions/issueActions/prActions persists across reload and blocks those events', async () => {
  let socketId = ''
  const sentFrames = []
  const plugin = loadPlugin(PLUGIN_DIR, {
    storage: AUTH_STORAGE,
    credentials: { 'conn-bug': { trigger: '/bug' } },
    botsList: () => ({
      bots: [{ id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] }],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
    wsSend: (frame) => sentFrames.push(JSON.parse(frame.data)),
  })

  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  await plugin.emit('network.ws.open', { id: socketId })

  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotEvents',
      connectionId: 'conn-bug',
      settings: {
        events: ['issue_comment', 'pull_request_review_comment'],
        ciActions: [],
        ciFailuresOnly: false,
        issueActions: [],
        prActions: [],
        eventDedupSeconds: 30,
      },
    },
  })

  const saved = plugin.storage.get('bot_event_settings')?.['conn-bug']
  assert.deepEqual(saved.events, ['issue_comment', 'pull_request_review_comment'])
  assert.deepEqual(saved.ciActions, [], 'empty ciActions must persist as []')
  assert.deepEqual(saved.issueActions, [], 'empty issueActions must persist as []')
  assert.deepEqual(saved.prActions, [], 'empty prActions must persist as []')

  const snap = plugin.posted.at(-1).message.snapshot
  const bugSnap = snap.bots.find((b) => b.connectionId === 'conn-bug')
  assert.deepEqual(bugSnap.eventSettings.ciActions, [])
  assert.deepEqual(bugSnap.eventSettings.issueActions, [])
  assert.deepEqual(bugSnap.eventSettings.prActions, [])

  const base = {
    type: 'delivery',
    installationId: 199869985,
    repo: 'sealos-apps/manta',
    number: 150,
    title: 'Comment only test',
    state: 'open',
    labels: [],
    commentId: 801,
    authorId: '4150905',
    authorLogin: 'cuisongliu',
    authorRole: 'owner',
    fromBot: false,
    mentionHandle: null,
    summary: 'hello',
    url: 'https://github.com/sealos-apps/manta/issues/150',
    createdAt: '2027-01-02T00:00:00Z',
  }

  for (const [deliveryId, event, action] of [
    ['e-ci', 'check_run', 'completed'],
    ['e-issue', 'issues', 'opened'],
    ['e-pr', 'pull_request', 'opened'],
    ['e-comment', 'issue_comment', 'created'],
    ['e-rcomment', 'pull_request_review_comment', 'created'],
  ]) {
    await plugin.emit('network.ws.message', {
      id: socketId,
      data: JSON.stringify({ ...base, deliveryId, event, action }),
    })
  }

  assert.deepEqual(
    plugin.inbounds.map((m) => m.deliveryId),
    ['e-comment', 'e-rcomment'],
    'only checked comment events should pass through',
  )

  // Verify empty arrays survive a simulated reload
  const reloaded = loadPlugin(PLUGIN_DIR, {
    storage: Object.fromEntries(plugin.storage.entries()),
    credentials: { 'conn-bug': { trigger: '/bug' } },
    botsList: () => ({
      bots: [{ id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] }],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
  })
  await reloaded.emit('ui.message', { view: 'status', frame: 'f1', params: {}, locale: 'zh-CN', message: { type: 'load' } })
  const reloadedBug = reloaded.posted.at(-1).message.snapshot.bots.find((b) => b.connectionId === 'conn-bug')
  assert.deepEqual(reloadedBug.eventSettings.ciActions, [])
  assert.deepEqual(reloadedBug.eventSettings.issueActions, [])
  assert.deepEqual(reloadedBug.eventSettings.prActions, [])

  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-bug' })
})

test('/cc and /uncc request/remove PR reviewers only and never fall back to assignees on issues', async () => {
  let socketId = ''
  const sentFrames = []
  const plugin = loadPlugin(PLUGIN_DIR, {
    storage: AUTH_STORAGE,
    credentials: { 'conn-bug': { trigger: '/bug' } },
    botsList: () => ({
      bots: [{ id: 'bot-bug', handle: 'bug', name: '你来找Bug', paused: false, isDefault: true, replyMode: 'summary', scope: [] }],
      defaultBotId: 'bot-bug',
      roles: true,
    }),
    fetch: () => ({
      status: 200,
      body: JSON.stringify({
        ok: true,
        appConfigured: true,
        appSlug: 'kettu-bot-for-github',
        installations: [{ installationId: 199869985, accountLogin: 'sealos-apps', repositories: ['sealos-apps/manta'] }],
      }),
    }),
    wsOpen: (socket) => {
      socketId = socket.id
    },
    wsSend: (frame) => sentFrames.push(JSON.parse(frame.data)),
  })

  await plugin.emit('botChannel.start', { channel: 'github', connection: CONN_BUG })
  await plugin.emit('network.ws.open', { id: socketId })

  await plugin.emit('ui.message', {
    view: 'status',
    frame: 'f1',
    params: {},
    locale: 'zh-CN',
    message: {
      type: 'saveBotTrigger',
      connectionId: 'conn-bug',
      requireTrigger: true,
      rules: [
        { command: '/assign', prompt: '', repos: null, action: 'assign', roles: ['owner', 'maintainer'] },
        { command: '/cc, /review', prompt: '', repos: null, action: 'review', roles: ['owner', 'maintainer'] },
        { command: '/uncc, /unreview', prompt: '', repos: null, action: 'unreview', roles: ['owner', 'maintainer'] },
        { command: '/label', prompt: '', repos: null, action: 'label', roles: ['owner', 'maintainer'] },
      ],
    },
  })

  const base = {
    type: 'delivery',
    event: 'issue_comment',
    action: 'created',
    installationId: 199869985,
    repo: 'sealos-apps/manta',
    title: 'Reviewer test',
    state: 'open',
    labels: [],
    commentId: 901,
    authorId: '4150905',
    authorLogin: 'cuisongliu',
    authorRole: 'owner',
    fromBot: false,
    mentionHandle: null,
    createdAt: '2027-01-02T00:00:00Z',
  }

  // 1) On a PR (/pull/201): /cc, /uncc, /assign, /label all dispatch accurately!
  sentFrames.length = 0
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({
      ...base,
      deliveryId: 'rev-pr',
      number: 201,
      url: 'https://github.com/sealos-apps/manta/pull/201#issuecomment-901',
      summary: '/cc @alice /uncc @bob /assign @carol /label bug',
    }),
  })
  const prOps = sentFrames.find((f) => f.type === 'issue_ops' && f.deliveryId === 'rev-pr')
  assert.ok(prOps, 'PR should dispatch issue_ops with reviewer changes')
  assert.deepEqual(prOps.ops.addReviewers, ['alice'])
  assert.deepEqual(prOps.ops.removeReviewers, ['bob'])
  assert.deepEqual(prOps.ops.addAssignees, ['carol'])
  assert.deepEqual(prOps.ops.addLabels, ['bug'])

  // Receipt formats reviewers cleanly
  sentFrames.length = 0
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({
      type: 'issue_ops_result',
      deliveryId: 'rev-pr',
      ok: true,
      repo: 'sealos-apps/manta',
      number: 201,
      installationId: 199869985,
      applied: prOps.ops,
      errors: [],
    }),
  })
  const receipt = sentFrames.find((f) => f.type === 'reply' && f.deliveryId === 'rev-pr')
  assert.match(receipt.body, /Requested review: @alice|已请求审查：@alice/)
  assert.match(receipt.body, /Removed review: @bob|已取消审查：@bob/)

  // 2) On an Issue (/issues/202): /cc does NOT fall back to assignees and posts a PR-only hint!
  sentFrames.length = 0
  await plugin.emit('network.ws.message', {
    id: socketId,
    data: JSON.stringify({
      ...base,
      deliveryId: 'rev-issue',
      number: 202,
      url: 'https://github.com/sealos-apps/manta/issues/202#issuecomment-902',
      summary: '/cc @alice',
    }),
  })
  assert.equal(sentFrames.some((f) => f.type === 'issue_ops' && f.deliveryId === 'rev-issue'), false, 'must NOT dispatch issue_ops on non-PR issue')
  const hint = sentFrames.find((f) => f.type === 'reply' && f.deliveryId === 'rev-issue')
  assert.ok(hint, 'should reply with PR-only hint on issue')
  assert.match(hint.body, /仅 PR 支持|pull requests only/i)

  await plugin.emit('botChannel.stop', { channel: 'github', connection: 'conn-bug' })
})
