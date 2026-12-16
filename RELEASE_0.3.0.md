# Published Gridla 0.3.0 source checkpoint

Gridla **0.3.0 is published** and is npm's latest version, verified directly
against the public registry on 2026-12-16. This checkpoint aligns the source,
tests, documentation and tooling with that release; it does not publish again,
create a tag, dispatch a release workflow or deploy the website.

## Included release changes

- Optional `gridla/auto-scroll` native edge scrolling and shared pointer rebasing
  after manual or automatic scrolling.
- Configurable resize collision strategies (`shrink`, `push`, `block`) and
  opt-out of following shrinking edges.
- Exact unsnapped 1–4px moves.
- Independent collision-ignored active moves.
- Height-preserving column reordering with reachable reverse moves and preserved
  authored gap slots.

Changesets versioning consumed the five pending notes into
`packages/gridla/CHANGELOG.md` and selected **0.3.0** for the additive export.
The Bun lock's workspace version matches. The checkpoint includes the matching
adapter contracts, tests, generated API documentation, API snapshot, package
verification and feature size budgets. Existing comments and authored work are
preserved.

## Published artifact verification

Registry metadata: <https://registry.npmjs.org/gridla/0.3.0>.
The downloaded public tarball contains **59 files**, including the three optional
`dist/auto-scroll.*` files. Its SHA-256 is:

`6231b52aba286beee48e6ed1f585dda15738fa05f529421203812ba9f4d4fe50`.

Every file in the existing workspace package payload matches that public archive.
The previously prepared local archive differs only in `dist/788.js.map`, whose
resize-push source content has a formatting-only line-wrap difference; runtime
JavaScript and declarations are unchanged. The public registry artifact is the
authority for the published bytes. No environment or credentials files are
included.

## Reproducible verification

Use **Bun 1.4.5**, pinned consistently in `packageManager`, CI, Pages and release
workflows. The older 1.3.14 minifier produces different gzip results from the
validated toolchain. The release's feature budget allowances are documented in
`CONTRIBUTING.md`; this source checkpoint introduces no further budget increase.

An isolated copy at `/tmp/gridla-release-0.3.0-clean` has the same source as the
checkpoint and preserves the linked development build. Refreshed checks pass:
formatting, lint and type checks, **671 core/compatibility/property/interaction/
React/adapter tests** with three existing skips, all eleven entry budgets and
the **403-export API snapshot**. Package-contract checks rebuild only that
isolated copy and verify packed entries, consumers and types.

The original release preparation also passed the full static site build and
**16 Chromium browser tests** covering keyboard moves/resizes, collision
strategies and adapter smoke cases. Their effective configuration and actual
launch explicitly used headless mode. Firefox and WebKit were not rerun.

## Source push boundaries

The existing upstream default branch is `main`; there is no `master` branch.
The maintainer confirmed using `main` for this checkpoint. The commit uses
`[skip ci]` because ordinary pushes otherwise trigger both the Release workflow
and GitHub Pages deployment. Do not dispatch either workflow or republish the
already released version as part of this source-only update.
