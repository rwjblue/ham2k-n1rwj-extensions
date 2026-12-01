---
name: maintain-halo-showcase
description: Keep the N1RWJ HaLo extension showcase current on GitHub Pages. Use for changes to the public extension inventory, operator-facing features, install guidance, catalog or guide links, and showcased screenshots.
---

# Maintain the HaLo showcase

The [public showcase](https://rwjblue.github.io/ham2k-n1rwj-extensions/) is a
buildless site. From the repo root, edit `docs/site/index.html` for the
directory and copy, `docs/site/styles.css` for layout, `docs/site/site.js` for
search and filters, and `docs/site/assets/` for media.

- Check the relevant `extensions/*/*/manifest.json` and operator README for
  the extension key, functionality, and setup. Confirm public availability in
  the [Ham2K catalog](https://catalog.ham2k.net/). For directory changes, put
  each published extension in its operator-facing category with a working
  catalog entry and a link to its guide.
- Explain what operators can do with the published extension. Keep the copy
  evergreen and use the existing catalog and latest-release links for version
  discovery.
- Use native HaLo screenshots from the extension's `screenshots/` directory,
  `docs/images/`, or a verified public catalog gallery. If the relevant screen
  has changed, capture it with synthetic data in an isolated HaLo profile.
  Crop to the relevant UI, optimize the asset, and update its alternative text
  and dimensions. Cite the capture source in the PR when changing screenshots.

Serve `docs/site/` as the preview root so relative links and assets resolve
as they do on Pages. From the repo root, for example, run
`python3 -m http.server 8000 --bind 127.0.0.1 --directory docs/site`
and open `http://127.0.0.1:8000/`.

Check desktop and phone widths, open changed links, and exercise search,
category filters, and reset when the directory changes. Run
`mise exec -- npx --no-install biome check docs/site` for site changes.

Deployments follow the [Pages workflow](../../../.github/workflows/pages.yml).
When the task includes deployment, check the live page and changed assets after
the workflow succeeds. The [NAQCC data feed](../../../docs/data/naqcc/README.md)
has its own maintenance process.
