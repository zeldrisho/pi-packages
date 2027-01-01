# Release

Packages are versioned independently. The agent updates the manifest and changelog, then pushes a component tag. The tag triggers [the release workflow](../.github/workflows/release.yml), which publishes to npm with trusted publishing (OIDC), verifies the published version, and then creates a GitHub release from the changelog. GitHub Releases provide versioned notes; their automatic source archives contain the monorepo snapshot, not the installable npm package. Do not attach duplicate tarballs.

## Normal release

For an existing package with trusted publishing configured, CI authenticates through GitHub Actions OIDC. No local npm login or trust check is needed.

A release starts by confirming the package and version, then updating
`packages/<name>/package.json` and that package's `CHANGELOG.md`. The changelog
entry uses the heading `## [version] - YYYY-MM-DD`; run `vp run format:changelog`
after editing it.

Run `vp run ready` and merge the pull request only after all checks pass.
From `main`, create and push a component tag whose name matches the package
and manifest version. Replace the example tag below with the intended one:

```bash
tag='pi-web-search-v0.5.0'
git tag "$tag" && git push origin "$tag"
```

Push tags one at a time. GitHub does not create tag-push events when more than
three tags are pushed in a single push, so batched pushes will not start the
release workflows.

The tag starts the release workflow. After it completes, verify the CI result,
GitHub release, npm version, provenance, and tarball contents. The workflow is
safe to retry after partial completion: it checks the exact npm version and
publishes only on a confirmed `404`. Before creating or verifying the GitHub
release, it checks that the registry name, version, and tarball integrity match
what the workflow packed. After publishing, the workflow backs off for about four
minutes on `404` or request timeouts, and stops on other registry errors. If an
existing GitHub release is found, it must match the tag, commit, and expected
title. Published versions are immutable, so investigate any mismatch rather than
attempting to overwrite or republish them.

The tag name and manifest version must match. Publishing is automatic: the `publish` environment currently has no manual approval, so verify the package and version before pushing the tag. The workflow uses [`.github/scripts/release.ts`](../.github/scripts/release.ts) to extract the released changelog section for the release notes.

## Changelogs

Each package owns its `CHANGELOG.md`. Use [Keep a Changelog 2.0.0](https://keepachangelog.com/en/2.0.0/): `# Changelog`, an `Unreleased` section, dated version headings, one comparison link per version, and the standard `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, and `Security` sections. Do not repeat the package name as a bullet scope.

Record only user-visible features, fixes, security changes, and usage or compatibility changes. Omit internal refactors, tests, tooling updates, and maintenance-only work. Describe the effect on users rather than the implementation. A new package targeting its first `0.1.0` release may keep all entries under `Unreleased` until release preparation; once a version heading exists, it must match the manifest.

## Recover a failed release

Check the exact version with `npm view` before retrying. If the publish step reported success but npm still returns `404`, wait until the version is visible. If the version is already on npm, address the failure and rerun the workflow on the same tag; do not republish or move the tag. If you confirm the version was not published and the commit needs correction, delete any partial GitHub release and the remote tag, correct the commit, and recreate the tag.

## Bootstrap a new package

Trusted publishing cannot publish a package's first registry version ([npm limitation](https://github.com/npm/cli/issues/8544)). Before pushing its first release tag, publish an inspected `0.0.0` with the `bootstrap` dist-tag and configure trusted publishing. The published version, not the dist-tag or an npm staging stub, enables trust configuration. Do not commit `0.0.0`.

From the package directory, start with a clean `package.json` and inspect the tarball contents:

```bash
vp pm pkg set version=0.0.0
vp pm pack -- --dry-run
```

`vp pm` uses the repository's pinned pnpm. The `--` forwards the pack option; `vp pack` is a Vite+ build, not a tarball command. If the contents are correct, log in and publish:

```bash
vp pm login && vp pm publish --access public --tag bootstrap --no-git-checks
```

Login opens a browser (`BROWSER` can override it). An unauthenticated first publish can return `404`. The `--no-git-checks` option permits the temporary dirty manifest. Verify the published name, version, and `bootstrap` tag before proceeding. If the version was tagged `latest` by mistake, add `bootstrap` to `0.0.0` without removing the sole `latest`; the first normal release will move `latest`.

Restore the manifest and configure trust with npm (requires 2FA). Replace the example package name:

```bash
package='@zeldrisho/replace-me'
git restore package.json
npm trust github "$package" \
  --file release.yml \
  --repo zeldrisho/pi-packages \
  --env publish \
  --allow-publish -y
npm trust list "$package"
```

Confirm the trust settings before pushing the first release tag. At any stage, stop and notify the owner if package, tag, changelog, access, tarball, provenance, publisher settings, or authentication do not match expectations.

## Invariants

Keep the manifest, component tag, GitHub release, npm version, and changelog synchronized. The agent writes changelogs; the workflow only reads them.
