import {
  DAY1,
  answerStep,
  currentQuestion,
  expect,
  input,
  nearAnswer,
  openAt,
  scoreOf,
  startDaily,
  test,
} from './fixtures'

test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

test('the first Enter fills in the full answer and the second scores it (ADR-0033)', async ({
  page,
}) => {
  await openAt(page, DAY1, '/')
  await startDaily(page, 'Easy')
  let near = nearAnswer(await currentQuestion(page))
  for (let n = 1; !near && n < 6; n++) {
    await answerStep(page, 'skip')
    await expect(page.getByText(`Question ${n + 1} of 6`, { exact: true })).toBeVisible()
    near = nearAnswer(await currentQuestion(page))
  }
  if (!near) throw new Error('no question in this Daily has an answer to type the wrong way round')

  await input(page).fill(near.typed)
  await input(page).press('Enter')
  await expect(page.getByText('Did you mean?')).toBeVisible()
  await expect(input(page)).toHaveValue(near.full)
  await expect(input(page)).toBeFocused()
  expect(await scoreOf(page)).toBe(0)

  // Past the guard against a double tap.
  await page.clock.runFor(1000)
  await input(page).press('Enter')
  await page.getByRole('button', { name: 'Continue' }).click()
  expect(await scoreOf(page)).toBe(near.rank)
})
