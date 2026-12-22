// Uploads a packed zip to the Chrome Web Store and submits it for review.
// Usage: bun run scripts/publish.ts <zip>, or --check to only test the credentials
// API reference: https://developer.chrome.com/docs/webstore/using-api
import { createSign } from 'node:crypto'
import fs from 'node:fs'

const EXTENSION_ID = 'moeefnhmhiflglcmjnbnoeijpinjgoop'
const API = 'https://chromewebstore.googleapis.com'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/chromewebstore'
const POLL_INTERVAL_MS = 5_000
const POLL_ATTEMPTS = 60

function requireEnv(name: string): string {
	const value = process.env[name]
	if (!value) {
		throw new Error(`Missing environment variable ${name}`)
	}
	return value
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
	const response = await fetch(url, init)
	const body = await response.text()
	if (!response.ok) {
		throw new Error(`${new URL(url).pathname} failed with ${response.status}: ${body}`)
	}
	return JSON.parse(body) as T
}

// Exchanges the service account key for a short-lived access token
async function getAccessToken(): Promise<string> {
	const key = JSON.parse(requireEnv('CWS_SERVICE_ACCOUNT_KEY'))
	const now = Math.floor(Date.now() / 1000)
	const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
	const claims = {
		iss: key.client_email,
		scope: SCOPE,
		aud: TOKEN_URL,
		iat: now,
		exp: now + 3600,
	}
	const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(claims)}`
	const signature = createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url')

	const { access_token } = await request<{ access_token: string }>(TOKEN_URL, {
		method: 'POST',
		body: new URLSearchParams({
			grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
			assertion: `${unsigned}.${signature}`,
		}),
	})
	return access_token
}

const arg = process.argv[2]
if (!arg) {
	throw new Error('Usage: bun run scripts/publish.ts <zip> | --check')
}

const item = `publishers/${requireEnv('CWS_PUBLISHER_ID')}/items/${EXTENSION_ID}`
const headers = { Authorization: `Bearer ${await getAccessToken()}` }
const fetchStatus = () =>
	request<{ lastAsyncUploadState?: string }>(`${API}/v2/${item}:fetchStatus`, { headers })

if (arg === '--check') {
	console.log(await fetchStatus())
	console.log('Credentials work')
	process.exit(0)
}

const upload = await request<{ uploadState?: string }>(`${API}/upload/v2/${item}:upload`, {
	method: 'POST',
	headers: { ...headers, 'Content-Type': 'application/zip' },
	body: fs.readFileSync(arg),
})

let state = upload.uploadState
for (let i = 0; state === 'IN_PROGRESS' && i < POLL_ATTEMPTS; i++) {
	await Bun.sleep(POLL_INTERVAL_MS)
	state = (await fetchStatus()).lastAsyncUploadState
}
if (state !== 'SUCCEEDED') {
	throw new Error(`Upload did not succeed (${state}): ${JSON.stringify(upload)}`)
}
console.log('Uploaded')

const submission = await request<{ state?: string }>(`${API}/v2/${item}:publish`, {
	method: 'POST',
	headers: { ...headers, 'Content-Type': 'application/json' },
	body: '{}',
})
console.log('Submitted:', submission)
