This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Desktop app (macOS / Windows)

Payable also ships as a standalone desktop app — Electron wrapping this same
Next.js app, with its own embedded PostgreSQL database (no external server,
no shared data with the browser version). See `desktop/` and
`electron-builder.yml`.

```bash
npm run desktop              # run the desktop app in dev mode
npm run desktop:build        # build an unsigned local .dmg for testing (dist-desktop/)
```

### Shipping an OTA update

The app checks GitHub Releases for updates automatically in the background
(every 4 hours, plus once ~10s after launch) via `electron-updater` — see
`desktop/updater.js`. Users can also trigger a manual check from
**Company Account → App Updates**. To publish a new version for existing
installs to pick up:

1. Bump `"version"` in `package.json` (semver — electron-updater compares
   this against what's installed).
2. Get a GitHub personal access token with `repo` scope and export it:
   `export GH_TOKEN=ghp_xxxxxxxxxxxx`
3. Run `npm run desktop:publish` — this builds both platforms and uploads the
   installers plus the `latest.yml`/`latest-mac.yml` manifests electron-updater
   reads to a new GitHub Release on `iammurali/payable`.
4. Existing installs pick up the update on their next check — no user action
   needed beyond clicking "Restart now" on the prompt once it's downloaded.

**macOS signing gates auto-update.** Squirrel.Mac (electron-updater's macOS
backend) verifies a downloaded update's code signature before installing it.
The current build is unsigned (`identity: null` in `electron-builder.yml`), so
on a real Mac the app will detect and download an update but fail to install
it with a signature error. To fix: get an Apple Developer ID certificate, set
`mac.identity` (and ideally notarize), then rebuild. Windows NSIS updates
install fine unsigned — expect a SmartScreen warning on first run of a fresh
install, not on the auto-update itself.
