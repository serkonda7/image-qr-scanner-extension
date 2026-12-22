// Injected on demand when the user clicks the extension action.
// Creates a full-viewport overlay that lets the user drag to select a
// rectangular region. The selected rect (in CSS pixels) is sent to the
// service worker for capture + QR scan. Works on normal pages and on
// locally opened PDFs rendered by Chrome's PDF viewer.
// Alternatively, a button lets the user pick a local image file to scan.

import type { QrRect } from './qr'

declare global {
	interface Window {
		__qrOverlayActive?: boolean
	}
}

// Formats that the service worker can decode with createImageBitmap (no SVG)
const IMAGE_TYPES = 'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif'

function readAsDataUrl(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(reader.result as string)
		reader.onerror = () => reject(reader.error)
		reader.readAsDataURL(file)
	})
}

async function sendImageFile(file: File): Promise<void> {
	try {
		const dataUrl = await readAsDataUrl(file)
		await chrome.runtime.sendMessage({ type: 'qr-file-selected', dataUrl })
	} catch {
		// Unreadable file or message above Chrome's size limit
		await chrome.runtime.sendMessage({ type: 'qr-file-selected', dataUrl: null })
	}
}

function startOverlay(): void {
	if (window.__qrOverlayActive) {
		return
	}
	window.__qrOverlayActive = true

	const overlay = document.createElement('div')
	overlay.id = 'qr-scan-overlay'
	overlay.style.cssText = `
		position: fixed;
		inset: 0;
		z-index: 2147483646;
		cursor: crosshair;
		background: rgba(0, 0, 0, 0.15);
		user-select: none;
	`

	const hint = document.createElement('div')
	hint.append('Drag to select area to scan  •  Esc to cancel')
	hint.style.cssText = `
		position: fixed;
		top: 12px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 2147483647;
		display: flex;
		align-items: center;
		gap: 12px;
		width: max-content;
		white-space: nowrap;
		padding: 8px 14px;
		border-radius: 8px;
		background: rgba(0, 0, 0, 0.78);
		color: #fff;
		font-family: system-ui, sans-serif;
		font-size: 13px;
		line-height: 1;
		pointer-events: none;
	`
	overlay.appendChild(hint)

	// Not attached to the page, so its click event cannot be cancelled by other handlers
	const fileInput = document.createElement('input')
	fileInput.type = 'file'
	fileInput.accept = IMAGE_TYPES
	fileInput.addEventListener('change', () => {
		const file = fileInput.files?.[0]
		if (file) {
			cleanup()
			void sendImageFile(file)
		}
	})

	const fileButton = document.createElement('button')
	fileButton.id = 'qr-scan-open-file'
	fileButton.type = 'button'
	fileButton.textContent = 'Open image file…'
	fileButton.style.cssText = `
		all: initial;
		white-space: nowrap;
		padding: 6px 10px;
		border-radius: 6px;
		background: #00699e;
		color: #fff;
		font-family: system-ui, sans-serif;
		font-size: 13px;
		line-height: 1;
		cursor: pointer;
		pointer-events: auto;
	`
	// Pressing the button must not start a region selection
	fileButton.addEventListener('mousedown', (event) => event.stopPropagation())
	fileButton.addEventListener('click', () => fileInput.click())
	hint.appendChild(fileButton)

	const selection = document.createElement('div')
	selection.style.cssText = `
		position: fixed;
		border: 2px dashed #00a8ff;
		background: rgba(0, 168, 255, 0.15);
		display: none;
		pointer-events: none;
	`
	overlay.appendChild(selection)

	let startX = 0
	let startY = 0
	let dragging = false

	function cleanup(): void {
		window.__qrOverlayActive = false
		document.removeEventListener('keydown', onKeyDown)
		overlay.remove()
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault()
			cleanup()
		}
	}
	document.addEventListener('keydown', onKeyDown)

	function getSelectedRect(event: MouseEvent): QrRect {
		return {
			x: Math.min(startX, event.clientX),
			y: Math.min(startY, event.clientY),
			width: Math.abs(event.clientX - startX),
			height: Math.abs(event.clientY - startY),
		}
	}

	function updateSelection(event: MouseEvent): void {
		const rect = getSelectedRect(event)
		selection.style.left = `${rect.x}px`
		selection.style.top = `${rect.y}px`
		selection.style.width = `${rect.width}px`
		selection.style.height = `${rect.height}px`
	}

	overlay.addEventListener('mousedown', (event) => {
		event.preventDefault()
		dragging = true
		startX = event.clientX
		startY = event.clientY
		selection.style.display = 'block'
		updateSelection(event)
	})

	overlay.addEventListener('mousemove', (event) => {
		if (dragging) {
			updateSelection(event)
		}
	})

	overlay.addEventListener('mouseup', (event) => {
		if (!dragging) {
			return
		}
		dragging = false

		const rect = getSelectedRect(event)
		cleanup()

		// Ignore tiny accidental clicks
		if (rect.width < 10 || rect.height < 10) {
			return
		}

		chrome.runtime.sendMessage({
			type: 'qr-region-selected',
			rect,
			dpr: window.devicePixelRatio || 1,
		})
	})

	// Click without drag should not trigger anything; mousedown/mouseup handles it
	overlay.addEventListener('click', (event) => {
		event.preventDefault()
	})

	document.documentElement.appendChild(overlay)
}

startOverlay()
