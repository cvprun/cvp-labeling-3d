# 게시

## 빌드

`npm run build:lib`(`scripts/build-lib.mjs`)가 `dist-lib/` 를 만든다.

1. JS: vite lib 모드(`vite.lib.config.ts`). 진입점은 `package.json` 의 `exports` 를 따르고(`"./x"` → `src/x.ts`),
   `dependencies` · `peerDependencies` 는 묶지 않는다
2. 타입 선언: `tsc -p tsconfig.lib.json`. 선언 파일의 `@/…` 별칭을 상대 경로로 바꾸고 Node ESM 이 읽도록 `.js`
   확장자(폴더면 `/index.js`)를 붙인다
3. CSS: `style.css`(Tailwind CLI 로 컴파일, Tailwind 를 쓰지 않는 소비자용) · `theme.css`(Tailwind v4 원본,
   Tailwind 를 쓰는 소비자가 자기 CSS 에서 가져온다)

## 점검

`npm run pack:check`(`scripts/pack-check.mjs`)는 라이브러리를 새로 빌드한 뒤 아래를 본다.

| 단계         | 내용                                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| publint      | `--strict`. 경고도 실패다                                                                                  |
| attw         | `--profile esm-only`. CSS · `package.json` 진입점은 뺀다                                                   |
| tarball 목록 | `dist-lib/**` · `package.json` · `README*.md` · `LICENSE` 만 있다                                          |
| 가져오기     | `dist-lib` 의 JS 가 가져오는 패키지가 모두 `dependencies` · `peerDependencies` 에 있다. `node:` 는 안 된다 |
| 스모크       | tarball 을 최소 프로젝트에 풀어 `tsc` 와 `vite build`(React 플러그인)를 경고 없이 돌린다                   |
| 브라우저     | `scripts/pack-smoke-browser.mjs`: 아래 "워커 · wasm" 을 헤드리스 Chromium 에서 확인한다                    |

## 워커 · wasm

편집기는 워커 셋(포인트 클라우드 파서 · CVPO 옥트리 · 자동 분할)과 LAZ 를 푸는 laz-perf(WebAssembly)를 쓴다.

| 자리                   | 라이브러리 빌드의 결과                                                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 메인 스레드의 laz-perf | `laz-perf/lib/web` · `laz-perf/lib/web/laz-perf.wasm?url` 을 묶지 않는다. 소비자의 Vite 가 wasm 을 자산으로 낸다                                      |
| 워커                   | `vite.lib.config.ts` 의 `inlineWorkers` 가 `?worker&inline` 으로 바꾼다. 워커 하나가 three · laz-perf · wasm(base64)까지 한 파일로 줄여 문자열로 든다 |

처음에는 워커를 따로 낸 파일로 두었다. 그 결과물은 `new URL('/assets/…-worker.js', '' + import.meta.url)` 로 워커를
가리켜 소비자의 번들러가 파일을 옮기지 않았고, 브라우저 스모크에서 파싱이 끝나지 않았다. 그래서 인라인으로 바꿨다.
소비자는 설정 없이 쓰지만 다음을 안다.

- 인라인 워커는 `blob:` 주소로 뜬다. CSP 에 `worker-src blob:` 이 있어야 하고, wasm 에 `script-src 'wasm-unsafe-eval'`
  이 있어야 한다(데모 앱의 `public/_headers`)
- 파서 · CVPO 워커를 품은 조각이 각각 약 1.1 MB(gzip 약 330 kB)다. 편집기 · 포인트 클라우드 lib 을 읽을 때만 받는다.
  그래서 스모크의 조각 크기 한도는 `package.json` 의 `config.smokeChunkSizeWarningLimit`(1200 kB)다. 소비자도
  `build.chunkSizeWarningLimit` 을 그만큼 둔다
- 소비자 번들러는 Vite 다(`?url` 을 읽는다). 다른 번들러는 확인하지 않았다

브라우저 스모크(`scripts/pack-smoke-browser.mjs`)는 tarball 을 설치한 폴더에서 `@cvprun/labeling-3d/pointcloud` 를 쓰는
페이지를 빌드하고 데모 앱과 같은 CSP 로 띄워, 메인 스레드(`loadPointCloud`)의 PLY · LAZ 와 두 워커(`parsePointCloudOffThread` ·
`buildCvpoOffThread`)의 LAZ 를 읽는다. 응답 오류 · 콘솔 오류 · 워커 오류가 0 이어야 한다.

## 게시

1. `package.json` 의 `version` 을 올리고 커밋한다
2. 같은 이름의 태그를 민다: `git tag 0.1.0 && git push origin 0.1.0`(`v` 를 붙이지 않는다)
3. `.github/workflows/publish.yml` 이 태그와 `version` 이 같은지 보고, CI 와 같은 점검을 돈 뒤 `npm publish` 한다

인증은 npm 의 Trusted Publishing(OIDC)이다. 저장소에 npm 토큰 비밀을 두지 않는다. npm 의 패키지 설정에서 이 저장소와
`publish.yml` 을 Trusted Publisher 로 등록해야 한다. 패키지가 아직 없어 등록할 수 없으면 첫 버전만 로컬에서
`npm publish --access public` 으로 내고 등록한 뒤 다음 버전부터 태그로 낸다. `publishConfig.provenance` 가 켜져 있어
워크플로가 낸 버전에는 출처 증명이 붙는다.
