# Chrome Web Store listing, version 1.4.6

Paste each block into the Developer Dashboard. The store takes the name and the summary from
`manifest.base.json`, so those two blocks are already in the build.

## Store listing tab

### Name (from the manifest, 75 characters at most)

```
Vibesearch
```

### Summary (from the manifest, 132 characters at most)

```
Local-first search for tabs, bookmarks, screenshots, and saved pages, with on-device semantic AI and OCR.
```

### Category and language

Category: Productivity. Language: English.

### Description

```
Vibesearch saves what you find on the web and finds it again when you only remember the idea.

Save the current tab with Ctrl+Shift+S. Right-click to save a link, an image, a video, a quote or the whole page. Take a screenshot of the page, or drag a box to capture one part of it. Vibesearch reads the text in your screenshots and images on your computer, so you can search that text too.

Search the way you remember. Type "that blue chair from the Danish shop" and Vibesearch matches the meaning, not only the words. It also catches typos and words that sound alike, and puts every match in one ranked list. Filters narrow the list by space, site, source, tag, folder, author or date.

WHAT YOU CAN DO
• Save tabs, links, images, videos, quotes, pages and screenshots.
• Save every tab in a window at once, and close them after if you want.
• Keep an offline copy of a whole page.
• Search by meaning, by keyword or by the text inside images.
• Sort saves into spaces, folders and tab groups. Add tags and favorites.
• Lock a space with a password. It locks again after 5 minutes by default.
• Import your browser bookmarks and your GitHub stars. When you change a bookmark in the browser, Vibesearch updates it too.
• Import your X bookmarks, Reddit saved posts and Instagram saved posts from the accounts you use in this browser.
• Share a space, a folder or a few saves as a link. Add a PIN if you want, and revoke the link at any time.
• Back up to a file or to your own Google Drive. Export a readable list to Notion.
• Select many saves and delete them at once. Deleted saves wait in the Bin for 30 days.

YOUR DATA
You do not need an account. Your library, the search index and the AI model stay in your browser. Search runs on your computer, so Vibesearch never sees what you search for.

Some features send data off your computer:
• When you save a link, the Vibesearch preview service gets its URL to fetch the title and image.
• Saved images and screenshots go to Vibesearch storage, so a cleared cache does not lose them.
• If you sign in and turn on sync, your saves go to your Vibesearch account and appear in the web and mobile apps. Sync goes one way. Changes on the web or your phone never overwrite this library.
• Sharing, Google Drive backup, Notion export and social imports run only when you start them.

Vibesearch shows no ads, runs no third-party analytics and does not sell your data.

PRICE
The extension is free on your computer. Free sync backs up 100 saves, and Pro backs up your whole library. AI credits pay for cloud AI that reads posts, images and video. Saving and keyword search never use credits. You can also let your own AI agent process your imports through the Vibesearch MCP server.

Privacy policy: https://vibesearch.app/privacy
Help and feedback: hello@vibesearch.app
```

### Links

- Official URL: `https://vibesearch.app` (verify the domain in Google Search Console first).
- Homepage URL: `https://vibesearch.app/extension`
- Support URL: `mailto:hello@vibesearch.app` (or a support page, if you make one)

### Images

| Asset | Size | Source |
| --- | --- | --- |
| Store icon | 128×128 PNG | `public/favicon_squared-128.png` (in the build) |
| Screenshots, 1 to 5 | 1280×800 PNG or JPEG | `release/store-assets/` |
| Small promo tile (optional) | 440×280 PNG or JPEG | not made yet |

## Privacy practices tab

### Single purpose

```
Vibesearch saves items from the web (tabs, links, images, pages and screenshots) into a personal library and helps the user find them again with search.
```

### Permission justifications

| Permission | Justification |
| --- | --- |
| `storage` | Keeps the user's settings and app state in the browser. |
| `unlimitedStorage` | Keeps the user's library, the search index and the on-device AI models in the browser. A large library is bigger than the default storage limit. |
| `activeTab` | Reads the URL and title of the current tab when the user saves it or takes a screenshot. |
| `tabs` | Saves the current tab or all tabs in a window when the user asks, and opens a saved folder's links as tabs. |
| `tabGroups` | Puts the tabs that it opens from a saved folder into one named tab group. |
| `bookmarks` | Imports the user's bookmarks when the user starts an import. After that import, it keeps the imported bookmarks up to date when the user changes them in the browser. |
| `scripting` | Draws the selection box for a region screenshot on the active tab, and copies the rendered page when the user saves a full page. |
| `offscreen` | Runs the database, the search index and the AI models (search and text reading) in an offscreen document. The service worker cannot hold this state. |
| `alarms` | Schedules indexing, sync and maintenance in the background. |
| `contextMenus` | Adds the right-click actions: save a link, image, video, quote or page, read the text in an image, and take a screenshot. |
| `cookies` | Reads the user's own sign-in cookies for x.com and instagram.com, only during a social import that the user starts. The cookies authenticate requests to those sites and never go to Vibesearch. |
| `identity` | Runs the Google Drive and Notion sign-in when the user connects those services. |
| `nativeMessaging` (optional) | Asked for only when the user turns on local-only mode. It connects the extension to the Vibesearch desktop app on the same computer. |
| Host: Vibesearch (`api.vibesearch.app`, `app.vibesearch.app`, `share.vibesearch.app`, `bucket.vibesearch.app`, `preview-bucket.vibesearch.app` and the `*.workers.dev` service hosts) | Fetches link previews, downloads the AI model files, stores saved images, makes share links and syncs the library when the user signs in. |
| Host: Google (`accounts.google.com`, `www.googleapis.com`) | Optional backup and restore of one app-made file in the user's own Google Drive (`drive.file` scope only). |
| Host: Notion (`api.notion.com`) | Optional export of a readable page to the user's own Notion workspace. |
| Host: GitHub (`api.github.com`) | Optional import of the user's GitHub stars. |
| Host: X, Reddit, Instagram (`x.com`, `twitter.com`, `api.x.com`, `*.reddit.com`, `www.instagram.com`) | Optional import of the user's own X bookmarks, Reddit saved posts and Instagram saved posts, with the session the user already has in the browser. |
| Content script on all sites (`http://*/*`, `https://*/*`) | A small script finds the link, image or video under the pointer, so right-click and hover save work. It reads the page only after the user saves something from that page. |

### Remote code

Answer: **No, I am not using remote code.**

```
All JavaScript is in the package. The extension downloads AI model weights (data files) from the Vibesearch model host. The bundled WebAssembly runtime runs them under 'wasm-unsafe-eval'. The text-reading model runs in a sandboxed extension page. The extension never fetches or evaluates remote JavaScript.
```

### Data usage

Tick these boxes:

| Data type | Tick | Why |
| --- | --- | --- |
| Personally identifiable information | Yes | The email address of a user who signs in to a Vibesearch account. |
| Health information | No | |
| Financial and payment information | No | Dodo Payments takes card details on its own checkout page. The extension never sees them. |
| Authentication information | Yes | The Vibesearch session and the Google, Notion and GitHub tokens, stored on the device. |
| Personal communications | No | |
| Location | No | |
| Web history | Yes | The URLs of pages the user saves go to the preview service. The extension does not collect pages the user does not save. |
| User activity | No | |
| Website content | Yes | Saved pages, images, text and imported posts, for sync, previews, sharing and backup. |

Tick all three statements:

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

Privacy policy URL: `https://vibesearch.app/privacy`

## Distribution tab

- Visibility: Public.
- Regions: all regions.
- Price: free (paid plans are sold outside the store).

## Notes for the reviewer (Test instructions tab)

```
No account is needed to test. Install, press Ctrl+Shift+S on any page to save it, then click the toolbar icon and open Vibesearch to search. The first semantic search downloads the AI model, so it can take a minute.

Social imports (Settings, then Connectors) use the reviewer's own X, Reddit or Instagram session, so they need a signed-in account on that site. Sync and paid plans need a Google sign-in on app.vibesearch.app.
```
