/**
 * 3D 패키지의 브라우저 스모크(`scripts/pack-check.mjs` 가 tarball 스모크 뒤에 부른다, docs/guides/publishing.md).
 *
 * 소비자처럼 tarball 을 설치한 폴더에서 `@cvprun/labeling-3d/pointcloud` 를 쓰는 페이지를 `vite build` 하고,
 * 데모 앱과 같은 CSP(`public/_headers`)로 띄워 헤드리스 Chromium 에서 아래를 본다.
 *
 * - 메인 스레드의 `loadPointCloud` 가 PLY(three 의 PLYLoader)와 LAZ(laz-perf wasm)를 읽는다
 * - 파서 워커(`parsePointCloudOffThread`)와 CVPO 워커(`buildCvpoOffThread`)가 뜨고 같은 결과를 낸다
 * - 응답 오류(4xx · 5xx) · 콘솔 오류 · 페이지 오류 · CSP 위반 · 워커의 `error` 가 0 이다
 */
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

import {chromium} from '@playwright/test';
import {build, preview} from 'vite';

const PORT = 48933;

/** 점 8 × 8 × 8 개의 ASCII PLY(색 포함). */
function cubePly() {
  const rows = [];
  for (let x = 0; x < 8; x++)
    for (let y = 0; y < 8; y++)
      for (let z = 0; z < 8; z++)
        rows.push(`${x} ${y} ${z} ${x * 32} ${y * 32} ${z * 32}`);
  return [
    'ply',
    'format ascii 1.0',
    `element vertex ${rows.length}`,
    'property float x',
    'property float y',
    'property float z',
    'property uchar red',
    'property uchar green',
    'property uchar blue',
    'end_header',
    ...rows,
    '',
  ].join('\n');
}

/** `public/_headers` 의 `/*` 절에서 CSP 를 읽는다. */
function demoCsp(root) {
  const line = readFileSync(join(root, 'public/_headers'), 'utf8')
    .split('\n')
    .find(l => l.trim().startsWith('Content-Security-Policy:'));
  if (!line) throw new Error('public/_headers 에 CSP 가 없다');
  return line.trim().slice('Content-Security-Policy:'.length).trim();
}

const PAGE = `
import {
  buildCvpoOffThread,
  loadPointCloud,
  parsePointCloudOffThread,
} from '@cvprun/labeling-3d/pointcloud';

// 편집기가 만드는 워커를 세어 두고 오류를 모은다(실패하면 조용히 메인 스레드로 돌아가는 길을 막는다).
const workerErrors = [];
let workers = 0;
const NativeWorker = window.Worker;
window.Worker = class extends NativeWorker {
  constructor(url, options) {
    super(url, options);
    workers += 1;
    this.addEventListener('error', () => workerErrors.push(String(options?.name ?? url)));
  }
};

async function read(name) {
  const response = await fetch('/' + name);
  return response.arrayBuffer();
}

async function run() {
  const ply = await read('cube.ply');
  const laz = await read('grid.laz');
  const mainPly = await loadPointCloud(ply.slice(0), 'cube.ply');
  const mainLaz = await loadPointCloud(laz.slice(0), 'grid.laz');
  const workerLaz = await parsePointCloudOffThread(laz.slice(0), 'grid.laz');
  const cvpo = await buildCvpoOffThread(new Blob([laz]), 'grid.laz');
  return {
    mainPly: mainPly.count,
    mainPlyColors: mainPly.colors !== null,
    mainLaz: mainLaz.count,
    workerLaz: workerLaz.count,
    cvpoNodes: cvpo.nodeCount,
    workers,
    workerErrors,
  };
}

run().then(
  result => (window.__smoke = result),
  error => (window.__smoke = {error: String(error && error.stack || error)})
);
`;

/** @param {{root: string, smoke: string}} options */
export default async function browserSmoke({root, smoke}) {
  const dir = join(smoke, 'browser');
  mkdirSync(join(dir, 'public'), {recursive: true});
  writeFileSync(join(dir, 'main.js'), PAGE);
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><html><body><script type="module" src="/main.js"></script></body></html>\n'
  );
  writeFileSync(join(dir, 'public/cube.ply'), cubePly());
  writeFileSync(
    join(dir, 'public/grid.laz'),
    readFileSync(join(root, 'e2e-tests/files/grid.laz'))
  );

  await build({
    root: dir,
    configFile: false,
    logLevel: 'warn',
    build: {
      // 이 빌드는 동작만 본다. 한 페이지가 두 워커를 함께 실어 조각이 크다(소비자 조각 크기는 앞의 스모크가 본다).
      chunkSizeWarningLimit: 4096,
      rolldownOptions: {
        output: {
          codeSplitting: {groups: [{name: 'vendor', test: /node_modules/}]},
        },
      },
    },
  });

  const server = await preview({
    root: dir,
    configFile: false,
    logLevel: 'warn',
    preview: {
      port: PORT,
      strictPort: true,
      headers: {'Content-Security-Policy': demoCsp(root)},
    },
  });
  const browser = await chromium.launch();
  const problems = [];
  try {
    const page = await browser.newPage();
    page.on(
      'console',
      m => m.type() === 'error' && problems.push(`console: ${m.text()}`)
    );
    page.on('pageerror', e => problems.push(`pageerror: ${e.message}`));
    page.on(
      'response',
      r => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`)
    );
    await page.goto(`http://localhost:${PORT}/`);
    const done = await page
      .waitForFunction(() => '__smoke' in globalThis, null, {timeout: 30_000})
      .then(() => true)
      .catch(() => false);
    const result = done ? await page.evaluate(() => globalThis.__smoke) : null;
    console.log('브라우저 스모크:', JSON.stringify(result));
    if (!result) problems.push('30초 안에 끝나지 않았다');
    else if (result.error) problems.push(result.error);
    else {
      if (result.mainPly !== 512 || !result.mainPlyColors)
        problems.push('PLY 를 읽지 못했다');
      if (result.mainLaz !== 1600) problems.push('메인 스레드에서 LAZ 를 읽지 못했다');
      if (result.workerLaz !== 1600) problems.push('파서 워커가 LAZ 를 읽지 못했다');
      if (!(result.cvpoNodes >= 1)) problems.push('CVPO 워커가 옥트리를 만들지 못했다');
      if (result.workers < 2) problems.push(`워커가 ${result.workers}개만 떴다`);
      if (result.workerErrors.length > 0)
        problems.push(`워커 오류: ${result.workerErrors.join(', ')}`);
    }
  } finally {
    await browser.close();
    await new Promise(resolve => server.httpServer.close(resolve));
  }
  if (problems.length > 0) {
    throw new Error(`브라우저 스모크 실패:\n${problems.join('\n')}`);
  }
}
