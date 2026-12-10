# cvp-labeling-3d

[English](README.md)

React 용 포인트 클라우드 라벨링 편집기 [`@cvprun/labeling-3d`](https://www.npmjs.com/package/@cvprun/labeling-3d)와,
그것으로 만든 서버 없는 데모 앱이다. 데모에 포인트 클라우드를 끌어다 놓으면 브라우저 안에서 큐보이드 · 3D 점 ·
폴리라인 · 폴리곤 · 키포인트 뼈대 · 점 분할로 라벨링하고, 치수선과 가이드 라인으로 잰다. 파일은 기기 밖으로 나가지
않는다.

## 데모 앱

```sh
./npm ci
./dev            # http://localhost:48913
```

- **파일**: 포인트 클라우드(PLY · PCD · LAS · LAZ · NPY · SLK)와 ASCII 클라우드(TXT · XYZ · CSV). 창 어디에나
  놓거나(폴더도 된다) **파일 추가** 로 고른다. 파일마다 파일 이름의 샘플이 하나 생긴다. 편집기는 샘플을 열 때
  파일을 읽는다
- **샘플**: 아무것도 놓지 않았으면 함께 든 샘플(PandaSet 라이다 · Stanford Bunny · Redwood 거실 조각 · 40 프레임짜리 PandaSet 라이다 시퀀스 셋)을 골라 바로 시작한다. 원본에 라벨이 있으면 라벨도 함께 붙는다
- **클래스**: 도구를 골랐는데 그 도형을 그릴 클래스가 없으면 편집기가 만들기 창을 연다. 3D 키포인트 클래스는 내장
  프리셋(Human3.6M · InterHand2.6M)에서 뼈대를 고른다. **클래스** 탭에서 고치고, 숫자 키 1 ~ 9 로 고른다
- **도구**: 큐보이드(클라우드 위를 끌어 만들고 `T` · `R` · `S` 로 옮기기 · 돌리기 · 크기, `F` 로 안의 점에 맞추기),
  사각형 · 올가미 분할, **자동 분할**(클라우드를 묶어 묶음마다 라벨을 준다), 치수(`D`), 가이드 라인(`U`). 3D 보기
  옆에 평면 · 정면 · 측면 보기가 있다
- **시퀀스**: 포인트 클라우드 프레임을 담은 zip 이나 폴더를 놓으면(폴더는 시퀀스 하나로 넣을지 파일마다 샘플로
  넣을지 묻는다) 라이다 시계열을 샘플 하나로 라벨링한다. 시간줄에서 재생(`Space`)하고 화살표 키로 프레임을 옮긴다.
  도형을 고르고 `N` 을 누르면 지금 프레임에 키프레임을 더하고(`Shift+N` 은 지운다), 키프레임 사이는 편집기가 보간해
  보인다. 점 분할은 프레임마다 따로 둔다
- **텍스처와 옥트리**: **샘플** 탭에서 사진을 텍스처로 붙이고, 흘려 받기용 옥트리(CVPO)를 브라우저 안에서 만든다.
  옥트리가 있는 샘플은 스트리밍 모드로 열 수 있고, 이때 메모리의 옥트리를 노드 단위로 읽는다
- **메모리만**: 작업은 탭 안에만 있다. 새로 고치거나 닫으면 사라지고, 내보내지 않은 작업이 있으면 브라우저가 먼저
  묻는다
- **내보내기와 이어하기**: **모두 내보내기** 가 `cvp.json`([labeling.cvp.run](https://labeling.cvp.run) 의 CVP
  꼴에 `track_id` · 클래스 단축키 · 샘플별 치수선과 가이드 라인을 담은 `x_labeling_3d` 칸을 더한 것)을
  내려받는다. 원본 파일과 함께 다시 놓으면 이어서 작업한다. 샘플은 파일 이름으로 맞춘다. 텍스처와 옥트리는
  내보내지 않는다

데모 앱은 서버가 필요한 기능(이슈 · 코멘트, 태그, 샘플 작업 상태, 썸네일)을 숨긴다.

## 라이브러리

```sh
npm i @cvprun/labeling-3d react react-dom i18next react-i18next sonner
```

편집기는 스스로 아무것도 읽거나 쓰지 않는다. 훅을 모은 모듈 상수인 **host 포트**를 구현해 `EditorHostProvider` 에
준다. 항목은 [docs/guides/host-port.md](docs/guides/host-port.md) 에, 메모리로 구현한 온전한 예는
[`demo/host/host.ts`](demo/host/host.ts) 에 있다.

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

// 1. 편집기 문구(ko · en)를 등록한다.
void i18n.use(initReactI18next).init({
  lng: 'ko',
  resources: {
    en: {[editor3dI18n.ns]: editor3dI18n.resources.en},
    ko: {[editor3dI18n.ns]: editor3dI18n.resources.ko},
  },
});

// 2. host 포트를 모듈 상수로 한 번 구현한다(docs/guides/host-port.md).
const HOST: Editor3DHost = createMyHost();

// 3. 높이가 있는 상자 안에 편집기를 그린다.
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

이슈 · 태그 · 샘플 작업 상태 · 썸네일 · 시퀀스는 host 포트의 선택 묶음이다. 빼면 편집기가 그 화면을 감춘다.
host 가 `sequence` 묶음을 주고 샘플에 `frame_count` 와 `metadata.frames` 가 있으면 시퀀스로 연다(host 포트 안내서의
"시퀀스"). 샘플을 옮길
때는 편집기를 다시 만들지 말고 `sampleId` 만 바꾼다. 편집기를 그릴 때마다 WebGL 문맥이 넷 생긴다.

**CSS** 는 두 길이다.

- Tailwind 없이: 빌드한 `@cvprun/labeling-3d/style.css` 를 가져온다
- Tailwind v4 와 함께: 자기 CSS 에서 `@cvprun/labeling-3d/theme.css` 를 가져오고
  `@source "../node_modules/@cvprun/labeling-3d/dist-lib";` 를 더한다. 편집기의 클래스가 자기 것과 함께 한 번만
  만들어진다

어두운 모드는 `<html class="dark">` 를 따른다. `@cvprun/labeling-3d/pointcloud` 는 편집기 밖(업로드 화면 등)에서
포인트 클라우드 읽기 · 옥트리 만들기 · 라벨 필드 다루기를 한다.

### 요구 사항

- **번들러**: Vite. 메인 스레드는 LAZ 를 푸는 laz-perf 를 `laz-perf/lib/web/laz-perf.wasm?url` 로 읽고, 번들러가
  wasm 을 자산으로 옮긴다. 다른 번들러는 확인하지 않았다
- **워커**: 파서 · 옥트리 · 자동 분할 워커는 패키지 안에 인라인으로 들어 있고 `blob:` 주소에서 뜬다. 번들러 설정이
  필요 없다
- **CSP**: `script-src 'wasm-unsafe-eval'`(WebAssembly), `worker-src blob:`(인라인 워커), `octreeUrl` 이 `blob:`
  주소를 돌려주면 `connect-src blob:`. [`public/_headers`](public/_headers) 를 본다
- **조각 크기**: 파서 · 옥트리 워커를 품은 조각이 각각 약 1.1 MB(gzip 약 330 kB)이고, 편집기나 포인트 클라우드 lib 을
  읽을 때만 받는다. Vite 경고를 없애려면 `build.chunkSizeWarningLimit` 을 1200 으로 둔다
- **옥트리 스트리밍**: `octreeUrl(datasetId, sampleId)` 는 HTTP Range 요청에 206 으로 답해야 한다

## 저장소 구조

| 자리           | 내용                                                                                                                                                |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/`         | npm 라이브러리. `npm run build:lib` 이 `dist-lib/` 로 빌드한다                                                                                      |
| `demo/`        | 데모 앱. `npm run build` 가 `dist/` 로 빌드한다                                                                                                     |
| `e2e-tests/`   | 빌드한 데모 앱을 도는 Playwright 시험(`files/` 에 시험 파일)                                                                                        |
| `docs/guides/` | [host 포트](docs/guides/host-port.md) · [데모 앱](docs/guides/demo-app.md) · [게시](docs/guides/publishing.md) · [이식 기준](docs/guides/origin.md) |

## 스크립트

| 스크립트                | 하는 일                                                             |
| ----------------------- | ------------------------------------------------------------------- |
| `npm run dev`           | 데모 앱 개발 서버(포트 48913)                                       |
| `npm run build`         | 타입 검사 후 데모 앱을 `dist/` 로 빌드                              |
| `npm run build:lib`     | 라이브러리를 `dist-lib/` 로 빌드(ESM · 타입 선언 · CSS)             |
| `npm run preview`       | `dist/` 를 `wrangler pages dev` 로 띄운다(배포와 같은 헤더)         |
| `npm test`              | 단위 시험(Vitest)                                                   |
| `npm run e2e`           | `dist/` 를 도는 E2E 시험(Playwright, Chromium)                      |
| `npm run pack:check`    | 라이브러리를 빌드하고 npm 패키지를 점검한 뒤 브라우저에서 돌려 본다 |
| `npm run storybook:dev` | 라이브러리 부품의 Storybook(포트 6013)                              |
| `./check-all.sh`        | 위 모두를 CI 순서로                                                 |

`./node` · `./npm` · `./npx` 는 처음 쓸 때 고정한 Node.js 판(`.node-version`)을 저장소 안에 설치한다.

## 데모 앱 배포

데모 앱은 정적 사이트다. Cloudflare Pages 에서 이 저장소를 `React (Vite)` 프리셋으로 잇는다.

| 설정           | 값              |
| -------------- | --------------- |
| 빌드 명령      | `npm run build` |
| 빌드 출력 폴더 | `dist`          |
| Node.js 판     | `.node-version` |

응답 헤더(CSP 등)는 `public/_headers` 에서 온다.

## 게시

`package.json` 의 `version` 과 같은 태그(`0.1.0` 처럼 `v` 없이)를 푸시하면 `.github/workflows/publish.yml` 이 모두 점검하고 Trusted
Publishing 으로 npm 에 게시한다. [docs/guides/publishing.md](docs/guides/publishing.md) 를 본다.

## 라이선스

[MIT](LICENSE). `public/samples/` 의 샘플 데이터는 원본의 라이선스를 따른다
([public/samples/LICENSES.md](public/samples/LICENSES.md)).
