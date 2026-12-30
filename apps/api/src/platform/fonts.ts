import { fileURLToPath } from 'node:url'

/** Rubik, cut down to the letters the Scorecard uses. Same depth here and in dist/bin, as for the migrations. */
export const FONT_FILES = [500, 700, 800].map((weight) =>
  fileURLToPath(new URL(`../../fonts/rubik-${weight}.ttf`, import.meta.url)),
)
