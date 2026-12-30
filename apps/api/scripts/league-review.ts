import { decideReview, heldWeeks } from '../src/modules/leagues'
import { ConfigError, loadConfig } from '../src/platform/config'
import { createDatabase } from '../src/platform/db'

// ADR-0024 §3: league scores held for a person to look at.
//   npm run leagues:review                                  list them
//   npm run leagues:review -- clear <player code> <week>    the score counts, with the move up it earned
//   npm run leagues:review -- uphold <player code> <week>   the score doesn't count
// Runs as DATABASE_URL (t10_app).
const USAGE =
  'Usage: leagues:review [clear|uphold <player code> <Monday of the week, like 2026-12-28>]'
const WHY = {
  fast_answers: 'answered faster than a person could, four or more times in a round',
  near_perfect: 'scored 170 or more out of 180 in a day',
  sudden_jump: 'scored at least twice their usual average',
}

let config
try {
  config = loadConfig(process.env)
} catch (err) {
  console.error(err instanceof ConfigError ? err.message : err)
  process.exit(1)
}
if (!config.DATABASE_URL) {
  console.error('DATABASE_URL is required. See apps/api/.env.example.')
  process.exit(1)
}
const [action, code, week] = process.argv.slice(2)
const decision =
  action === 'clear' ? ('cleared' as const) : action === 'uphold' ? ('upheld' as const) : null
if (action !== undefined && !(decision && code && /^\d{4}-\d{2}-\d{2}$/.test(week ?? ''))) {
  console.error(USAGE)
  process.exit(1)
}

const { pool, db } = createDatabase({ url: config.DATABASE_URL, poolMax: 1 })
let exitCode = 0
try {
  if (decision && code && week) {
    const found = await decideReview(
      db,
      code.toUpperCase(),
      week,
      decision,
      Date.now(),
      config.LEAGUE_TIERS_OPEN,
    )
    console.log(found ? `Done: ${decision}.` : 'Nothing is held for that player and week.')
    if (!found) exitCode = 1
  } else {
    const held = await heldWeeks(db)
    if (held.length === 0) console.log('No league scores are waiting for review.')
    for (const h of held) {
      console.log(
        `${h.playerCode} ${h.week}  ${h.username}, #${h.rank} in ${h.tier}, ${h.points} points`,
      )
      for (const r of h.reasons) console.log(`  - ${WHY[r]}`)
    }
    if (held.length > 0) console.log(`\n${USAGE}`)
  }
} catch (err) {
  exitCode = 1
  console.error(err)
} finally {
  await pool.end()
}
process.exit(exitCode)
