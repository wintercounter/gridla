# Verified Gridla 0.2.3 release

The maintainer published 0.2.3. Public npm metadata and its SHA-512/SHA-1-bound
tarball were verified against this checkout: all 56 shipped files match exactly.
Changed TypeScript sources match the published source maps, and the changed
Svelte canvas matches its shipped component. The matching source checkpoint uses
`[skip ci]` so pushing main does not start CI, release or Pages workflows.
No publication, tag, workflow dispatch or deployment is part of that checkpoint.

Published payload SHA-256:
`19b4029304625d0996191ad322176886cb2491738bf0ec4b45b48d19e89b0f10`.
The canonical tarball URL briefly returned a cached 404; a public cache-busting
read returned the payload matching npm's published integrity metadata.

The root `release` script invokes publishing; do not use it to inspect a release.

## Behavior

`liftOnMove` is opt-in on the shared pointer gesture and all adapter canvases
(`lift-on-move` for custom elements). Defaults, solver behavior and resizing are
unchanged. The real held item uses the manual-popover top layer without cloning,
portals or DOM reparenting. The grab offset, inherited appearance, nested scrolling,
focus and framework state remain in place. Temporary rules/attributes are removed
before commit/cancel and on teardown. Native toggle events and intentional authored
focus handlers are respected. The held subtree does not accept pointer input.

Local rendering remains for missing native popovers, blocked temporary styles,
canceled openings, existing popovers, Shadow DOM/slotted contexts, autofocus,
CSS zoom, incompatible transforms, ancestor compositing effects, and inline
important geometry overrides. Positive axis-aligned transforms/scales work.
Competing layered important rules or explicitly interactive held descendants
are unsupported styling contexts. The multiple-canvases recipe records precedence.

## Verification

- `bun run check`: format/lint/types, 476 core/compatibility/property tests
  (three existing skips), adapter builds, size budgets and API snapshot pass.
- `bun test tests/interaction tests/react tests/adapters`: 127 tests pass.
- `bun run test:package`: 15 package/consumer/type/export checks pass.
- Eight explicitly headless Chromium cases pass: scaled clipping, exact real
  geometry, retained DOM/input/scroll/focus/nonuniform borders, backdrop suppression,
  canceled opening, accepted transfer, disabled enhancement, conservative
  zoom/Shadow DOM/autofocus fallbacks and authored focus handling.
- A clean isolated Prups copy consumed the packed candidate with one explicit
  opt-in. The full grid browser suite passed independently, including accepted
  and rejected transfer, history and cancellation. The final candidate's actual
  clipped renderer retained its grab offset and scroll 332 through Escape.
- Claude Opus 5.5 reviewed the source read-only. Concrete edge cases were fixed
  or conservatively opted out with browser regressions.

Firefox's installed headless binary crashes before page load on this host
(pthread mutex initialization / SIGSEGV). Firefox and Safari need independent
browser verification remains outstanding here. No headed fallback or desktop attachment
was used. Shared unit/adapter checks pass across frameworks.

## Artifact and consumer preparation

Build at the repository root with `bun run build`. The versioned package is
`packages/gridla`; exports build under `packages/gridla/dist`, including React,
interaction, DOM, elements, Vue, Solid, Qwik, Svelte and Angular. Inspect without
lifecycle/release actions using `npm pack --dry-run --ignore-scripts` from the
package directory.

A clean Prups patch is outside its tracked checkout at
`~/.local/state/prups/candidates/gridla-0.2.3-opt-in.patch`. It uses only published
0.2.3 and passes `git apply --check` against current Prups. Prups integration is handled separately; Bun install records the published
registry integrity metadata in its lockfile. No local link or tarball reference
belongs in Prups source.

All size budgets pass: core 23,041 bytes gzip, React 26,381, interaction 24,484,
DOM 26,198. One preexisting missing blank line in assets/README was corrected by
the native formatter for the standard check. The regenerated Bun lock keeps
dependency versions while recording 0.2.3 and workspace peer-placement metadata.
