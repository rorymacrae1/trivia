# Achievement icons: the brief

Rory approved the style on 30 December 2026 from the first four: Off the mark, Ten-pointer, Six for six and Warming up. Every later one follows it. They are drawn by hand, because no image tool was connected.

- **Subject:** one plain object per achievement, taken from its name. No faces of people, no brand marks.
- **Style:** a solid silhouette on a 96px grid, from y 4 to 91.5, cut into Tengle's ten strands (`--rung-10` at the top to `--rung-1`). Corners are rounded.
- **Not earned:** the same silhouette as a 3px outline in `--ink-500`. No lock, no "secret" version.
- **Background:** transparent, on the app's dark cards.
- **Output:** one path per icon in `apps/web/src/components/achievementIcons.ts`, drawn by `AchievementIcon`.
- **Sizes:** 40, 48 and 56px. It must be clear at 24px.

A new achievement needs a drawing: a test fails without one.
