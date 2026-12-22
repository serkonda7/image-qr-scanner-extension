type QrScanWindow = Window & { __qrScanCleanup?: () => void }

function show_notification(text: string, ok: boolean, srcUrl: string | null) {
	const win = window as QrScanWindow
	if (typeof win.__qrScanCleanup === 'function') {
		win.__qrScanCleanup()
	}

	const toast = document.createElement('div')
	toast.id = 'qr-scan-toast'
	toast.textContent = text
	toast.style.cssText = `
		position: fixed;
		z-index: 2147483647;
		max-width: 360px;
		padding: 10px 14px;
		border-radius: 8px;
		font-family: system-ui, sans-serif;
		font-size: 13px;
		line-height: 1.35;
		color: #fff;
		background: ${ok ? '#0f7b0f' : '#a03a00'};
		box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
		word-break: break-all;
		white-space: pre-wrap;
	`

	let positioned = false
	if (srcUrl) {
		const img = Array.from(document.images).find((el) => el.src === srcUrl)
		if (img) {
			const rect = img.getBoundingClientRect()
			const top = Math.max(16, Math.min(window.innerHeight - 80, rect.top + 8))
			const left = Math.max(16, Math.min(window.innerWidth - 380, rect.left + 8))

			toast.style.left = `${left}px`
			toast.style.top = `${top}px`
			positioned = true
		}
	}

	if (!positioned) {
		toast.style.right = '16px'
		toast.style.bottom = '16px'
	}

	const container = document.body ?? document.documentElement
	container.appendChild(toast)

	const cleanup = () => {
		toast.remove()
		window.removeEventListener('scroll', cleanup)
		if (win.__qrScanCleanup === cleanup) {
			win.__qrScanCleanup = undefined
		}
	}

	win.__qrScanCleanup = cleanup
	window.addEventListener('scroll', cleanup)
	// Keep successful copy visible longer so the user can see the value
	setTimeout(cleanup, ok ? 6000 : 3200)
}

export class Notifier {
	constructor(
		private tabId?: number,
		private imageUrl?: string,
	) {}

	async notifyCopied(value: string): Promise<void> {
		await this.showToast(`QR value copied to clipboard: ${value}`, true)
		// Also fire a system notification so the value is visible even if the toast is
		// obscured (PDF viewer), blocked or the tab is in background
		await this.showSystemNotification(value)
	}

	async notifyFailure(message: string): Promise<void> {
		if (!(await this.showToast(message, false))) {
			console.log(message)
		}
	}

	// Returns whether the toast could be injected into the tab.
	private async showToast(message: string, success: boolean): Promise<boolean> {
		if (!this.tabId) {
			return false
		}

		try {
			await chrome.scripting.executeScript({
				target: { tabId: this.tabId },
				func: show_notification,
				// `undefined` is not serializable and would make the injection throw
				args: [message, success, this.imageUrl ?? null],
			})
			return true
		} catch {
			return false
		}
	}

	private async showSystemNotification(value: string): Promise<void> {
		try {
			const id = await chrome.notifications.create({
				type: 'basic',
				iconUrl: 'img/icon.png',
				title: 'Value copied',
				message: value,
			})
			if (id) {
				setTimeout(() => {
					chrome.notifications.clear(id).catch(() => {})
				}, 15_000)
			}
		} catch {
			console.log(value)
		}
	}
}
