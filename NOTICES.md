# Third-party notices

Project Orange is MIT-licensed (see LICENSE). This file attributes the
third-party software it builds on, per those projects' license terms.

License census of the dependency tree (generated from `pnpm-lock.yaml` +
the npm registry, 2026-10-18): 67 MIT, 3 Apache-2.0, 1 Zlib, 0 copyleft.
Added since: `n8ao` (ISC, 2026-11-08); `iwer` (MIT) with `gl-matrix` (MIT) and
`webxr-layers-polyfill` (Apache-2.0), for tests only (2026-12-24).

## Notable dependencies

| Project | License | Use |
|---|---|---|
| [three.js](https://threejs.org) (`three`, `@types/three`) | MIT | rendering |
| [Rapier](https://rapier.rs) — `@dimforge/rapier3d-deterministic-compat`, `@dimforge/rapier3d-compat` | Apache-2.0 | deterministic physics sim (client + server + bots) |
| [postprocessing](https://github.com/pmndrs/postprocessing) | Zlib | render effects |
| [n8ao](https://github.com/N8python/n8ao) | ISC (package.json); CC0-1.0 (LICENSE file) | screen-space ambient occlusion |
| [TypeScript](https://www.typescriptlang.org) | Apache-2.0 | language/tooling |
| [Vite](https://vite.dev) (`vite`, `@rolldown/*`) | MIT | client build |
| [Vitest](https://vitest.dev) (`vitest`, `@vitest/*`) | MIT | tests |
| [esbuild](https://esbuild.github.io) (`esbuild`, `@esbuild/*`) | MIT | server build |
| [ws](https://github.com/websockets/ws) (`ws`, `@types/ws`) | MIT | multiplayer transport |
| [tween.js](https://github.com/tweenjs/tween.js) | MIT | animation |
| [tsx](https://github.com/privatenumber/tsx) | MIT | dev runner |
| [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime) (`iwer`) | MIT; its `webxr-layers-polyfill` is Apache-2.0 | emulated headset for the repro harness; not shipped |

## Fonts

Latin subsets of two typefaces ship with the client (`packages/client/src/fonts/`)
under the SIL Open Font License 1.1; the license text is next to the files in
`OFL.txt`.

| Typeface | Copyright | Use |
|---|---|---|
| [Shrikhand](https://github.com/jonpinhorn/shrikhand) | Copyright (c) 2015 Jonny Pinhorn (jonpinhorn.typedesign@gmail.com) | wordmark, ship and map names, banners |
| [Barlow Condensed](https://github.com/jpt/barlow) (500, 600, 700) | Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow) | HUD, menus, in-world signs |

All other dependencies and transitive packages are MIT-licensed; the full
list is reproducible from `pnpm-lock.yaml` and each package's `LICENSE` file
inside `node_modules`.
