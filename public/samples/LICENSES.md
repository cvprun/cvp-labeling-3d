# 데모 샘플 라이선스

이 폴더는 데모 앱의 "샘플로 해 보기" 가 받는 파일이다(`demo/intake/samples.ts`). 저장소의 MIT 라이선스가 아니라
아래 원본의 조건을 따른다. 미리보기 그림(`thumb.png`)은 그 파일을 그린 것이다.

## PandaSet (`pandaset/`)

- 라이선스: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)(Hugging Face 미러 `georghess/pandaset`). 원본
  [PandaSet](https://pandaset.org) 은 상업 · 학술 용도로 무료다
- 출처 표기: PandaSet by Hesai & Scale AI — sequence 001, frame 40.
- 파일: www.cvp.run 의 3D 편집기 그림이 쓰는 프레임(`public/mockdata/pandaset-points.bin` · `pandaset-meta.json`,
  점 6만 개로 줄이고 0.01 m 로 양자화)을 `scripts/pandaset-sample.mjs` 로 바꿨다. 점(`pandaset-001-040.ply`)은
  Z-up 에서 Y-up 으로 돌렸고, 라벨(`pandaset.cvp.json`)은 원본의 점별 분류(20종)와 큐보이드(47개)다

## PandaSet 시퀀스 (`sequence/`)

- 라이선스: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)(Hugging Face 미러
  [`georghess/pandaset`](https://huggingface.co/datasets/georghess/pandaset) 의 `pandaset.zip`)
- 출처 표기: PandaSet by Hesai & Scale AI — sequence 004 frames 0–39, sequence 018 frames 0–39, sequence 115 frames
  0–39.
- 파일: `scripts/pandaset-sequences.py` 로 만들었다. 시퀀스마다 회전식 라이다(`d == 0`)의 점 가운데 차량 경로에서
  40 m 안의 것을 프레임마다 1만 5천 개 뽑아 0.01 m 로 양자화한 LAZ 40개(`pandaset-<번호>.zip`, 압축 없는 zip)와,
  큐보이드를 트랙의 키프레임으로 줄인 라벨(`pandaset-<번호>.cvp.json`)이다. 115 는 원본의 점별 분류를 프레임마다
  싣는다. 좌표는 Z-up 에서 Y-up 으로 돌리고 첫 프레임의 경계 최솟값을 원점으로 옮겼다. 미리보기(`thumbs/`)는 첫
  프레임을 위에서 본 그림이다

아래 둘은 [labeling.cvp.run](https://labeling.cvp.run) 의 공식 데이터셋과 같고, 원본에서 좌표 · 색만 남겼다.

## Stanford Bunny (`stanford-bunny/`)

- 라이선스: 자유 사용, 출처 표기 요청([Stanford 3D Scanning Repository](http://graphics.stanford.edu/data/3Dscanrep/))
- 출처 표기: Stanford Bunny — Stanford University Computer Graphics Laboratory 3D Scanning Repository. Sample file
  packaged by Open3D (isl-org/open3d_downloads).
- 원본 파일: <https://github.com/isl-org/open3d_downloads/releases/download/20220201-data/BunnyMesh.ply>

## Redwood Living Room Fragment (`redwood/`)

- 라이선스: 퍼블릭 도메인([Redwood dataset](http://redwood-data.org/indoor/))
- 출처 표기: Redwood dataset (Choi, Zhou, Koltun) — irrevocably placed in the public domain. Sample files packaged by
  Open3D (isl-org/open3d_downloads).
- 원본 파일: <https://github.com/isl-org/open3d_downloads/releases/download/20220201-data/fragment.pcd>
