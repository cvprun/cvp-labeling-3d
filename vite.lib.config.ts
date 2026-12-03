import react from '@vitejs/plugin-react';
import {defineConfig, type Plugin} from 'vite';

import {isExternal, packageAliases, packageInfo} from './scripts/package-info.mjs';

const ROOT = import.meta.dirname;
const {entries, externals} = packageInfo(ROOT);

const WORKER =
  /new Worker\(\s*new URL\(\s*'(@\/lib\/[\w-]+-worker\.ts)',\s*import\.meta\.url\s*\),/g;

/**
 * 워커를 라이브러리 JS 안에 묶는다(`?worker&inline`, docs/guides/publishing.md 의 "워커 · wasm").
 * 라이브러리 빌드가 따로 낸 워커 파일은 `new URL('/assets/…', '' + import.meta.url)` 로 가리켜져 소비자의
 * 번들러가 옮기지 않는다(404). 데모 앱 빌드는 이 플러그인을 쓰지 않아 워커가 따로 나온다.
 */
function inlineWorkers(): Plugin {
  return {
    name: 'cvp-inline-workers',
    enforce: 'pre',
    transform(code, id) {
      if (!/[\\/]src[\\/]lib[\\/][\w-]+-worker-proxy\.ts$/.test(id)) return null;
      const imports: string[] = [];
      const out = code.replace(WORKER, (_match, path: string) => {
        const name = `InlineWorker${imports.length}`;
        imports.push(`import ${name} from '${path}?worker&inline';`);
        return `new ${name}(`;
      });
      if (imports.length === 0) throw new Error(`${id}: 워커를 찾지 못했다`);
      return {code: `${imports.join('\n')}\n${out}`, map: null};
    },
  };
}

/**
 * npm 라이브러리(src/)의 JS 빌드. 결과는 dist-lib/ 이고 scripts/build-lib.mjs 가 CSS · 타입 선언을 더한다.
 * dependencies · peerDependencies 는 묶지 않는다(소비자의 번들러가 하나로 모은다).
 */
export default defineConfig({
  plugins: [inlineWorkers(), react()],
  resolve: {alias: packageAliases(ROOT)},
  // 인라인 워커는 `blob:` 주소에서 돈다. 상대 경로의 조각을 읽을 수 없으므로 워커 하나를 한 파일로 묶는다.
  // 소비자의 번들러는 문자열로 든 워커를 줄이지 못하므로 여기서 줄인다(라이브러리 JS 는 읽히게 둔다).
  worker: {
    format: 'es',
    rolldownOptions: {output: {codeSplitting: false, minify: true}},
  },
  build: {
    outDir: 'dist-lib',
    emptyOutDir: false,
    copyPublicDir: false,
    sourcemap: true,
    minify: false,
    target: 'es2022',
    lib: {entry: entries, formats: ['es']},
    rolldownOptions: {
      external: id => isExternal(id, externals),
      output: {chunkFileNames: 'chunks/[name]-[hash].js'},
    },
  },
});
