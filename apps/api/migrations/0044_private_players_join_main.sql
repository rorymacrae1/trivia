-- Private league players join the main league too (ADR-0040, amendment of 2026-12-30). Hand-written. A name one of them
-- typed becomes their private name, and strangers in the main league see a made-up one (ADR-0042). Players already in
-- the main league keep their names. Never edit once applied; add a new migration.
-- The words are those of generateUsername (src/modules/identity/namePolicy.ts) on 2026-12-30.
DO $$
DECLARE
  adjectives text[] := array[
    'Brave', 'Bright', 'Calm', 'Clever', 'Cosmic', 'Daring', 'Eager', 'Gentle', 'Golden', 'Happy', 'Jolly',
    'Keen', 'Lively', 'Lucky', 'Mighty', 'Nimble', 'Plucky', 'Quick', 'Quiet', 'Rapid', 'Sharp', 'Shiny',
    'Smart', 'Snappy', 'Sunny', 'Swift', 'Witty', 'Zesty'
  ];
  nouns text[] := array[
    'Otter', 'Falcon', 'Badger', 'Comet', 'Dolphin', 'Fox', 'Gecko', 'Heron', 'Koala', 'Lynx', 'Magpie',
    'Meteor', 'Orca', 'Panda', 'Pebble', 'Penguin', 'Puffin', 'Quokka', 'Raven', 'Robin', 'Rocket', 'Walrus',
    'Wombat', 'Yak', 'Zebra'
  ];
  joining uuid;
BEGIN
  FOR joining IN
    SELECT DISTINCT m.player_id FROM private_league_member m
    WHERE NOT EXISTS (SELECT 1 FROM league_player l WHERE l.player_id = m.player_id)
  LOOP
    WHILE EXISTS (
      SELECT 1 FROM player_profile WHERE player_id = joining
        AND username !~ ('^(' || array_to_string(adjectives, '|') || ')(' || array_to_string(nouns, '|') || ')[0-9]{2,4}$')
    ) LOOP
      BEGIN
        UPDATE player_profile
        SET private_name = coalesce(private_name, username),
            username = adjectives[1 + floor(random() * cardinality(adjectives))::int]
              || nouns[1 + floor(random() * cardinality(nouns))::int]
              || (10 + floor(random() * 9990)::int)::text,
            updated_at = now()
        WHERE player_id = joining;
      EXCEPTION WHEN unique_violation THEN
        -- Someone has that one: draw again.
      END;
    END LOOP;
    INSERT INTO league_player (player_id, joined_date, created_at, updated_at)
    VALUES (joining, (now() AT TIME ZONE 'Europe/London')::date, now(), now())
    ON CONFLICT DO NOTHING;
  END LOOP;
END $$;
