import { copyToClipboardInTab } from './copy'
import { Notifier } from './notify'
import { type QrRect, scan_qr_from_url } from './qr'

declare const __E2E_TEST__: boolean

const MENU_ID = 'scan-qr-code'

// Browser pages that block script injection
const RESTRICTED_URL_PREFIXES = ['chrome://', 'chrome-extension://', 'edge://', 'about:']

type RegionMessage = { type: 'qr-region-selected'; rect: QrRect; dpr: number }
// `dataUrl` is null if the selected file could not be read
type FileMessage = { type: 'qr-file-selected'; dataUrl: string | null }

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error)
}

function createContextMenu(): void {
	chrome.contextMenus.removeAll(() => {
		chrome.contextMenus.create({
			id: MENU_ID,
			title: 'Scan QR code',
			contexts: ['image', 'page'],
		})
	})
}

chrome.runtime.onInstalled.addListener(createContextMenu)

async function getContextSvgUrl(tabId: number | undefined): Promise<string | null> {
	if (!tabId) {
		return null
	}

	try {
		const response = await chrome.tabs.sendMessage(tabId, 'get-context-svg')
		return typeof response?.url === 'string' ? response.url : null
	} catch {
		return null
	}
}

// Run a scan, copy the detected value and report the outcome to the user.
async function scanAndReport(
	tabId: number | undefined,
	notifier: Notifier,
	scan: () => Promise<string | null>,
	notFoundMessage: string,
): Promise<void> {
	try {
		const qrValue = await scan()
		if (!qrValue) {
			await notifier.notifyFailure(notFoundMessage)
			return
		}

		const copyResult = await copyToClipboardInTab(tabId, qrValue)
		if (copyResult.ok) {
			await notifier.notifyCopied(qrValue)
		} else {
			await notifier.notifyFailure(`QR detected: ${qrValue}`)
		}
	} catch (error) {
		await notifier.notifyFailure(`QR scan failed: ${errorMessage(error)}`)
	}
}

async function handleScanRequest(
	info: chrome.contextMenus.OnClickData,
	tab?: chrome.tabs.Tab,
): Promise<void> {
	// Return if another menu item was clicked
	if (info.menuItemId !== MENU_ID) {
		return
	}

	const imageUrl = info.srcUrl ?? (await getContextSvgUrl(tab?.id))
	if (!imageUrl) {
		return
	}

	await scanAndReport(
		tab?.id,
		new Notifier(tab?.id, imageUrl),
		() => scan_qr_from_url(imageUrl),
		'No QR code detected in this image.',
	)
}

chrome.contextMenus.onClicked.addListener(handleScanRequest)

async function handleRegionScan(
	tabId: number,
	windowId: number,
	rect: QrRect,
	dpr: number,
): Promise<void> {
	await scanAndReport(
		tabId,
		new Notifier(tabId),
		async () => {
			const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
			return scan_qr_from_url(dataUrl, { rect, dpr })
		},
		'No QR code detected in selected region.',
	)
}

async function handleFileScan(tabId: number, dataUrl: string | null): Promise<void> {
	await scanAndReport(
		tabId,
		new Notifier(tabId),
		async () => {
			if (dataUrl === null) {
				throw new Error('The file could not be read or is too large.')
			}
			return scan_qr_from_url(dataUrl)
		},
		'No QR code detected in this image.',
	)
}

function isRegionMessage(message: unknown): message is RegionMessage {
	const candidate = message as Partial<RegionMessage> | null | undefined
	return (
		candidate?.type === 'qr-region-selected' &&
		Boolean(candidate.rect) &&
		typeof candidate.dpr === 'number'
	)
}

function isFileMessage(message: unknown): message is FileMessage {
	const candidate = message as Partial<FileMessage> | null | undefined
	return (
		candidate?.type === 'qr-file-selected' &&
		(candidate.dataUrl === null || Boolean(candidate.dataUrl?.startsWith('data:')))
	)
}

chrome.runtime.onMessage.addListener((message: unknown, sender) => {
	if (sender.tab?.id === undefined) {
		return
	}

	if (isFileMessage(message)) {
		void handleFileScan(sender.tab.id, message.dataUrl)
	} else if (isRegionMessage(message)) {
		void handleRegionScan(sender.tab.id, sender.tab.windowId, message.rect, message.dpr)
	}
})

chrome.action.onClicked.addListener(async (tab) => {
	if (!tab.id) {
		return
	}

	const notifier = new Notifier(tab.id)

	if (RESTRICTED_URL_PREFIXES.some((prefix) => tab.url?.startsWith(prefix))) {
		await notifier.notifyFailure('Cannot scan QR on this page.')
		return
	}

	try {
		await chrome.scripting.executeScript({
			target: { tabId: tab.id },
			files: ['overlay.js'],
		})
	} catch (error) {
		const hint = tab.url?.startsWith('file://')
			? ' Enable "Allow access to file URLs" for this extension in chrome://extensions.'
			: ''
		await notifier.notifyFailure(
			`Could not start region selector: ${errorMessage(error)}.${hint}`,
		)
	}
})

// E2E test hook: Playwright can invoke this from the extension service worker context.
// The native context menu is not supported in headless mode.
if (__E2E_TEST__) {
	;(globalThis as { __e2eScanQr?: typeof handleScanRequest }).__e2eScanQr = handleScanRequest
}
