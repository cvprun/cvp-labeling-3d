"""E2E · 브라우저 스모크용 LAZ 를 만든다. 결과(grid.laz)를 커밋한다.

    uv run --no-project --with 'laspy[lazrs]' --with numpy python e2e-tests/files/make-laz.py e2e-tests/files/grid.laz

점 40 × 40 = 1600개, 포인트 형식 3(RGB · GPS 시각), LAS 1.2. 높이는 sin(x) · cos(y), 분류는 x 열마다 0 ~ 3.
"""
import sys
import numpy as np
import laspy

out = sys.argv[1]
n = 40
xs, ys = np.meshgrid(np.arange(n), np.arange(n))
x = xs.ravel().astype(np.float64) * 0.1
y = ys.ravel().astype(np.float64) * 0.1
z = np.sin(x) * np.cos(y)
header = laspy.LasHeader(point_format=3, version="1.2")
header.scales = np.array([0.001, 0.001, 0.001])
header.offsets = np.array([0.0, 0.0, 0.0])
las = laspy.LasData(header)
las.x, las.y, las.z = x, y, z
las.intensity = (np.arange(n * n) % 1000).astype(np.uint16)
las.classification = (xs.ravel() % 4).astype(np.uint8)
las.red = (xs.ravel() * 1600).astype(np.uint16)
las.green = (ys.ravel() * 1600).astype(np.uint16)
las.blue = np.full(n * n, 30000, dtype=np.uint16)
las.gps_time = np.arange(n * n, dtype=np.float64)
las.write(out, laz_backend=laspy.LazBackend.Lazrs)
print(out, n * n)
