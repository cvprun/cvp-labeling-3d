# 데모 앱

`demo/` 는 라이브러리를 쓰는 서버 없는 정적 웹 앱이다. 지금은 빈 화면 안내만 있다(데모 앱은 플랜의 Phase 12).

## 경계

| 자리         | 가져올 수 있는 것                                                          |
| ------------ | -------------------------------------------------------------------------- |
| `src/`       | `@/…`(자기 `src/`)와 npm 패키지                                            |
| `demo/`      | `~/…`(자기 `demo/`) · `@cvprun/labeling-3d` 와 그 공개 진입점 · npm 패키지 |
| `e2e-tests/` | Playwright 와 Node 내장 모듈                                               |

ESLint `no-restricted-imports` 가 편집 중에 알리고, `src/boundary.test.ts` 가 동적 `import()` · `new URL()` ·
`vi.mock()` 의 경로까지 본다. 데모는 패키지 이름으로만 라이브러리를 가져오므로 공개 진입점에 없는 것은 쓰지
못한다. 개발 · 빌드에서는 `scripts/package-info.mjs` 의 별칭이 패키지 이름을 `src/` 로 잇는다.

## 부수 효과

루트 `package.json` 의 `"sideEffects": ["**/*.css"]` 는 라이브러리 소비자를 위한 값이다. 데모 파일까지
부수 효과가 없다고 읽히면 데모 빌드가 비어 버리므로 `demo/package.json` 이 `"sideEffects": true` 로 덮는다.

## 헤더

`public/_headers` 가 Cloudflare Pages 의 응답 헤더(CSP 등)다. LAZ 를 푸는 laz-perf(WebAssembly) 때문에
`script-src` 에 `'wasm-unsafe-eval'` 이 있다(2D · 시계열에는 없다). `./dev` 는 이 파일을 쓰지 않으므로 E2E 는
`npm run preview`(`wrangler pages dev dist`)로 띄운 결과를 본다.
