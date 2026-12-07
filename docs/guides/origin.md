# 이식 기준

이 저장소의 라이브러리(`src/`)와 데모의 키포인트 템플릿(`demo/presets/templates.ts`) · CVP 읽기(`demo/cvp/parse.ts`) ·
옥트리 만들기(`demo/host/octree.ts`)는 [labeling.cvp.run](https://labeling.cvp.run) 의 코드를 옮겨 온 것이다. 그쪽과
차이를 따질 때 아래 기준을 쓴다.

| 항목            | 값                                                                                                                                                    |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 기준 커밋       | labeling.cvp.run `16c20aa`(2026-12-03, cvp-labeling-2d 와 같다. `src/` 의 마지막 커밋은 `90148d3`)                                                    |
| 편집기          | `src/react-app/editor/3d/` → `src/`(별칭 `@/editor/3d/` → `@/`)                                                                                       |
| 키포인트 템플릿 | `src/react-app/constants/keypointPresetTemplates.ts` → `demo/presets/templates.ts`(가져오기만 바꿨다. 데모는 3D 인 것만 쓴다)                         |
| 받는 확장자     | `src/react-app/constants/datasetTypes.ts` 의 `point_cloud` → `demo/intake/pointcloud.ts`                                                              |
| 옥트리 만들기   | `src/react-app/lib/sample-octree.ts` 의 `uploadSampleOctree` → `demo/host/octree.ts`(올리기를 빼고, 끝난 뒤의 진행 알림을 버린다)                     |
| CVP 읽기        | `src/react-app/lib/dataset-import/cvp.ts` → `demo/cvp/parse.ts`(`track_id` · `is_locked` · `is_hidden` · 클래스의 `settings` · `hotkey` 를 더 읽는다) |
| CVP 쓰기        | `src/worker/formats/cvp.ts` 의 꼴 → `demo/cvp/build.ts`(`track_id` · 클래스의 `hotkey` · `x_labeling_3d` 를 더한다)                                   |
| 화면 토큰       | `src/react-app/index.css` → `src/styles/theme.css`(첫 줄 `@import 'tailwindcss'` 만 뺐다)                                                             |

옮기며 바꾼 것:

- `react-router-dom` 을 걷어 냈다(`ui/button.tsx` 는 `ButtonLink` 를 뺀 cvp-labeling-2d 의 사본)
- 이슈 · 태그 · 샘플 작업 상태 · 썸네일을 선택 묶음 `issues` · `tags` · `sampleStatus` · `thumbnail` 로 옮겼다.
  `useUpdateSample` 은 `{name?, metadata?}`(텍스처 정합)로 남고 작업 상태는 `useUpdateSampleStatus` 로 갔다. 묶음이
  없으면 해당 화면을 감춘다. [host 포트](host-port.md)
- 코멘트 도구 · Shift+C · 단축키 목록이 묶음을 따르도록 `constants/tools.ts` 에 `toolDefsFor(features)` ·
  `toolForShortcut(key, features)` · `shortcutGroups(features)` 를 더했다
- `onOpenKeypointPresets` 는 선택 prop 이다. 없으면 클래스 창의 프리셋 관리 링크를 그리지 않는다
- 공개 진입점이 host 가 쓰는 행 · 입력 · 묶음 · 치수선 · 가이드 타입을 더 내보낸다. 포인트 클라우드 읽기 lib 은
  `@cvprun/labeling-3d/pointcloud` 다
- 라이브러리 빌드(`vite.lib.config.ts`)만 워커를 인라인으로 묶는다(소스는 그대로다). [게시](publishing.md) 의
  "워커 · wasm"

## 시퀀스

라이다 시계열(시퀀스)은 이 저장소에서 더했다. 시간줄 · 트랙 · 키프레임은 cvp-labeling-2d(`a1e8f16`, 2026-12-07)의
동영상 라벨링에서 옮겼다. 계획과 결정은 [lidar-sequence](../plans/lidar-sequence.md) 에 있다.

| 2D 에서 옮긴 것                                                                                                                 | 3D 에서                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `src/lib/interpolation.ts` 의 `locate` 와 시험                                                                                  | 같은 파일. 보간은 3D 도형(큐보이드 · 점 · 폴리라인 · 폴리곤 · 키포인트)으로 새로 썼다 |
| 스토어의 `addKeyframe` · `materializeKeyframe(s)` · `mergeIntoTrack` · `assignToTrack` · `detachFromTrack` 과 시험              | `src/store/annotation-editor.ts`. `removeKeyframe`(Shift+N)을 더했다                  |
| `src/components/TimelinePanel.tsx` 와 시험                                                                                      | 같은 파일. 읽어 둔 프레임 띠와 "점 분할" 줄을 더했다                                  |
| `ObjectsPanel` 의 트랙 묶음 · 프레임 배지, `ObjectProperties` 의 키프레임 · 트랙 칸, `CanvasContextMenu` 의 트랙 항목           | 같은 파일들. 시퀀스에서만 그린다                                                      |
| `TagsPanel` 의 프레임 구간 입력, `IssuesPanel` 의 프레임 배지                                                                   | 같은 파일들. 시퀀스에서만 그린다                                                      |
| 문구 `annotate.timeline.*` · `annotate.track.*` · `annotate.addKeyframe` · `annotate.issues.frame` · `annotate.tags.frameRange` | `src/i18n/locales/`                                                                   |

3D 에서만 더한 것: 회전 보간(`src/lib/rotation.ts`), 프레임 계산(`src/lib/sequence-frames.ts`), 프레임 읽기 · 미리
읽기(`src/lib/useSequenceFrames.ts`), LAS · LAZ 프레임을 첫 프레임의 이동량에 맞추기(`src/lib/sequence-origin.ts`), 캔버스의 프레임 갈아 끼우기(`installCloud` 의 `fit`), 프레임별 점 분할, 선택
묶음 `sequence`, 데모의 zip · 폴더 시퀀스(`demo/intake/zip-index.ts`).

## 고친 결함

labeling 에도 있는 결함을 고친 것(labeling 에 되돌릴지는 그쪽에서 정한다):

- 저장 단추 · Ctrl+S 가 어노테이션만 저장하고 치수선 · 가이드는 30초 자동 저장을 기다렸다. 저장 직후 샘플을
  떠나면 치수선 · 가이드가 사라지고 머리줄은 "저장됨" 을 보였다. 이제 수동 저장이 바뀐 치수선 · 가이드를 함께
  저장하고(`Editor3D.tsx` 의 `saveSideRowsRef`), 저장 상태가 둘의 변경도 센다
- `PointCloudCanvas` 의 정리가 `renderer.dispose()` 만 불러 WebGL 문맥을 놓지 않았다. 편집기를 닫았다 열기를 되풀이하면
  브라우저의 문맥 한도(16)를 넘어 가장 오래된 문맥을 잃는다. 정리에서 `forceContextLoss()` 를 먼저 부른다
