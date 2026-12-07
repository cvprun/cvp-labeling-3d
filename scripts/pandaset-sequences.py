# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy>=2", "pandas>=2.2", "laspy[lazrs]>=2.5", "pillow>=10"]
# ///
"""
데모의 시퀀스 샘플(`public/samples/sequence/`)을 PandaSet 에서 만든다. 결과 파일을 커밋한다.

    uv run scripts/pandaset-sequences.py [작업 폴더] [출력 폴더]

원본은 Hugging Face 의 공개 미러 `georghess/pandaset`(CC BY 4.0)의 `pandaset.zip`(약 44.5 GB) 하나다. 통째로 받지
않고 HTTP 범위 요청으로 zip 의 중앙 디렉터리와 필요한 항목(장면마다 라이다 · 큐보이드 · 점별 분류 40 프레임,
모두 합쳐 약 400 MB)만 작업 폴더(기본: 임시 폴더)에 받는다. 받은 것은 다시 받지 않는다.

원본의 라이다 · 라벨은 pandas 피클이다. 피클은 풀 때 코드를 부를 수 있으므로 DataFrame 을 세우는 데 필요한 이름만
허용한 해제기(`SafeUnpickler`)로 푼다.

장면(`SCENES`)마다 만드는 것:
- `<file>.zip`: 프레임 40개(`000.laz` … `039.laz`, 10 Hz)를 압축 없이 담은 zip. 프레임마다 점 `POINTS` 개
  (회전식 라이다 `d == 0` 의 점 가운데 차량 경로에서 `RADIUS` m 안의 것을 정해진 씨앗으로 뽑는다), 0.01 m 양자화,
  세기(intensity) 포함
- `<file>.cvp.json`: 큐보이드 트랙의 키프레임(`track_id` 는 원본 객체 id). `segmentation` 인 장면은 프레임마다
  점별 분류를 `point_segmentation` 으로 싣는다(점을 분류 순으로 놓아 RLE 가 짧다)
- `thumbs/<id>.png`: 첫 프레임을 위에서 본 그림

좌표: 월드 축은 그대로 두고 Z-up 을 Y-up 으로 돌린다 — (x, y, z) → (x, z, -y), 치수 [dx, dz, dy], 회전
[0, yaw, 0](`scripts/pandaset-sample.mjs` 와 같다). 원점은 첫 프레임의 Y-up 경계 최솟값이다(모든 프레임에 같은
이동). 편집기는 LAS · LAZ 를 머리의 경계 최솟값을 빼고 읽고 시퀀스는 모든 프레임을 첫 프레임의 것에 맞추므로
(`src/lib/sequence-origin.ts`), 첫 프레임의 최솟값을 0 으로 두면 파일 좌표가 곧 편집기 좌표다.
PandaSet 의 상자는 로컬 x 가 `dimensions.x`(폭), 로컬 y 가 `dimensions.y`(길이)이고 Z 축으로 `yaw` 만큼 돈다.

큐보이드: 회전식 라이다의 상자(`cuboids.sensor_id` 가 -1 · 0)만 쓴다. 뽑은 점이 평균 `MIN_POINTS` 개보다 적게
드는 객체는 뺀다. 객체가 이어서 보이는 구간마다 트랙 하나다(구간이 끊기면 `<uuid>-1` 처럼 나눈다. 한 프레임짜리
구간은 뺀다). 키프레임은 편집기가 사이를 이은 상자(위치 · 치수는 선형, 요는 짧은 쪽)가 프레임마다의 원본에서
`TOLERANCE` 안이 되도록 고른다.

확인: 프레임마다 모든 상자에 대해 상자 안의 점 수가 변환 전(Z-up, PandaSet 의 상자)과 변환 뒤(Y-up, 편집기의
`pointsInCuboid` 와 같은 판정)에 같아야 한다. 다르면 멈춘다.
"""

from __future__ import annotations

import base64
import datetime
import gzip
import io
import json
import math
import pickle
import struct
import sys
import tempfile
import urllib.request
import zipfile
import zlib
from pathlib import Path

import laspy
import numpy as np
from PIL import Image, ImageDraw

MIRROR = "https://huggingface.co/datasets/georghess/pandaset/resolve/main/pandaset.zip"
ROOT = Path(__file__).resolve().parent.parent
WORK = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.gettempdir()) / "cvp-pandaset"
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "public" / "samples" / "sequence"

FRAMES = 40
POINTS = 15_000
RADIUS = 40.0
MIN_POINTS = 5
# 키프레임 사이를 이은 상자가 원본에서 벗어나도 되는 한도.
TOLERANCE = {"position": 0.05, "yaw": math.radians(1.0), "dimensions": 0.02}

SCENES = [
    {"id": "pandasetIntersection", "file": "pandaset-004", "seq": "004", "start": 0, "segmentation": False},
    {"id": "pandasetStreet", "file": "pandaset-018", "seq": "018", "start": 0, "segmentation": False},
    {"id": "pandasetDriving", "file": "pandaset-115", "seq": "115", "start": 0, "segmentation": True},
]

# PandaSet 분류 번호 → 색(`scripts/pandaset-sample.mjs` 의 SemanticKITTI 풍 색에 빠진 것을 더했다).
COLORS = {
    4: "#6E6E6E", 5: "#00AF00", 6: "#96F050", 7: "#FF00FF", 8: "#FF96FF", 9: "#FF96FF", 10: "#FF96FF",
    11: "#4B004B", 12: "#AF4BAF", 13: "#6496F5", 14: "#501EB4", 15: "#501EB4", 16: "#501EB4", 17: "#5064FA",
    18: "#1E3C96", 19: "#5064FA", 20: "#5064FA", 21: "#5064FA", 22: "#FA5032", 23: "#FA8C32", 24: "#FF8C1E",
    25: "#FF8C1E", 26: "#64E6F5", 30: "#FF1E1E", 31: "#FF1E1E", 34: "#FFF000", 35: "#FFC800", 36: "#FF0000",
    37: "#FF7828", 38: "#FF7828", 39: "#FFC800", 40: "#AFAFAF", 41: "#FFC800", 42: "#969696",
}  # fmt: skip
FALLBACK = "#808080"

# DataFrame 하나를 세우는 데 드는 이름. 이 밖의 이름이 나오면 풀지 않는다.
ALLOWED = {
    ("builtins", "slice"),
    ("numpy", "dtype"),
    ("numpy", "ndarray"),
    ("numpy.core.multiarray", "_reconstruct"),
    ("pandas.core.frame", "DataFrame"),
    ("pandas.core.indexes.base", "Index"),
    ("pandas.core.indexes.base", "_new_Index"),
    ("pandas.core.indexes.range", "RangeIndex"),
    ("pandas.core.internals.managers", "BlockManager"),
}


class SafeUnpickler(pickle.Unpickler):
    def find_class(self, module: str, name: str):
        if (module, name) not in ALLOWED:
            raise pickle.UnpicklingError(f"허용하지 않은 이름: {module}.{name}")
        return super().find_class(module, name)


def load_frame(path: Path):
    with gzip.open(path, "rb") as f:
        return SafeUnpickler(io.BytesIO(f.read())).load()


# --- 미러에서 받기 ---------------------------------------------------------------------------------------------


def fetch(start: int, end: int) -> bytes:
    request = urllib.request.Request(MIRROR, headers={"Range": f"bytes={start}-{end}", "User-Agent": "sample-builder"})
    with urllib.request.urlopen(request, timeout=300) as response:
        data = response.read()
    if len(data) != end - start + 1:
        raise RuntimeError(f"범위 {start}-{end} 를 다 받지 못했다({len(data)} B)")
    return data


def zip_entries() -> dict[str, dict]:
    """미러 zip 의 중앙 디렉터리(ZIP64). 한 번 받으면 작업 폴더에 둔다."""
    cache = WORK / "entries.json"
    if cache.exists():
        return json.loads(cache.read_text())
    request = urllib.request.Request(MIRROR, method="HEAD", headers={"User-Agent": "sample-builder"})
    with urllib.request.urlopen(request, timeout=60) as response:
        size = int(response.headers["Content-Length"])
    tail = fetch(size - 65_536, size - 1)
    at = tail.rfind(b"PK\x06\x06")
    if at < 0:
        raise RuntimeError("ZIP64 끝 레코드가 없다")
    cd_size, cd_offset = struct.unpack("<QQ", tail[at + 40 : at + 56])
    directory = fetch(cd_offset, cd_offset + cd_size - 1)
    entries: dict[str, dict] = {}
    p = 0
    while directory[p : p + 4] == b"PK\x01\x02":
        method, = struct.unpack("<H", directory[p + 10 : p + 12])
        csize, usize, nlen, elen, clen = struct.unpack("<IIHHH", directory[p + 20 : p + 34])
        offset, = struct.unpack("<I", directory[p + 42 : p + 46])
        name = directory[p + 46 : p + 46 + nlen].decode()
        extra = directory[p + 46 + nlen : p + 46 + nlen + elen]
        q = 0
        while q < len(extra):
            tag, length = struct.unpack("<HH", extra[q : q + 4])
            if tag == 1:
                values = extra[q + 4 : q + 4 + length]
                k = 0
                if usize == 0xFFFFFFFF:
                    usize, = struct.unpack("<Q", values[k : k + 8])
                    k += 8
                if csize == 0xFFFFFFFF:
                    csize, = struct.unpack("<Q", values[k : k + 8])
                    k += 8
                if offset == 0xFFFFFFFF:
                    offset, = struct.unpack("<Q", values[k : k + 8])
            q += 4 + length
        entries[name] = {"method": method, "csize": csize, "usize": usize, "offset": offset}
        p += 46 + nlen + elen + clen
    WORK.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(entries))
    return entries


def download(entries: dict[str, dict], name: str) -> Path:
    dest = WORK / name
    if dest.exists():
        return dest
    entry = entries[name]
    head = fetch(entry["offset"], entry["offset"] + 29)
    nlen, elen = struct.unpack("<HH", head[26:30])
    start = entry["offset"] + 30 + nlen + elen
    data = fetch(start, start + entry["csize"] - 1)
    if entry["method"] == 8:
        data = zlib.decompress(data, -15)
    elif entry["method"] != 0:
        raise RuntimeError(f"{name}: 압축 방식 {entry['method']}")
    if len(data) != entry["usize"]:
        raise RuntimeError(f"{name}: 크기가 다르다")
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    print("받음", name, len(data), flush=True)
    return dest


# --- 상자 ------------------------------------------------------------------------------------------------------


def inside_zup(points: np.ndarray, box: dict) -> np.ndarray:
    """PandaSet 의 상자(Z-up, Z 축 요) 안의 점."""
    d = points - np.array(box["position"])
    c, s = math.cos(box["yaw"]), math.sin(box["yaw"])
    local = np.stack([c * d[:, 0] + s * d[:, 1], -s * d[:, 0] + c * d[:, 1], d[:, 2]], axis=1)
    return np.all(np.abs(local) <= np.array(box["dimensions"]) / 2, axis=1)


def inside_yup(points: np.ndarray, cuboid: dict) -> np.ndarray:
    """편집기의 `pointsInCuboid` 와 같은 판정(회전은 Y 축만): R = Ry, 로컬 = Rᵀ(p - c)."""
    d = points - np.array(cuboid["position"])
    ry = cuboid["rotation"][1]
    c, s = math.cos(ry), math.sin(ry)
    local = np.stack([c * d[:, 0] - s * d[:, 2], d[:, 1], s * d[:, 0] + c * d[:, 2]], axis=1)
    return np.all(np.abs(local) <= np.array(cuboid["dimensions"]) / 2, axis=1)


def to_yup(points: np.ndarray) -> np.ndarray:
    return np.stack([points[:, 0], points[:, 2], -points[:, 1]], axis=1)


def r3(v: float) -> float:
    return round(float(v), 3)


def cuboid_geometry(box: dict) -> dict:
    x, y, z = box["position"]
    dx, dy, dz = box["dimensions"]
    return {"position": [x, z, r3(-y)], "dimensions": [dx, dz, dy], "rotation": [0, box["yaw"], 0]}


def angle_lerp(a: float, b: float, t: float) -> float:
    delta = (b - a + math.pi) % (2 * math.pi) - math.pi
    return a + delta * t


def angle_diff(a: float, b: float) -> float:
    return abs((a - b + math.pi) % (2 * math.pi) - math.pi)


def violates(box: dict, a: dict, b: dict, t: float) -> float:
    """키프레임 a · b 사이를 t 로 이은 상자가 원본 box 에서 벗어난 정도(1 을 넘으면 한도 밖)."""
    pos = [pa + (pb - pa) * t for pa, pb in zip(a["position"], b["position"])]
    dims = [da + (db - da) * t for da, db in zip(a["dimensions"], b["dimensions"])]
    yaw = angle_lerp(a["yaw"], b["yaw"], t)
    return max(
        math.dist(pos, box["position"]) / TOLERANCE["position"],
        angle_diff(yaw, box["yaw"]) / TOLERANCE["yaw"],
        max(abs(p - q) for p, q in zip(dims, box["dimensions"])) / TOLERANCE["dimensions"],
    )


def keyframes(run: list[tuple[int, dict]]) -> list[int]:
    """구간(프레임 순)에서 키프레임으로 남길 자리. 처음 · 끝에서 시작해 가장 크게 벗어난 프레임을 더해 간다."""
    keys = [0, len(run) - 1]
    while True:
        worst, at = 1.0, None
        for k0, k1 in zip(keys, keys[1:]):
            f0, a = run[k0]
            f1, b = run[k1]
            for j in range(k0 + 1, k1):
                f, box = run[j]
                score = violates(box, a, b, (f - f0) / (f1 - f0))
                if score > worst:
                    worst, at = score, j
        if at is None:
            return keys
        keys = sorted(keys + [at])


# --- 파일 쓰기 -------------------------------------------------------------------------------------------------


def write_laz(points: np.ndarray, intensity: np.ndarray) -> bytes:
    header = laspy.LasHeader(point_format=0, version="1.2")
    header.scales = np.array([0.01, 0.01, 0.01])
    header.offsets = np.array([0.0, 0.0, 0.0])
    header.creation_date = datetime.date(2019, 5, 1)
    las = laspy.LasData(header)
    las.x, las.y, las.z = points[:, 0], points[:, 1], points[:, 2]
    las.intensity = intensity.astype(np.uint16)
    buffer = io.BytesIO()
    las.write(buffer, do_compress=True, laz_backend=laspy.LazBackend.Lazrs)
    return buffer.getvalue()


def mask_to_rle(mask: np.ndarray) -> str:
    """0/1 소속을 RLE(0 부터 센 길이들의 uint32 LE, base64)로. 편집기의 `maskToRle` 과 같다."""
    m = mask.astype(np.int8)
    edges = np.flatnonzero(np.diff(m)) + 1
    bounds = np.concatenate([[0], edges, [len(m)]])
    runs = np.diff(bounds).tolist()
    if m[0] == 1:
        runs = [0] + runs
    return base64.b64encode(np.asarray(runs, dtype="<u4").tobytes()).decode()


def thumbnail(
    points: np.ndarray, colors: np.ndarray, boxes: list[tuple[dict, str]], center: np.ndarray
) -> Image.Image:
    """위에서 본 그림(512 × 256, Z-up 의 x 오른쪽 · y 위). 상자는 윤곽선이다."""
    width, height, scale = 512, 256, 512 / (2 * RADIUS)
    image = Image.new("RGB", (width, height), (17, 24, 39))
    draw = ImageDraw.Draw(image)
    order = np.argsort(points[:, 2])
    for i in order:
        x, y = points[i, 0] - center[0], points[i, 1] - center[1]
        px, py = width / 2 + x * scale, height / 2 - y * scale
        if 0 <= px < width and 0 <= py < height:
            draw.point((px, py), fill=tuple(int(c) for c in colors[i]))
    for box, color in boxes:
        c, s = math.cos(box["yaw"]), math.sin(box["yaw"])
        hx, hy = box["dimensions"][0] / 2, box["dimensions"][1] / 2
        corners = []
        for lx, ly in ((hx, hy), (-hx, hy), (-hx, -hy), (hx, -hy)):
            x = box["position"][0] - center[0] + c * lx - s * ly
            y = box["position"][1] - center[1] + s * lx + c * ly
            corners.append((width / 2 + x * scale, height / 2 - y * scale))
        draw.polygon(corners, outline=color)
    return image


def hex_rgb(color: str) -> tuple[int, int, int]:
    return tuple(int(color[i : i + 2], 16) for i in (1, 3, 5))


def write_zip(path: Path, files: list[tuple[str, bytes]]) -> None:
    """압축 없이 담는다. 날짜를 고정해 같은 입력이면 같은 zip 이다."""
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_STORED) as archive:
        for name, data in files:
            info = zipfile.ZipInfo(name, date_time=(2019, 5, 1, 0, 0, 0))
            info.external_attr = 0o644 << 16
            archive.writestr(info, data)


# --- 장면 ------------------------------------------------------------------------------------------------------


def build(scene: dict, entries: dict[str, dict], class_names: dict[int, str]) -> dict:
    seq, start = scene["seq"], scene["start"]
    base = f"pandaset/{seq}"
    poses = json.loads(download(entries, f"{base}/lidar/poses.json").read_text())
    origin = np.array([poses[start]["position"][k] for k in ("x", "y", "z")])
    path_xy = np.array([[p["position"]["x"], p["position"]["y"]] for p in poses[start : start + FRAMES]]) - origin[:2]
    rng_seed = int(seq)
    sample_name = f"{scene['file']}.zip"

    frames: list[tuple[np.ndarray, np.ndarray, np.ndarray | None]] = []  # (Z-up 점, 세기, 분류)
    boxes_by_frame: list[list[dict]] = []
    for f in range(FRAMES):
        src = start + f
        lidar = load_frame(download(entries, f"{base}/lidar/{src:02d}.pkl.gz"))
        cuboids = load_frame(download(entries, f"{base}/annotations/cuboids/{src:02d}.pkl.gz"))
        semseg = None
        if scene["segmentation"]:
            semseg = load_frame(download(entries, f"{base}/annotations/semseg/{src:02d}.pkl.gz"))["class"].to_numpy()
        xyz = lidar[["x", "y", "z"]].to_numpy() - origin
        keep = lidar["d"].to_numpy() == 0
        # 차량 경로에서 RADIUS 안.
        near = np.zeros(len(xyz), dtype=bool)
        for px, py in path_xy[:: max(1, FRAMES // 8)].tolist() + [path_xy[-1].tolist()]:
            near |= (xyz[:, 0] - px) ** 2 + (xyz[:, 1] - py) ** 2 <= RADIUS**2
        candidates = np.flatnonzero(keep & near)
        rng = np.random.default_rng([rng_seed, f])
        chosen = np.sort(rng.choice(candidates, size=min(POINTS, len(candidates)), replace=False))
        labels = semseg[chosen] if semseg is not None else None
        if labels is not None:
            order = np.argsort(labels, kind="stable")
            chosen, labels = chosen[order], labels[order]
        # 0.01 m 로 양자화한다(Z-up 에서 해도 축 바꾸기와 순서가 바뀌지 않는다).
        points = np.round(xyz[chosen], 2)
        intensity = np.clip(lidar["i"].to_numpy()[chosen], 0, 255)
        frames.append((points, intensity, labels))

        boxes = []
        for _, row in cuboids.iterrows():
            if row["cuboids.sensor_id"] not in (-1, 0):
                continue
            box = {
                "uuid": row["uuid"],
                "label": row["label"],
                "position": [r3(row["position.x"] - origin[0]), r3(row["position.y"] - origin[1]), r3(row["position.z"] - origin[2])],
                "dimensions": [r3(row["dimensions.x"]), r3(row["dimensions.y"]), r3(row["dimensions.z"])],
                "yaw": r3(row["yaw"]),
            }
            box["count"] = int(inside_zup(points, box).sum())
            boxes.append(box)
        boxes_by_frame.append(boxes)

    # 편집기는 LAS · LAZ 를 머리의 경계 최솟값을 빼고 읽고, 시퀀스는 모든 프레임을 첫 프레임의 것에 맞춘다
    # (`src/lib/sequence-origin.ts`). 첫 프레임의 Y-up 최솟값을 원점으로 옮겨 두면 그 값이 0 이라 파일 좌표가 곧
    # 편집기 좌표다. Y-up 의 이동 (mx, my, mz) 는 Z-up 에서 (mx, -mz, my) 다.
    mx, my, mz = to_yup(frames[0][0]).min(axis=0).tolist()
    shift = np.array([mx, -mz, my])
    frames = [(np.round(points - shift, 2), intensity, labels) for points, intensity, labels in frames]
    for f, boxes in enumerate(boxes_by_frame):
        for box in boxes:
            box["position"] = [r3(v - d) for v, d in zip(box["position"], shift)]
            box["count"] = int(inside_zup(frames[f][0], box).sum())
    ego = -shift[:2]
    if np.abs(to_yup(frames[0][0]).min(axis=0)).max() > 1e-9:
        raise RuntimeError(f"{seq}: 첫 프레임의 최솟값이 0 이 아니다")

    # 확인: 변환 전후의 상자 안 점 수.
    for f, (points, _, _) in enumerate(frames):
        yup = to_yup(points)
        for box in boxes_by_frame[f]:
            after = int(inside_yup(yup, cuboid_geometry(box)).sum())
            if after != box["count"]:
                raise RuntimeError(f"{seq} 프레임 {f} {box['uuid']}: 상자 안 점 {box['count']} → {after}")

    # 트랙: 객체마다 이어서 보이는 구간.
    by_uuid: dict[str, list[tuple[int, dict]]] = {}
    for f, boxes in enumerate(boxes_by_frame):
        for box in boxes:
            by_uuid.setdefault(box["uuid"], []).append((f, box))
    annotations = []
    used_labels: set[str] = set()
    tracks = 0
    for uuid in sorted(by_uuid):
        seen = by_uuid[uuid]
        if sum(b["count"] for _, b in seen) / len(seen) < MIN_POINTS:
            continue
        runs: list[list[tuple[int, dict]]] = [[seen[0]]]
        for item in seen[1:]:
            if item[0] == runs[-1][-1][0] + 1:
                runs[-1].append(item)
            else:
                runs.append([item])
        runs = [run for run in runs if len(run) >= 2]
        for k, run in enumerate(runs):
            track_id = uuid if k == 0 else f"{uuid}-{k}"
            tracks += 1
            for j in keyframes(run):
                f, box = run[j]
                used_labels.add(box["label"])
                annotations.append(
                    {
                        "sample_name": sample_name,
                        "class_name": box["label"],
                        "geometry_type": "cuboid",
                        "geometry": cuboid_geometry(box),
                        "frame_index": f,
                        "track_id": track_id,
                    }
                )
    seg_labels: set[str] = set()
    if scene["segmentation"]:
        for f, (points, _, labels) in enumerate(frames):
            for value in np.unique(labels).tolist():
                name = class_names[value]
                seg_labels.add(name)
                annotations.append(
                    {
                        "sample_name": sample_name,
                        "class_name": name,
                        "geometry_type": "point_segmentation",
                        "geometry": {"rle": mask_to_rle(labels == value), "count": int(len(points))},
                        "frame_index": f,
                    }
                )

    ids = {name: value for value, name in class_names.items()}
    classes = []
    for name in sorted(used_labels | seg_labels, key=lambda n: ids.get(n, 999)):
        kind = "any" if name in used_labels and name in seg_labels else ("cuboid" if name in used_labels else "point_segmentation")
        classes.append({"name": name, "color": COLORS.get(ids.get(name, -1), FALLBACK), "geometry_type": kind, "settings": {}})

    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "thumbs").mkdir(exist_ok=True)
    laz = [(f"{f:03d}.laz", write_laz(to_yup(points), intensity)) for f, (points, intensity, _) in enumerate(frames)]
    write_zip(OUT / sample_name, laz)
    source = f"PandaSet sequence {seq} frames {start}-{start + FRAMES - 1} (Hesai & Scale AI, CC BY 4.0), Y-up"
    manifest = {"version": 1, "source": source, "classes": classes, "samples": [{"name": sample_name}], "annotations": annotations}
    (OUT / f"{scene['file']}.cvp.json").write_text(json.dumps(manifest, separators=(",", ":")) + "\n")

    points0, intensity0, labels0 = frames[0]
    if labels0 is not None:
        colors = np.array([hex_rgb(COLORS.get(v, FALLBACK)) for v in labels0.tolist()])
    else:
        h = np.clip((points0[:, 2] + shift[2] + 2.5) / 6, 0, 1)[:, None]
        colors = (np.array([90, 130, 190]) * (1 - h) + np.array([225, 240, 255]) * h).astype(int)
    first = [
        (box, COLORS.get(ids.get(box["label"], -1), FALLBACK))
        for box in boxes_by_frame[0]
        if box["count"] >= MIN_POINTS
    ]
    thumbnail(points0, colors, first, ego).save(OUT / "thumbs" / f"{scene['file']}.png", optimize=True)

    sizes = [(OUT / sample_name).stat().st_size, (OUT / f"{scene['file']}.cvp.json").stat().st_size]
    return {
        "id": scene["id"],
        "file": scene["file"],
        "bytes": sum(sizes),
        "labels": len(annotations),
        "tracks": tracks,
        "keyframes": sum(1 for a in annotations if a["geometry_type"] == "cuboid"),
        "tracksAtFirstFrame": len({a["track_id"] for a in annotations if a.get("track_id") and a["frame_index"] == 0}),
        "points": [len(p) for p, _, _ in frames],
        "classes": len(classes),
    }


def main() -> None:
    entries = zip_entries()
    class_names = {
        int(k): v for k, v in json.loads(download(entries, "pandaset/115/annotations/semseg/classes.json").read_text()).items()
    }
    report = [build(scene, entries, class_names) for scene in SCENES]
    for item in report:
        points = item.pop("points")
        print(json.dumps({**item, "minPoints": min(points), "maxPoints": max(points)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
