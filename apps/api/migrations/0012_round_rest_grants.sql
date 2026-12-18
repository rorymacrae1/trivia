-- ADR-0010 §3a: a CONTINUE (or any action ending a rest) moves the deadline by the credited rest. The CHECKs on
-- round (ends_at = started_at + duration_ms + paused_ms, paused_ms ≤ 90 s) bound what t10_app can write.
GRANT UPDATE ("ends_at", "paused_at", "paused_ms") ON "round" TO t10_app;
