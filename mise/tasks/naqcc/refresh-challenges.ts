#!/usr/bin/env -S node --experimental-strip-types
//[MISE] description="Refresh the NAQCC alphabet challenge feed from the club's announcements"
//[MISE] depends=["local-tasks-npm-install"]
//[USAGE] flag "--input <file>" help="Baseline feed path (defaults to docs/data/naqcc/v1/challenges.json)"
//[USAGE] flag "--output <file>" help="Output feed path (defaults to the baseline path)"

import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { refreshChallengeFeed } from '../../../scripts/lib/naqcc-challenges.ts'

const input = resolve(process.env.usage_input ?? 'docs/data/naqcc/v1/challenges.json')
const output = resolve(process.env.usage_output ?? input)
const existing = await readFile(input, 'utf8')
const feed = await refreshChallengeFeed(existing)
const content = `${JSON.stringify(feed, null, 2)}\n`
if (input === output && content === existing) {
  console.log(
    `NAQCC feed already has all ${feed.challenges.length} announced and retained editions.`,
  )
} else {
  const directory = dirname(output)
  await mkdir(directory, { recursive: true })
  const stage = await mkdtemp(join(directory, '.naqcc-challenges-'))
  try {
    const stagedFeed = join(stage, 'challenges.json')
    await writeFile(stagedFeed, content)
    await rename(stagedFeed, output)
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
  console.log(`Wrote ${feed.challenges.length} NAQCC challenge editions to ${output}.`)
}
