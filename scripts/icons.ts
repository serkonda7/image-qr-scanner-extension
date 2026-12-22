// Renders the extension icons to img/. Run after changing the design: bun run icons
import path from 'node:path'
import { chromium } from 'playwright'

type Spec = {
	file: string
	size: number
	unit: number
	core: number
	gap: number
	radius: number
	lens: { center: number; radius: number; ring: number; handle: number; end: number }
}

// Each size has its own whole-pixel geometry so edges stay sharp.
// unit: finder ring width and its inner spacing, core: finder center, gap: space between tiles,
// radius: finder corner radius,
// lens: magnifier center (x = y), outer radius, ring width, handle width and handle end (x = y)
const SPECS: Spec[] = [
	{
		file: 'icon-16.png',
		size: 16,
		unit: 1,
		core: 2,
		gap: 2,
		radius: 0,
		lens: { center: 11, radius: 3, ring: 1, handle: 1.5, end: 14.25 },
	},
	{
		file: 'icon-32.png',
		size: 32,
		unit: 2,
		core: 4,
		gap: 2,
		radius: 1,
		lens: { center: 22, radius: 6, ring: 1.5, handle: 3, end: 27 },
	},
	{
		file: 'icon-48.png',
		size: 48,
		unit: 3,
		core: 6,
		gap: 2,
		radius: 1.5,
		lens: { center: 33, radius: 9, ring: 2, handle: 4.5, end: 41 },
	},
	{
		file: 'icon.png',
		size: 128,
		unit: 6,
		core: 18,
		gap: 8,
		radius: 8,
		lens: { center: 88, radius: 27, ring: 6, handle: 12, end: 111 },
	},
]

function renderSvg({ size, unit, core, gap, radius, lens }: Spec): string {
	const tile = unit * 4 + core
	const near = (size - tile * 2 - gap) / 2
	const far = near + tile + gap

	const finder = (x: number, y: number) => `
		<rect x="${x + unit / 2}" y="${y + unit / 2}" width="${tile - unit}" height="${tile - unit}" rx="${radius}" fill="none" stroke="#fff" stroke-width="${unit}"/>
		<rect x="${x + unit * 2}" y="${y + unit * 2}" width="${core}" height="${core}" rx="${radius / 2}" fill="#fff"/>`

	// Fourth corner: a magnifier with a picture (sun and mountains) in its lens
	const inner = lens.radius - lens.ring / 2
	const neck = lens.center + lens.radius * Math.SQRT1_2
	const halo = Math.max(1, size / 32)
	// At 16px the lens is too small for a picture, a plain one reads better
	const picture =
		size > 16
			? '<circle cx="28" cy="13" r="5" fill="#fff"/><path d="M-2 42V33L14 17L25 29L30 24L44 36V42Z" fill="#0b3a8f"/>'
			: ''
	const magnifier = `
		<circle cx="${lens.center}" cy="${lens.center}" r="${lens.radius + halo}" fill="url(#bg)"/>
		<path d="M${neck} ${neck}L${lens.end} ${lens.end}" stroke="#fff" stroke-width="${lens.handle}" stroke-linecap="round"/>
		<svg x="${lens.center - inner}" y="${lens.center - inner}" width="${inner * 2}" height="${inner * 2}" viewBox="0 0 42 42">
			<clipPath id="lens"><circle cx="21" cy="21" r="21"/></clipPath>
			<g clip-path="url(#lens)">
				<rect width="42" height="42" fill="#ffc83d"/>
				${picture}
			</g>
		</svg>
		<circle cx="${lens.center}" cy="${lens.center}" r="${inner}" fill="none" stroke="#fff" stroke-width="${lens.ring}"/>`

	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" style="display:block">
		<linearGradient id="bg" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${size}"><stop stop-color="#2f86ff"/><stop offset="1" stop-color="#0f5be0"/></linearGradient>
		<rect width="${size}" height="${size}" rx="${size * 0.2}" fill="url(#bg)"/>
		${finder(near, near)}${finder(far, near)}${finder(near, far)}${magnifier}
	</svg>`
}

const browser = await chromium.launch()
const page = await browser.newPage()
for (const spec of SPECS) {
	await page.setViewportSize({ width: spec.size, height: spec.size })
	await page.setContent(`<body style="margin:0">${renderSvg(spec)}</body>`)
	await page.screenshot({ path: path.join('img', spec.file), omitBackground: true })
}
await browser.close()
