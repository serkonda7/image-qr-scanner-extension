// Bumps the manifest version, then commits, tags and pushes it: bun run release 0.4.0
import fs from 'node:fs'
import { $ } from 'bun'

const MANIFEST = 'manifest.json'

function fail(message: string): never {
	console.error(message)
	process.exit(1)
}

const version = process.argv[2] ?? ''
if (!/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(version)) {
	fail('Usage: bun run release <version>, for example 0.4.0')
}

const manifest = fs.readFileSync(MANIFEST, 'utf8')
const current: string = JSON.parse(manifest).version
if (Bun.semver.order(version, current) !== 1) {
	fail(`Version ${version} must be higher than the current ${current}`)
}

if ((await $`git branch --show-current`.text()).trim() !== 'main') {
	fail('Releases must be made from main')
}
if ((await $`git status --porcelain`.text()).trim() !== '') {
	fail('Commit or stash your changes first')
}

await $`git fetch origin main --tags`.quiet()
if ((await $`git rev-list --count HEAD..origin/main`.text()).trim() !== '0') {
	fail('main is behind origin/main, pull first')
}
if ((await $`git tag --list ${version}`.text()).trim() !== '') {
	fail(`Tag ${version} already exists`)
}

fs.writeFileSync(MANIFEST, manifest.replace(`"version": "${current}"`, `"version": "${version}"`))
await $`git commit -m ${version} ${MANIFEST}`
await $`git tag ${version}`

const push = await $`git push --atomic origin main ${version}`.nothrow()
if (push.exitCode !== 0) {
	fail(`Push failed. To retry: git push --atomic origin main ${version}`)
}
