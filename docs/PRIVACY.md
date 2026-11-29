# Vibesearch privacy policy

_Last updated: 2026-11-29. Applies to the Vibesearch browser extension for Chrome, Brave and Firefox._

> Owner note: this policy describes what version 1.4.6 of the software does. It is not legal advice.
> Read it once more before you publish it. The hosted copy is at https://vibesearch.app/privacy.

## Summary

Vibesearch keeps your library in your browser. The library, the search index and the AI model
that understands your text all live on your device. Search runs on your device, so Vibesearch
never receives what you search for. You do not need an account to use the extension.

Some features send data to Vibesearch or to another service. The table below lists each one.
Vibesearch shows no ads, uses no third-party analytics and does not sell your data.

## What stays on your device

The extension stores these in your browser (IndexedDB and the Origin Private File System):

- Your saves, folders, spaces, tab groups and tags.
- The search index and the AI vectors for every save.
- Your settings and your search history. You can clear the history at any time.
- Tokens for the services you connect: a GitHub token, Google and Notion sign-in tokens, and
  your Vibesearch account session.

The text in your screenshots and images is read on your device (Chrome and Brave only). The
extension never sends an image to a server to read its text.

## What leaves your device

| Data | Sent to | Why | When |
| --- | --- | --- | --- |
| The URL of a link or page you save | Vibesearch preview service | To get the title, description and preview image | Each time you save a link, or import bookmarks, stars or posts |
| Images and screenshots you save | Vibesearch media storage (Cloudflare R2) | So saved media survives a cleared browser cache and can be shared | After you save them, unless you use local-only mode |
| AI model files (no personal data) | Vibesearch model host | To download the search model and the text-reading model once, then keep them on your device | First run, and when a model changes |
| Your saves, folders, spaces, tags and deletions | Your Vibesearch account (`api.vibesearch.app`) | To show your library in the Vibesearch web and mobile apps | Only after you sign in and turn on cloud sync |
| A copy of the rendered page you save | Your Vibesearch account | To show an offline copy of the page on web and mobile | Only with cloud sync on. The copy can contain anything visible on that page, so do not save a private page you do not want synced |
| The saves you choose to share | Vibesearch share service | To make a share link | Only when you make a share |
| A backup file of your library | Your own Google Drive | To back up and restore your library | Only when you connect Google and run a backup |
| Titles, links, folder names, tags and a short excerpt | Your own Notion workspace | To make a readable list of your library in Notion | Only when you connect Notion and run an export |
| A request for your starred repositories | GitHub, with your token | To import your GitHub stars | Only when you import stars |

Cloud sync goes one way. The extension sends its changes to your account. Changes you make on
the web or on your phone never overwrite the library in the extension.

### Social imports

You can import your X bookmarks, your Reddit saved posts and your Instagram saved posts. You
start each import yourself, for an account you choose.

- The extension uses the session you already have in this browser for that site. It reads the
  site's sign-in cookies only to make those requests for you, and never sends the cookies to
  Vibesearch.
- The imported posts go into your library like any other save. The extension marks each post
  with the account it came from.
- When you disconnect an account, the extension stops importing from it. In the Vibesearch web
  app you can also delete every post that the account imported. Saves you added yourself stay.

### AI processing in the cloud

With cloud sync on, Vibesearch can read your synced saves with AI so search understands them.
It summarizes posts, adds tags, reads images and transcribes video. This uses AI credits.

- You can turn this off in Settings. Your saves then stay plain and use no credits.
- For each social account you choose who processes its posts: Vibesearch AI, or your own AI
  agent (for example Claude Code, Codex or OpenCode) through the Vibesearch MCP server. You can
  change the choice at any time.
- To do this work, Vibesearch sends the content of the save to its AI providers: OpenAI,
  Anthropic, Fireworks, Google and Cloudflare Workers AI.

> Owner note: if you want to say that these providers do not train on user content, check each
> provider's API terms first. This policy does not make that claim.

### Your Vibesearch account and payments

You need an account only for cloud sync, AI processing and paid plans. You sign in with Google
on `app.vibesearch.app`. Vibesearch then stores your email address and your account ID.

Dodo Payments processes all payments as the merchant of record. Dodo Payments receives your
card details. Vibesearch receives only your plan, your payment status and your credit balance.

## What Vibesearch does not do

- No ads.
- No third-party analytics or advertising code, and no tracking of the pages you visit.
- No sale or rental of your data.
- No use of your data for any purpose other than the features in this policy.

## Permissions

- **storage, unlimitedStorage**: keep your library, the search index and the AI models on your
  device. A large library can need more space than the default limit.
- **tabs, activeTab**: read the URL and title of a tab when you save it or take a screenshot.
- **tabGroups**: open the links in a folder together as a named tab group.
- **bookmarks**: import your bookmarks when you ask. After that first import, keep the imported
  bookmarks up to date when you change them in the browser.
- **scripting**: draw the selection box for a region screenshot, and copy the rendered page when
  you save a full page.
- **contextMenus**: add the right-click "Save to Vibesearch" actions.
- **alarms**: schedule indexing, sync and maintenance in the background.
- **offscreen** (Chrome and Brave): run the database, search and AI models in a background page.
- **cookies**: read your own sign-in cookies for X and Instagram during an import you started.
- **identity**: run the sign-in for Google Drive and Notion when you connect them.
- **nativeMessaging** (optional, asked for only when you turn it on): talk to the Vibesearch
  desktop app in local-only mode.
- **Access to all sites**: a small script on each page lets you save a link, image or video with
  a right-click or hover. It reads a page only after you save something from that page.
- **Other sites**: Vibesearch services, Google APIs (backup), Notion (export), GitHub (stars),
  and X, Reddit and Instagram (social imports).

## How to delete your data

- Deleted saves go to the Bin. The Bin deletes them for good after 30 days. You can also empty
  the Bin, or delete selected saves for good.
- Settings, then Data, then "Delete all data" removes your whole library from this browser.
- You can clear your search history, revoke a share link, disconnect Google, Notion or a social
  account, and remove your GitHub token in Settings.
- When you uninstall the extension, the browser removes its local data. Uninstalling does not
  delete your cloud account. To delete synced data, media and shares, email us.

## Children

Vibesearch is a general productivity tool. It is not for children under 13.

## Changes

When this policy changes, the date at the top changes too.

## Contact

Email hello@vibesearch.app for questions or to ask us to delete your data.
