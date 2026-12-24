-- Names are made up by the server and never typed (ADR-0031). Hand-written; replaces every name a player typed
-- before this with a made-up one. The old names are not kept. Never edit once applied; add a new migration.
-- The words are those of generateUsername (src/modules/identity/tokens.ts) on 2026-12-24.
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
  typed uuid;
BEGIN
  FOR typed IN
    SELECT player_id FROM player_profile
    WHERE username !~ ('^(' || array_to_string(adjectives, '|') || ')(' || array_to_string(nouns, '|') || ')[0-9]{2,4}$')
  LOOP
    LOOP
      BEGIN
        UPDATE player_profile
        SET username = adjectives[1 + floor(random() * cardinality(adjectives))::int]
              || nouns[1 + floor(random() * cardinality(nouns))::int]
              || (10 + floor(random() * 9990)::int)::text,
            updated_at = now()
        WHERE player_id = typed;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        -- Someone has that one: draw again.
      END;
    END LOOP;
  END LOOP;
END $$;
