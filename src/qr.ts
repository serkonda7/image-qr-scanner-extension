import jsQR from 'jsqr'

// Cap maximum dimension so huge photos don't allocate huge ImageData buffers.
// QR codes stay scannable well below this.
const MAX_DIMENSION = 1024

export type QrRect = { x: number; y: number; width: number; height: number }

async function fetch_bitmap(url: string): Promise<ImageBitmap> {
	const response = await fetch(url)
	if (!response.ok) {
		throw new Error(`Image download failed (${response.status})`)
	}
	return createImageBitmap(await response.blob())
}

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(value, max))
}

// Convert a CSS pixel rect to bitmap pixels, limited to the bitmap and at least 1x1.
function to_bitmap_rect(bitmap: ImageBitmap, rect: QrRect, dpr: number): QrRect {
	const x = clamp(Math.round(rect.x * dpr), 0, bitmap.width - 1)
	const y = clamp(Math.round(rect.y * dpr), 0, bitmap.height - 1)
	const right = clamp(Math.round((rect.x + rect.width) * dpr), x + 1, bitmap.width)
	const bottom = clamp(Math.round((rect.y + rect.height) * dpr), y + 1, bitmap.height)
	return { x, y, width: right - x, height: bottom - y }
}

// Crop and downscale in a single draw.
function read_image_data(bitmap: ImageBitmap, source: QrRect): ImageData {
	const scale = Math.min(1, MAX_DIMENSION / Math.max(source.width, source.height))
	const width = Math.max(1, Math.round(source.width * scale))
	const height = Math.max(1, Math.round(source.height * scale))

	// The pixels are read back right away, so keep the canvas on the CPU
	const canvas = new OffscreenCanvas(width, height)
	const context = canvas.getContext('2d', { willReadFrequently: true })
	if (!context) {
		throw new Error('Canvas context unavailable')
	}

	context.drawImage(bitmap, source.x, source.y, source.width, source.height, 0, 0, width, height)
	return context.getImageData(0, 0, width, height)
}

// Scan an image from a regular or data URL, optionally limited to a region in CSS pixels.
export async function scan_qr_from_url(
	url: string,
	region?: { rect: QrRect; dpr: number },
): Promise<string | null> {
	const bitmap = await fetch_bitmap(url)
	let imageData: ImageData

	try {
		const source = region
			? to_bitmap_rect(bitmap, region.rect, region.dpr)
			: { x: 0, y: 0, width: bitmap.width, height: bitmap.height }
		imageData = read_image_data(bitmap, source)
	} finally {
		// Release the full-size image before the slow decoding step
		bitmap.close()
	}

	const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
		inversionAttempts: 'attemptBoth',
	})
	return decoded?.data ?? null
}
