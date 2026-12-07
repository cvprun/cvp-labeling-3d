# host 포트

편집기(`Editor3D`)는 데이터를 직접 읽거나 쓰지 않는다. 편집기를 그리는 쪽(host)이 `Editor3DHost`(`src/host/host.ts`)를
구현해 `EditorHostProvider` 로 준다.

```tsx
import {Editor3D, EditorHostProvider, editor3dI18n} from '@cvprun/labeling-3d';
import '@cvprun/labeling-3d/style.css';

<EditorHostProvider host={HOST}>
  <Editor3D
    sampleId={sampleId}
    datasetId={datasetId}
    projectId={projectId}
    onOpenSample={setSampleId}
    onBack={closeEditor}
  />
</EditorHostProvider>;
```

## 꼴

```ts
export interface HostQuery<T> {
  data: T | undefined;
  isLoading: boolean;
}
export interface HostMutation<V, R = unknown> {
  mutate(
    vars: V,
    options?: {onSuccess?(data: R): void; onError?(error: unknown): void}
  ): void;
  mutateAsync(vars: V): Promise<R>;
  isPending: boolean;
}
```

항목의 이름은 `use` 로 시작하고 React 훅처럼 불린다. 편집기는 렌더마다 같은 순서로 부르므로 항목 안에서 훅을
써도 된다(React Query · `useSyncExternalStore` 등).

## 항목

| 항목                                                               | 뜻                                                                                                                                                               | 필수   |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `useSample(sampleId)`                                              | 샘플 행(`Sample`). `sample_type` 이 `point_cloud` 가 아니면 편집기는 아무것도 그리지 않는다                                                                      | 예     |
| `useSiblingSamples(datasetId)`                                     | 같은 데이터셋의 샘플 목록(`Sample[]`, 순서대로). 이전 · 다음 이동과 위치 표시에 쓴다                                                                             | 예     |
| `useAnnotations(sampleId)`                                         | 샘플의 어노테이션 행(`AnnotationRow[]`)                                                                                                                          | 예     |
| `useReplaceAnnotations()`                                          | `{sampleId, items}` 로 샘플의 어노테이션을 통째로 바꾸고 저장한 행을 돌려준다. 편집기가 자동 저장한다                                                            | 예     |
| `useUpdateSample(sampleId)`                                        | 샘플 행 고치기(`{name?, metadata?}`). 편집기는 텍스처 정합(`metadata.texture.registration`)을 저장할 때 쓴다                                                     | 예     |
| `useWritable(datasetId)`                                           | 쓸 수 있는가와 잠긴 까닭(`manual` · `importing`). 잠기면 편집기 위에 띠가 뜨고 저장하지 않는다                                                                   | 예     |
| `useCurrentUserId()`                                               | 지금 사용자의 id. 이슈 · 코멘트의 지우기 권한에 쓴다. 없으면 `null`                                                                                              | 예     |
| `useClasses(datasetId)`                                            | 클래스 행(`ClassRow[]`). 편집기는 3D 지오메트리 · `any` · `classification` 인 것을 그린다                                                                        | 예     |
| `useCreateClass()` · `useUpdateClass(id)`                          | 클래스 만들기 · 고치기(`ClassInput`). 도구를 눌렀는데 맞는 클래스가 없으면 편집기가 만들기 창을 연다                                                             | 예     |
| `useClassGeometryUsage(datasetId, classId)`                        | 클래스의 지오메트리별 어노테이션 수. 쓰는 지오메트리는 바꿀 수 없게 막는다                                                                                       | 예     |
| `useKeypointPresets(projectId)`                                    | 키포인트 뼈대 프리셋(`KeypointPreset[]`). 3D 키포인트 클래스를 만들 때 고른다                                                                                    | 예     |
| `useSampleDimensions` · `useReplaceSampleDimensions()`             | 샘플의 치수선(`Dimension[]`)과 통째로 바꾸기(`{sampleId, items, expectedUpdatedAt?}`). 어노테이션과 따로 저장한다                                                | 예     |
| `useSampleGuides` · `useReplaceSampleGuides()`                     | 샘플의 가이드(`Guide[]`)와 통째로 바꾸기. 치수선과 같은 꼴이다                                                                                                   | 예     |
| `useUploadSampleTexture()` · `useDeleteSampleTexture()`            | 텍스처 이미지 올리기 · 지우기. 끝나면 host 가 샘플의 `metadata.texture`(`name` · `storage_key` · `mime_type` · `file_size`)를 고치고 `useSample` 이 새 행을 준다 | 예     |
| `useUploadSampleOctree()` · `useDeleteSampleOctree()`              | 브라우저에서 만든 옥트리(CVPO) 올리기 · 지우기. 끝나면 host 가 `metadata.octree`(`storage_key` · `format: 'cvpo'` 등)를 고친다                                   | 예     |
| `useSampleThumbnailUrl(sample, width)`                             | 샘플 위치 팝오버 · 썸네일 패널의 썸네일 주소. 없으면 `null`                                                                                                      | 예     |
| `useFetchAnnotations()`                                            | 어노테이션을 한 번 읽는 함수. 이전 샘플에서 복제 · 저장 충돌 뒤 다시 읽기에 쓴다                                                                                 | 예     |
| `usePrefetchNeighbor()`                                            | 이웃 샘플을 미리 받아 두는 함수. 할 일이 없으면 아무것도 하지 않는다                                                                                             | 예     |
| `useRefreshAnnotations()`                                          | 다른 곳에서 바뀐 어노테이션을 다시 읽게 하는 함수                                                                                                                | 예     |
| `getSampleContent(datasetId, sampleId, onProgress?)`               | 원본 포인트 클라우드의 `Blob`. 확장자(`Sample.name`)로 형식을 가린다                                                                                             | 예     |
| `getSampleTexture(datasetId, sampleId)`                            | `metadata.texture` 가 가리키는 텍스처 이미지의 `Blob`                                                                                                            | 예     |
| `octreeUrl(datasetId, sampleId)`                                   | `metadata.octree` 가 있으면 편집기는 원본 대신 이 주소에 Range 요청을 해 옥트리를 흘려 받는다(보기 전용, "전체 열기" 로 원본을 읽는다)                           | 예     |
| `saveErrorKind(error)`                                             | 저장 실패의 갈래(`conflict` · `locked` · `failed`)                                                                                                               | 예     |
| `errorText(error)`                                                 | 오류를 사람이 읽을 문구로                                                                                                                                        | 예     |
| `issues?` · `tags?` · `sampleStatus?` · `thumbnail?` · `sequence?` | 선택 묶음. 아래 절                                                                                                                                               | 아니오 |

- host 객체는 모듈 상수로 둔다. 렌더마다 바뀌면 훅 호출 순서가 보장되지 않는다
- 목록을 돌려주는 항목은 데이터가 바뀌지 않으면 같은 배열을 돌려준다. 렌더마다 새 배열이면 그 값에 걸린 effect 가 되풀이된다
- host 가 주는 행은 넓은 꼴이다(`geometry_type: string`). 편집기가 좁힌다
- 저장은 샘플의 어노테이션을 통째로 바꾼다. 편집기는 자기가 다루지 않는 `geometry_type`(2D 의 `rectangle` 등)의 행과 `frame_index` · `track_id` 를 받은 그대로 돌려보낸다
- 점 분할(`point_segmentation`)은 점 순서의 RLE 다. 옥트리로 흘려 받는 동안에는 분할 도구를 끈다
- 주소 · 불러오는 중 · 없는 샘플은 host 가 맡는다. 편집기는 받은 영역을 채운다

## 선택 묶음

묶음을 주면 그 기능이 켜지고 빼면 꺼진다. 편집기는 `useHostFeatures()` 로 묶음의 있고 없음을 읽고, 없는 묶음의
훅은 빈 목록 · 아무 일도 하지 않는 변경(모듈 상수)을 돌려준다. 묶음은 편집기가 떠 있는 동안 바꾸지 않는다.

| 묶음            | 항목                                                                                                                                                                                                | 없을 때 감추는 것                                                                                             |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `issues?`       | `useSampleIssues` · `useIssueComments` · `useCreateIssue` · `useUpdateIssueStatus` · `useDeleteIssue` · `useAddIssueComment` · `useDeleteIssueComment`                                              | 코멘트 도구와 단축키 C · Shift+C · 이슈 탭 · 장면의 이슈 표시 · 표시 설정의 "코멘트 보기" · 단축키 창의 줄    |
| `tags?`         | `useTagMetas` · `useCreateTagMeta` · `useUpdateTagMeta` · `useSampleTags` · `useUpsertSampleTag` · `useRemoveSampleTag` · `useAnnotationTags` · `useUpsertAnnotationTag` · `useRemoveAnnotationTag` | 샘플 탭의 태그 서브탭(샘플 탭은 텍스처 서브탭으로 열린다) · 객체 속성의 태그 칸 · 태그 정의 창                |
| `sampleStatus?` | `useUpdateSampleStatus(sampleId)`                                                                                                                                                                   | 머리줄의 작업 상태 단추. 처음 고칠 때 `unlabeled` 를 `in_progress` 로 바꾸는 동작                             |
| `sequence?`     | `getSampleFrameContent(datasetId, sampleId, frameIndex, onProgress?)`(훅이 아닌 함수)                                                                                                               | 시퀀스 열기. 묶음이 없으면 `frame_count` 가 있어도 단일 클라우드로 연다(아래 "시퀀스")                        |
| `thumbnail?`    | `useUploadSampleThumbnail()` · `useDeleteSampleThumbnail()`                                                                                                                                         | 샘플 탭의 썸네일 서브탭(지금 장면을 찍어 샘플 썸네일로 올리기 · 지우기). 위치 팝오버의 썸네일은 그대로 읽는다 |

데모 앱은 `sequence` 만 주고 나머지 네 묶음은 주지 않는다.

## 시퀀스

프레임이 여럿인 포인트 클라우드(라이다 시계열)는 샘플 하나다. `sample_type` 은 `point_cloud` 그대로 두고 아래가 맞으면
편집기가 시퀀스로 연다(`sampleSequenceMeta`). 판정은 샘플 행으로만 하고 어노테이션의 `frame_index` 로는 하지 않는다.

- host 가 `sequence` 묶음을 준다
- `frame_count` 가 1 이상의 정수다(`null` 이면 단일 클라우드)
- `metadata.frames` 가 `frame_count` 개이고 저마다 `name` 이 있다. 이름의 확장자로 형식을 가린다

```json
{
  "sample_type": "point_cloud",
  "name": "crossing.zip",
  "frame_count": 40,
  "metadata": {"fps": 10, "frames": [{"name": "000.laz"}, {"name": "001.laz"}]}
}
```

`frame_count` 가 있는데 `metadata.frames` 의 길이가 다르거나 이름이 비면 편집기는 단일 클라우드로 잘못 열지 않고 오류를
보인다. `metadata.fps` 는 재생 속도이고 없으면 10 이다. `frames[i].timestamp`(초)는 선택이고 `frames[i].pose` 는 나중에
쓸 자리다(지금은 읽지 않는다).

| 어노테이션 행    | `frame_index` | `track_id` | 뜻                                      |
| ---------------- | ------------- | ---------- | --------------------------------------- |
| 트랙의 키프레임  | 프레임 번호   | 트랙 id    | 키프레임 사이는 편집기가 보간해 보인다  |
| 트랙 없는 도형   | 프레임 번호   | `null`     | 그 프레임에만 보인다                    |
| 프레임 없는 도형 | `null`        | `null`     | 모든 프레임에 보인다                    |
| 점 분할          | 프레임 번호   | `null`     | `geometry.count` 는 그 프레임의 점 수다 |
| 분류             | `null`        | `null`     | 샘플 전체                               |

저장은 단일 클라우드처럼 샘플의 어노테이션을 통째로 바꾼다. 모든 프레임의 행이 한 번에 간다. 치수선 · 가이드는 모든
프레임에 보인다.

- LAS · LAZ 프레임: 편집기는 LAS · LAZ 를 읽을 때 큰 지리 좌표를 float32 로 담으려고 머리의 경계 최솟값을 뺀다
  (단일 클라우드도 같다. 라벨은 그 좌표계다). 이 값은 프레임마다 다르므로, 시퀀스는 모든 프레임을 첫 프레임(0)의
  값에 맞춘다. 그래서 시퀀스의 라벨 좌표는 "파일 좌표 − 첫 프레임 파일의 경계 최솟값" 이고 프레임을 넘겨도 장면이
  흔들리지 않는다. 첫 프레임을 아직 읽지 않았으면 그 파일의 머리만 읽는다(`src/lib/sequence-origin.ts`). PLY · PCD ·
  XYZ 등은 파일 좌표 그대로다
- 보간한 객체(키프레임 사이)는 행이 아니다. 사용자가 고치면 그 프레임의 키프레임 행이 생긴다
- 점 분할: 캔버스는 보이는 프레임의 분할만 받는다. 칠한 프레임은 칠한 것을, 가 보지 않았거나 칠하지 않은 프레임은
  받은 행을 그대로 돌려보낸다. `frame_index` 가 `null` 인 분할 행은 시퀀스에서 보이지 않고 받은 그대로 돌아간다
- 이슈(`issues` 묶음): 시퀀스에서 만든 이슈는 `useCreateIssue` 에 지금 프레임을 `frameIndex` 로 준다. 장면에는 자기
  프레임에서만 보이고, `frame_index` 가 `null` 인 이슈는 모든 프레임에 보인다. 이슈를 고르면 그 프레임으로 간다
- 샘플 태그(`tags` 묶음): 시퀀스면 태그마다 프레임 구간 입력이 생기고 `useUpsertSampleTag` 에 `frameIndex` ·
  `frameEnd` 를 준다. 구간이 있는 태그는 시간줄의 태그 줄에 보인다. 단일 클라우드는 구간 입력을 그리지 않는다

## props

| prop                     | 뜻                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------- |
| `sampleId`               | 그릴 샘플                                                                             |
| `datasetId`              | 샘플의 데이터셋. 샘플의 `dataset_id` 와 다르면 아무것도 그리지 않는다                 |
| `projectId`              | 키포인트 프리셋을 읽는 열쇠                                                           |
| `onOpenSample`           | 다른 샘플을 연다(이전 · 다음 · 위치 팝오버에서 고르기)                                |
| `onBack`                 | 편집기를 떠난다(머리줄의 뒤로 단추)                                                   |
| `onOpenKeypointPresets?` | 키포인트 프리셋 관리 화면을 연다. 없으면 클래스 만들기 창의 "프리셋 관리" 링크가 없다 |

## host 가 갖출 것

| 항목      | 내용                                                                                                                                                                                            |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| host 포트 | `EditorHostProvider` 에 위 포트를 구현한 모듈 상수를 준다                                                                                                                                       |
| 문구      | `editor3dI18n`(`{ns, resources: {ko, en}}`)을 i18next 에 등록한다                                                                                                                               |
| 토스트    | `sonner` 의 `<Toaster>` 를 그린다. 편집기는 `toast` 를 직접 부른다                                                                                                                              |
| CSS       | Tailwind v4 를 쓰면 자기 CSS 에서 `@cvprun/labeling-3d/theme.css` 를 가져오고 `@source` 로 패키지를 가리킨다. 쓰지 않으면 컴파일한 `style.css` 를 가져온다. 어두운 화면은 `<html class="dark">` |
| CSP       | 워커가 `blob:` 으로 뜨고 LAZ 는 WebAssembly 로 푼다: `worker-src blob:` · `script-src 'wasm-unsafe-eval'`([게시](publishing.md) 의 "워커 · wasm")                                               |
| 화면 크기 | 편집기는 받은 영역을 채운다. 부모에 높이를 준다                                                                                                                                                 |

## 포인트 클라우드 lib(`@cvprun/labeling-3d/pointcloud`)

편집기 화면 없이 포인트 클라우드를 읽고 다루는 함수다(업로드 · 미리보기 등).

| 함수                                                             | 뜻                                                                                                  |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `loadPointCloud(buffer, fileName)`                               | PLY · PCD · LAS · LAZ · NPY · ASCII 를 읽어 `ParsedPointCloud`(위치 · 색 · 강도 · 라벨 필드)로 낸다 |
| `parsePointCloudOffThread(buffer, fileName)`                     | 같은 일을 워커에서 한다                                                                             |
| `buildCvpoOffThread(blob, fileName, options?, onProgress?)`      | 옥트리(CVPO)를 워커에서 만든다                                                                      |
| `scanPlyHeader` · `scanPlyHeaderFromBlob` · `readPlyIntProperty` | PLY 머리 읽기 · 정수 속성 하나 읽기                                                                 |
| `maskToRle` · `rleToMask`                                        | 점 분할 마스크와 RLE                                                                                |
| `inferLabelFieldKind` · `histogramLabels` 등                     | 점의 정수 필드를 라벨(의미 · 인스턴스) 후보로 가리기                                                |
