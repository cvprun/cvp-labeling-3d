import {useMemo, useState} from 'react';

import {Loader2} from 'lucide-react';

import type {
  AutoSegPlaneAction,
  AutoSegmentRunParams,
  AutoSegmentRunSummary,
} from '@/components/PointCloudCanvas';
import NumberInput from '@/ui/NumberInput';
import {Button} from '@/ui/button';
import {Checkbox} from '@/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/dialog';
import {Label} from '@/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/ui/select';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import type {ClassDef} from '@/types/dataset';

interface AutoSegmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** point_segmentation classes available as label targets. */
  classes: ClassDef[];
  /** Preferred initial cluster class (the editor's active class). */
  defaultClassId?: string | null;
  /** Cloud bounding-sphere radius (world units) — seeds the grid-size default. */
  boundingRadius?: number;
  /** Runs the pipeline; resolves with the outcome (null = no cloud / busy). */
  onRun: (params: AutoSegmentRunParams) => Promise<AutoSegmentRunSummary | null>;
  /** True when a previous run display-hid points (enables the unhide action). */
  hasAutoHidden: boolean;
  onClearHidden: () => void;
}

/** Round to 2 significant digits so suggested sizes read cleanly. */
function roundSuggestion(v: number): number {
  if (!(v > 0)) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(v)) - 1);
  return Math.round(v / mag) * mag;
}

/**
 * Parameter form for the auto-segmentation pipeline (CloudCompare's Label
 * Connected Components workflow condensed into one run): grid-based
 * clustering into per-cluster instances, optional dominant-plane removal, and
 * invalid/noise hiding. Defaults derive from the cloud's bounding radius —
 * grid step ≈ max extent / 32, the octree-level-5 equivalent.
 */
export default function AutoSegmentDialog({
  open,
  onOpenChange,
  classes,
  defaultClassId,
  boundingRadius,
  onRun,
  hasAutoHidden,
  onClearHidden,
}: AutoSegmentDialogProps) {
  const {t} = useEditorI18n();
  const suggestedVoxel = useMemo(
    () => roundSuggestion(((boundingRadius ?? 0) * 2) / 32),
    [boundingRadius]
  );
  const [clusterClassId, setClusterClassId] = useState('');
  const [voxelSize, setVoxelSize] = useState('');
  const [minPoints, setMinPoints] = useState('10');
  const [excludeInvalid, setExcludeInvalid] = useState(true);
  const [removePlane, setRemovePlane] = useState(true);
  const [planeDistance, setPlaneDistance] = useState('');
  const [planeAction, setPlaneAction] = useState<AutoSegPlaneAction>('hide');
  const [planeClassId, setPlaneClassId] = useState('');
  const [hideNoise, setHideNoise] = useState(true);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<AutoSegmentRunSummary | null>(null);
  const [failed, setFailed] = useState(false);

  // Re-seed the form each time the dialog opens (adjust-state-during-render).
  const [prevOpen, setPrevOpen] = useState(false);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) {
      const preferred =
        defaultClassId && classes.some(c => c.id === defaultClassId)
          ? defaultClassId
          : (classes[0]?.id ?? '');
      setClusterClassId(preferred);
      setVoxelSize(String(suggestedVoxel));
      setPlaneDistance(String(roundSuggestion(suggestedVoxel / 5)));
      setPlaneClassId(classes.find(c => c.id !== preferred)?.id ?? preferred);
      setSummary(null);
      setFailed(false);
    }
  }

  const voxelValue = Number(voxelSize);
  const minPointsValue = Number(minPoints);
  const planeDistanceValue = Number(planeDistance);
  const paramsValid =
    !!clusterClassId &&
    voxelValue > 0 &&
    Number.isFinite(voxelValue) &&
    minPointsValue >= 1 &&
    Number.isFinite(minPointsValue) &&
    (!removePlane || (planeDistanceValue > 0 && Number.isFinite(planeDistanceValue))) &&
    (!removePlane || planeAction !== 'class' || !!planeClassId);

  const handleRun = async () => {
    if (!paramsValid || running) return;
    setRunning(true);
    setSummary(null);
    setFailed(false);
    try {
      const result = await onRun({
        voxelSize: voxelValue,
        minClusterPoints: Math.floor(minPointsValue),
        excludeInvalid,
        removePlane,
        planeDistance: planeDistanceValue,
        clusterClassId,
        planeAction,
        planeClassId: planeAction === 'class' ? planeClassId : null,
        hideNoise,
      });
      if (result) {
        setSummary(result);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setRunning(false);
    }
  };

  const classSelect = (
    value: string,
    onChange: (id: string) => void,
    ariaLabel: string
  ) => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-8 text-xs" aria-label={ariaLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {classes.map(cls => (
          <SelectItem key={cls.id} value={cls.id}>
            <span className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded"
                style={{backgroundColor: cls.color}}
                role="presentation"
              />
              {cls.name}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('annotate.autoseg.title')}</DialogTitle>
          <DialogDescription>{t('annotate.autoseg.desc')}</DialogDescription>
        </DialogHeader>
        {classes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('annotate.autoseg.noClasses')}
          </p>
        ) : (
          <div className="flex flex-col gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Label className="w-36 shrink-0 text-xs">
                {t('annotate.autoseg.clusterClass')}
              </Label>
              {classSelect(
                clusterClassId,
                setClusterClassId,
                t('annotate.autoseg.clusterClass')
              )}
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="autoseg-grid" className="w-36 shrink-0 text-xs">
                {t('annotate.autoseg.gridSize')}
              </Label>
              <NumberInput
                wrapperClassName="min-w-0 flex-1"
                id="autoseg-grid"
                min="0"
                step="any"
                className="h-8 text-xs"
                value={voxelSize}
                onChange={e => setVoxelSize(e.target.value)}
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              {t('annotate.autoseg.gridSizeHint')}
            </p>
            <div className="flex items-center gap-2">
              <Label htmlFor="autoseg-min" className="w-36 shrink-0 text-xs">
                {t('annotate.autoseg.minPoints')}
              </Label>
              <NumberInput
                wrapperClassName="min-w-0 flex-1"
                id="autoseg-min"
                min="1"
                step="1"
                className="h-8 text-xs"
                value={minPoints}
                onChange={e => setMinPoints(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2">
              <Checkbox
                checked={excludeInvalid}
                onCheckedChange={v => setExcludeInvalid(v === true)}
              />
              {t('annotate.autoseg.excludeInvalid')}
            </label>
            <label className="flex items-center gap-2">
              <Checkbox
                checked={removePlane}
                onCheckedChange={v => setRemovePlane(v === true)}
              />
              {t('annotate.autoseg.removePlane')}
            </label>
            {removePlane && (
              <div className="ml-6 flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="autoseg-plane-dist" className="w-32 shrink-0 text-xs">
                    {t('annotate.autoseg.planeDistance')}
                  </Label>
                  <NumberInput
                    wrapperClassName="min-w-0 flex-1"
                    id="autoseg-plane-dist"
                    min="0"
                    step="any"
                    className="h-8 text-xs"
                    value={planeDistance}
                    onChange={e => setPlaneDistance(e.target.value)}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Label className="w-32 shrink-0 text-xs">
                    {t('annotate.autoseg.planeAction')}
                  </Label>
                  <Select
                    value={planeAction}
                    onValueChange={v => setPlaneAction(v as AutoSegPlaneAction)}
                  >
                    <SelectTrigger
                      className="h-8 text-xs"
                      aria-label={t('annotate.autoseg.planeAction')}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="hide">
                        {t('annotate.autoseg.planeActionHide')}
                      </SelectItem>
                      <SelectItem value="class">
                        {t('annotate.autoseg.planeActionClass')}
                      </SelectItem>
                      <SelectItem value="keep">
                        {t('annotate.autoseg.planeActionKeep')}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {planeAction === 'class' && (
                  <div className="flex items-center gap-2">
                    <Label className="w-32 shrink-0 text-xs">
                      {t('annotate.autoseg.planeClass')}
                    </Label>
                    {classSelect(
                      planeClassId,
                      setPlaneClassId,
                      t('annotate.autoseg.planeClass')
                    )}
                  </div>
                )}
              </div>
            )}
            <label className="flex items-center gap-2">
              <Checkbox
                checked={hideNoise}
                onCheckedChange={v => setHideNoise(v === true)}
              />
              {t('annotate.autoseg.hideNoise')}
            </label>
            {summary && (
              <p className="rounded bg-muted px-2 py-1.5" role="status">
                {t('annotate.autoseg.summary', {
                  clusters: summary.clusterCount,
                  points: summary.clusterPoints.toLocaleString(),
                  plane: summary.planeCount.toLocaleString(),
                  invalid: summary.invalidCount.toLocaleString(),
                  noise: summary.noiseCount.toLocaleString(),
                })}
              </p>
            )}
            {failed && (
              <p className="text-destructive" role="alert">
                {t('annotate.autoseg.failed')}
              </p>
            )}
          </div>
        )}
        <DialogFooter>
          {hasAutoHidden && (
            <Button
              type="button"
              variant="outline"
              className="mr-auto"
              onClick={onClearHidden}
            >
              {t('annotate.autoseg.unhide')}
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            disabled={!paramsValid || running || classes.length === 0}
            onClick={() => void handleRun()}
          >
            {running && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
            {running ? t('annotate.autoseg.running') : t('annotate.autoseg.run')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
