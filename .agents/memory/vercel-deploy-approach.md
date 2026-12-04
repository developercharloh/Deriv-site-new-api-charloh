---
name: Vercel deployment approach for deriv-site
description: How to deploy artifacts/deriv-site to Vercel (smart-fx-tool.site) — git integration is off, use CLI prebuilt
---

# Vercel Deployment for Trader Charloh FX

## The problem that was solved
Vercel's git-based build system was incompatible with the Replit pnpm monorepo:
- `pnpm-workspace.yaml` at root caused Vercel to force pnpm even when `installCommand` said `npm`
- Root `package.json` had a `preinstall` script that exited 1 for non-pnpm package managers
- Vercel's git author permission check blocked CLI deploys when git integration was active

## The working solution
**Build locally in Replit (npm works fine), deploy prebuilt output via Vercel CLI.**

```bash
# In artifacts/deriv-site:
npm run build
mkdir -p .vercel/output/static
cp -r dist/. .vercel/output/static/
# Keep .vercel/project.json linked to the existing project and preserve its
# /api/* rewrite in .vercel/output/config.json.
VERCEL_ORG_ID=$(node -p "JSON.parse(require('fs').readFileSync('.vercel/project.json')).orgId") \
VERCEL_PROJECT_ID=$(node -p "JSON.parse(require('fs').readFileSync('.vercel/project.json')).projectId") \
npx vercel@latest deploy --prebuilt --prod --yes --token=$VERCEL_TOKEN
```

## Key facts
- Vercel project name: `traderharlo`; `smart-fx-tool.site` redirects to `www.smart-fx-tool.site`. Read the current team and project IDs from `.vercel/project.json`.
- `mrcharlohfx.site` is not a domain the user uses; `smart-fx-tool.site` is the production site to verify.

**Why:** The user said they no longer use `mrcharlohfx.site`.

**How to apply:** Do not spend time restoring or checking `mrcharlohfx.site` when publishing this app; verify `smart-fx-tool.site` and its `www` destination instead.
- The production API is `deriv-site-new-api-charloh.replit.app`; keep the `/api/*` rewrite in the Vercel prebuilt output configuration
- Vercel's GitHub integration can be active even when the intended release path is CLI prebuilt; a Git-triggered production deployment replaced a working prebuilt deployment and dropped the API rewrite in November 2026.
- The root `package.json` preinstall was removed from GitHub repo to allow npm
- `scripts/push-to-github.sh` stages all changes and force-pushes `main`; avoid it for routine publishing

## Git-triggered build failure (2026-10-08)

A Vercel production build cloned the pushed `main` commit, then failed because its project-level build command ran `npm install --legacy-peer-deps` in the pnpm monorepo. npm rejects the workspace's `catalog:` protocol. Those dashboard settings overrode the nested `artifacts/deriv-site/vercel.json`.

**Why:** The latest Vercel deployment for the pushed commit ended in `ERROR`; changing project build settings does not retry an existing failed deployment.

**How to apply:** The current Vercel project settings run `pnpm install --frozen-lockfile` and `pnpm --filter @workspace/deriv-site run build`, with output in `artifacts/deriv-site/dist`. Trigger a fresh Git deployment after changing those settings; do not expect the failed deployment to retry.

**Why:** Vercel's monorepo detection overrides any `installCommand`/`buildCommand` settings when `pnpm-workspace.yaml` is present. The only reliable approach is to bypass Vercel's build system entirely using prebuilt output.

**How to apply:** Prefer the prebuilt Vercel CLI flow. Do not use `scripts/push-to-github.sh` for routine publishing because it stages all files and force-pushes `main`. If the CLI is unavailable, use the REST fallback below. Do not re-enable Vercel git integration.

## Direct API fallback

If the Vercel CLI cannot be installed because its transitive dependencies are blocked, the REST API can deploy the compiled `dist` tree. Upload only hashes returned by the first `/v13/deployments?prebuilt=1` response, then create the production deployment with flat file paths and explicit no-op `projectSettings` (`buildCommand: "echo skip"`, `installCommand: "echo skip"`, `outputDirectory: "."`, `framework: null`).

**Why:** The CLI may be unavailable in a restricted package environment, while the Vercel API remains reachable. Submitting `.vercel/output/...` paths can produce a `READY` deployment that still inherits the repository build settings and serves no files.

**How to apply:** Use the linked project and team identifiers from `.vercel/project.json`, never expose the deployment token, set the request body's `project` field to the linked project ID (not `projectId`), and include verified domains in `alias` when targeting production. After READY, verify the returned project ID and aliases, then compare custom-domain HTML and JavaScript assets against the local build.

The current Vercel API rejects `projectId` as a deployment-body property. Omitting `project` can send a deployment to a different same-team project, and `target: "production"` without an `alias` list may leave the custom domain on the previous deployment.

**Why:** The API needs the target project set through `project`; the deployment's `name` alone is not a reliable project selector. Production aliases are assigned only when supplied in the creation request.

**How to apply:** POST the manifest to `/v13/deployments?prebuilt=1&teamId=...` with `project` set to the linked project ID, `target: "production"`, and an `alias` array of verified project domains. Upload returned missing SHA-1 digests to `/v2/files`, POST the same manifest again, poll until `READY`, and confirm the resulting project ID and aliases before claiming the live site changed.

The current Vercel OpenAPI schema may omit `alias` from the `/v13/deployments` request even though the live endpoint accepts the explicit alias array. If inline aliases are rejected, use the deployment aliases endpoint after `READY`; include any configured redirect target when assigning a redirecting domain.

**Why:** The documented request schema and runtime behavior can differ, while dropping aliases or redirect metadata can leave a custom domain on an old deployment or change its redirect behavior.

**How to apply:** Prefer the verified inline alias array, then inspect the deployment's aliases. If assigning aliases separately, preserve project-domain redirect settings and confirm the redirect over HTTPS.

The deployment response's `aliasAssigned` flag can be false even when the production domains already serve the new deployment.

**Why:** A READY prebuilt deployment reported `aliasAssigned: false`, but apex, `www`, and the Vercel alias all served HTML and JavaScript matching the new local build.

**How to apply:** Verify each public alias over HTTPS and compare its HTML and relevant bundles to the local build; do not treat `aliasAssigned` alone as proof that aliases are stale.

An immutable Vercel deployment URL may be blocked by project SSO even when the production custom domain is public and serves the new build.

**Why:** The prebuilt deployment URL returned Vercel's SSO page to an unauthenticated request, while the configured `www` domain served the new HTML, feature bundle, and bot template byte-for-byte.

**How to apply:** Verify the configured public domains and compare their served assets to local `dist`; do not interpret an SSO-protected build URL as a production-site failure.

The current API may return the digest list at `error.missing` inside a 400 `missing_files` response rather than at the top level. Treat that response as the expected handshake and read both shapes.

**Why:** The first prebuilt request intentionally asks Vercel which content-addressed files it does not already have; a parser that only checks top-level `missing` will mistake a normal handshake for a failed publish.

**How to apply:** Resolve missing digests from `response.missing ?? response.error?.missing`; each item may be a digest string or an object with `sha`. Upload only those files, then repost the same manifest.

The current Vercel deployment API accepts uploaded-file references with only `file`, `sha`, and `size`. Adding `contentType` makes the strict schema reject the manifest.

**Why:** A prebuilt REST deployment was rejected with an additional-property validation error even though the digest and size fields were valid; the official OpenAPI schema confirmed the allowed shape.

**How to apply:** Keep the manifest file entries to `file`, `sha`, and `size`; let Vercel infer content types from extensions.

## Environment note
The Vercel CLI may be unavailable because Replit's package firewall blocks its transitive `tar` dependency, including older CLI versions. In that case, the REST fallback is validated: upload SHA-1-addressed files to `/v2/files`, then create a production deployment at `/v13/deployments?prebuilt=1` with flat `dist` paths, explicit no-op build settings, and wait for `READY`.

**Why:** The application can be fully built and the Vercel API remains reachable even when package installation is restricted.

**How to apply:** Keep the deploy script outside the project if possible, use concurrency for static file uploads, and verify both the deployment URL and the custom domain with HTTP checks.

The `/v2/files` upload must use `POST` with `Content-Type: application/octet-stream`, `Content-Length`, and `x-vercel-digest`; using `PUT` returned HTTP 415 despite the same content type.

**Why:** The Vercel upload endpoint rejects the wrong HTTP method as an unsupported media type, which can misdirect debugging toward the payload headers.

**How to apply:** Upload only SHA-1 hashes requested by the prebuilt manifest using `POST`, then repost the same manifest.


## Cached CLI fallback

When downloading the latest Vercel CLI is blocked by the package firewall, an already-populated pnpm dlx cache may still contain a runnable CLI bundle. Invoke its local `dist/index.js` directly with Node; this preserves normal prebuilt differential upload behavior and can avoid manual REST deployment. The workspace pnpm version does not support `pnpm dlx --offline`.

An `npx vercel@latest deploy --prebuilt --prod` run can still finish successfully even if npm prints a security-policy warning about a blocked package download. Treat the CLI's final deployment state and production alias as authoritative; use the cached or REST fallback only if the deploy actually fails.

**Why:** A fresh CLI install can partially download and then fail on a firewall-blocked transitive dependency, while a cached CLI remains runnable and can publish successfully.

**How to apply:** Search the pnpm dlx cache for `node_modules/vercel/dist/index.js` and invoke it with Node from the artifact directory, supplying `VERCEL_ORG_ID` from `.vercel/project.json` and keeping `--prebuilt` enabled. After every build, sync `dist` into `.vercel/output/static`; then verify the live HTML and both entry and feature-specific JS assets against the local build.
## Upload quota constraint

The Vercel REST upload endpoint can exhaust an account-wide 5,000-file quota even when a later deployment needs only a few changed files. Once exhausted, both full and differential prebuilt publishes are rejected until the quota reset.

**Why:** Repeated prebuilt uploads of the same static tree still count against the upload quota when the client posts every file instead of reusing known digests.

**How to apply:** Compare the local prebuilt manifest against the last READY deployment and upload only new digests. If Vercel still returns `api-upload-free` with `remaining: 0`, keep the code verified locally and do not claim production was updated; retry after the reported reset time.

**Current runtime note:** `npx vercel@latest deploy --prebuilt` can be blocked by the package firewall while fetching `tar`; the REST fallback works by uploading only new SHA-1 digests and creating `/v13/deployments?prebuilt=1`.

## Flat artifact API fallback

When deploying a flat `dist` manifest directly through `/v13/deployments`, Vercel may still inherit the repository's old monorepo build command and fail before serving the files. Passing `buildCommand: "echo skip"`, `installCommand: "echo skip"`, `outputDirectory: "."`, and `framework: null` makes the uploaded root artifact serve as static output.

**Why:** The existing project configuration expects a repository checkout, but a direct API deployment already contains the compiled artifact and has no `artifacts/deriv-site` source directory to build from.

**How to apply:** Upload all referenced SHA-1 files to `/v2/files`, create the production deployment with the flat manifest and explicit no-op build settings, wait for `READY`, then verify the custom domain over HTTPS.

## JavaScript verification

Do not use only the first script referenced by the page to decide whether a deployment changed. It may be an unchanged vendor bundle, while feature code may live in a lazy-loaded chunk. Verify the live HTML against the local build and compare the application entry bundle plus relevant async chunks.

**Why:** The first live script can remain byte-identical across a redesign, and Alpha Scan's Rise/Fall labels were in an async chunk rather than the entry bundle.

**How to apply:** After the deployment reaches `READY`, confirm the production domain serves the local build's HTML, check referenced scripts and styles load, and compare both the entry bundle and relevant route chunks.

## Inline Node scripts in this workspace

Inline Node scripts run from the artifact directory may be treated as ES modules. Use `node --input-type=module` with `import` statements rather than assuming `require` works.

**Why:** A deployment script using `require` failed before making any network request because Node treated stdin as an ES module.

**How to apply:** For temporary deployment scripts passed through stdin, set the input mode explicitly and use Node's built-in ESM imports.

## Verify production API rewrites

After a prebuilt production deployment, check `/api/healthz` and the exact API route through the custom domain. A locally correct `.vercel/output/config.json` does not prove the currently served deployment has the rewrite; a Vercel 404 means the request never reached the API.

**Why:** The custom domain returned Vercel `NOT_FOUND` for both API routes even though the local prebuilt config contained the rewrite. A fresh prebuilt deployment restored the route.

**How to apply:** Verify health through the custom domain, then POST an intentionally invalid payload to confirm the strategy route reaches Express without invoking AI generation.

## Confirm Vercel project access before publishing

A Vercel connector can return 403 even when the existing `VERCEL_TOKEN` secret can access the project linked in `.vercel/project.json`. Check each existing authorization path before treating the project as inaccessible.

**Why:** The connected Vercel integration could not access the linked project, but the already-configured project token did; it enabled a successful prebuilt release without changing accounts or project links.

**How to apply:** Check whether the configured token exists without displaying it, then make a read-only request for the exact linked project. If that succeeds, deploy through the existing project link and do not ask the user to reconnect. If no existing authorization works, stop and explain the access issue; never create a replacement project or repeatedly ask for reconnection.

When the Vercel project must use CLI-prebuilt releases, disconnect its Git repository link before relying on the prebuilt deployment. A later Git-triggered production build can take over the custom-domain aliases and omit the rewrite even though the prebuilt deployment was correct.

**Why:** The GitHub integration created a newer Ready deployment from `main` after the prebuilt release; that deployment served Vercel 404s for API routes. Disconnecting the project link and redeploying prebuilt restored API routing.

**How to apply:** Check the Vercel project's repository link before deployment, disconnect it if CLI-prebuilt is the intended path, deploy the synced `.vercel/output` directory, and verify the custom domains plus API health and invalid-payload behavior.
