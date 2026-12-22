import { afterAll, beforeAll, expect, test } from 'bun:test'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { type BrowserContext, chromium, type Worker } from 'playwright'

let context: BrowserContext
let sw: Worker
let profileDir: string
let server: ReturnType<typeof Bun.serve>

const EXT_PATH = path.resolve(import.meta.dir, '..', 'dist')
const qr_file = path.join(import.meta.dir, 'qr_webstore.png')
const no_qr_file = path.join(import.meta.dir, 'no_qr.png')
const svg_fixture_file = path.join(import.meta.dir, 'svg_element.html')
const svg_fixture_markup = await Bun.file(svg_fixture_file).text()

const test_server_options = {
	port: 0,
	routes: {
		'/qr.png': new Response(await Bun.file(qr_file).bytes()),
		'/no_qr.png': new Response(await Bun.file(no_qr_file).bytes()),
		'/': async () => {
			return new Response(
				`<!doctype html><html><body>
				<img id="qr" src="http://localhost:${server.port}/qr.png" />
				${svg_fixture_markup}
				</body></html>`,
				{ headers: { 'content-type': 'text/html' } },
			)
		},
	},
	fetch(_req: Request) {
		return new Response('not found', { status: 404 })
	},
} as Bun.Serve.Options<never, never>

async function waitForServiceWorker(ctx: BrowserContext): Promise<Worker> {
	const existing = ctx.serviceWorkers()
	if (existing.length > 0) {
		return existing[0]
	}
	return ctx.waitForEvent('serviceworker', { timeout: 15000 })
}

async function getServerTabId(worker: Worker): Promise<number> {
	const tabQueryUrl = `http://localhost:${server.port}/`
	return worker.evaluate(`
		(async () => {
			const tabs = await chrome.tabs.query({ url: ${JSON.stringify(tabQueryUrl)} })
			if (tabs.length === 0) {
				throw new Error('No tab with URL: ' + ${JSON.stringify(tabQueryUrl)})
			}
			return tabs[0].id
		})()
	`)
}

async function triggerScanFromContextMenu(
	worker: Worker,
	tabId: number,
	srcUrl: string | undefined,
	tabUrl: string,
) {
	await worker.evaluate(`
		(async () => {
			const run = globalThis.__e2eScanQr;
			if (typeof run !== 'function') {
				throw new Error('__e2eScanQr test hook is unavailable');
			}
			await run(
				{ menuItemId: 'scan-qr-code', srcUrl: ${JSON.stringify(srcUrl)} },
				{ id: ${JSON.stringify(tabId)}, url: ${JSON.stringify(tabUrl)}, active: true, windowId: 1, index: 0 }
			);
		})()
	`)
}

beforeAll(async () => {
	// Serve the QR image over HTTP so the service worker can fetch it
	server = Bun.serve(test_server_options)

	// Extensions require a real user-data-dir and cannot run in headless shell
	profileDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qr-e2e-profile-'))

	// Launch Chrome with the built extension loaded
	context = await chromium.launchPersistentContext(profileDir, {
		channel: 'chromium',
		args: [`--disable-extensions-except=${EXT_PATH}`, `--load-extension=${EXT_PATH}`],
	})

	sw = await waitForServiceWorker(context)
})

afterAll(async () => {
	await context?.close()
	server?.stop(true)
	await fs.rm(profileDir, { recursive: true, force: true })
})

const EXPECTED_QR_VALUE =
	'https://chromewebstore.google.com/detail/image-qr-scanner/moeefnhmhiflglcmjnbnoeijpinjgoop'
const EXPECTED_SVG_VALUE = '0123456789ABCDEF'

test('scans valid QR code, shows toast, copies value', async () => {
	const page = await context.newPage()

	try {
		const origin = `http://localhost:${server.port}`
		await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
		await page.goto(`${origin}/`)
		await page.waitForSelector('#qr')
		const qrImageUrl = `${origin}/qr.png`
		const tabId = await getServerTabId(sw)
		await triggerScanFromContextMenu(sw, tabId, qrImageUrl, `${origin}/`)

		// The extension injects a toast div into the active tab
		const toast = await page.waitForSelector('#qr-scan-toast', { timeout: 5000 })
		const text = await toast.textContent()
		expect(text).toMatch(/QR (value copied|detected)/)

		const clipboard = await page.evaluate(() => navigator.clipboard.readText())
		expect(clipboard).toBe(EXPECTED_QR_VALUE)
	} finally {
		await page.close()
	}
})

test('scans QR code from an inline SVG element', async () => {
	const page = await context.newPage()

	try {
		const origin = `http://localhost:${server.port}`
		await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
		await page.goto(`${origin}/`)
		await page.waitForSelector('svg')
		await page.click('svg', { button: 'right' })
		const tabId = await getServerTabId(sw)
		await triggerScanFromContextMenu(sw, tabId, undefined, `${origin}/`)

		const toast = await page.waitForSelector('#qr-scan-toast', { timeout: 5000 })
		expect(await toast.textContent()).toMatch(/QR (value copied|detected)/)
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(EXPECTED_SVG_VALUE)
	} finally {
		await page.close()
	}
})

test('shows "no QR code" message for plain image', async () => {
	const page = await context.newPage()

	try {
		// Serve a solid-colour PNG that contains no QR code
		await page.goto(`http://localhost:${server.port}/`)
		const tabId = await getServerTabId(sw)
		const plainUrl = `http://localhost:${server.port}/no_qr.png`
		await triggerScanFromContextMenu(sw, tabId, plainUrl, `http://localhost:${server.port}/`)

		const toast = await page.waitForSelector('#qr-scan-toast', { timeout: 5000 })
		const text = await toast.textContent()
		expect(text).toBe('No QR code detected in this image.')
	} finally {
		await page.close()
	}
})

test('scans QR code from a region selected with the overlay', async () => {
	const page = await context.newPage()

	try {
		const origin = `http://localhost:${server.port}`
		await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
		await page.goto(`${origin}/`)
		await page.evaluate(() => navigator.clipboard.writeText(''))
		const box = await page.locator('#qr').boundingBox()
		if (!box) {
			throw new Error('QR image is not visible')
		}

		// Same injection as the toolbar button, which Playwright cannot click
		const tabId = await getServerTabId(sw)
		await sw.evaluate(`
			chrome.scripting.executeScript({ target: { tabId: ${tabId} }, files: ['overlay.js'] })
		`)
		await page.waitForSelector('#qr-scan-overlay')
		await page.mouse.move(box.x, box.y)
		await page.mouse.down()
		await page.mouse.move(box.x + box.width, box.y + box.height)
		await page.mouse.up()

		const toast = await page.waitForSelector('#qr-scan-toast', { timeout: 5000 })
		expect(await toast.textContent()).toMatch(/QR (value copied|detected)/)
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(EXPECTED_QR_VALUE)
		expect(await page.locator('#qr-scan-overlay').count()).toBe(0)
	} finally {
		await page.close()
	}
})

test.each([
	['copies the value of a QR code', qr_file, /QR (value copied|detected)/, EXPECTED_QR_VALUE],
	['reports a missing QR code', no_qr_file, /^No QR code detected in this image\.$/, ''],
	['reports an undecodable file', svg_fixture_file, /^QR scan failed: /, ''],
])('local image file: %s', async (_name, file, expectedToast, expectedClipboard) => {
	const page = await context.newPage()

	try {
		const origin = `http://localhost:${server.port}`
		await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
		await page.goto(`${origin}/`)
		await page.evaluate(() => navigator.clipboard.writeText(''))

		const tabId = await getServerTabId(sw)
		await sw.evaluate(`
			chrome.scripting.executeScript({ target: { tabId: ${tabId} }, files: ['overlay.js'] })
		`)
		const [chooser] = await Promise.all([
			page.waitForEvent('filechooser'),
			page.click('#qr-scan-open-file'),
		])
		await chooser.setFiles(file)

		const toast = await page.waitForSelector('#qr-scan-toast', { timeout: 5000 })
		expect(await toast.textContent()).toMatch(expectedToast)
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expectedClipboard)
		expect(await page.locator('#qr-scan-overlay').count()).toBe(0)
	} finally {
		await page.close()
	}
})
