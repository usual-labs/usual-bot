/** Back Up and Restore in demo mode: a Bot saved to one file, then made again from it as a new Bot. */
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })

test('backs up a Bot and restores the file as a new Bot', async ({ page }, testInfo) => {
  await page.goto('/g/demo-work/c/ops/profile')
  const profile = page.getByRole('complementary', { name: 'Ops’s Profile' })
  const downloading = page.waitForEvent('download')
  await profile.getByRole('button', { name: 'Back Up…' }).click()
  await expect(profile.getByText('Making a backup…')).toBeVisible()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/^Ops backup \d{4}-\d{2}-\d{2}\.tar\.gz$/u)
  await expect(profile.getByText(`Downloaded “${download.suggestedFilename()}”.`)).toBeVisible()
  const saved = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(saved)

  await page.getByRole('button', { name: 'New Bot or Room' }).click()
  await page.getByRole('menuitem', { name: /New Bot/ }).click()
  const choosing = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Restore from a Backup…' }).click()
  await (await choosing).setFiles(saved)
  const restore = page.getByRole('dialog', { name: 'Restore Bot' })
  // Ops is taken, so the name it suggests is the next one free.
  await expect(restore.getByRole('textbox', { name: 'Name' })).toHaveValue('Ops 2')
  await restore.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(restore.getByText('Ops 2 is restored. Backups leave out keys, so add any it needs in Hermes.')).toBeVisible()
  await restore.getByRole('button', { name: 'Open Chat' }).click()
  await expect(page).toHaveURL(/\/c\/ops-2(\/|$)/u)
})
