import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ChoiceChip } from '../../components/ChoiceChip'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useOnline } from '../../hooks/useOnline'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { QUESTIONS_PER_ROUND, durationFor } from '@t10/domain'
import { formatDuration } from '../../lib/format'
import styles from './UnlimitedSetup.module.css'

const difficulties = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
  { id: 'mixed', label: 'Mixed' },
] as const

type DifficultyId = (typeof difficulties)[number]['id']

export function UnlimitedSetup() {
  useDocumentTitle('Unlimited · Tengle')
  const navigate = useNavigate()
  const app = useApp()
  const online = useOnline()
  const categoryLoad = useAsync(() => app.views.categories(), 'categories')
  const loadedCategories = categoryLoad.data
  // Until the list is in nothing is selected, so Start would only report "choose a category".
  const ready = loadedCategories !== undefined
  const categoriesFailed = categoryLoad.error !== undefined
  const categories = loadedCategories ?? []
  // Null until the player changes it: the first four categories, once the list has loaded.
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const selected = picked ?? new Set(categories.slice(0, 4).map((c) => c.id))
  const [difficulty, setDifficulty] = useState<DifficultyId>('mixed')
  const [relaxed, setRelaxed] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startFailed, setStartFailed] = useState(false)

  const all = categories.length > 0 && selected.size === categories.length
  const chosen = categories.filter((c) => selected.has(c.id)).map((c) => c.id)
  const pool = useAsync(
    () => app.views.countUnlimited({ categories: chosen, difficulty }),
    `${chosen.join(',')}|${difficulty}`,
  ).data
  const error =
    selected.size === 0
      ? 'Choose at least one category to start.'
      : pool !== undefined && pool < QUESTIONS_PER_ROUND
        ? difficulty === 'easy'
          ? 'Not enough easy questions in those categories. Add another category or change the difficulty.'
          : 'Not enough questions in those categories. Add another category.'
        : null

  const diffLabel = difficulties.find((d) => d.id === difficulty)?.label ?? ''
  const summary = `${selected.size} ${selected.size === 1 ? 'category' : 'categories'} · ${diffLabel} · 6 questions`
  const clock = formatDuration(durationFor(difficulty))

  const toggle = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }

  const start = async () => {
    setAttempted(true)
    if (error || starting) return
    // Disabled from here until we leave: a second press can't start twice, and the count may still be loading.
    setStarting(true)
    setStartFailed(false)
    try {
      const available = pool ?? (await app.views.countUnlimited({ categories: chosen, difficulty }))
      if (available < QUESTIONS_PER_ROUND) {
        setStarting(false)
        return
      }
      await app.rounds.discardUnlimited()
      const saved = await app.progress.loadSettings()
      await app.progress.saveSettings({
        ...saved,
        lastUnlimited: { categories: chosen, difficulty, relaxed },
      })
    } catch {
      // Offline or the server is unreachable: Start works again, with a note.
      setStartFailed(true)
      setStarting(false)
      return
    }
    const query = new URLSearchParams({ cats: chosen.join(',') })
    if (relaxed) query.set('relaxed', '1')
    navigate(`/play/unl-${difficulty}/intro?${query}`)
  }

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>Unlimited</h1>
        <p className={styles.intro}>
          Pick your categories and difficulty. Play as often as you like.
        </p>
      </header>

      <div className={styles.form}>
        <fieldset className={styles.group}>
          <legend className={styles.legend}>Categories</legend>
          <div className={styles.groupHead}>
            <p className={styles.helper} id="cat-helper">
              Choose at least one.
            </p>
            <Button
              variant="ghost"
              onClick={() => setPicked(all ? new Set() : new Set(categories.map((c) => c.id)))}
            >
              {all ? 'Clear all' : 'Select all'}
            </Button>
          </div>
          <div className={styles.chips}>
            {categories.map((c) => (
              <ChoiceChip
                key={c.id}
                label={c.label}
                category={c.id}
                checked={selected.has(c.id)}
                onChange={() => toggle(c.id)}
                aria-describedby="cat-helper"
              />
            ))}
          </div>
        </fieldset>

        <div className={styles.group} role="radiogroup" aria-labelledby="difficulty-label">
          <h2 className={styles.legend} id="difficulty-label">
            Difficulty
          </h2>
          <div className={styles.chips}>
            {difficulties.map((d) => (
              <ChoiceChip
                key={d.id}
                type="radio"
                name="difficulty"
                label={d.label}
                checked={difficulty === d.id}
                onChange={() => setDifficulty(d.id)}
                aria-describedby="difficulty-helper"
              />
            ))}
          </div>
          <p className={styles.helper} id="difficulty-helper">
            Every level is {clock}. Easy has easier questions, a second guess on each one and one
            help. Medium has one second guess and one reveal. Hard has no help, and a miss sets your
            score back to 0. Mixed has no extra rules.
          </p>
        </div>

        <div className={styles.relaxed}>
          <input
            id="relaxed"
            type="checkbox"
            className={styles.switch}
            checked={relaxed}
            onChange={(e) => setRelaxed(e.target.checked)}
            aria-describedby="relaxed-help"
          />
          <div>
            <label htmlFor="relaxed" className={styles.relaxedTitle}>
              Relaxed mode
            </label>
            <p className={styles.relaxedBody} id="relaxed-help">
              No clock. Same questions, same scoring.
            </p>
          </div>
        </div>
      </div>

      <Card as="aside" className={styles.dock} aria-label="Round summary">
        <p className={styles.summary} role="status">
          {summary}
          {relaxed ? ' · No clock' : ` · ${clock}`}
        </p>
        {!online ? null : categoriesFailed ? (
          <p className={styles.error} id="setup-error" role="alert">
            Couldn't load the categories. Check your connection.{' '}
            <Button variant="ghost" onClick={categoryLoad.reload}>
              Try again
            </Button>
          </p>
        ) : startFailed ? (
          <p className={styles.error} id="setup-error" role="alert">
            Couldn't start the round. Check your connection and try again.
          </p>
        ) : attempted && error ? (
          <p className={styles.error} id="setup-error" role="alert">
            {error}
          </p>
        ) : null}
        <Button
          size="lg"
          fullWidth
          onClick={start}
          needsConnection
          disabled={!ready || starting}
          aria-describedby={
            online && (categoriesFailed || startFailed || (attempted && error))
              ? 'setup-error'
              : undefined
          }
        >
          Start round
        </Button>
      </Card>
    </div>
  )
}
