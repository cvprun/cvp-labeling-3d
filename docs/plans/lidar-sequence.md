# 라이다 시퀀스 편집 플랜

cvp-labeling-2d 의 동영상 라벨링(시간줄 · 트랙 · 키프레임 · 보간)을 3D 편집기에 옮겨, 라이다 시계열(프레임이 여럿인 포인트
클라우드)을 한 샘플로 열고 고치게 한다. 기존 단일 포인트 클라우드 편집은 화면 · 저장 항목 · 단축키가 바뀌지 않아야 한다.

| 항목   | 값                                 |
| ------ | ---------------------------------- |
| 작성일 | 2026-12-07                         |
| 상태   | 진행 중                            |
| 진행   | Phase 0 … 11, phase 마다 커밋 하나 |

## 결정한 것

| 항목        | 결정                                                                                                                                           |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 모델        | 시퀀스 하나가 샘플 하나다. 프레임은 그 샘플 안의 `frame_index`(0 부터)이고 `track_id` 가 같은 객체의 키프레임을 잇는다(2D 동영상과 같다)       |
| 시퀀스 판정 | `sample_type` 은 `point_cloud` 그대로 두고 `frame_count` 가 1 이상의 정수이며 host 가 `sequence` 묶음을 줄 때 시퀀스로 연다                    |
| 프레임 원본 | host 의 선택 묶음 `sequence` 의 `getSampleFrameContent(datasetId, sampleId, frameIndex, onProgress?)` 가 프레임별 `Blob` 을 준다               |
| 데모 받기   | zip 하나는 시퀀스 하나다. 포인트 클라우드가 2개 이상 든 폴더를 놓으면 "파일마다 샘플 / 시퀀스 하나" 를 묻는다. 낱개 파일은 지금과 같다         |
| 트랙 · 보간 | 큐보이드 · 3D 점 · 3D 폴리라인 · 3D 폴리곤 · 3D 키포인트 모두. 점 분할은 프레임마다 따로 두고 보간하지 않는다                                  |
| 포즈 보간   | 이번에는 뺀다. 각 프레임의 좌표에서 그대로 보간한다. `metadata.frames[i].pose` 자리만 문서에 예약한다                                          |
| 단축키      | 재생 Space, 프레임 이동 ← → (Shift 는 10 프레임), 처음 · 끝 Home · End, 키프레임 추가 N, 삭제 Shift+N. 시퀀스 샘플에서만 잡는다                |
| 데모 샘플   | PandaSet 장면 세 개. 셋 다 큐보이드 트랙, 그중 하나는 프레임별 점 분할도 싣는다. 40 프레임 × 2만 점, 월드 좌표, LAZ 프레임을 zip 하나에 담는다 |
| 원본 확보   | 마지막 phase 에서 공개 미러(Hugging Face `georghess/pandaset`, CC BY 4.0)에서 임시 폴더로 받는다. 받기 전에 크기를 확인해 알린다               |
| phase 검증  | 매 phase: format · lint · build · `./test run`. 관문 phase 와 마지막 phase: `./check-all.sh` 전체                                              |
| 화면 구성   | 장면 아래에 시간줄을 둔다. 아래 "화면 구성" 절                                                                                                 |

플랜을 쓰며 정한 세부 규칙:

- `sequence` 는 선택 묶음이다. 필수 항목을 더하지 않으므로 지금의 host 는 고치지 않아도 컴파일되고 동작이 같다. 묶음이
  없으면 `frame_count` 가 있어도 지금처럼 단일 클라우드로 연다
- `frame_count` 가 있는데 `metadata.frames` 의 길이가 다르거나 이름이 비면 오류 화면을 보인다(단일 클라우드로 잘못 열지
  않는다)
- 재생 속도는 `metadata.fps` 이고 없으면 10 이다
- 시퀀스에서 `frame_index` 가 `null` 인 도형 행은 모든 프레임에 보인다(2D 는 감춘다. 가져온 행이 말없이 사라지지 않게
  한다). 분류(`classification`)는 2D 처럼 샘플 전체에 붙고 `frame_index` 는 `null` 이다
- 트랙의 객체를 고른 채 프레임을 넘기면 그 트랙의 그 프레임 객체(키프레임이든 보간이든)가 고른 채로 남는다
- 그리기 · 변형을 시작하면 재생을 멈춘다. 재생은 다음 프레임을 읽어 둔 뒤에만 넘어가고 마지막 프레임에서 멈춘다
- 프레임을 넘겨도 카메라 · 그리드 · 지면 높이 · 직교 보기는 그대로다. 카메라는 시퀀스를 열 때 첫 프레임에 한 번 맞춘다
- 시퀀스 샘플에서는 옥트리 · 텍스처 서브탭과 "이전 샘플에서 복제" 를 감춘다
- 치수선 · 가이드는 `frame_index` 를 비워 모든 프레임에 보이게 둔다
- 점 분할의 되돌리기 기록은 프레임을 넘기면 끊긴다(칠한 결과는 프레임별로 보관한다)
- 데모는 zip 안에 `coord.npy` 가 있으면(Pointcept 묶음) 시퀀스로 보지 않고 지금처럼 건너뛴다. ZIP64 · 암호가 걸린 zip
  은 받지 않는다. 프레임 순서는 이름의 자연 정렬(숫자를 수로 비교)이다

## 범위 밖

- 포즈로 월드 좌표에서 보간하기, 카메라가 차량을 따라가기
- 시퀀스의 옥트리 스트리밍 · 텍스처 정합, 프레임별 치수선 · 가이드
- 모델로 자동 추적하기, 재생 속도 바꾸기
- labeling.cvp.run 서버의 저장 방식(프레임 파일 올리기 · `metadata.frames` 채우기). 이 저장소는 host 포트와 문서까지
  만든다
- 패키지 버전 올리기와 npm 게시

## 화면 구성

- 머리줄: 샘플 이름 옆에 프레임 수와 Hz 를 보인다
- 장면: 키프레임의 객체는 실선, 보간된 프레임의 객체는 점선이다. 고른 트랙은 키프레임 사이 경로를 선으로 보인다
- 시간줄(장면 아래, 높이 조절): 처음 · 이전 · 재생 · 다음 · 끝 단추, 프레임 번호와 시각, 눈금, 트랙마다 한 줄(구간
  막대와 키프레임 마름모), 재생 머리. 눈금에는 읽어 둔 프레임 범위를 띠로 보인다. 맨 아래 "점 분할" 줄은 분할이 있는
  프레임에 표시를 둔다
- 객체 패널: 트랙을 묶어 보이고 지금 프레임의 상태(키프레임 · 보간 · 범위 밖)를 보인다. 객체 속성에 키프레임 추가 ·
  삭제와 트랙 붙이기 · 떼기가 있다
- 단일 포인트 클라우드 샘플에서는 위 화면이 하나도 보이지 않는다

## 데이터 꼴

샘플 행(시퀀스):

```json
{
  "sample_type": "point_cloud",
  "name": "crossing.zip",
  "frame_count": 40,
  "metadata": {
    "fps": 10,
    "frames": [{"name": "000.laz"}, {"name": "001.laz"}]
  }
}
```

`frames[i].name` 의 확장자로 형식을 가린다(단일 클라우드의 `Sample.name` 과 같은 규칙). `frames[i].timestamp`(초)는
선택이고 `frames[i].pose` 는 예약이다.

어노테이션 행:

| 행               | `frame_index` | `track_id` | 뜻                                      |
| ---------------- | ------------- | ---------- | --------------------------------------- |
| 트랙의 키프레임  | 프레임 번호   | 트랙 id    | 키프레임 사이는 편집기가 보간해 보인다  |
| 트랙 없는 도형   | 프레임 번호   | `null`     | 그 프레임에만 보인다                    |
| 프레임 없는 도형 | `null`        | `null`     | 모든 프레임에 보인다                    |
| 점 분할          | 프레임 번호   | `null`     | `geometry.count` 는 그 프레임의 점 수다 |
| 분류             | `null`        | `null`     | 샘플 전체                               |

저장은 지금처럼 샘플의 어노테이션을 통째로 바꾼다(`useReplaceAnnotations`). 모든 프레임의 행이 한 번에 간다.

## 회귀 방지 원칙

- R1 문지기: 새 동작은 모두 "시퀀스인가" 가 참일 때만 돈다. 판정은 한 곳(`src/lib/sample-meta.ts`)에 둔다.
  `frame_index` 값이 있는지로 가르지 않는다(단일 샘플에도 가져온 행에 값이 있을 수 있다)
- R2 기존 시험: 기대값을 바꾸지 않고 더하기만 한다. 고쳐도 되는 곳은 아래 목록뿐이다. 그 밖의 기존 시험이 깨지면
  회귀로 보고 코드를 고친다
- R3 그물 먼저: 코드를 고치기 전에 지금 동작을 고정하는 시험을 더한다(Phase 0)
- R4 캔버스: `PointCloudCanvas` 는 단위 시험이 없고 E2E 만 본다. 리팩터(동작 불변)와 기능을 다른 phase · 다른 커밋으로
  나누고 둘 다 관문으로 둔다. 기존 불러오기 경로(`data` · `fileName` · `octreeSource`)의 순서와 조건은 그대로 둔다
- R5 공개 API: `Editor3DHost` 에 필수 항목을 더하지 않는다. `src/index.ts` 는 더하기만 한다. `pack:check` 로 본다
- R6 저장 항목: 단일 샘플의 저장 항목은 지금과 같다(시험이 항목 전체를 비교한다)
- R7 단축키: 기존 단축키는 그대로다. 새 키는 시퀀스에서만 잡고, 단일 샘플에서는 `preventDefault` 도 하지 않는다
- R8 첫 화면: 데모의 zip 읽기 · 묻기 창은 늦게 읽는 모듈(`demo/intake/ingest.ts` 쪽)에 둔다. 첫 화면 덩어리 크기를
  기준선과 비교한다
- R9 비용: 단일 샘플에서는 프레임 캐시 · 재생 타이머 · 시간줄을 만들지 않는다

기존 시험 · 문서를 고쳐도 되는 곳(이유가 정해진 것):

| 자리                                                   | 이유                           | phase |
| ------------------------------------------------------ | ------------------------------ | ----- |
| `scripts/pack-check.mjs` 의 내보내기 목록(없었다)      | 공개 타입이 늘어난다           | 1     |
| `demo/host/host.test.tsx` 의 "묶음을 주지 않는다" 확인 | 데모가 `sequence` 묶음을 준다  | 7     |
| `demo/intake/ingest.test.ts` 의 zip 건너뛰기(있다면)   | zip 이 시퀀스가 된다           | 7     |
| `demo/intake/samples.test.ts` · E2E 의 카드 수         | 샘플 카드가 둘째 줄로 늘어난다 | 11    |

## 진행 방식

phase 마다 아래를 되풀이한다.

1. phase 의 할 일을 한다
2. `./format` · `./lint` · `./build` 를 돌린다
3. `env -u AI_AGENT -u CLAUDECODE NO_COLOR=1 ./test run` 을 돌린다. 콘솔 블록(`stderr |` · `stdout |`)이 있으면 실패다
4. 관문 phase 면 `./check-all.sh` 전체를 돌린다
5. 이 문서의 체크리스트를 갱신한다(끝낸 줄에 표시하고, 달라진 결정은 그 자리에 적는다)
6. 바뀐 파일을 스테이징하고 `/git-commit` 으로 커밋한다(영어 Conventional Commits, 제목 50자 이내)
7. 다음 phase 로 간다

관문 phase 는 0 · 4 · 5 · 7 · 8 · 9 · 11 이다. 공개 내보내기를 건드리는 phase 1 은 `./run pack:check` 도 돌린다.

멈추고 묻는 때:

- 위 표에 없는 기존 시험이 깨졌고, 코드를 고쳐도 기대값을 지킬 수 없을 때
- 이 문서의 결정과 다르게 해야 할 까닭이 생겼을 때
- PandaSet 원본이 너무 크거나 받을 수 없을 때, 라이선스 표기가 문서와 다를 때
- 관문이 phase 의 범위 밖 코드를 고쳐야만 통과할 때

## 기준선

Phase 0 에서 채운다. 이후 관문마다 이 값과 비교한다.

| 항목                             | 값                                     |
| -------------------------------- | -------------------------------------- |
| 기준 커밋                        | `146f482`                              |
| vitest 시험 수(lib · demo)       | 758 · 64(Phase 0 뒤 770 · 68)          |
| E2E 시험 수                      | 12(Phase 0 뒤 14)                      |
| 첫 화면 덩어리 크기(`dist/`)     | `index` 269,860 B · `react` 218,278 B  |
| 편집기 화면 덩어리 크기(`dist/`) | `EditorScreen` 616,169 B               |
| `dist-lib/` 의 공개 내보내기 수  | `index.d.ts` 61 · `pointcloud.d.ts` 26 |
| `scene.ply` 를 연 뒤의 확대율 값 | 100%                                   |

## Phase 0 — 기준선과 회귀 그물 (관문)

코드는 고치지 않는다. 지금 동작을 시험으로 고정한다.

- [x] `./check-all.sh` 전체가 통과하는지 보고 "기준선" 표를 채운다
- [x] `src/Editor3D.test.tsx`: 단일 샘플에서 `frame_index` · `track_id` 가 있는 도형 행이 모두 캔버스에 가고, 저장
      항목에 값이 그대로 실린다(항목 전체 비교)
- [x] `src/Editor3D.test.tsx`: 단일 샘플에서 Space · ← · → · Home · End · N 키를 눌러도 상태가 바뀌지 않고
      `preventDefault` 가 불리지 않는다
- [x] `src/Editor3D.test.tsx`: 단일 샘플을 열면 캔버스가 `data` · `fileName` 을 받고 `getSampleContent` 를 한 번 부른다
- [x] `src/store/annotation-editor.test.ts`: 그리기 · 이전 샘플에서 복제로 만든 객체의 프레임 · 트랙이 `null` 이다.
      달라진 것: 붙여넣기 · 복제는 원본의 `frameIndex` · `trackId` 를 그대로 복사한다(지금 동작). 그대로 고정했다
- [x] `demo/intake/ingest.test.ts`: 낱개 파일 여러 개는 파일마다 샘플이 되고 `frame_count` 는 `null` 이다
- [x] `demo/chrome/files.test.ts`(새 파일): 폴더를 놓으면 안의 파일이 모두 나온다(지금 동작)
- [x] `e2e-tests/3d.spec.ts` 에 시험 하나를 더한다: PLY 를 열면 시간줄이 없고, Space · → 를 눌러도 화면이 같고,
      내보낸 CVP 의 `frame_index` 가 `null` 이다
- [x] `e2e-tests/3d.spec.ts` 에 시험 하나를 더한다: 샘플을 바꾸면 카메라를 다시 맞춘다(확대율 값으로 본다)
- [x] format · lint · build · `./test run` · `./check-all.sh`
- [x] 체크리스트 갱신, `/git-commit` — `test: Pin single-cloud behavior before sequences`

## Phase 1 — 타입 · 판정 · host 포트

- [x] `src/lib/sample-meta.ts`: `sampleSequenceMeta(sample)` 를 더한다. `{ok: true, meta: {frameCount, fps, frames}}` ·
      `null`(단일) · `{ok: false, problem}`(잘못된 꼴)을 가린다. 데모가 쓰도록 `src/index.ts` 에서도 내보낸다
- [x] `src/host/host.ts`: `Editor3DSequenceFeature`(`getSampleFrameContent`)와 선택 묶음 `sequence?` 를 더한다
- [x] `src/host/hooks.ts`: `useHostFeatures()` 가 `sequence` 의 있고 없음을 주고 `useSequenceFeature()` 가 묶음을 준다
- [x] `src/host/fake-host.ts`: 다른 묶음처럼 `sequence` 를 기본으로 준다(빈 `Blob`)
- [x] `src/index.ts`: 새 타입을 내보낸다(더하기만)
- [x] `docs/guides/host-port.md`: 묶음 표에 `sequence` 를 더하고 "시퀀스" 절(판정 · `metadata.frames` · `metadata.fps`
      · 행의 뜻 · 예약한 `pose`)을 쓴다
- [x] 시험 `src/lib/sample-meta.test.ts`: 단일 · 시퀀스 · 길이 불일치 · 이름 없음 · `fps` 기본값
- [x] 시험 `src/Editor3D.test.tsx`: `sequence` 묶음이 없으면 `frame_count` 가 있는 샘플도 단일 클라우드로 연다
- [x] format · lint · build · `./test run` · `./run pack:check`
- [x] 체크리스트 갱신, `/git-commit` — `feat(host): Add the optional sequence bundle`

## Phase 2 — 보간과 프레임 계산(순수 함수)

편집기에 잇지 않는다. 새 파일만 더하므로 기존 동작에 닿지 않는다.

- [x] `src/lib/rotation.ts`: XYZ 오일러와 쿼터니언 바꾸기, 구면 보간. three 를 가져오지 않는다(`point-cloud-cuboid.ts`
      와 같은 까닭). 더한 것: 두 키프레임이 한 축만 돌면(요) 그 각을 짧은 쪽으로 직접 잇는다. 쿼터니언을 오일러로
      되돌리면 90° 를 넘는 요가 `[π, π-요, π]` 꼴이 되어 속성 칸이 엉뚱해 보이기 때문이다
- [x] `src/lib/interpolation.ts`: 2D 의 `locate` 를 옮기고 `interpolateCuboid`(위치 · 치수는 선형, 회전은 구면) ·
      `interpolatePoint3D` · `interpolatePolyline3D` · `interpolatePolygon3D` · `interpolateKeypoints3D` ·
      `interpolateGeometry` 를 쓴다. 꼭짓점 수가 다르면 `null`(호출한 쪽이 앞 키프레임을 유지한다)
- [x] `src/lib/sequence-frames.ts`: `annotationsAtFrame(annotations, frame)`(그 프레임의 행 + 보간한 가상 객체
      `virt_<trackId>_<frame>` + 프레임 없는 행, 스토어의 순서를 지킨다), `parseVirtualId`, `trackKeyframes`, 패널이 쓸
      `trackFrameState`
- [x] 시험 `rotation.test.ts`: three 의 `Euler` · `Quaternion` 결과와 같다, 요가 ±π 를 넘을 때 짧은 쪽으로 돈다,
      피치가 ±90° 일 때 값이 유한하다
- [x] 시험 `interpolation.test.ts`: 2D 의 시험을 3D 꼴로 옮긴다(정확히 키프레임 · 사이 · 범위 밖 · 키프레임 하나 ·
      정렬 안 된 입력 · 구조가 다른 키프레임)
- [x] 시험 `sequence-frames.test.ts`: 구간 밖에서는 객체가 없다, 보간할 수 없으면 앞 키프레임을 유지한다, 잠금 ·
      숨김이 가상 객체에 이어진다
- [x] format · lint · build · `./test run`
- [x] 체크리스트 갱신, `/git-commit` — `feat(lib): Interpolate 3D shapes across frames`

## Phase 3 — 스토어: 프레임 상태와 트랙 동작

- [x] `src/store/annotation-editor.ts`: `sampleType`(`'cloud' | 'sequence'`) · `currentFrame` · `totalFrames` · `fps` ·
      `isPlaying` 과 `setSampleMeta` · `setCurrentFrame` · `setIsPlaying` 을 더한다. 처음 값은 `'cloud'` 다
- [x] 2D 의 `addKeyframe` · `materializeKeyframe` · `materializeKeyframes` · `mergeIntoTrack` · `assignToTrack` ·
      `detachFromTrack` 을 옮긴다. 더한 것: Shift+N 이 쓸 `removeKeyframe(trackId, frame)`. 합치기 · 붙이기로 떠난
      트랙이 키프레임 하나가 되면 그 트랙도 푼다
- [x] 새 객체(그리기 · 붙여넣기 · 복제)의 `frameIndex` 는 `'sequence'` 일 때만 지금 프레임이고 `trackId` 는 `null` 이다
      (복사본은 새 객체다). `'cloud'` 일 때는 지금처럼 그리기는 `null`, 붙여넣기 · 복제는 원본의 값을 복사한다
- [x] `resetEditor` 가 프레임 상태를 처음 값으로 돌린다. 되돌리기 기록은 지금처럼 어노테이션 · 치수 · 가이드만 담고
      프레임 상태는 담지 않는다
- [x] 시험(`src/store/annotation-editor-tracks.test.ts`): 2D 의 트랙 · 키프레임 시험을 옮긴다(합치기 거절 사유 `count` · `type` · `frame`, 떼면 하나 남은 트랙이
      풀린다, 여러 키프레임 승격이 되돌리기 한 단계다)
- [x] 시험: `'cloud'` 에서는 Phase 0 의 시험이 그대로 통과한다(파일을 고치지 않는다)
- [x] format · lint · build · `./test run`
- [x] 체크리스트 갱신, `/git-commit` — `feat(store): Track frames and keyframes`

## Phase 4 — 캔버스 리팩터: 버퍼 세우기 떼어 내기 (관문, 동작 불변)

- [x] `src/components/PointCloudCanvas.tsx` 의 불러오기 effect 에서 "읽은 클라우드로 버퍼를 세우는 구간"(색 · 라벨 ·
      가시성 버퍼, 높이 · 강도 범위, 점 객체 만들기, 경계 계산)을 컴포넌트 안의 함수 하나로 옮긴다. 줄을 옮기기만 하고
      순서 · 조건은 그대로 둔다
- [x] 카메라 · 직교 보기 맞추기는 인자(`fit`)로 가르고, 기존 effect 는 지금과 같게 `fit: true` 로 부른다
- [x] 옮긴 앞뒤의 차이를 다시 읽어, 달라진 것이 함수 경계뿐인지 확인한다. 옮긴 구간을 공백 · 변수 이름을 맞춰
      원래 구간과 낱말 단위로 대조했다: 차이는 `if (cloud.fit) { … }` 뿐이고 나머지 파일은 같다. 함수는 컴포넌트
      안의 `installCloud` 이고 effect 는 `installCloudRef` 로 부른다(다른 ref 함수와 같은 꼴)
- [x] 새 props · 새 동작은 더하지 않는다
- [x] format · lint · build · `./test run` · `./check-all.sh`(E2E 가 Phase 0 뒤와 같은 14 개로 통과하고 확대율 값이
      100% 로 같다)
- [x] 체크리스트 갱신, `/git-commit` — `refactor(canvas): Extract cloud install step`

## Phase 5 — 프레임 교체와 프레임 캐시 (관문)

- [x] `src/lib/sequence-frame-cache.ts`: 읽어서 푼 프레임을 보관한다. 지금 프레임의 앞뒤 8 프레임을 미리 읽고, 한도(프레임
      64개 또는 점 합 800만 개 가운데 먼저 닿는 쪽)를 넘으면 지금 프레임에서 먼 것부터 버린다. 건너뛴 요청은 취소한다.
      한도는 처음 값이고 이 phase 에서 재 보고 고친다. 한 번에 두 프레임을 읽는다. 비운(`dispose`) 뒤에도 다시
      쓸 수 있게 했다(StrictMode 의 마운트 되풀이). 한도는 처음 값 그대로 둔다(아래 잰 값 참고)
- [x] `PointCloudCanvas`: `sequenceFrame?: {key, index, cloud}` 를 더한다(`key` 가 바뀌면 첫 프레임으로 보고 카메라를
      맞춘다). 바뀌면 새 점 객체를 세운 뒤 같은 틱에 옛 것과
      바꾼다(빈 화면 · 불러오는 중 덮개 없음). 카메라 · 그리드 · 지면 높이 · 직교 보기 · 선택은 그대로 두고, 첫 프레임에서만
      카메라를 맞춘다. 그리드도 첫 프레임에서만 세운다(Phase 4 의 `installCloud` 에서 `rebuildGrid` 를 `fit` 뒤로 옮겼다.
      단일 클라우드는 늘 `fit` 이라 같다)
- [x] `sequenceFrame` 이 있으면 `data` · `octreeSource` 경로는 돌지 않는다. 없으면 지금 경로가 그대로 돈다
- [x] `onCloudLoaded` 는 첫 프레임에서만 부르고, 프레임마다는 `onFrameMounted(index, info)` 를 부른다
- [x] `src/Editor3D.tsx`: 시퀀스면 `getSampleContent` · `octreeUrl` 을 부르지 않고 캐시가 준 프레임을 캔버스에 준다.
      `setSampleMeta` 로 프레임 수 · `fps` 를 스토어에 싣는다. 캐시와 "마지막으로 보인 프레임" 은
      `src/lib/useSequenceFrames.ts` 가 맡는다. 꼴이 맞지 않는 시퀀스는 오류(`role="alert"`)를 보이고 아무것도 받지
      않는다
- [x] 첫 프레임을 읽는 동안의 진행 표시, 프레임을 읽지 못했을 때의 오류와 다시 하기
- [x] 시퀀스에서 감출 것: 옥트리 · 텍스처 서브탭, "이전 샘플에서 복제"(메뉴 · 단축키). 남는 서브탭이 없으면 샘플 탭을
      감춘다
- [x] 시험 `sequence-frame-cache.test.ts`: 미리 읽는 순서, 한도에서 버리는 순서, 건너뛴 요청 취소, 실패한 프레임 다시
      읽기, 샘플이 바뀌면 비운다
- [x] 시험 `Editor3D.test.tsx`: 시퀀스 샘플은 `sequenceFrame` 을 주고 `data` 를 주지 않는다, 단일 샘플은 Phase 0 의
      시험 그대로다, 감출 것이 감춰진다
- [x] 프레임 하나를 읽고 푸는 시간을 `e2e-tests/files/grid.laz` 로 재서 이 문서에 적는다. Node 24 에서 `loadPointCloud`
      (1,600 점 LAZ): 첫 회 19.6 ms(wasm 준비), 그 뒤 중앙값 5.1 ms. 10 Hz(100 ms)에 넉넉하다. 2만 점 프레임은
      Phase 11 의 샘플로 브라우저에서 다시 본다
- [x] format · lint · build · `./test run` · `./check-all.sh`
- [x] 체크리스트 갱신, `/git-commit` — `feat(canvas): Swap sequence frames in place`

## Phase 6 — 시간줄 · 재생 · 단축키

- [x] `src/components/TimelinePanel.tsx`: 2D 의 것을 옮긴다(시험 · 높이 저장 키 포함). 읽어 둔 프레임 띠와 "점 분할"
      줄(이 phase 에서는 비어 있다)을 더한다. 지역(`section`)의 이름은 "시간줄" 이다. 높이 저장 키는 2D 와 같은
      `cvp.annotate.timelineHeight` 다(같은 앱에서 두 편집기가 높이를 나눈다)
- [x] `src/Editor3D.tsx`: 시퀀스일 때만 장면 아래에 시간줄을 그린다. 재생 루프는 다음 프레임이 캐시에 있을 때만
      넘어가고 마지막 프레임에서 멈춘다. 샘플이 바뀌면 재생을 끈다(`resetEditor`). 끝에서 재생을 누르면 처음부터
      돈다. 시간줄을 누르거나 키로 옮기면 재생을 멈춘다. 장면과 시간줄을 세로 묶음 하나로 감쌌다(단일 클라우드도 같은
      묶음 안에서 장면이 높이를 다 쓴다)
- [x] 단축키 Space · ← → · Shift+← → · Home · End 를 시퀀스일 때만 잡는다. 입력 칸에 초점이 있으면 잡지 않는다
- [x] `src/constants/tools.ts`: 단축키 창에 "시퀀스" 묶음을 더한다. 인자의 기본값은 지금 목록과 같게 둔다
      (`shortcutGroups(features, {sequence})`). 시퀀스에서는 "이전 샘플에서 복제" 줄을 뺀다. N · Shift+N 줄은 그 키를
      만드는 Phase 8 에서 더한다
- [x] `src/components/EditorHeader.tsx`: 시퀀스면 프레임 수 · Hz 를 보인다(선택 prop)
- [x] 문구를 `src/i18n/locales/ko.json` · `en.json` 에 더한다
- [x] 시험: 시간줄(끌어서 이동 · 확대 · 키프레임 누르기), 재생이 끝에서 멈춘다, 읽지 못한 프레임에서 기다린다, 단일
      샘플에는 시간줄이 없다
- [x] 스토리 `TimelinePanel.stories.tsx`
- [x] format · lint · build · `./test run`
- [x] 체크리스트 갱신, `/git-commit` — `feat(timeline): Add the sequence timeline`

## Phase 7 — 데모: zip · 폴더 받기와 host 묶음 (관문)

- [x] `demo/intake/zip-index.ts`: `Blob` 의 중앙 디렉터리만 읽어 항목 목록을 만들고, 항목은 필요할 때 읽는다(저장만 한
      항목은 잘라 내고, 압축한 항목은 `DecompressionStream`). 늦게 읽는 모듈에서만 가져온다
- [x] `demo/intake/ingest.ts`: zip 은 시퀀스 하나로 넣는다(포인트 클라우드 항목을 자연 정렬). `coord.npy` 가 있거나
      프레임이 없으면 건너뛴다. `__MACOSX/` 와 숨은 파일은 프레임에서 뺀다. 건너뛴 까닭은 `noFrames` · `badZip` ·
      `zip64` · `encrypted` 를 더했고, Pointcept 묶음은 지금처럼 `unsupported` 다. 파일 고르기 창도 `.zip` 을 받는다
- [x] `demo/chrome/files.ts`: 놓은 것을 "낱개 파일" 과 "폴더별 파일" 로 나눠 돌려준다. 낱개 파일의 결과는 지금과 같다
      (`dropFromDataTransfer` 가 놓은 순서대로 `File | {name, files: {path, file}[]}` 를 준다. `filesFromDataTransfer`
      는 이를 펼친 것이라 Phase 0 의 시험이 그대로 통과한다)
- [x] 묻기 창: 포인트 클라우드가 2개 이상 든 폴더가 있으면 "파일마다 샘플 / 폴더마다 시퀀스" 를 한 번 묻는다. 닫으면
      넣지 않는다. 창은 `demo/chrome/FolderChoiceDialog.tsx` 이고 첫 화면에 둔다(늦게 읽으면 대화상자 코드가 공유
      덩어리로 갈라져 첫 화면 요청이 하나 는다). 포인트 클라우드가 1개 이하인 폴더는 묻지 않고 지금처럼 펼친다
- [x] `demo/host/actions.ts` · `store.ts`: 시퀀스 샘플 행(`frame_count` · `metadata.frames` · `metadata.fps`)과 프레임
      원본을 둔다. 같은 이름은 지금처럼 건너뛴다. 모두 지우기가 함께 비운다(`addSequences`, 스토어의
      `frameSources`: 샘플 id → 프레임마다 읽는 함수. zip 이면 `files` 에 zip 원본도 둔다)
- [x] `demo/host/host.ts`: `sequence` 묶음을 준다
- [x] 샘플 목록에 프레임 수를 보인다
- [x] CVP: 쓰기 · 읽기의 꼴은 그대로다(`frame_index` · `track_id` 는 이미 오간다). 시퀀스 샘플의 왕복 시험을 더한다
- [x] `e2e-tests/files/make.mjs`: 작은 시퀀스 `seq.zip`(프레임 5개, 프레임마다 점 수가 다르다)을 만들고 결과를 커밋한다
- [x] 시험: zip 색인(저장 · 압축 · 깨진 파일 · ZIP64 거절), 받기(zip · 폴더 두 선택 · 낱개), host 의
      `getSampleFrameContent`
- [x] E2E `e2e-tests/sequence.spec.ts`: zip 을 놓으면 샘플 하나가 생기고 시간줄이 보인다, → 로 넘기면 점 수가 바뀌고
      확대율은 그대로다, Space 로 재생하면 끝에서 멈춘다, 콘솔 오류 0. 폴더 놓기는 단위 시험으로 본다
- [x] `docs/guides/demo-app.md` 의 "흐름" · "host 포트 구현" 을 고친다
- [x] 캔버스: E2E 가 프레임을 넘기면 확대율 표시가 100% → 101% 로 바뀌는 것을 잡았다(표시 · 확대 한도 · 표식 크기의
      기준인 점 구름 중심 · 반지름을 프레임마다 다시 쟀다). 그리드처럼 시퀀스는 첫 프레임의 값을 지킨다(`fit` 일 때만
      정한다). 단일 클라우드는 늘 `fit` 이라 그대로다. `PointCloudInfo.boundingRadius` 는 그 프레임의 값을 알린다
- [x] format · lint · build · `./test run` · `./check-all.sh`(첫 화면 덩어리 크기를 기준선과 비교한다). 시험 lib·demo
      869·82 = 951, E2E 17. 첫 화면 `index` 269,860 → 272,814 B(+2,954 B, 묻기 창 · 놓기 나누기 · 문구), `react`
      그대로, 덩어리 수 그대로. `EditorScreen` 644,000 B
- [x] 체크리스트 갱신, `/git-commit` — `feat(demo): Open zips and folders as sequences`

## Phase 8 — 트랙 · 키프레임 · 보간 편집 (관문)

- [x] `src/Editor3D.tsx`: 시퀀스면 캔버스 · 패널에 `annotationsAtFrame` 의 결과를 준다. 단일이면 지금처럼 `annotations`
      를 그대로 준다(`frameAnnotations`). 오른쪽 메뉴 · 모두 고르기(Ctrl+A) · Tab 돌기 · 큐보이드 변형 띠도 이것을 본다.
      객체 패널 · 시간줄은 모든 키프레임을 받는다
- [x] id 를 받는 변경 경로를 모두 찾아 표로 적고(도형 고치기 · 변형 기즈모 · 점에 맞추기 · 지면에 붙이기 · 속성 숫자
      입력 · 지우기 · 잠금 · 숨김 · 클래스 바꾸기 · 복사 · 붙여넣기 · 태그), 가상 객체일 때의 처리를 2D 와 같게 정한다

      | 경로                                                                    | 가상 객체일 때                                                       |
      | ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
      | 캔버스 큐보이드 끌기 · 기즈모 · 점에 맞추기(F) · 지면에 붙이기(Shift+F) | `onUpdateCuboid` → `commitTrackedEdit`: 그 프레임의 키프레임이 된다  |
      | 꼭짓점 끌기(점 · 폴리라인 · 폴리곤 · 키포인트)                          | `onUpdateVector3D` → `commitTrackedEdit`                             |
      | 속성 숫자 입력                                                          | 객체 패널의 행은 키프레임(실제 id)이라 지금처럼 고친다               |
      | 지우기(Del · 메뉴 · 잘라내기)                                           | 가상 id 를 걸러 아무것도 하지 않는다(2D 와 같다. 빈 되돌리기 없음)   |
      | 잠금 · 숨김 · 클래스 바꾸기(메뉴)                                       | 위와 같다. 객체 패널에서 키프레임마다 바꾼다                         |
      | 복사 · 복제 · 붙여넣기                                                  | 스토어가 가상 id 를 찾지 못한다: 복제는 하지 않고 복사는 빈 클립보드가 된다(되돌리기 기록 밖). 붙인 것은 지금 프레임의 낱 객체 |
      | 오른쪽 메뉴의 트랙 합치기 · 떼기                                        | 고른 것에서 가상 id 를 빼고 준다                                     |
      | 태그                                                                    | 객체 태그는 `serverId` 로 붙는다. 가상 객체는 `serverId` 가 없다     |
      | 칠하기(큐보이드 안의 점)                                                | 도형을 읽기만 한다. 가상 객체도 그 프레임의 모양으로 칠한다          |

- [x] 가상 객체의 도형을 고치면 그 프레임의 키프레임이 된다(`commitTrackedEdit` · `commitTrackedEdits`). 3D 에는 여러 객체의
      도형을 한 번에 고치는 경로가 없어 `commitTrackedEdit` 만 두었다(스토어의 `materializeKeyframes` 는 그대로 있다)
- [x] 키프레임 추가 N · 삭제 Shift+N. 프레임을 넘겨도 고른 트랙이 고른 채로 남는다(`followSelection`: 트랙 객체는
      그 프레임의 키프레임 · 가상 객체로 바뀌고, 구간 밖이거나 트랙이 없으면 그대로 둔다. 그래서 0 프레임에 그린 객체를
      골라 다른 프레임에서 N 을 누르면 트랙이 된다). Shift+N 뒤에는 그 자리의 가상 객체를 고른다. 단축키 창의 "시퀀스"
      묶음에 두 줄을 더했다
- [x] `ObjectsPanel` · `ObjectProperties` · `CanvasContextMenu`: 2D 의 트랙 묶음 · 프레임 상태 · 키프레임 단추 · 트랙
      합치기 · 붙이기 · 떼기를 옮긴다. 시퀀스가 아니면 지금 화면 그대로다(`ObjectsPanel` 의 `isSequence`,
      `ObjectProperties` 의 `sequence`, 메뉴의 `onMergeTrack` · `onDetachTrack` 은 시퀀스에서만 준다). 2D 와 달리 패널의
      묶음 머리는 장면에서 그 트랙의 가상 객체를 골라도 고른 것으로 보인다
- [x] 캔버스: 가상 객체는 점선으로 그린다. 고른 트랙의 키프레임 사이 경로를 그린다(큐보이드 테두리 · 선 · 뼈대는
      `LineDashedMaterial`, 점 마커는 흐리게. 경로는 `trackPath` prop: 키프레임 중심(`geometryCenter`)을 잇는 점선과 점)
- [x] 시험: 가상 객체를 고치면 키프레임이 하나 늘고 되돌리기 한 번에 돌아온다, 모든 지오메트리의 고치기 경로, 저장
      항목에 가상 객체가 섞이지 않는다, 단일 샘플의 Phase 0 시험 그대로
- [x] E2E: 시퀀스에서 큐보이드를 그리고 다른 프레임에서 옮기면 사이가 보간된다, 내보낸 CVP 에 키프레임 둘과 같은
      `track_id` 가 있다, 다시 놓으면 이어서 연다
- [x] 스토리: `ObjectsPanel` 의 시퀀스 상태
- [x] format · lint · build · `./test run` · `./check-all.sh`. 시험 lib·demo 882·82 = 964, E2E 18
- [x] 체크리스트 갱신, `/git-commit` — `feat(tracks): Edit keyframes across frames`

## Phase 9 — 프레임별 점 분할 (관문)

- [x] `src/Editor3D.tsx`: 시퀀스면 캔버스에 지금 프레임의 `point_segmentation` 행만 준다(보이는 프레임
      `sequenceFrames.frame.index` 기준. 읽는 중이라 앞 프레임을 보이는 동안은 그 프레임의 것이다). 캔버스의 "처음 받은
      분할 칠하기" 효과는 세운 프레임과 같은 프레임의 분할일 때만 칠한다(프레임을 바꾸는 렌더가 새 프레임의 분할을 옛
      버퍼에 칠하지 않게)
- [x] 프레임을 떠날 때 그 프레임에서 칠한 것이 있으면 `exportSegmentation()` 결과를 프레임별로 보관한다(캔버스가 사용자
      편집마다 `segDirty` 를 켜고, 같은 시퀀스에서 다른 프레임을 세우기 직전에 `onFrameLeave(index, segs)` 로 알린다.
      핸들에 `segmentationChanged()` 를 더했다)
- [x] 저장: 프레임마다 보관한 것이 있으면 그것을, 없으면 서버에서 받은 행을 받은 그대로 `frameIndex` 와 함께 싣는다.
      단일 샘플의 저장 항목은 지금과 같다(`frameIndex: null`). 지금 보이는 프레임은 캔버스가 바뀌었다고 답할 때만
      캔버스에서 내보낸다. 시퀀스의 프레임 없는 분할 행(`frame_index: null`)은 보이지 않고 받은 그대로 싣는다
- [x] 분할 도구 · 자동 분할 · 라벨 가져오기 · "상자 안 점 칠하기" 는 지금 프레임에 한다. 재생 중에 시작하면 재생을
      멈춘다(칠하기 · 자동 분할 · 가져오기 · 상자 칠하기는 모두 캔버스의 지금 버퍼에 하고 끝에 변경을 알린다. 그 알림에서
      재생을 멈춘다)
- [x] 시간줄의 "점 분할" 줄에 분할이 있는 프레임을 표시한다(받은 것 · 보관한 것 · 지금 칠하는 프레임. 표시에
      `data-frame` 을 더했다)
- [x] 시험: 가지 않은 프레임의 분할이 받은 그대로 저장된다, 칠하고 프레임을 넘겼다 돌아오면 그대로다, 저장 뒤 다시
      읽어도 프레임이 맞다, 점 수가 다른 분할은 지금처럼 거절한다, 단일 샘플의 기존 분할 시험 그대로(다시 읽기는 E2E 가
      본다. 라벨 가져오기의 점 수 검사는 캔버스가 보이는 프레임의 버퍼로 하므로 코드가 바뀌지 않았고
      `point-cloud-label-fields.test.ts` 의 `countMismatch` 시험이 그대로다)
- [x] E2E: 두 프레임에 서로 다르게 칠하고 내보낸 뒤 다시 놓으면 프레임마다 맞게 보인다
- [x] format · lint · build · `./test run` · `./check-all.sh`. 시험 968, E2E 19
- [x] 체크리스트 갱신, `/git-commit` — `feat(seg): Keep point labels per frame`

## Phase 10 — 이슈 · 태그의 프레임과 문서

- [x] 이슈(선택 묶음): 시퀀스에서 만든 이슈에 지금 프레임을 싣고, 이슈는 자기 프레임에서만 보인다. 이슈를 고르면 그
      프레임으로 간다(`frame_index` 가 `null` 인 이슈는 모든 프레임에 보인다. 이슈를 고르면 재생도 멈춘다. 이슈 패널에
      2D 의 프레임 배지를 옮겼다(`onSeekFrame` 을 줄 때만 그린다))
- [x] 태그(선택 묶음): 프레임 구간이 있는 샘플 태그를 시간줄의 태그 줄에 보인다. 2D 의 구간 입력을 옮긴다(시간줄은 Phase 6 에서 이미
      태그 줄을 그린다. 편집기가 `sampleTags` · `tagMetas` 를 넘긴다. `TagsPanel` 은 2D 의 파일 그대로다)
- [x] 시험: 묶음이 없으면 지금처럼 감춘다, 단일 샘플의 이슈 · 태그 화면 그대로(기존 묶음 시험이 그대로 통과한다.
      `TagsPanel.test.tsx` 에 구간 입력이 없을 때 · 있을 때, `Editor3D.test.tsx` 의 "issues and tags" 에 장면의 이슈 ·
      이슈 고르기 · 새 이슈의 프레임 · 시간줄의 태그 줄. 편집기 시험의 i18n 대역에 `i18n.language` 를 더했다)
- [x] `README.md` · `README.ko.md` · `CLAUDE.md` · `docs/guides/host-port.md` · `docs/guides/demo-app.md` 를 맞춘다
- [x] `docs/guides/origin.md`: 이 저장소에서 더한 것(시퀀스)과 2D 에서 옮긴 파일을 적는다
- [x] format · lint · build · `./test run`. 시험 974
- [x] 체크리스트 갱신, `/git-commit` — `feat(sequence): Link issues and tags to frames`

## Phase 11 — 데모 샘플: PandaSet 시퀀스 세 개 (관문)

2D 가 동영상 샘플 세 개를 둘째 줄에 더한 것과 같은 꼴이다. 묶음마다 zip 하나와 라벨 파일 하나다.

- [x] 미러의 파일 목록과 크기를 먼저 확인해 알린다. 필요한 부분만 임시 폴더에 받고 저장소에 넣지 않는다
      (미러 `georghess/pandaset` 은 CC BY 4.0 이고 파일은 `pandaset.zip` 하나(44,520,528,731 B, ZIP64, 항목 75,758개)다.
      범위 요청을 받으므로 중앙 디렉터리(9 MB)와 세 시퀀스의 라이다 · 큐보이드 · 분류 항목(약 470 MB)만 받았다)
- [x] 장면 셋을 고른다. 월드 좌표라 카메라가 차량을 따라가지 않으므로 차량이 서 있거나 천천히 움직이는 구간을 고른다.
      셋은 서로 다른 장면이고(교차로 · 보행자가 많은 거리 · 주행) 그중 하나는 점별 분류가 있는 시퀀스다. 고른 시퀀스
      번호와 프레임 구간을 이 문서와 스크립트에 적는다.
      고른 것: 004 프레임 0–39(신호를 기다리는 교차로, 차량 정지), 018 프레임 0–39(보행자가 많은 바닷가 거리, 4초에
      0.3 m), 115 프레임 0–39(다차로 도로 주행, 4초에 8 m, 점별 분류 있음). 103개 시퀀스의 포즈에서 40 프레임 동안
      움직인 거리를 재고 전방 카메라 사진으로 장면을 골랐다. 교차로 · 거리 후보(004 · 018)에는 점별 분류가 없어
      분할은 주행(115)에 싣는다
- [x] `scripts/pandaset-sequences.py`(uv 로 돌린다)를 쓴다. 묶음마다 아래를 만든다
  - `public/samples/sequence/<id>.zip`: 프레임 40개(`000.laz` … `039.laz`, 10 Hz), 프레임마다 2만 점(용량 때문에
    1만 5천 점으로 줄였다. 아래 "용량"), 0.01 m
    양자화, 압축 없이 담은 zip
  - `public/samples/sequence/<id>.cvp.json`: 큐보이드 트랙의 키프레임. 한 묶음은 프레임별 점 분할도 싣는다
  - `public/samples/sequence/thumbs/<id>.png`: 위에서 본 그림
- [x] 좌표: 원본의 월드 좌표에서 첫 프레임의 차량 위치를 원점으로 옮기고(모든 프레임에 같은 이동), 기존 스크립트처럼
      Z-up 을 Y-up 으로 돌린다 — (x, y, z) → (x, z, -y), 치수 [dx, dz, dy], 회전 [0, yaw, 0]
- [x] 점: 차량 경로 둘레의 영역으로 자르고 정해진 씨앗으로 2만 점을 뽑는다. 분할을 싣는 묶음은 점을 분류 순으로 놓아
      RLE 를 짧게 한다
- [x] 큐보이드: 원본의 객체 id 를 `track_id` 로 쓴다. 안에 점이 거의 없는 상자는 뺀다. 키프레임은 사이를 이은 상자가
      프레임마다의 원본에서 허용 오차(위치 5 cm · 요 1° · 치수 2 cm) 안이 되도록 고르고 트랙마다 둘 이상 둔다
- [x] 확인: 프레임마다 상자 안의 점 수가 변환 전과 같다, 편집기에서 보간한 상자가 점과 맞는다(스크립트가 모든
      상자에서 확인하고 다르면 멈춘다. 썸네일에서 상자가 점 무리에 맞는 것을 보았다. 원본 피클은 DataFrame 에 드는
      이름만 허용한 해제기로 푼다. LAS 날짜까지 고정해 두 번 만든 결과가 같다)
- [x] 용량: 묶음마다 3 MB 를 넘지 않게 한다. 넘으면 점 수를 줄이고 이 문서에 적는다. 2만 점이면 3.47 ~ 3.72 MB,
      1만 6천 점이면 018 이 3,041,015 B 라 1만 5천 점으로 줄였다: 004 2,787,484 B · 018 2,868,760 B · 115 2,672,860 B
      (LAZ 가 점당 약 4.4 B)
- [x] `demo/intake/samples.ts`: 둘째 줄에 세 묶음을 더한다(`bytes` · `labels` 는 스크립트가 적는 값)
- [x] `demo/i18n/locales/ko.json` · `en.json`: 묶음 설명 문구
- [x] `public/samples/LICENSES.md`: 출처 표기 · 시퀀스 번호 · 프레임 구간 · 바꾼 것
- [x] `docs/guides/demo-app.md`: "시퀀스 샘플" 절(만드는 법 · 표 · 좌표)
- [x] 시험 `demo/intake/sequence-samples.test.ts`: 둘째 줄이 시퀀스 셋이다, zip 의 프레임이 40개다, 트랙마다
      키프레임이 둘 이상이고 프레임이 구간 안이며 겹치지 않는다, 첫 프레임에 라벨이 보인다, 분할의 `count` 가 그
      프레임의 점 수와 같다, `bytes` 합이 맞다
- [x] E2E: 묶음마다 카드를 눌러 열고 라벨 · 트랙 수를 본다, 프레임을 넘기고 재생한다, 콘솔 오류 0(헤드리스의
      소프트웨어 WebGL 은 이 크기의 재생이 느려 60초에 15 프레임쯤이다. 끝까지 기다리지 않고 재생이 3 프레임 넘게
      가는지 본 뒤 멈추고 End 로 마지막 프레임을 본다. 셋이 한꺼번에 돌면 다른 시험이 첫 그리기 5초를 넘겨, 한 일꾼에서
      차례로 돌게 묶었다)
- [x] format · lint · build · `./test run` · `./check-all.sh` 전체. 시험 990, E2E 22
- [x] 체크리스트 갱신, `/git-commit` — `feat(demo): Add PandaSet sequence samples`

- [x] 고침(샘플을 넣은 뒤): 편집기에서 세 샘플의 라벨이 점과 수십 m 어긋났다. LAS · LAZ 읽기는 파일마다 머리의 경계
      최솟값을 빼는데 스크립트는 이것을 몰랐고, 그 값이 프레임마다 달라 LAZ 시퀀스는 프레임을 넘길 때 장면도
      흔들렸다("월드 기준" 결정과 어긋난다). 라이브러리: 파서가 뺀 값을 `origin` 으로 주고, 시퀀스는 모든 프레임을 첫
      프레임의 값에 맞춘다(`src/lib/sequence-origin.ts`, 첫 프레임을 아직 읽지 않았으면 그 머리만 읽는다. 단일
      클라우드는 그대로). 스크립트: 첫 프레임의 Y-up 경계 최솟값을 원점으로 옮겨 파일 좌표가 곧 편집기 좌표다. 시험:
      맞추기 단위 시험, 첫 프레임 최솟값 0, E2E 에서 0 · 39 프레임의 상자 안 칠하기 점 수가 파일에서 센 수와 같다
      (맞추기를 끄면 39 프레임 검사가 실패하는 것을 보았다)

## 위험과 대응

| 위험                                              | 대응                                                                        |
| ------------------------------------------------- | --------------------------------------------------------------------------- |
| 캔버스 리팩터가 단일 클라우드 열기를 바꾼다       | Phase 4 를 따로 두고 관문으로 본다. 차이가 함수 경계뿐인지 다시 읽는다      |
| 가상 객체가 저장 항목이나 되돌리기 기록에 섞인다  | 가상 객체는 스토어에 넣지 않는다. 저장 항목 전체를 비교하는 시험을 둔다     |
| 프레임을 읽고 푸는 시간이 재생 속도를 못 따라간다 | 미리 읽기와 "읽은 뒤에만 넘어가기". Phase 5 에서 재고 미리 읽는 수를 고친다 |
| 프레임 캐시가 메모리를 많이 쓴다                  | 프레임 수 · 점 합 한도. 단일 샘플에서는 만들지 않는다                       |
| 재생 시간에 기대는 E2E 가 흔들린다                | 시각이 아니라 프레임 번호 문구가 바뀌기를 기다린다                          |
| 월드 좌표 샘플에서 차량이 화면 밖으로 나간다      | 차량이 서 있거나 천천히 움직이는 구간을 고른다                              |
| PandaSet 의 치수 순서 · 요의 기준이 가정과 다르다 | "상자 안의 점 수가 변환 전과 같다" 로 확인하고 맞지 않으면 멈춘다           |
| 원본을 받을 수 없거나 너무 크다                   | 받기 전에 크기를 알리고, 막히면 멈추고 묻는다                               |
| labeling.cvp.run 과 코드가 갈라진다               | `docs/guides/origin.md` 에 더한 것과 옮긴 파일을 적는다                     |

## 끝난 뒤 남는 일

- 포즈로 월드 좌표에서 보간하기와 카메라가 차량을 따라가기
- labeling.cvp.run 에 `sequence` 묶음 구현하기(프레임 파일 저장 · `metadata.frames`)
- 버전을 올리고 게시하기
