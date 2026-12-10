# cvp-labeling-3d

[한국어](README.ko.md)

A point cloud labeling editor for React, published as
[`@cvprun/labeling-3d`](https://www.npmjs.com/package/@cvprun/labeling-3d), and a server-less demo
app built on it. Drop point clouds into the demo and label them with cuboids, 3D points, polylines,
polygons, keypoint skeletons and point segmentation, and measure them with dimensions and guide
lines, in your browser. Files never leave your device.

## Demo app

```sh
./npm ci
./dev            # http://localhost:48913
```

- **Files**: point clouds (PLY, PCD, LAS, LAZ, NPY, SLK) and ASCII clouds (TXT, XYZ, CSV). Drop them
  anywhere in the window (folders too) or use **Add files**. Each file becomes a sample named after
  the file. The editor reads a file when you open it.
- **Samples**: with nothing loaded, pick a bundled sample (a PandaSet LiDAR sweep, Stanford Bunny, a Redwood living room fragment and three 40-frame PandaSet LiDAR sequences) to start right away; samples that come with labels open with them.
- **Classes**: pick a tool; if no class can draw that shape yet, the editor asks you to create one.
  3D keypoint classes take their skeleton from built-in presets (Human3.6M, InterHand2.6M). The
  **Classes** tab edits them; keys 1–9 pick a class.
- **Tools**: cuboids (drag on the cloud, then `T`/`R`/`S` to move, rotate and scale, `F` to fit the
  points inside), rectangle and lasso segmentation, **Auto segment** (clusters the cloud and labels
  each cluster), dimensions (`D`) and guide lines (`U`). Top, front and side views sit beside the
  3D view.
- **Sequences**: drop a zip of point cloud frames, or a folder of them (the demo asks whether the
  folder is one sequence or a sample per file), to label a LiDAR sequence as one sample. A timeline
  plays (`Space`) and steps (arrow keys) through the frames. Press `N` on a shape to add a keyframe
  on the current frame (`Shift+N` removes it); the editor interpolates the shape between keyframes.
  Point segmentation is kept per frame.
- **Texture and octree**: the **Sample** tab attaches a photo as a texture and builds a streaming
  octree (CVPO) in the browser. A sample with an octree can open in streaming mode, which reads the
  octree from memory node by node.
- **Memory only**: everything lives in the tab. Reloading or closing it loses the work, and the
  browser asks first while there is unexported work.
- **Export and resume**: **Export all** downloads `cvp.json` (the CVP format of
  [labeling.cvp.run](https://labeling.cvp.run), plus `track_id`, class hotkeys and an
  `x_labeling_3d` field with the dimensions and guide lines of each sample). Drop it again together
  with the source files to pick up where you left off. Samples are matched by file name. Textures and
  octrees are not exported.

The demo app hides features that need a server: issues and comments, tags, the sample status and
thumbnails.

## Library

```sh
npm i @cvprun/labeling-3d react react-dom i18next react-i18next sonner
```

The editor reads and writes nothing by itself. You implement a **host port**, a module-level object
of hooks, and hand it to `EditorHostProvider`. See [docs/guides/host-port.md](docs/guides/host-port.md)
for every item; [`demo/host/host.ts`](demo/host/host.ts) is a complete in-memory example.

```tsx
import i18n from 'i18next';
import {initReactI18next} from 'react-i18next';
import {Toaster} from 'sonner';

import {
  Editor3D,
  EditorHostProvider,
  editor3dI18n,
  type Editor3DHost,
} from '@cvprun/labeling-3d';
import '@cvprun/labeling-3d/style.css';

// 1. Register the editor strings (ko and en).
void i18n.use(initReactI18next).init({
  lng: 'en',
  resources: {
    en: {[editor3dI18n.ns]: editor3dI18n.resources.en},
    ko: {[editor3dI18n.ns]: editor3dI18n.resources.ko},
  },
});

// 2. Implement the host port once, as a module constant (see docs/guides/host-port.md).
const HOST: Editor3DHost = createMyHost();

// 3. Render the editor in a box with a height.
export function Labeling(props: {
  sampleId: string;
  datasetId: string;
  onOpenSample: (sampleId: string) => void;
  onBack: () => void;
}) {
  return (
    <div style={{height: '100vh', display: 'flex', flexDirection: 'column'}}>
      <EditorHostProvider host={HOST}>
        <Editor3D projectId="my-project" {...props} />
      </EditorHostProvider>
      <Toaster />
    </div>
  );
}
```

Issues, tags, the sample status, thumbnails and sequences are optional bundles of the host port:
leave one out and the editor hides its controls. A sample opens as a sequence when the host gives the
`sequence` bundle and the sample has `frame_count` and `metadata.frames` (see "Sequences" in the host
port guide). Keep the editor mounted while the user moves between samples (only
change `sampleId`); each mount creates four WebGL contexts.

**CSS**, two ways:

- Without Tailwind: import the compiled `@cvprun/labeling-3d/style.css`.
- With Tailwind v4: import `@cvprun/labeling-3d/theme.css` from your own CSS and add
  `@source "../node_modules/@cvprun/labeling-3d/dist-lib";` so the editor's classes are generated
  once, together with yours.

Dark mode follows `<html class="dark">`. `@cvprun/labeling-3d/pointcloud` reads point clouds, builds
octrees and handles label fields outside the editor (for example in an upload screen).

### Requirements

- **Bundler**: Vite. The main thread loads the LAZ decoder (laz-perf) through
  `laz-perf/lib/web/laz-perf.wasm?url`, which your bundler copies as an asset. Other bundlers are not
  tested.
- **Workers**: the parser, octree and auto-segmentation workers are inlined in the package and start
  from `blob:` URLs. No bundler setup is needed.
- **Content Security Policy**: `script-src 'wasm-unsafe-eval'` (WebAssembly), `worker-src blob:`
  (inline workers) and, if your `octreeUrl` returns `blob:` URLs, `connect-src blob:`. See
  [`public/_headers`](public/_headers).
- **Chunk size**: the chunks that carry the parser and octree workers are about 1.1 MB each (330 kB
  gzipped) and load only with the editor or the point cloud library. Raise
  `build.chunkSizeWarningLimit` to 1200 to keep Vite quiet.
- **Octree streaming**: `octreeUrl(datasetId, sampleId)` must answer HTTP Range requests (206).

## Repository layout

| Path           | What                                                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/`         | The npm library. Built to `dist-lib/` by `npm run build:lib`                                                                                            |
| `demo/`        | The demo app. Built to `dist/` by `npm run build`                                                                                                       |
| `e2e-tests/`   | Playwright tests against the built demo app (`files/` holds the test files)                                                                             |
| `docs/guides/` | [Host port](docs/guides/host-port.md) · [Demo app](docs/guides/demo-app.md) · [Publishing](docs/guides/publishing.md) · [Origin](docs/guides/origin.md) |

## Scripts

| Script                  | What                                                                 |
| ----------------------- | -------------------------------------------------------------------- |
| `npm run dev`           | Demo app dev server (port 48913)                                     |
| `npm run build`         | Type check and build the demo app to `dist/`                         |
| `npm run build:lib`     | Build the library to `dist-lib/` (ESM, type declarations, CSS)       |
| `npm run preview`       | Serve `dist/` with `wrangler pages dev` (same headers as production) |
| `npm test`              | Unit tests (Vitest)                                                  |
| `npm run e2e`           | End-to-end tests (Playwright, Chromium) against `dist/`              |
| `npm run pack:check`    | Build the library, check the npm package and run it in a browser     |
| `npm run storybook:dev` | Storybook for the library components (port 6013)                     |
| `./check-all.sh`        | Everything above, in CI order                                        |

The `./node`, `./npm` and `./npx` wrappers install the pinned Node.js version (`.node-version`) into
the repository on first use.

## Deploying the demo app

The demo app is a static site. On Cloudflare Pages, connect this repository with the `React (Vite)`
preset:

| Setting                | Value           |
| ---------------------- | --------------- |
| Build command          | `npm run build` |
| Build output directory | `dist`          |
| Node.js version        | `.node-version` |

Response headers (Content Security Policy and others) come from `public/_headers`.

## Publishing

Push a version tag (`0.1.0`, no `v`) that matches `version` in `package.json`; `.github/workflows/publish.yml` checks
everything and publishes to npm with Trusted Publishing. See
[docs/guides/publishing.md](docs/guides/publishing.md).

## License

[MIT](LICENSE). The sample data in `public/samples/` keeps the license of its source; see
[public/samples/LICENSES.md](public/samples/LICENSES.md).
