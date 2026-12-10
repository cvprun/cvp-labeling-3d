# CLAUDE.md

cvp-labeling-3d: 포인트 클라우드 라벨링 편집기 npm 라이브러리(`@cvprun/labeling-3d`, `src/`)와 서버 없는 데모 앱
(`demo/`). 공개 저장소다. 구조와 스크립트는 [README](README.ko.md) 를 본다.

## 명령어

`node`, `npm`, `npx` 대신 `./node`, `./npm`, `./npx` 를 쓴다(저장소 안의 Node 24).

"모두 통과" 는 `./check-all.sh` 의 모든 단계(format · lint · build · pack · storybook · test · e2e) 통과를 뜻한다.
시험 출력에 콘솔 블록(`stderr |` · `stdout |`)이 있으면 실패로 본다(`env -u AI_AGENT -u CLAUDECODE NO_COLOR=1 ./test run`).

## 두 결과물

| 결과물     | 명령                | 폴더        | 쓰는 곳                                                                      |
| ---------- | ------------------- | ----------- | ---------------------------------------------------------------------------- |
| 데모 앱    | `npm run build`     | `dist/`     | Cloudflare Pages(`React (Vite)` 프리셋)                                      |
| 라이브러리 | `npm run build:lib` | `dist-lib/` | npm(버전 태그 `0.1.0` → `.github/workflows/publish.yml`, Trusted Publishing) |

## 경계

- `src/`(라이브러리)는 `@/…`(자기 `src/`)와 npm 패키지만 가져온다. 상대 경로 · `~/…` · 자기 패키지 이름은 안 된다
- `demo/`(데모 앱)는 `~/…`(자기 `demo/`) · 자기 패키지 이름(공개 진입점) · npm 패키지만 가져온다
- ESLint 와 `src/boundary.test.ts` 가 지킨다. 자세한 것은 [데모 앱 안내서](docs/guides/demo-app.md)
- 편집기의 host 포트를 바꾸면 [host 포트 안내서](docs/guides/host-port.md) · `src/host/fake-host.ts` · `demo/host/host.ts` 를 함께 고친다
- 첫 화면이 읽는 데모 모듈은 라이브러리를 가져오지 않는다(three 가 첫 화면에 실린다). [데모 앱 안내서](docs/guides/demo-app.md) 의 "덩어리"
- 워커는 `new Worker(new URL('@/lib/…-worker.ts', import.meta.url), …)` 꼴로 만든다. 라이브러리 빌드가 이 꼴을 찾아 인라인 워커로 바꾼다([게시](docs/guides/publishing.md) 의 "워커 · wasm")
- 데모 앱의 데이터는 메모리에만 있다. 서버 호출을 더하지 않는다
- 시퀀스(라이다 시계열)는 샘플 하나다. 키프레임 사이에 보간한 가상 객체(`virt_<trackId>_<frame>`)는 스토어 · 저장에
  넣지 않는다. 단일 클라우드의 동작은 바꾸지 않는다([host 포트 안내서](docs/guides/host-port.md) 의 "시퀀스",
  [계획](docs/plans/lidar-sequence.md))

## 시험

- 라이브러리 시험은 `src/**/*.test.{ts,tsx}`, 데모 시험은 `demo/**/*.test.{ts,tsx}` 다(vitest 프로젝트 `lib` · `demo`)
- E2E(`e2e-tests/`)는 `dist/` 를 `wrangler pages dev` 로 띄워 돈다. 모든 시험이 콘솔 오류 · 경고 · CSP 위반 0 을 본다(헤드리스 소프트웨어 WebGL 의 "GPU stall due to ReadPixels" 알림 한 줄만 거른다). 준비물은 `e2e-tests/files/make.mjs`(Node)와 `make-laz.py`(`grid.laz`, laspy)가 만들고 결과 파일을 커밋한다
- 원근 보기의 왼쪽 아래는 도구 안내 카드가 덮는다. E2E 에서 캔버스를 끌 때 그 자리를 피한다
- 편집기 코드의 출처와 기준 커밋은 [이식 기준](docs/guides/origin.md) 에 있다

## 글

- 커밋은 영어 Conventional Commits(제목 50자 이내)
- README.md 는 영어, README.ko.md · CLAUDE.md · docs/ 는 한국어(문어체 `~한다`)
- 공개 저장소다. 비밀 · 개인 이름 · 이메일 · 비공개 저장소의 경로를 넣지 않는다
