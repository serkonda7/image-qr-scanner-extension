# Image QR Scanner Browser Extension
## How to use
1. Right-click any image
2. Click **Scan QR code**
3. If a QR code is detected, its value is copied to your clipboard

Or click the extension icon, then either:
- Drag to select an area of the page
- Click **Open image file…** to scan an image from your computer

## Permissions
| Permission                 | Why it is needed                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------ |
| `contextMenus`             | Add **Scan QR code** to the right-click menu                                         |
| `scripting`                | Show the area selector and result message on the page, and copy the value from there |
| `activeTab`                | Capture the visible part of the current tab when you select an area                  |
| `clipboardWrite`           | Copy the detected value to your clipboard                                            |
| `notifications`            | Show the copied value in a system notification                                       |
| `<all_urls>` (host access) | Load images from any site for scanning, and detect right-clicked SVGs                |

Scanning runs locally, see the [privacy policy](docs/privacy_policy.md).

## Development
- `bun run build`
- Open Chrome and go to `chrome://extensions`
- Enable **Developer mode**
- Click **Load unpacked**
- Select the `dist/` folder

### Release
1. Make sure all changes are on `main` and CI passes
2. Run `bun run release 0.4.0` with the new version

The script sets the version in `manifest.json`, commits, tags and pushes it. The tag starts the [CI workflow](.github/workflows/ci.yml), which:
1. Runs all checks, including that the tag matches the manifest version
2. Creates a GitHub release with generated notes and `image-qr-scanner.zip`
3. Uploads the zip to the [Chrome Web Store](https://chromewebstore.google.com/detail/image-qr-scanner/moeefnhmhiflglcmjnbnoeijpinjgoop) and submits it for review

The update goes live once Google approves it. New permissions may need a justification in the [Developer Dashboard](https://chrome.google.com/webstore/devconsole) first.

The store upload needs the repository variable `CWS_PUBLISHER_ID` and the secret `CWS_SERVICE_ACCOUNT_KEY` in the `chrome-web-store` environment. It is skipped if the variable is not set.
