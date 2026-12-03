// Single entry point for turning raw point-cloud bytes into flat positions +
// optional colors, covering every format the app accepts: PLY/PCD (Three.js
// addon loaders), ASCII (.txt/.csv/.xyz), SYLK spreadsheets (.slk), single
// .npy, and Pointcept .zip bundles. Shared by the editor canvas and the
// dataset exporter so both parse clouds identically.

import {decodeLasPointRecords, parseLas, parseLasHeader} from '@/lib/point-cloud-las';
import {
  isRejection,
  PLY_STANDARD_PROPERTIES,
  pickDefaultLabelField,
  toLabelField,
} from '@/lib/point-cloud-label-fields';
import {
  type ParsedPointCloud,
  parseAsciiPointCloud,
  parseNpyArray,
  parseNpyPointCloud,
  parseSylkPointCloud,
  pointCloudFromNpyArrays,
  type PointLabelField,
  type PointLabelFieldRejection,
} from '@/lib/point-cloud-parse';
import {scanPlyHeader} from '@/lib/point-cloud-ply-header';
import {readZip} from '@/lib/zip';

/**
 * three 가 스스로 쓰는 어트리뷰트 이름. 파일 속성이 이 이름과 겹치면 매핑 키에
 * 접두를 붙여 지오메트리를 덮어쓰지 않게 한다.
 */
const RESERVED_ATTRIBUTES: ReadonlySet<string> = new Set([
  'position',
  'normal',
  'color',
  'uv',
  'index',
  'intensity',
  'intensityScalarLower',
  'intensityScalarUpper',
]);

/** 후보 속성 하나를 판정해 필드 또는 탈락 사유 목록에 넣는다. */
function collectLabelField(
  name: string,
  raw: ArrayLike<number>,
  count: number,
  fields: PointLabelField[],
  rejections: PointLabelFieldRejection[]
): void {
  const field = toLabelField(name, raw, count);
  if (isRejection(field)) {
    rejections.push(field);
  } else if (field.distinct === 1 && field.values[0] === -1) {
    // 전부 미분류(NaN)인 열은 고를 이유가 없다.
    rejections.push({name, reason: 'allZero'});
  } else {
    fields.push(field);
  }
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

function tightBuffer(u8: Uint8Array): ArrayBuffer {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
}

async function loadFromZip(data: ArrayBuffer): Promise<ParsedPointCloud> {
  const entries = await readZip(data);
  const pick = (base: string): ArrayBuffer | undefined => {
    const e = entries.find(x => x.name.toLowerCase().split('/').pop() === base);
    return e ? tightBuffer(e.data) : undefined;
  };
  const coord = pick('coord.npy');
  if (!coord) throw new Error('Pointcept bundle is missing coord.npy');
  // `strength.npy` is Pointcept's name for LiDAR intensity.
  const cloud = pointCloudFromNpyArrays(
    coord,
    pick('color.npy'),
    pick('strength.npy') ?? pick('intensity.npy')
  );
  // Bundled ground truth: segment.npy → importable labels (like LAS
  // classification), instance.npy → instance ids applied alongside them.
  const readPerPointInts = (name: string): Int32Array | null => {
    const buf = pick(name);
    if (!buf) return null;
    try {
      const arr = parseNpyArray(buf);
      const flat = arr.shape.reduce((a, b) => a * b, 1);
      if (flat !== cloud.count) return null;
      return Int32Array.from(arr.data, v => Math.round(v));
    } catch {
      return null;
    }
  };
  cloud.classification = readPerPointInts('segment.npy');
  cloud.instanceIds = readPerPointInts('instance.npy');
  const fields: PointLabelField[] = [];
  const rejections: PointLabelFieldRejection[] = [];
  if (cloud.classification) {
    collectLabelField('segment', cloud.classification, cloud.count, fields, rejections);
  }
  if (cloud.instanceIds) {
    collectLabelField('instance', cloud.instanceIds, cloud.count, fields, rejections);
  }
  cloud.labelFields = fields;
  cloud.labelFieldRejections = rejections;
  return cloud;
}

/** Parse point-cloud bytes into render/export-ready positions and colors. */
export async function loadPointCloud(
  data: ArrayBuffer,
  fileName: string
): Promise<ParsedPointCloud> {
  const ext = extensionOf(fileName);
  if (ext === 'ply' || ext === 'pcd') {
    const THREE = await import('three');
    let geometry: import('three').BufferGeometry;
    // Label candidates the header carried: mapping key → the file's own name.
    const candidates: Array<{attr: string; name: string}> = [];
    const labelFields: PointLabelField[] = [];
    const labelFieldRejections: PointLabelFieldRejection[] = [];
    if (ext === 'ply') {
      const {PLYLoader} = await import('three/addons/loaders/PLYLoader.js');
      const loader = new PLYLoader();
      // Surface per-vertex scalar intensity (CloudCompare exports it as a
      // "scalar_*" property) as an `intensity` attribute.
      //
      // Each spelling gets its own single-component attribute rather than one
      // shared list: PLYLoader reads a mapping array as the *components* of one
      // attribute and sets itemSize to its length, so listing the three
      // alternatives together produced a 3-wide attribute whose 2nd and 3rd
      // components were NaN for every point.
      const mapping: Record<string, string[]> = {
        intensity: ['intensity'],
        intensityScalarLower: ['scalar_intensity'],
        intensityScalarUpper: ['scalar_Intensity'],
      };
      // PLYLoader only materializes properties named in this mapping, and the
      // names live in the header alone — so scan the header and pass every
      // non-standard property through. Naming a fixed few (as this did) drops
      // whatever the next tool decides to call its label column.
      try {
        const header = scanPlyHeader(new Uint8Array(data));
        const vertex = header.elements.find(element => element.name === 'vertex');
        for (const property of vertex?.properties ?? []) {
          if (PLY_STANDARD_PROPERTIES.has(property.name)) {
            continue;
          }
          if (property.type === 'list') {
            labelFieldRejections.push({name: property.name, reason: 'listProperty'});
            continue;
          }
          const attr = RESERVED_ATTRIBUTES.has(property.name)
            ? `cvpLabel_${property.name}`
            : property.name;
          mapping[attr] = [property.name];
          candidates.push({attr, name: property.name});
        }
      } catch {
        // A header this scanner cannot read is left to PLYLoader, which reports
        // the real problem; the cloud still loads, just without candidates.
      }
      loader.setCustomPropertyNameMapping(mapping);
      geometry = loader.parse(data);
    } else {
      // PCDLoader natively surfaces the `intensity` field as an attribute…
      const {PCDLoader} = await import('three/addons/loaders/PCDLoader.js');
      geometry = new PCDLoader().parse(data).geometry;
      // …and `label`, which PCD spells without a prefix. Absent in most files,
      // in which case the attribute simply is not there.
      candidates.push({attr: 'label', name: 'label'});
    }
    const posAttr = geometry.attributes['position'] as import('three').BufferAttribute;
    const colAttr = geometry.attributes['color'] as
      import('three').BufferAttribute | undefined;
    // Absent properties still produce an attribute, filled with NaN, so pick
    // the first spelling the file actually carried.
    const intAttr = (
      ['intensity', 'intensityScalarLower', 'intensityScalarUpper'] as const
    )
      .map(
        name => geometry.attributes[name] as import('three').BufferAttribute | undefined
      )
      .find(attr => attr && attr.count > 0 && Number.isFinite(attr.array[0]));
    // PLYLoader maps s/t, u/v, texture_u/texture_v properties to a uv
    // attribute — kept so a texture image can color the points.
    const uvAttr = geometry.attributes['uv'] as
      import('three').BufferAttribute | undefined;
    const positions = new Float32Array(posAttr.array as ArrayLike<number>);
    const colors = colAttr
      ? new Float32Array(colAttr.array as ArrayLike<number>)
      : null;
    const intensity =
      intAttr && intAttr.count === posAttr.count
        ? new Float32Array(intAttr.array as ArrayLike<number>)
        : null;
    const uv =
      uvAttr && uvAttr.count === posAttr.count
        ? new Float32Array(uvAttr.array as ArrayLike<number>)
        : null;
    for (const {attr, name} of candidates) {
      const attribute = geometry.attributes[attr] as
        import('three').BufferAttribute | undefined;
      if (!attribute || attribute.count !== posAttr.count) {
        continue;
      }
      collectLabelField(
        name,
        attribute.array as ArrayLike<number>,
        posAttr.count,
        labelFields,
        labelFieldRejections
      );
    }
    const result: ParsedPointCloud = {
      positions,
      colors,
      intensity,
      uv,
      count: posAttr.count,
      labelFields,
      labelFieldRejections,
      // Kept for the consumers that predate labelFields (CVPO builder, canvas).
      classification: pickDefaultLabelField(labelFields)?.values ?? null,
    };
    geometry.dispose();
    void THREE;
    return result;
  }
  if (ext === 'npy') return parseNpyPointCloud(data);
  if (ext === 'zip') return loadFromZip(data);
  if (ext === 'las' || ext === 'laz') return loadLas(data);
  if (ext === 'slk') return parseSylkPointCloud(new TextDecoder().decode(data));
  return parseAsciiPointCloud(new TextDecoder().decode(data));
}

/**
 * Load a LAS/LAZ cloud. Uncompressed records decode natively; compressed
 * files go through the lazily imported laz-perf wasm decompressor (works on
 * the main thread and in workers). The LAS parser itself is small and the
 * octree builder · COPC reader already import it statically, so it is a
 * static import here too (a dynamic one could not split it out).
 */
async function loadLas(data: ArrayBuffer): Promise<ParsedPointCloud> {
  const header = parseLasHeader(data);
  if (!header.isCompressed) {
    return parseLas(data);
  }
  const [{createLazPerf}, wasmUrl] = await Promise.all([
    import('laz-perf/lib/web'),
    import('laz-perf/lib/web/laz-perf.wasm?url').then(m => m.default),
  ]);
  const lp = await createLazPerf({locateFile: () => wasmUrl});
  const laszip = new lp.LASZip();
  const filePtr = lp._malloc(data.byteLength);
  const pointPtr = lp._malloc(header.pointDataRecordLength);
  try {
    lp.HEAPU8.set(new Uint8Array(data), filePtr);
    laszip.open(filePtr, data.byteLength);
    const count = laszip.getCount();
    const len = header.pointDataRecordLength;
    const records = new Uint8Array(count * len);
    for (let i = 0; i < count; i++) {
      laszip.getPoint(pointPtr);
      records.set(lp.HEAPU8.subarray(pointPtr, pointPtr + len), i * len);
    }
    return decodeLasPointRecords(records, {...header, pointCount: count});
  } finally {
    lp._free(pointPtr);
    lp._free(filePtr);
    laszip.delete();
  }
}
