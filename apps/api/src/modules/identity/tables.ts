import { sql } from 'drizzle-orm'
import {
  check,
  customType,
  index,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

// ADR-0011 identity tables (+ ADR-0013 §3 session transport columns). Grants are in the custom migration
// `identity_grants`. Instants come from the injected Clock, so no column defaults to now().

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' })
const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

export const player = pgTable(
  'player',
  {
    id: uuid('id').primaryKey(),
    kind: text('kind').notNull().default('guest'),
    // Reserved for account merge (ADR-0009 §5).
    mergedInto: uuid('merged_into'),
    createdAt: timestamptz('created_at').notNull(),
    lastSeenAt: timestamptz('last_seen_at').notNull(),
  },
  (t) => [
    check('player_kind_check', sql`${t.kind} in ('guest','registered')`),
    index('player_last_seen_at_idx').on(t.lastSeenAt),
  ],
)

export const playerSession = pgTable(
  'player_session',
  {
    id: uuid('id').primaryKey(),
    playerId: uuid('player_id')
      .notNull()
      .references(() => player.id, { onDelete: 'cascade' }),
    // HMAC-SHA-256(SESSION_TOKEN_PEPPER, token); the token itself is never stored.
    tokenHash: bytea('token_hash').notNull(),
    transport: text('transport').notNull().default('cookie'),
    client: text('client').notNull().default('web'),
    appVersion: text('app_version'),
    createdAt: timestamptz('created_at').notNull(),
    lastUsedAt: timestamptz('last_used_at').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
    revokedAt: timestamptz('revoked_at'),
  },
  (t) => [
    uniqueIndex('player_session_token_hash_key').on(t.tokenHash),
    index('player_session_player_id_idx').on(t.playerId),
    index('player_session_expires_at_idx').on(t.expiresAt),
    // Retention sweep of revoked sessions (ADR-0009 §7); revocation is rare, so the index stays small.
    index('player_session_revoked_at_idx')
      .on(t.revokedAt)
      .where(sql`${t.revokedAt} is not null`),
    check('player_session_token_hash_check', sql`octet_length(${t.tokenHash}) = 32`),
    check('player_session_transport_check', sql`${t.transport} in ('cookie','bearer')`),
    check('player_session_client_check', sql`${t.client} in ('web','ios','android')`),
    check('player_session_app_version_check', sql`length(${t.appVersion}) <= 32`),
    check('player_session_expiry_check', sql`${t.expiresAt} > ${t.createdAt}`),
  ],
)

export const playerProfile = pgTable(
  'player_profile',
  {
    playerId: uuid('player_id')
      .primaryKey()
      .references(() => player.id, { onDelete: 'cascade' }),
    // Shown in the main league, to strangers.
    username: text('username').notNull(),
    // Shown in private leagues (ADR-0042). Null: the same as `username`, until one of the two is changed.
    privateName: text('private_name'),
    playerCode: text('player_code').notNull(),
    avatarId: text('avatar_id').notNull().default('default'),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('player_profile_username_lower_key').on(sql`lower(${t.username})`),
    uniqueIndex('player_profile_private_name_lower_key').on(sql`lower(${t.privateName})`),
    uniqueIndex('player_profile_player_code_key').on(t.playerCode),
    check('player_profile_username_length_check', sql`length(${t.username}) between 3 and 20`),
    check(
      'player_profile_private_name_length_check',
      sql`length(${t.privateName}) between 3 and 20`,
    ),
    // 8 chars of Crockford base32 (no I, L, O, U).
    check('player_profile_player_code_check', sql`${t.playerCode} ~ '^[0-9A-HJKMNP-TV-Z]{8}$'`),
  ],
)

/** The name others see in private leagues (ADR-0042). */
export const shownPrivately = sql<string>`coalesce(${playerProfile.privateName}, ${playerProfile.username})`

/**
 * A typed name another player reported (ADR-0041), in lower case. Its owner got a made-up name and can't take this one
 * again. Who reported it is not kept.
 */
export const nameReport = pgTable(
  'name_report',
  {
    playerId: uuid('player_id')
      .notNull()
      .references(() => player.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: timestamptz('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.name] }),
    check('name_report_name_length_check', sql`length(${t.name}) between 3 and 20`),
  ],
)

/**
 * A login attached to a player (ADR-0009 §5, ADR-0019 §2). For Google and Apple, the provider's stable subject id and
 * nothing else: no email address, no name. For `email` the subject is the address itself, in lower case (ADR-0022 §3).
 * The player id never depends on it.
 */
export const account = pgTable(
  'account',
  {
    provider: text('provider').notNull(),
    providerSubject: text('provider_subject').notNull(),
    playerId: uuid('player_id')
      .notNull()
      .references(() => player.id, { onDelete: 'cascade' }),
    createdAt: timestamptz('created_at').notNull(),
    lastSignInAt: timestamptz('last_sign_in_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerSubject] }),
    uniqueIndex('account_player_id_provider_key').on(t.playerId, t.provider),
    check('account_provider_check', sql`${t.provider} in ('google','apple','email')`),
    check('account_subject_length_check', sql`length(${t.providerSubject}) between 1 and 255`),
  ],
)

/**
 * Sign-in codes sent by email (ADR-0022 §3). Not player data: a row exists before anyone has proved who they are. It
 * holds an address, so rows are deleted a day after they were made (`retention.email_codes`), the longest limit's window.
 */
export const emailCode = pgTable(
  'email_code',
  {
    id: uuid('id').primaryKey(),
    /** HMAC of the token in the asking browser's cookie. */
    tokenHash: bytea('token_hash').notNull(),
    /** HMAC of the row id and the code. */
    codeHash: bytea('code_hash').notNull(),
    email: text('email').notNull(),
    attempts: smallint('attempts').notNull().default(0),
    createdAt: timestamptz('created_at').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
    usedAt: timestamptz('used_at'),
  },
  (t) => [
    uniqueIndex('email_code_token_hash_key').on(t.tokenHash),
    index('email_code_email_created_at_idx').on(t.email, t.createdAt),
    index('email_code_created_at_idx').on(t.createdAt),
    check(
      'email_code_hashes_check',
      sql`octet_length(${t.tokenHash}) = 32 and octet_length(${t.codeHash}) = 32`,
    ),
    check('email_code_attempts_check', sql`${t.attempts} between 0 and 5`),
    check('email_code_email_length_check', sql`length(${t.email}) between 3 and 254`),
  ],
)
