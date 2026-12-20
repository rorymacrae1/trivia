// Review app UI (ADR-0014 §4). Plain DOM; draft text is only ever inserted with textContent (drafts are untrusted).
'use strict'

const main = document.getElementById('main')
const live = document.getElementById('live')
const who = document.getElementById('who')
const CHECKS = [
  [
    'clearAndUnambiguous',
    'Clear and unambiguous: one reasonable reading; metric, scope and date are in the prompt or hint',
  ],
  [
    'answersVerified',
    'All ten answers verified: I opened the source and confirmed every rank and value',
  ],
  ['difficultyAppropriate', 'Difficulty is appropriate for its category and level'],
  ['interestingReveal', 'The explanation is present and worth reading'],
]
const STATUS = { pass: 'Pass', fail: 'Fail', warn: 'Warning', info: 'Info', skipped: 'Skipped' }

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue
    if (k === 'class') el.className = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const kid of kids.flat())
    if (kid != null && kid !== false)
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)))
  return el
}

async function api(path, body) {
  const res = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
  )
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || `request failed (${res.status})`)
  return data
}

function announce(text) {
  live.textContent = ''
  setTimeout(() => (live.textContent = text), 50)
}

function show(title, ...nodes) {
  document.title = `${title} · content review`
  main.replaceChildren(...nodes)
  main.focus()
  for (const a of document.querySelectorAll('nav a')) a.removeAttribute('aria-current')
  const section = location.hash.startsWith('#/quota') ? 'nav-quota' : 'nav-queue'
  document.getElementById(section).setAttribute('aria-current', 'page')
}

let queue = []

async function queueView() {
  const data = await api('/api/queue')
  queue = data.drafts
  who.textContent = `Reviewing as ${data.reviewer}`
  const waiting = queue.filter((d) => d.reviewable)
  const fixing = queue.filter((d) => !d.reviewable)
  const row = (d) =>
    h(
      'tr',
      {},
      h('td', {}, h('a', { href: `#/review/${encodeURIComponent(d.id)}` }, d.id)),
      h('td', {}, d.categoryId || ''),
      h('td', {}, d.difficulty || ''),
      h('td', {}, d.prompt),
      h('td', {}, d.reviewable ? '' : `Failed: ${d.failed.join(', ')}`),
    )
  const table = (caption, rows, extra) =>
    rows.length === 0
      ? h('p', { class: 'muted' }, `${caption}: none.`)
      : h(
          'table',
          {},
          h('caption', {}, `${caption} (${rows.length})`),
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              ...['Id', 'Category', 'Difficulty', 'Prompt', extra].map((t) =>
                h('th', { scope: 'col' }, t),
              ),
            ),
          ),
          h('tbody', {}, rows.map(row)),
        )
  show(
    'Queue',
    h('h1', {}, 'Review queue'),
    h(
      'p',
      { class: 'muted' },
      'Ordered by the largest gap to the launch quota. Open a question to review it.',
    ),
    table('Waiting for review', waiting, ''),
    h('h2', {}, 'Needs fixing'),
    h(
      'p',
      { class: 'muted' },
      'These have not passed content:verify. Fix them or run the command again.',
    ),
    table('Not reviewable', fixing, 'Blocking checks'),
  )
  if (waiting[0]) document.getElementById('main').querySelector('a')?.focus?.()
}

async function quotaView() {
  const q = await api('/api/quota')
  const diffs = ['easy', 'medium', 'hard']
  const cats = [...new Set(q.cells.map((c) => c.categoryId))]
  const cell = (c, d) => q.cells.find((x) => x.categoryId === c && x.difficulty === d)
  const pct = Math.min(100, Math.round((q.verified / q.gates.launch) * 100))
  show(
    'Quota',
    h('h1', {}, 'Quota'),
    h(
      'p',
      {},
      `${q.verified} verified. Closed beta needs ${q.gates.beta}; public launch needs ${q.gates.launch}.`,
    ),
    h(
      'div',
      { class: 'meter', role: 'img', 'aria-label': `${pct}% of the launch target` },
      (() => {
        const fill = h('span', {})
        fill.style.width = `${pct}%` // CSSOM assignment is allowed by the CSP; a style attribute is not
        return fill
      })(),
    ),
    h(
      'p',
      {},
      `Schedule horizon: ${q.scheduleHorizonDays} day${q.scheduleHorizonDays === 1 ? '' : 's'} of verified days from today (30 needed before launch).`,
    ),
    h(
      'table',
      {},
      h(
        'caption',
        {},
        `Verified per category and difficulty, against ${q.cells[0]?.target ?? 0} each`,
      ),
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          h('th', { scope: 'col' }, 'Category'),
          ...diffs.map((d) => h('th', { scope: 'col' }, d[0].toUpperCase() + d.slice(1))),
        ),
      ),
      h(
        'tbody',
        {},
        cats.map((c) =>
          h(
            'tr',
            {},
            h('th', { scope: 'row' }, cell(c, 'easy').label),
            ...diffs.map((d) =>
              h('td', { class: 'num' }, `${cell(c, d).verified} / ${cell(c, d).target}`),
            ),
          ),
        ),
      ),
    ),
  )
}

async function reviewView(id) {
  let data
  try {
    data = await api(`/api/draft/${encodeURIComponent(id)}`)
  } catch (e) {
    show(
      'Not found',
      h('h1', {}, 'Cannot open this draft'),
      h('p', { class: 'error', role: 'alert' }, e.message),
      h('a', { href: '#/queue' }, 'Back to the queue'),
    )
    return
  }
  const { draft: q, report, isEditOfPublished } = data
  const opened = Date.now()
  const seconds = () => Math.round((Date.now() - opened) / 1000)
  const reviewable =
    q.verification.approvalStatus === 'needs-review' && report && report.outcome === 'needs-review'
  const ticks = Object.fromEntries(CHECKS.map(([k]) => [k, false]))
  const msg = h('p', { class: 'error', role: 'alert' })
  const note = h('textarea', { id: 'note', rows: '3' })
  const approveBtn = h(
    'button',
    {
      class: 'primary',
      type: 'button',
      disabled: true,
      onclick: () => act('approve', { checklist: ticks, note: note.value }),
    },
    'Approve',
  )
  const refresh = () => {
    approveBtn.disabled = !reviewable || !CHECKS.every(([k]) => ticks[k])
  }
  const boxes = CHECKS.map(([k, label], i) => {
    const box = h('input', {
      type: 'checkbox',
      id: `c-${k}`,
      onchange: () => {
        ticks[k] = box.checked
        refresh()
      },
    })
    return h('label', { class: 'check', for: `c-${k}` }, box, h('span', {}, `${i + 1}. ${label}`))
  })

  async function act(kind, body) {
    msg.textContent = ''
    try {
      await api(`/api/draft/${encodeURIComponent(id)}/${kind}`, {
        ...body,
        reviewSeconds: seconds(),
      })
      const next = queue.filter((d) => d.id !== id && d.reviewable)[0]
      announce(
        kind === 'approve'
          ? 'Approved.'
          : kind === 'reject'
            ? 'Rejected.'
            : 'Sent back for changes.',
      )
      location.hash = next ? `#/review/${encodeURIComponent(next.id)}` : '#/queue'
      if (!next) await queueView()
    } catch (e) {
      msg.textContent = e.message
      msg.focus?.()
    }
  }
  const requestBtn = h(
    'button',
    { type: 'button', onclick: () => act('request-changes', { note: note.value }) },
    'Request changes',
  )
  const rejectBtn = h(
    'button',
    { type: 'button', onclick: () => act('reject', { reason: note.value }) },
    'Reject',
  )

  const answerRow = (a) =>
    h(
      'tr',
      {},
      h('td', { class: 'num' }, `#${a.rank}`),
      h('td', {}, a.canonical),
      h('td', {}, a.value || ''),
      h('td', {}, (a.aliases || []).join(', ')),
    )
  const answers = (list, caption) =>
    h(
      'table',
      {},
      h('caption', {}, caption),
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          ...['Rank', 'Answer', 'Value', 'Aliases'].map((t) => h('th', { scope: 'col' }, t)),
        ),
      ),
      h('tbody', {}, list.map(answerRow)),
    )
  const evidenceOf = (url) => report?.sourceEvidence.find((e) => e.url === url)
  const sources = h(
    'ul',
    { class: 'plain' },
    q.sources.map((s) => {
      const ev = evidenceOf(s.url)
      return h(
        'li',
        {},
        h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.title),
        ' ',
        h('span', { class: 'muted' }, ev ? `fetched: HTTP ${ev.status}` : 'not fetched'),
        ev?.archiveUrl
          ? [
              ' · ',
              h(
                'a',
                { href: ev.archiveUrl, target: '_blank', rel: 'noopener noreferrer' },
                'archive copy',
              ),
            ]
          : '',
      )
    }),
  )
  const checks = report
    ? h(
        'ul',
        { class: 'plain' },
        report.checks.map((c) =>
          h(
            'li',
            {},
            h('span', { class: `badge ${c.status}` }, STATUS[c.status]),
            ` ${c.id} ${c.name}`,
            c.blocking ? '' : h('span', { class: 'muted' }, ' (advisory)'),
            c.details.length
              ? h(
                  'ul',
                  { class: 'details' },
                  c.details.map((d) => h('li', {}, d)),
                )
              : '',
          ),
        ),
      )
    : h('p', { class: 'error' }, 'No automation report: run npm run content:verify first.')

  const json = h('textarea', { class: 'json', id: 'json', 'aria-label': 'Draft JSON' })
  json.value = JSON.stringify(q, null, 2)
  const saveBtn = h(
    'button',
    { type: 'button', onclick: () => act('edit', { json: json.value }) },
    'Save edit (needs verify again)',
  )

  show(
    q.id,
    h(
      'p',
      { class: 'eyebrow' },
      `${q.categoryId} · ${q.difficulty} · ${q.contentType} · version ${q.contentVersion}${q.provenance ? ` · ${q.provenance.origin}${q.provenance.model ? ` (${q.provenance.model})` : ''}` : ''}`,
    ),
    h('h1', {}, q.prompt),
    h('p', { class: 'muted' }, q.rankHint),
    isEditOfPublished
      ? h(
          'p',
          { class: 'banner' },
          'This is an edit of a published question: approving replaces the bank entry with the next version.',
        )
      : '',
    !reviewable
      ? h(
          'p',
          { class: 'banner', role: 'status' },
          'Not approvable yet: it has not passed content:verify (see the checks).',
        )
      : '',
    q.verification.notes || q.checklist.reviewerNote
      ? h(
          'p',
          { class: 'muted' },
          `Earlier note: ${q.checklist.reviewerNote || q.verification.notes}`,
        )
      : '',
    h(
      'div',
      { class: 'grid' },
      h(
        'div',
        {},
        h('h2', {}, `Ranking: ${q.ranking.metric}`),
        h(
          'p',
          { class: 'muted' },
          `${q.ranking.order === 'desc' ? 'Largest' : 'Smallest'} first · ${q.ranking.rankingEffectiveDate} · ${q.ranking.methodology}`,
        ),
        answers(q.answers, 'Top ten'),
        q.extraAnswers.length ? answers(q.extraAnswers, 'Just missed the top ten') : '',
        h('h2', {}, 'Explanation'),
        h('p', {}, q.explanation || 'None.'),
        h('h2', {}, 'Sources'),
        sources,
      ),
      h(
        'div',
        {},
        h('div', { class: 'panel' }, h('h2', { class: 'flush' }, 'Automation'), checks),
        h(
          'form',
          { class: 'panel mt', onsubmit: (e) => e.preventDefault() },
          h('h2', { class: 'flush' }, 'Your review'),
          boxes,
          h(
            'label',
            { for: 'note' },
            'Note (required to request changes or reject; say how you resolved any cross-check disagreement)',
          ),
          note,
          msg,
          h(
            'div',
            { class: 'actions' },
            approveBtn,
            requestBtn,
            rejectBtn,
            h('a', { href: '#/queue' }, 'Back to the queue'),
          ),
          h(
            'p',
            { class: 'muted' },
            'Keys: ',
            h('kbd', {}, '1'),
            '–',
            h('kbd', {}, '4'),
            ' tick · ',
            h('kbd', {}, 'A'),
            ' approve · ',
            h('kbd', {}, 'R'),
            ' request changes · ',
            h('kbd', {}, 'X'),
            ' reject',
          ),
        ),
        h(
          'details',
          { class: 'mt' },
          h('summary', {}, 'Edit JSON'),
          json,
          h('div', { class: 'actions' }, saveBtn),
        ),
      ),
    ),
  )
  window.onkeydown = (e) => {
    if (
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      (/^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement?.tagName) &&
        document.activeElement.type !== 'checkbox')
    )
      return
    const i = Number(e.key) - 1
    if (i >= 0 && i < CHECKS.length) {
      const box = document.getElementById(`c-${CHECKS[i][0]}`)
      box.checked = !box.checked
      ticks[CHECKS[i][0]] = box.checked
      refresh()
      e.preventDefault()
    } else if (e.key === 'a' && !approveBtn.disabled) approveBtn.click()
    else if (e.key === 'r') requestBtn.click()
    else if (e.key === 'x') rejectBtn.click()
  }
}

async function route() {
  window.onkeydown = null
  const hash = location.hash || '#/queue'
  try {
    if (hash.startsWith('#/review/')) await reviewView(decodeURIComponent(hash.slice(9)))
    else if (hash === '#/quota') await quotaView()
    else await queueView()
  } catch (e) {
    show(
      'Error',
      h('h1', {}, 'Something went wrong'),
      h('p', { class: 'error', role: 'alert' }, e.message),
    )
  }
}
window.addEventListener('hashchange', route)
route()
