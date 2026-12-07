import {memo} from 'react';

import {Ban, Diamond, Eye, EyeOff, Plus, Ruler, Split, Trash2} from 'lucide-react';

import Hint from '@/ui/Hint';
import NumberInput from '@/ui/NumberInput';
import {Button} from '@/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/ui/select';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {
  formatLength,
  polygonArea3D,
  polygonPerimeter,
  polylineLength,
} from '@/lib/dimension-geometry';
import {cycleVisibility, nodeVisibility} from '@/lib/keypoint-visibility';
import type {EditorAnnotation} from '@/store/annotation-editor';
import type {KeypointVisibility} from '@/types/dataset';
import type {
  ClassDef,
  CuboidGeometry,
  Keypoints3DGeometry,
  Point3DGeometry,
  Polygon3DGeometry,
  Polyline3DGeometry,
} from '@/types/dataset';

/**
 * Tri-state keypoint visibility control for 3D keypoints. Clicking
 * cycles visible → occluded → absent. Icon: Eye / EyeOff / Ban.
 */
function VisibilityCycleButton({
  visibility,
  disabled,
  title,
  stateLabel,
  onCycle,
}: {
  visibility: KeypointVisibility;
  disabled?: boolean;
  /** Action hint shown as the tooltip (e.g. "Cycle joint visibility"). */
  title: string;
  /** Current state name, folded into the accessible label for screen readers. */
  stateLabel?: string;
  onCycle: (next: KeypointVisibility) => void;
}) {
  const Icon = visibility === 2 ? Eye : visibility === 1 ? EyeOff : Ban;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-6 w-6 shrink-0"
      disabled={disabled}
      onClick={() => onCycle(cycleVisibility(visibility))}
      aria-label={stateLabel ? `${stateLabel} · ${title}` : title}
      title={title}
    >
      <Icon
        className={
          visibility === 2 ? 'h-3.5 w-3.5' : 'h-3.5 w-3.5 text-muted-foreground'
        }
      />
    </Button>
  );
}

/** i18n key for a joint's current visibility state, indexed by 0/1/2. */
const VIS_STATE_KEYS = [
  'annotate.help.visAbsent',
  'annotate.help.visOccluded',
  'annotate.help.visVisible',
] as const;

interface ObjectPropertiesProps {
  /** The object whose properties are shown — always exactly one. */
  annotation: EditorAnnotation;
  classes?: ClassDef[];
  onChangeClass?: (id: string, classId: string) => void;
  onUpdateCuboid?: (id: string, geometry: CuboidGeometry) => void;
  onUpdateVector3D?: (
    id: string,
    geometry:
      Point3DGeometry | Polyline3DGeometry | Polygon3DGeometry | Keypoints3DGeometry
  ) => void;
  /** Remember this cuboid's size as the default for newly placed boxes of its class. */
  onApplyCuboidDefaultSize?: (
    classId: string,
    dimensions: [number, number, number]
  ) => void;
  /** Object-tags block, already wired to data by the page. Omit to hide it. */
  tagsSection?: React.ReactNode;
  /**
   * 시퀀스의 키프레임 · 트랙 칸. 단일 클라우드는 주지 않는다(지금 화면 그대로). `annotations` 는 샘플의 모든
   * 객체다(트랙의 키프레임 수 · 붙일 수 있는 트랙을 찾는다).
   */
  sequence?: {
    annotations: readonly EditorAnnotation[];
    currentFrame: number;
    onAddKeyframe: (id: string) => void;
    onRemoveKeyframe: (id: string) => void;
    onAssignTrack: (id: string, trackId: string) => void;
    onDetachTrack: (ids: string[]) => void;
  };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Property editor for one object, rendered inline under its row in the Objects
 * tab (fold/unfold). Unlike the old docked panel it never deals with empty or
 * multi selections — the row it hangs from IS the object.
 */
function ObjectProperties({
  annotation: selected,
  classes = [],
  onChangeClass,
  onUpdateCuboid,
  onUpdateVector3D,
  onApplyCuboidDefaultSize,
  tagsSection,
  sequence,
}: ObjectPropertiesProps) {
  const {t} = useEditorI18n();

  const renderGeometry = () => {
    if (selected.geometryType === 'cuboid') {
      const g = selected.geometry as CuboidGeometry;
      const handleChange = (patch: Partial<CuboidGeometry>) => {
        onUpdateCuboid?.(selected.id, {...g, ...patch});
      };
      const setPos = (i: number, v: number) => {
        const position = [...g.position] as [number, number, number];
        position[i] = v;
        handleChange({position});
      };
      const setDim = (i: number, v: number) => {
        const dimensions = [...g.dimensions] as [number, number, number];
        dimensions[i] = Math.max(0, v);
        handleChange({dimensions});
      };
      // Rotation is stored as Euler radians; expose it in degrees for editing.
      const setRot = (i: number, deg: number) => {
        const rotation = [...g.rotation] as [number, number, number];
        rotation[i] = (deg * Math.PI) / 180;
        handleChange({rotation});
      };
      const toDeg = (rad: number) => round((rad * 180) / Math.PI);
      return (
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold uppercase text-muted-foreground">
              {t('annotate.properties.position')}
            </span>
            <div className="grid grid-cols-3 gap-2">
              <NumberField
                label={t('annotate.properties.x')}
                value={round(g.position[0])}
                step={0.1}
                onChange={v => setPos(0, v)}
                disabled={selected.isLocked}
              />
              <NumberField
                label={t('annotate.properties.y')}
                value={round(g.position[1])}
                step={0.1}
                onChange={v => setPos(1, v)}
                disabled={selected.isLocked}
              />
              <NumberField
                label={t('annotate.properties.z')}
                value={round(g.position[2])}
                step={0.1}
                onChange={v => setPos(2, v)}
                disabled={selected.isLocked}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1 border-t pt-1.5">
            <span className="text-[10px] font-semibold uppercase text-muted-foreground">
              {t('annotate.properties.dimensions')}
            </span>
            <div className="grid grid-cols-3 gap-2">
              <NumberField
                label={t('annotate.properties.width')}
                value={round(g.dimensions[0])}
                min={0}
                step={0.1}
                onChange={v => setDim(0, v)}
                disabled={selected.isLocked}
              />
              <NumberField
                label={t('annotate.properties.height')}
                value={round(g.dimensions[1])}
                min={0}
                step={0.1}
                onChange={v => setDim(1, v)}
                disabled={selected.isLocked}
              />
              <NumberField
                label={t('annotate.properties.depth')}
                value={round(g.dimensions[2])}
                min={0}
                step={0.1}
                onChange={v => setDim(2, v)}
                disabled={selected.isLocked}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1 border-t pt-1.5">
            <span className="text-[10px] font-semibold uppercase text-muted-foreground">
              {t('annotate.properties.rotation')}
            </span>
            <div className="grid grid-cols-3 gap-2">
              <NumberField
                label={t('annotate.properties.x')}
                value={toDeg(g.rotation[0])}
                onChange={v => setRot(0, v)}
                disabled={selected.isLocked}
              />
              <NumberField
                label={t('annotate.properties.y')}
                value={toDeg(g.rotation[1])}
                onChange={v => setRot(1, v)}
                disabled={selected.isLocked}
              />
              <NumberField
                label={t('annotate.properties.z')}
                value={toDeg(g.rotation[2])}
                onChange={v => setRot(2, v)}
                disabled={selected.isLocked}
              />
            </div>
          </div>
          {onApplyCuboidDefaultSize && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-1 h-7 w-full text-xs"
              disabled={selected.isLocked}
              onClick={() =>
                onApplyCuboidDefaultSize(selected.classId, [...g.dimensions])
              }
            >
              <Ruler className="mr-1 h-3.5 w-3.5" />
              {t('annotate.properties.setDefaultSize')}
            </Button>
          )}
        </div>
      );
    }

    if (selected.geometryType === 'point_3d') {
      const g = selected.geometry as Point3DGeometry;
      const handleChange = (patch: Partial<Point3DGeometry>) => {
        onUpdateVector3D?.(selected.id, {...g, ...patch});
      };
      return (
        <div className="grid grid-cols-3 gap-2">
          <NumberField
            label={t('annotate.properties.x')}
            value={round(g.x)}
            step={0.1}
            onChange={v => handleChange({x: v})}
            disabled={selected.isLocked}
          />
          <NumberField
            label={t('annotate.properties.y')}
            value={round(g.y)}
            step={0.1}
            onChange={v => handleChange({y: v})}
            disabled={selected.isLocked}
          />
          <NumberField
            label={t('annotate.properties.z')}
            value={round(g.z)}
            step={0.1}
            onChange={v => handleChange({z: v})}
            disabled={selected.isLocked}
          />
        </div>
      );
    }

    if (
      selected.geometryType === 'polyline_3d' ||
      selected.geometryType === 'polygon_3d'
    ) {
      const isPolygon = selected.geometryType === 'polygon_3d';
      const polygon = isPolygon ? (selected.geometry as Polygon3DGeometry) : null;
      const points = isPolygon
        ? (selected.geometry as Polygon3DGeometry).exterior
        : (selected.geometry as Polyline3DGeometry).points;
      const minCount = isPolygon ? 3 : 2;

      const writePoints = (next: Array<[number, number, number]>) => {
        if (isPolygon && polygon) {
          onUpdateVector3D?.(selected.id, {...polygon, exterior: next});
        } else {
          onUpdateVector3D?.(selected.id, {points: next});
        }
      };
      const setCoord = (i: number, axis: 0 | 1 | 2, value: number) => {
        writePoints(
          points.map((p, j) => {
            if (j !== i) return p;
            const q = [...p] as [number, number, number];
            q[axis] = value;
            return q;
          })
        );
      };
      const removePoint = (i: number) => {
        if (points.length <= minCount) return;
        writePoints(points.filter((_, j) => j !== i));
      };
      const addPoint = () => {
        const last = points[points.length - 1] ?? [0, 0, 0];
        writePoints([...points, [last[0] + 1, last[1] + 1, last[2]]]);
      };

      return (
        <div className="flex flex-col gap-1.5">
          {/* Derived measurements — read-only, recomputed as points are edited. */}
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Ruler className="h-3 w-3" />
              {isPolygon
                ? t('annotate.properties.perimeter')
                : t('annotate.properties.length')}
            </span>
            <span className="font-mono text-xs">
              {formatLength(
                isPolygon ? polygonPerimeter(points) : polylineLength(points),
                'm',
                3
              )}
            </span>
          </div>
          {isPolygon && (
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                {t('annotate.properties.area')}
              </span>
              <span className="font-mono text-xs">
                {polygonArea3D(points).toFixed(3)} m²
              </span>
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              {t('annotate.properties.points')}
            </span>
            <div className="flex items-center gap-1">
              <span className="font-mono text-xs">{points.length}</span>
              {!selected.isLocked && (
                <Hint label={t('annotate.properties.addPoint')}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    onClick={addPoint}
                    aria-label={t('annotate.properties.addPoint')}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </Hint>
              )}
            </div>
          </div>
          <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto" role="list">
            {points.map(([x, y, z], i) => (
              <li key={i} className="flex items-center gap-1">
                <span className="w-4 shrink-0 text-right font-mono text-[10px] text-muted-foreground">
                  {i + 1}
                </span>
                {([x, y, z] as const).map((coord, axis) => (
                  <NumberInput
                    key={axis}
                    spinnerSize="sm"
                    wrapperClassName="min-w-0 flex-1"
                    value={round(coord)}
                    step={0.1}
                    disabled={selected.isLocked}
                    onChange={e => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v)) setCoord(i, axis as 0 | 1 | 2, v);
                    }}
                    className="h-7 text-xs"
                    aria-label={`${['x', 'y', 'z'][axis].toUpperCase()} ${i + 1}`}
                  />
                ))}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 text-destructive"
                  disabled={selected.isLocked || points.length <= minCount}
                  onClick={() => removePoint(i)}
                  aria-label={t('annotate.properties.removePoint')}
                  title={t('annotate.properties.removePoint')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      );
    }

    if (selected.geometryType === 'keypoints_3d') {
      const g = selected.geometry as Keypoints3DGeometry;
      const setNode = (
        i: number,
        patch: Partial<Keypoints3DGeometry['nodes'][number]>
      ) => {
        onUpdateVector3D?.(selected.id, {
          ...g,
          nodes: g.nodes.map((n, j) => (j === i ? {...n, ...patch} : n)),
        });
      };
      return (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              {t('annotate.properties.nodes')}
            </span>
            <span className="font-mono text-xs">{g.nodes.length}</span>
          </div>
          <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto" role="list">
            {g.nodes.map((node, i) => (
              <li key={i} className="flex items-center gap-1">
                <span
                  className="w-10 shrink-0 truncate text-[10px] text-muted-foreground"
                  title={node.name ?? `${i + 1}`}
                >
                  {node.name ?? i + 1}
                </span>
                {(['x', 'y', 'z'] as const).map(axis => (
                  <NumberInput
                    key={axis}
                    spinnerSize="sm"
                    wrapperClassName="min-w-0 flex-1"
                    value={round(node[axis])}
                    step={0.1}
                    disabled={selected.isLocked}
                    onChange={e => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v)) setNode(i, {[axis]: v});
                    }}
                    className="h-7 text-xs"
                    aria-label={`${node.name ?? i + 1} ${axis.toUpperCase()}`}
                  />
                ))}
                <VisibilityCycleButton
                  visibility={nodeVisibility(node)}
                  disabled={selected.isLocked}
                  title={t('annotate.help.cycleJoint')}
                  stateLabel={t(VIS_STATE_KEYS[nodeVisibility(node)])}
                  onCycle={next => setNode(i, {visibility: next})}
                />
              </li>
            ))}
          </ul>
        </div>
      );
    }

    return null;
  };

  // Class picker: reassigning must stay within the object's geometry, so only
  // classes of the same geometry (or the 'any' wildcard) are offered — the same
  // rule used when drawing and in the right-click menu.
  const classOptions = classes.filter(
    c => c.geometry_type === selected.geometryType || c.geometry_type === 'any'
  );
  const classSelect = onChangeClass && classOptions.length > 0 && (
    <label className="flex flex-col gap-1 text-xs">
      <span className="text-muted-foreground">{t('annotate.properties.class')}</span>
      <Select
        value={selected.classId ?? undefined}
        onValueChange={v => onChangeClass(selected.id, v)}
        disabled={selected.isLocked}
      >
        <SelectTrigger
          className="h-8 text-xs"
          aria-label={t('annotate.properties.class')}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {classOptions.map(cls => (
            <SelectItem key={cls.id} value={cls.id} className="text-xs">
              <span className="flex items-center gap-2">
                <span
                  className="h-3 w-3 shrink-0 rounded"
                  style={{backgroundColor: cls.color}}
                />
                <span className="truncate">{cls.name}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );

  // 시퀀스: 이 객체의 프레임, 지금 프레임에 키프레임 더하기 · 지우기, 트랙(떼기) 또는 붙일 트랙 고르기.
  const sequenceControls = (() => {
    if (!sequence) return null;
    const {annotations, currentFrame} = sequence;
    const onKeyframe = selected.frameIndex === currentFrame;
    const trackId = selected.trackId ?? null;
    const keyframeCount = trackId
      ? annotations.filter(a => a.trackId === trackId).length
      : 0;
    // 붙일 수 있는 트랙: 지오메트리가 같고, 이 객체의 프레임에 키프레임이 없는 것.
    const assignable: Array<{trackId: string; label: string}> = [];
    if (!trackId) {
      const byTrack = new Map<string, EditorAnnotation[]>();
      for (const a of annotations) {
        if (!a.trackId || a.geometryType !== selected.geometryType) continue;
        byTrack.set(a.trackId, [...(byTrack.get(a.trackId) ?? []), a]);
      }
      for (const [id, members] of byTrack) {
        if (members.some(m => m.frameIndex === selected.frameIndex)) continue;
        const name = classes.find(c => c.id === members[0].classId)?.name ?? '';
        assignable.push({
          trackId: id,
          label: t('annotate.track.optionLabel', {
            name: name || t('annotate.track.untitled'),
            count: members.length,
          }),
        });
      }
    }
    return (
      <div className="flex flex-col gap-1.5 border-t pt-2">
        {selected.frameIndex !== null && selected.frameIndex !== undefined && (
          <p className="text-[10px] text-muted-foreground">
            {t('annotate.timeline.frameLabel')} {selected.frameIndex}
          </p>
        )}
        <div className="flex gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 flex-1 text-xs"
            onClick={() => sequence.onAddKeyframe(selected.id)}
            disabled={selected.isLocked || onKeyframe}
          >
            <Diamond className="mr-1 h-3 w-3" />
            {t('annotate.addKeyframe', {frame: currentFrame})}
          </Button>
          {onKeyframe && trackId && (
            <Hint label={t('annotate.timeline.removeKeyframe')}>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-destructive"
                aria-label={t('annotate.timeline.removeKeyframe')}
                disabled={selected.isLocked}
                onClick={() => sequence.onRemoveKeyframe(selected.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </Hint>
          )}
        </div>
        {trackId ? (
          <div className="flex items-center gap-1.5">
            <span className="flex-1 truncate font-mono text-[10px] text-muted-foreground">
              {t('annotate.track.label')} {trackId.slice(0, 8)} ·{' '}
              {t('annotate.track.keyframes', {count: keyframeCount})}
            </span>
            <Hint label={t('annotate.track.detach')}>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label={t('annotate.track.detach')}
                onClick={() => sequence.onDetachTrack([selected.id])}
              >
                <Split className="h-3.5 w-3.5" />
              </Button>
            </Hint>
          </div>
        ) : assignable.length > 0 ? (
          <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
            {t('annotate.track.assignLabel')}
            <Select
              value=""
              onValueChange={value => sequence.onAssignTrack(selected.id, value)}
            >
              <SelectTrigger className="h-7 text-xs">
                <SelectValue placeholder={t('annotate.track.assignPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {assignable.map(tr => (
                  <SelectItem key={tr.trackId} value={tr.trackId} className="text-xs">
                    {tr.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        ) : null}
      </div>
    );
  })();

  // A classification label has no geometry to edit and is scoped to the whole
  // sample, so the geometry editor does not apply. Its class is shown read-only: re-pointing it at another class is
  // what toggling the two labels in the Classes panel already does, and doing
  // it here could silently duplicate a label the sample already carries.
  // Object tags are dropped for the same reason: the label describes the whole
  // sample, so anything worth tagging belongs on the sample tags instead.
  if (selected.geometryType === 'classification') {
    const cls = classes.find(c => c.id === selected.classId);
    return (
      <div className="flex flex-col">
        <div className="flex flex-col gap-2 p-2">
          <div className="flex flex-col gap-1 text-xs">
            <span className="text-muted-foreground">
              {t('annotate.properties.class')}
            </span>
            <span className="flex items-center gap-2">
              <span
                className="h-3 w-3 shrink-0 rounded"
                style={{backgroundColor: cls?.color ?? '#888'}}
                role="presentation"
              />
              <span className="truncate">
                {cls?.name ?? t('annotate.properties.unknownClass')}
              </span>
            </span>
          </div>
          <p className="text-[10px] text-muted-foreground">
            {t('annotate.properties.sampleLabelHint')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-2 p-2">
        {classSelect}
        {renderGeometry()}
        {sequenceControls}
      </div>
      {tagsSection && <div className="border-t">{tagsSection}</div>}
    </div>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  step?: number;
  disabled?: boolean;
}

function NumberField({
  label,
  value,
  onChange,
  min,
  step = 1,
  disabled,
}: NumberFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <NumberInput
        spinnerSize="sm"
        value={value}
        min={min}
        step={step}
        disabled={disabled}
        onChange={e => {
          const next = parseFloat(e.target.value);
          if (Number.isFinite(next)) onChange(next);
        }}
        className="h-7 text-xs"
      />
    </label>
  );
}

export default memo(ObjectProperties);
