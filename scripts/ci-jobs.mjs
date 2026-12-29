/**
 * Which of CI's jobs a pull request needs, from the files it changes: `git diff --name-only … | node
 * scripts/ci-jobs.mjs`. `--all` names every job, as after a merge. The names are the jobs' in
 * .github/workflows/ci.yml, and scripts/check.sh runs each.
 *
 * It fails open: a file nothing here knows starts them all. When a check starts reading another folder,
 * add the folder to that job.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** No check reads these. */
const unread = /\.md$|^docs\/|^design\/|^\.agents\/|^\.claude\/|^LICENSE$|^\.gitignore$|^\.github\/(?!workflows\/ci\.yml$)/
/** The brain and both apps' builds ask these for the numbers and the licenses. */
const shared = String.raw`scripts\/(licences|release-numbers)\.`
const jobs = {
  types: new RegExp(`^(Web|Desktop|Mobile)/|^${shared}`),
  tests: new RegExp(`^Web/(?!e2e/)|^Integrations/|^scripts/fixtures/|^${shared}`),
  phone: new RegExp(`^Mobile/|^Web/(?!e2e/|tests/(?!fixtures/))|^${shared}`),
  screens: new RegExp(`^Web/(?!tests/)|^${shared}`),
  // Quick, and between them these read every folder.
  rest: /./,
  install: /^Mobile\/(?!src\/|test\/)|^Web\/artwork\/app-icon\//
}
/** The Mac's Swift, which only a Mac can check: .github/workflows/native.yml, after the merge. */
const swift = /^Desktop\/(helper|extensions)\/|^\.xcode-version$|^scripts\/xcode\.sh$/
/** What runs the checks. */
const runners = /^\.github\/workflows\/ci\.yml$|^scripts\/(check|low-priority|turn)\.sh$|^scripts\/ci-jobs\./
const known = /^(Web|Desktop|Mobile|Integrations|Services|scripts)\//

export function jobsFor(files) {
  const read = files.filter((file) => !unread.test(file))
  if (read.some((file) => runners.test(file) || !(known.test(file) || swift.test(file)))) return Object.keys(jobs)
  const checked = read.filter((file) => !swift.test(file))
  return Object.keys(jobs).filter((job) => checked.some((file) => jobs[job].test(file)))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = process.argv.includes('--all') ? null : readFileSync(0, 'utf8').split('\n').filter(Boolean)
  // No files at all is a diff that went wrong.
  console.log(JSON.stringify(files?.length ? jobsFor(files) : Object.keys(jobs)))
}
