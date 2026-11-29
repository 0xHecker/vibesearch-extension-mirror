# Chrome Web Store release checklist, version 1.4.6

Related files:

- [chrome-web-store-listing.md](chrome-web-store-listing.md): the listing text and the answers for the review forms.
- [PRIVACY.md](PRIVACY.md): the privacy policy. The site serves the same text at
  `https://vibesearch.app/privacy` (`apps/site/src/routes/privacy.tsx` in the main repo).

## 1. Done

- [x] Version 1.4.6 in `package.json`. The build writes it into the manifest.
- [x] Removed seven hosts that no code uses: `huggingface.co`, `cas-bridge.xethub.hf.co`,
  `cdn.jsdelivr.net`, `meta.vibesearch.app`, `vibesearch-api.watermelons.workers.dev`,
  `api.twitter.com` and `i.instagram.com`. Reviewers reject permissions that an extension does
  not use.
- [x] Removed the empty "Dev Tools" panel (`devtools_page`) that came from the starter template.
- [x] `bun test`: 746 pass, 0 fail.
- [x] Production builds: `release/vibesearch-chrome-1.4.6.zip` (23.4 MB) and
  `release/vibesearch-firefox-1.4.6.zip` (7.8 MB). The Chrome zip has the `key` and the `oauth2`
  block, and no source maps.
- [x] Smoke test of the Chrome zip in a fresh Chromium profile, with no account:
  - The extension ID is `heembgihcngbcadkkpcmkhhlldkidoph`.
  - "Save tabs" saved 12 pages. All 12 reached "imported", and most got a preview image.
  - The search model downloaded from the Vibesearch model host. The query "a data structure for
    fast prefix lookups" put the Trie page first. "mid-century furniture" put the Eames Lounge
    Chair page first.
  - The console showed no CSP errors, no page errors and no failed requests.
- [x] Four screenshots at 1280×800 in `release/store-assets/`.
- [x] Privacy policy, listing text, permission reasons and data answers rewritten for 1.4.6. They
  now cover cookies, unlimitedStorage, nativeMessaging, social imports, accounts, AI credits and
  payments.

## 2. Owner decisions before you submit

1. **License.** The page-archive feature bundles `single-file-core@1.5.84`, which is
   AGPL-3.0-or-later. The repository says PolyForm Noncommercial 1.0.0. Choose one route:
   - release the extension under terms that meet the AGPL,
   - buy a separate license for SingleFile, or
   - replace the library.

   The store does not check this, but the risk is yours.
2. **Product name.** The manifest and the store say "Vibesearch". The site, the web app and the
   keyboard shortcut text say "VibeSearch". Pick one before the first public listing, because a
   later rename shows as a change to users.
3. **AI training claim.** The policy names the AI providers but does not say whether they train
   on user content. If you want to make that promise, check each provider's API terms first.

## 3. Owner steps

1. Deploy the site so that `https://vibesearch.app/privacy` is live (`apps/site`). The store
   rejects a policy URL that does not load.
2. Open the [Developer Dashboard](https://chrome.google.com/webstore/devconsole). Pay the one-time
   $5 fee if you have not.
3. Upload `release/vibesearch-chrome-1.4.6.zip`. If the item already exists, make sure that its
   Item ID is `heembgihcngbcadkkpcmkhhlldkidoph`. Google Drive sign-in and Notion sign-in work only
   with that ID.
4. Fill the Store listing tab from the listing file. Upload the four screenshots.
5. Fill the Privacy practices tab from the listing file: single purpose, permission reasons,
   remote code, data types, the three statements and the policy URL.
6. Paste the reviewer notes into the Test instructions tab.
7. Optional: verify `vibesearch.app` in Google Search Console, then set it as the official URL.
8. Submit for review.

## 4. Test with real accounts before you submit (recommended)

The smoke test did not cover these, because they need real sign-ins:

- Google Drive backup: connect, back up, back up again (the same file updates), restore,
  disconnect.
- Notion export to a real workspace.
- One social import (X, Reddit or Instagram) with a signed-in account.
- Sign in to Vibesearch, turn on sync, and check that the saves appear on app.vibesearch.app.
- A Pro checkout in Dodo test mode.

## 5. Rebuild

```sh
bun run build:chrome
bun run build:firefox
```

Then zip the contents of `dist_chrome` and `dist_firefox` (not the folders themselves) as
`release/vibesearch-<browser>-<version>.zip`, without the `.vite` folder.

## 6. Notes

- The Firefox package has no OCR, because Gecko MV3 does not support the sandboxed page that the
  OCR model needs. Firefox Google Drive backup is still blocked: Google rejects its loopback
  callback (`redirect_uri_mismatch`). Do not list either feature for Firefox.
- `VITE_IMPORT_MEDIA_UPLOAD_TOKEN` is built into the bundle. It must stay an upload-only token.
  Rotate it if it leaks.
- The unpacked size is about 72 MB. Most of it is the two ONNX Runtime WASM files. The store
  accepts this size.
