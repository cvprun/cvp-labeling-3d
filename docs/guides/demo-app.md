# 데모 앱

`demo/` 는 라이브러리를 쓰는 서버 없는 정적 웹 앱이다. 포인트 클라우드를 끌어다 놓으면 브라우저 메모리에서
라벨링하고, 결과는 CVP JSON 으로 내려받는다. 새로 고치면 작업이 사라진다.

## 구조

| 자리                    | 내용                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `demo/App.tsx`          | 화면 하나(라우터 없음). 위 띠 · 빈 화면 · 샘플 목록 또는 편집기 · 지우기 확인 · 놓기 덮개 · 토스트를 조립한다                               |
| `demo/EditorScreen.tsx` | 편집기 화면. 처음 샘플을 열 때 늦게 읽는다(`React.lazy`). 편집기 문구 묶음(`editor3dI18n`)도 이때 등록한다                                  |
| `demo/host/`            | 메모리 스토어(`store.ts`) · 변경 동작(`actions.ts`) · host 포트 구현(`host.ts`) · 메모리 변경(`mutation.ts`) · 옥트리(`octree.ts`)          |
| `demo/intake/`          | 포인트 클라우드 가리기(`pointcloud.ts`), 놓인 파일 넣기(`ingest.ts`), zip 색인(`zip-index.ts`), 데모 샘플(`samples.ts` · `demo-samples.ts`) |
| `demo/cvp/`             | CVP 매니페스트 쓰기(`build.ts`) · 읽기(`parse.ts`)                                                                                          |
| `demo/presets/`         | 내장 키포인트 프리셋. labeling.cvp.run 의 템플릿 사본(`templates.ts`) 가운데 3D 인 것(`index.ts`)                                           |
| `demo/chrome/`          | 위 띠(CVP 로고 · 언어 · 테마 · 저장소) · 샘플 고르기 · 빈 화면 · 샘플 목록 · 놓기 · 폴더 묻기 · 내려받기 · 테마 · 떠나기 확인               |
| `demo/ui/`              | 단추 · 대화상자 · 입력 칸 · 선택 상자(라이브러리의 `ui/` 는 공개 진입점이 아니라 데모가 사본을 둔다)                                        |
| `demo/i18n/`            | 데모 문구(`demo` 네임스페이스, ko · en)와 편집기 문구 등록 함수(`registerEditorStrings`)                                                    |

## 흐름

1. 파일을 놓거나(창 어디든, 폴더도) "파일 추가" 로 고른다. 처음 놓으면 첫 샘플을 편집기로 연다
2. `ingest.ts` 가 포인트 클라우드를 먼저 샘플로 더하고, 그 뒤에 `.json`(CVP)을 적용한다. 그래서 놓는 순서와
   무관하게 CVP 의 라벨이 같은 이름의 샘플을 찾는다
3. 종류는 확장자로만 가린다. 받는 것은 labeling.cvp.run 의 포인트 클라우드 데이터셋과 같다: `ply` · `pcd` ·
   `las` · `laz` · `npy` · `slk` 와 ASCII `txt` · `xyz` · `csv`. 파일은 놓을 때 읽지 않는다. 편집기가 열 때
   `getSampleContent` 로 받아 풀고, 풀지 못하면 편집기가 오류를 보인다
4. 샘플 행은 labeling.cvp.run 의 업로드가 만드는 값과 같다: `sample_type` 은 `point_cloud`, 폭 · 높이 · 길이 ·
   `frame_count` 는 비우고 `metadata` 는 빈 객체다. 샘플 이름은 파일 이름이고, 같은 이름은 건너뛴다(폴더 안의
   경로는 쓰지 않는다)
5. 시퀀스(라이다 시계열, [host 포트](host-port.md) 의 "시퀀스"): zip 하나는 시퀀스 하나다. `zip-index.ts` 가 zip 의
   중앙 디렉터리만 읽어 항목 목록을 만들고, 안의 포인트 클라우드를 경로의 자연 정렬(`2` 가 `10` 앞)로 프레임에 둔다.
   항목은 편집기가 그 프레임을 받을 때 푼다(저장은 잘라 내고, deflate 는 `DecompressionStream`). ZIP64 · 암호 ·
   다른 압축은 받지 않는다. `coord.npy` 가 든 zip(Pointcept 묶음)과 포인트 클라우드가 없는 zip 은 건너뛴다.
   포인트 클라우드가 2개 이상 든 폴더를 놓으면 "파일마다 샘플 / 폴더마다 시퀀스" 를 묻는다(닫으면 넣지 않는다).
   시퀀스 샘플 행은 `frame_count`(프레임 수) · `metadata.frames`(프레임마다 `{name}`) · `metadata.fps`(10)를 채운다.
   이름은 zip 이름 또는 폴더 이름이다. 샘플 목록은 프레임 수를 함께 보인다
6. 클래스는 편집기가 만들고 고친다(도구를 눌렀는데 맞는 클래스가 없으면 만들기 창이 뜬다). 3D 키포인트 클래스는
   내장 프리셋(Human3.6M · InterHand2.6M)에서 뼈대를 고른다. 프리셋 관리 화면은 없다
7. 편집기의 뒤로 가기와 위 띠 고르기의 첫 항목은 샘플 목록(이름 · 라벨 수)으로 간다. 3D 는 썸네일이 없다
8. 편집기가 저장하면(Ctrl+S · 저장 단추 · 30초 자동 저장) 스토어의 어노테이션 · 치수선 · 가이드가 바뀌고 "내보내지
   않은 작업" 이 켜진다. 이 동안 탭을 닫거나 새로 고치면 브라우저가 묻는다. "모두 내보내기" 가 이를 끈다("이 샘플
   내보내기" 는 끄지 않는다)

샘플을 옮겨도 편집기를 다시 만들지 않는다(`EditorScreen` 의 `key` 는 `loadRevision` 뿐이다). labeling 의 화면과
같고, 다시 만들면 샘플마다 WebGL 문맥 넷이 새로 생긴다.

## 위 띠

왼쪽의 CVP 로고는 <https://www.cvp.run> 을 새 탭으로 연다(데모의 작업을 잃지 않게). 로고는 글자 없는 올빼미 얼굴로,
도형은 app.cvp.run 의 `assets/cvp-face.svg` 사본이다(`demo/chrome/CvpLogo.tsx`). 오른쪽의 언어 · 테마는 아이콘만
보이는 선택 상자(Radix Select, labeling.cvp.run 의 `Switchers.tsx` 와 같은 모양)이고 테마 아이콘은 고른 값(해 · 달 ·
모니터)을 따른다. 저장소 링크는 GitHub 마크다. lucide-react 1.x 는 상표 아이콘을 싣지 않으므로 이 마크만
Octicons(MIT)의 도형을 `demo/chrome/Switchers.tsx` 에 둔다.

탭 아이콘(`public/favicon.svg`)은 app.cvp.run 의 `favicon.svg` 에 이 라이브러리의 배지(청록색 바탕의 정육면체)를
얹은 것이다. 배지의 색과 그림은 `cvp-*` 라이브러리마다 달라 데모를 여럿 열어도 탭에서 구분된다.

## 데모 샘플

샘플이 없으면 빈 화면이 "샘플로 해 보기" 카드를 보인다. 카드를 고르면 `public/samples/` 의 파일을 같은 출처에서
받아(`fetch`) `File` 로 만든 뒤 놓은 파일과 같은 길(`ingestFiles`)로 넣는다. 그래서 CSP 는 `connect-src 'self'` 로
충분하다. 받는 동안 카드가 돌고 다른 카드는 막히며, 받지 못하면 토스트로 알린다. 카드는 한 줄에 세 장씩 놓이고(좁은
화면에서는 세로로 쌓인다) 놓는 곳은 카드 세 장의 너비다. 첫 줄이 단일 클라우드, 둘째 줄이 시퀀스다. 원본 데이터셋에 라벨이 있으면 묶음에 라벨 파일(`.cvp.json`, CVP
매니페스트)이 함께 들어 있어, 놓은 CVP 처럼 같은 이름의 샘플에 붙는다. 라벨 파일은 labeling.cvp.run 의 공식 데이터셋
manifest 를 `scripts/official-cvp.mjs` 로 바꾼 것이다(클래스 번호를 이름으로 바꾸고 도형은 그대로 옮기며, 쓰는 클래스만
남긴다). 한 줄 JSON 이라 Prettier 는 `public/samples/` 를 보지 않는다(`.prettierignore`).

목록은 `demo/intake/samples.ts`(저장소마다 다르다)이고 지금은 PandaSet 라이다(PLY, 점별 분류 20종 · 큐보이드 47개 라벨)
· Stanford Bunny(PLY) · Redwood 거실 조각(PCD) 세 묶음이다. PandaSet 은 www.cvp.run 의 3D 편집기 그림이 쓰는 프레임을
`scripts/pandaset-sample.mjs` 로 바꾼 것이다. 원본은 Z-up 이고 편집기는 처음에 Y-up 으로 열므로 (x, y, z) → (x, z, -y)
로 돌리고, 큐보이드는 치수 [dx, dz, dy] · 회전 [0, yaw, 0] 으로 옮긴다. 큐보이드마다 상자 안의 점 수가 돌리기 전과 같다.
받기(`demo/intake/demo-samples.ts`)와 카드(`demo/chrome/SamplePicker.tsx`)는 세 저장소에서 같은 파일이다. 파일은
labeling.cvp.run 의 공식 데이터셋(`public/official/`)에서 옮겼고, 저장소의 MIT 가 아니라 원본의 라이선스를
따른다(`public/samples/LICENSES.md`). 카드는 출처 링크를 함께 보인다. `demo/intake/samples.test.ts` 가 목록의 파일이
있고 크기 합이 맞는지 본다. 라이브러리 빌드는 `public/` 을 옮기지 않으므로(`copyPublicDir: false`) npm 패키지에는
들어가지 않는다.

## 시퀀스 샘플

둘째 줄은 PandaSet(CC BY 4.0)의 시퀀스 셋이다. 묶음마다 프레임 40개를 담은 zip 하나와 라벨 파일 하나이고, zip 은
놓은 zip 처럼 시퀀스 샘플 하나가 된다.

| 묶음                   | 원본      | 장면                                 | 라벨                                                            | 크기    |
| ---------------------- | --------- | ------------------------------------ | --------------------------------------------------------------- | ------- |
| `pandaset-004`(교차로) | 004, 0–39 | 신호를 기다리는 교차로(차량 정지)    | 큐보이드 트랙 82개(키프레임 256)                                | 2.79 MB |
| `pandaset-018`(거리)   | 018, 0–39 | 보행자가 많은 바닷가 거리(거의 정지) | 큐보이드 트랙 41개(키프레임 296)                                | 2.87 MB |
| `pandaset-115`(주행)   | 115, 0–39 | 다차로 도로를 천천히 주행(4초에 8 m) | 큐보이드 트랙 49개(키프레임 153) · 프레임별 점 분할 14종(531줄) | 2.67 MB |

만드는 법: `uv run scripts/pandaset-sequences.py [작업 폴더] [출력 폴더]`. 공개 미러의 `pandaset.zip`(약 44.5 GB)을
통째로 받지 않고 HTTP 범위 요청으로 중앙 디렉터리와 필요한 항목(약 470 MB)만 받는다. 원본의 pandas 피클은
DataFrame 에 드는 이름만 허용한 해제기로 푼다. 같은 입력이면 같은 파일이 나온다(씨앗 · zip 날짜 · LAS 날짜 고정).

- 점: 회전식 라이다(`d == 0`)의 점 가운데 차량 경로에서 40 m 안의 것을 프레임마다 1만 5천 개 뽑아 0.01 m 로
  양자화한다(LAZ). 분할을 싣는 묶음은 점을 분류 순으로 놓아 RLE 가 짧다
- 좌표: 월드 축은 그대로 두고 Z-up 을 Y-up 으로 돌린다 — (x, y, z) → (x, z, -y), 치수 [dx, dz, dy], 회전
  [0, yaw, 0]. 원점은 첫 프레임의 Y-up 경계 최솟값이다(모든 프레임에 같은 이동). 편집기는 LAZ 를 경계 최솟값을 빼고
  읽고 시퀀스는 모든 프레임을 첫 프레임의 것에 맞추므로([host 포트](host-port.md) 의 "시퀀스"), 첫 프레임의 최솟값을
  0 으로 두면 파일 좌표가 곧 편집기 좌표다. 프레임마다 모든 상자에서 상자 안의 점 수가 돌리기 전과 같은지 스크립트가
  확인하고, E2E 는 0 · 39 프레임의 상자 안에서 편집기가 칠하는 점 수가 파일에서 센 수와 같은지 본다
- 큐보이드: 회전식 라이다의 상자만 쓰고, 뽑은 점이 평균 5개보다 적게 드는 객체는 뺀다. 이어서 보이는 구간마다 트랙
  하나이고 `track_id` 는 원본 객체 id 다. 키프레임은 사이를 이은 상자가 프레임마다의 원본에서 위치 5 cm · 요 1° ·
  치수 2 cm 안이 되도록 고른다

`demo/intake/sequence-samples.test.ts` 가 프레임 수 · 점 수, 트랙의 키프레임, 분할의 `count` 를 본다.

## host 포트 구현

| 항목                                                                              | 데모의 값                                                                                                  |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `useWritable` · `useCurrentUserId`                                                | 늘 쓰기 가능 · `'local'`                                                                                   |
| `useKeypointPresets`                                                              | 내장 프리셋(모듈 상수)                                                                                     |
| `useSampleThumbnailUrl`                                                           | 늘 null(3D 썸네일은 서버가 그린다)                                                                         |
| `usePrefetchNeighbor` · `useRefreshAnnotations`                                   | 아무것도 하지 않는다                                                                                       |
| `getSampleContent`                                                                | 놓은 `File` 을 그대로 준다                                                                                 |
| `sequence.getSampleFrameContent`                                                  | 시퀀스 프레임의 원본. zip 은 그 항목을 풀어 주고, 폴더는 놓은 `File` 을 준다(`frameSources`)               |
| `useCreateClass` · `useUpdateClass`                                               | 이름이 비었거나 겹치면 번역된 문구로 던진다(편집기가 토스트로 띄운다)                                      |
| `useUpdateSample`                                                                 | 이름 · `metadata` 를 바꾼다(텍스처 정합)                                                                   |
| `useSampleDimensions` · `useSampleGuides` · `useReplaceSample{Dimensions,Guides}` | 샘플별로 통째로 바꾼다. 사용자가 하나라 `expectedUpdatedAt` 은 보지 않는다                                 |
| `useUploadSampleTexture` · `useDeleteSampleTexture` · `getSampleTexture`          | 열린 샘플에 이미지 `File` 을 붙이고 `metadata.texture` 를 적는다. 붙일 때마다 `storage_key` 가 새로 바뀐다 |
| `useUploadSampleOctree` · `useDeleteSampleOctree` · `octreeUrl`                   | 아래 "옥트리"                                                                                              |
| `issues` · `tags` · `sampleStatus` · `thumbnail`                                  | 주지 않는다. 편집기가 해당 화면을 감춘다(`sequence` 만 준다)                                               |

## 옥트리

"3D 최적화(octree) 생성" 은 라이브러리의 CVPO 워커(`@cvprun/labeling-3d/pointcloud` 의 `buildCvpoOffThread`)로
브라우저 안에서 옥트리를 만든다(`demo/host/octree.ts`, labeling 의 `lib/sample-octree.ts` 에서 올리기를 뺀 것).
결과 Blob 은 `URL.createObjectURL` 로 `blob:` 주소를 받아 스토어에 두고, 샘플의 `metadata.octree` 에 labeling 이
올리기를 마칠 때 적는 칸(`format: 'cvpo'` · 점 수 · 노드 수 · 루트 크기 · 파일 크기)을 적는다.

편집기는 스트리밍 모드에서 `octreeUrl` 에 HTTP Range 요청을 한다. 브라우저는 `blob:` 주소의 Range 요청에
206(Partial Content)으로 답하므로 서버 없이 흘려 받는다. CSP 의 `connect-src` 에 `blob:` 이 있어야 한다.
옥트리를 지우거나 모두 지우면 `blob:` 주소를 돌려준다. 옥트리와 텍스처는 내보내지 않는다(원본에서 다시 만든다).

워커의 진행 알림은 결과와 다른 통로(comlink 의 콜백 프록시)로 와서 결과보다 늦을 수 있다. `octree.ts` 는 끝난
뒤에 온 알림을 버린다. 그러지 않으면 늦은 알림이 편집기의 진행 창을 다시 연다.

## CVP

`build.ts` 는 labeling.cvp.run 의 CVP 내보내기와 같은 꼴에 어노테이션의 `track_id` 와 클래스의 `hotkey` 를 더한다.
클래스의 `settings` 에는 키포인트 뼈대가 있다. 치수선 · 가이드는 `x_labeling_3d` 칸에 샘플 이름별로 싣는다
(`{"scan.ply": {"dimensions": […], "guides": […]}}`, 둘 다 없는 샘플은 싣지 않는다). 한 줄은 `kind` · `geometry` ·
`label` · `is_hidden` · `is_locked` 이다. labeling 의 CVP 업로드는 이 칸을 모르므로 무시한다. 시퀀스 샘플의
어노테이션은 `frame_index` · `track_id` 를 그대로 싣는다(점 분할은 프레임마다 한 줄씩). 시퀀스 샘플의 이름은 zip
이름 또는 폴더 이름이므로, 같은 zip · 폴더와 함께 다시 놓으면 프레임과 트랙을 이어서 연다.

`parse.ts` 는 이 칸들을 읽고 모르는 칸은 무시한다. 종류를 모르거나 도형이 없는 치수선 · 가이드는 읽지 못한 줄로
센다. 클래스는 이름으로 맞추고, 없으면 힌트(색 · 도형 · 설정 · 단축키)로 만든다. 단축키가 `null` 이면 단축키 없는
클래스로, 칸이 없으면(labeling 의 CVP) 빈 단축키를 준다.

## 경계

| 자리         | 가져올 수 있는 것                                                          |
| ------------ | -------------------------------------------------------------------------- |
| `src/`       | `@/…`(자기 `src/`)와 npm 패키지                                            |
| `demo/`      | `~/…`(자기 `demo/`) · `@cvprun/labeling-3d` 와 그 공개 진입점 · npm 패키지 |
| `e2e-tests/` | Playwright 와 Node 내장 모듈                                               |

ESLint `no-restricted-imports` 가 편집 중에 알리고, `src/boundary.test.ts` 가 동적 `import()` · `new URL()` ·
`vi.mock()` 의 경로까지 본다. 데모는 패키지 이름으로만 라이브러리를 가져오므로 공개 진입점에 없는 것은 쓰지
못한다. 개발 · 빌드에서는 `scripts/package-info.mjs` 의 별칭이 패키지 이름을 `src/` 로 잇는다.

## 덩어리

첫 화면(빈 화면 · 샘플 목록)은 React 와 데모 코드(~273 kB, 위 띠의 Radix Select 와 폴더 묻기 창을 품는다)만 받는다. zip 색인은 받기 모듈(`ingest.ts`)과 함께 처음 놓을 때 받는다. 편집기 화면 · three · dnd-kit 은 처음 샘플을
열 때 받는다. 그래서 첫 화면이 읽는 모듈(`demo/i18n/` 등)은 라이브러리를 가져오지 않는다. 덩어리 나누기는
`package.json` 의 `config.demoChunks` 에 둔다(`vite.config.ts` 는 세 저장소에서 같은 파일이고
`scripts/package-info.mjs` 가 이 값을 `codeSplitting.groups` 로 바꾼다). React 를 먼저 떼어 내고(그러지 않으면 뒤
그룹이 React 를 끌어간다) three 본체(`three/build`) · 로더와 컨트롤(`three/examples`) · dnd-kit 을 따로 둔다. three
본체(~715 kB)와 편집기 화면(~660 kB)이 500 kB 를 넘으므로 `config.demoChunkSizeWarningLimit` 을 labeling.cvp.run 과
같은 750 으로 둔다.

## 부수 효과

루트 `package.json` 의 `"sideEffects": ["**/*.css"]` 는 라이브러리 소비자를 위한 값이다. 데모 파일까지
부수 효과가 없다고 읽히면 데모 빌드가 비어 버리므로 `demo/package.json` 이 `"sideEffects": true` 로 덮는다.

## 헤더

`public/_headers` 가 Cloudflare Pages 의 응답 헤더(CSP 등)다. LAZ 를 푸는 laz-perf(WebAssembly) 때문에
`script-src` 에 `'wasm-unsafe-eval'` 이 있다(2D · 시계열에는 없다). 워커는 `blob:` 에서 돌고(`worker-src`),
옥트리 스트리밍은 `blob:` 을 읽는다(`connect-src`). `./dev` 는 이 파일을 쓰지 않으므로 E2E 는
`npm run preview`(`wrangler pages dev dist`)로 띄운 결과를 본다.
