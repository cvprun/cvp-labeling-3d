import {memo, useState} from 'react';

import {Boxes, Loader2, Trash2} from 'lucide-react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/ui/alert-dialog';
import {Button} from '@/ui/button';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {formatBytes} from '@/lib/format';

/** Everything the panel shows about a built octree, flattened by the caller. */
export interface OctreePanelInfo {
  format: string;
  pointCount?: number | null;
  nodeCount?: number | null;
  span?: number | null;
  fileSize?: number | null;
  /** Already-translated attribute names (RGB, intensity, classification…). */
  attributes?: string[];
}

interface OctreePanelProps {
  /** Octree metadata, or null when the sample has none. */
  info?: OctreePanelInfo | null;
  /** The open cloud is on the streaming (LOD) path rather than a full load. */
  streaming?: boolean;
  /**
   * Points the streaming canvas draws right now, shown as its own row while
   * streaming; null until the first node selection reports.
   */
  shownPoints?: number | null;
  /** A build is possible: no octree yet and the full cloud is in memory. */
  canBuild?: boolean;
  /** 0–100 while a build runs, null otherwise. */
  buildPercent?: number | null;
  onBuild?: () => void;
  /** Reload the sample from the original file (all editing tools). */
  onSwitchToFull?: () => void;
  /** Reload the sample through the octree (view-only, LOD streaming). */
  onSwitchToStreaming?: () => void;
  /** A delete is in flight. */
  deleting?: boolean;
  /** Remove the octree derivative; omit to hide the action. */
  onDelete?: () => void;
}

/** One `dt`/`dd` row of the octree fact list. */
function Row({label, value}: {label: string; value: string}) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-mono">{value}</dd>
    </>
  );
}

/**
 * Octree (CVPO) tab — the derivative file's facts, which load path the open
 * cloud is on, and the switch between them. Samples without an octree get the
 * post-hoc build instead, which reuses the already-loaded buffer rather than
 * re-downloading the original.
 */
function OctreePanel({
  info = null,
  streaming = false,
  shownPoints = null,
  canBuild = false,
  buildPercent = null,
  onBuild,
  onSwitchToFull,
  onSwitchToStreaming,
  deleting = false,
  onDelete,
}: OctreePanelProps) {
  const {t} = useEditorI18n();
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const building = buildPercent !== null;

  if (!info) {
    return (
      <div className="flex flex-col gap-2 p-3">
        <h3 className="text-sm font-semibold">{t('annotate.octreeInfo.title')}</h3>
        <p className="text-xs text-muted-foreground">
          {t('annotate.octreeInfo.empty')}
        </p>
        {canBuild ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 w-full text-xs"
            disabled={building}
            onClick={onBuild}
          >
            {building ? (
              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Boxes className="mr-1 h-3.5 w-3.5" />
            )}
            {building
              ? t('annotate.octree.building', {percent: buildPercent})
              : t('annotate.octree.button')}
          </Button>
        ) : (
          <p className="text-[11px] leading-snug text-muted-foreground">
            {t('annotate.octreeInfo.buildUnavailable')}
          </p>
        )}
      </div>
    );
  }

  const attributes = info.attributes?.filter(Boolean) ?? [];

  return (
    <div className="flex flex-col gap-2 p-3">
      <h3 className="text-sm font-semibold">{t('annotate.octreeInfo.title')}</h3>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
        <dt className="text-muted-foreground">{t('annotate.octreeInfo.format')}</dt>
        <dd className="text-right font-mono uppercase">{info.format}</dd>
        <Row
          label={t('annotate.octreeInfo.points')}
          value={info.pointCount?.toLocaleString() ?? '—'}
        />
        <Row
          label={t('annotate.octreeInfo.nodes')}
          value={info.nodeCount?.toLocaleString() ?? '—'}
        />
        <Row
          label={t('annotate.octreeInfo.span')}
          value={info.span ? info.span.toPrecision(4) : '—'}
        />
        <Row
          label={t('annotate.octreeInfo.fileSize')}
          value={info.fileSize ? formatBytes(info.fileSize) : '—'}
        />
        <dt className="text-muted-foreground">{t('annotate.octreeInfo.attributes')}</dt>
        <dd className="text-right">{attributes.join(', ') || '—'}</dd>
        <dt className="text-muted-foreground">{t('annotate.octreeInfo.loadMode')}</dt>
        <dd className="text-right font-medium">
          {streaming
            ? t('annotate.octreeInfo.loadModeStreaming')
            : t('annotate.octreeInfo.loadModeFull')}
        </dd>
        {/* 스트리밍은 화면에 필요한 노드만 그리므로 전체 포인트 수와 따로 적는다. */}
        {streaming && (
          <Row
            label={t('annotate.octreeInfo.shownPoints')}
            value={shownPoints?.toLocaleString() ?? '—'}
          />
        )}
      </dl>

      <p className="text-[11px] leading-snug text-muted-foreground">
        {streaming
          ? t('annotate.octreeInfo.streamingHint')
          : t('annotate.octreeInfo.fullLoadHint')}
      </p>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 w-full text-xs"
        onClick={streaming ? onSwitchToFull : onSwitchToStreaming}
      >
        {streaming
          ? t('annotate.octreeInfo.switchToFull')
          : t('annotate.octreeInfo.switchToStreaming')}
      </Button>

      {/* 삭제하면 이 샘플은 다시 원본 전체를 내려받는 경로로 돌아간다. */}
      {onDelete && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 w-full text-xs text-destructive hover:text-destructive"
          disabled={deleting}
          onClick={() => setRemoveConfirmOpen(true)}
        >
          {deleting ? (
            <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Trash2 className="mr-1 h-3.5 w-3.5" />
          )}
          {t('annotate.octree.remove')}
        </Button>
      )}

      <AlertDialog open={removeConfirmOpen} onOpenChange={setRemoveConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('annotate.octree.removeConfirm.title')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('annotate.octree.removeConfirm.description')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('annotate.octree.removeConfirm.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => onDelete?.()}
            >
              {t('annotate.octree.removeConfirm.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default memo(OctreePanel);
