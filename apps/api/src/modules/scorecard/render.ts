import { renderAsync } from '@resvg/resvg-js'
import { SCORECARD_MARK as MARK, type ScorecardDrawing, type ScorecardShape } from '@t10/domain'
import { FONT_FILES } from '../../platform/fonts'

const ANCHOR = { left: 'start', center: 'middle', right: 'end' } as const

/** Every value comes from `drawScorecard`, which takes numbers and fixed words only, so nothing needs escaping. */
function svgShape(s: ScorecardShape): string {
  if (s.kind === 'rect')
    return `<rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" rx="${s.radius}" fill="${s.fill}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="4"` : ''}/>`
  if (s.kind === 'text')
    return `<text x="${s.x}" y="${s.y}" font-size="${s.size}" font-weight="${s.weight}" fill="${s.fill}" text-anchor="${ANCHOR[s.align]}">${s.text}</text>`
  const bars = MARK.bars
    .map((b) => `<path fill="${b.fill}" d="M0 ${b.y}h${MARK.size}v${MARK.barHeight}H0z"/>`)
    .join('')
  return `<clipPath id="mark"><rect width="${MARK.size}" height="${MARK.size}" rx="${MARK.radius}"/></clipPath><g transform="translate(${s.x} ${s.y}) scale(${s.size / MARK.size})"><g clip-path="url(#mark)"><path fill="${MARK.ground}" d="M0 0h${MARK.size}v${MARK.size}H0z"/>${bars}<path fill="${MARK.letterFill}" d="${MARK.letter}"/></g></g>`
}

export async function renderPng({ width, height, shapes }: ScorecardDrawing): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="Rubik">${shapes.map(svgShape).join('')}</svg>`
  const image = await renderAsync(svg, {
    font: { loadSystemFonts: false, fontFiles: FONT_FILES, defaultFontFamily: 'Rubik' },
  })
  return image.asPng()
}
