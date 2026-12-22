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
