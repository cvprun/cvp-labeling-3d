import {useRef} from 'react';

import {Loader2, RotateCcw, Trash2, X} from 'lucide-react';

import {Button} from '@/ui/button';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {
  correspondenceColor as markerColor,
  MIN_CORRESPONDENCES,
} from '@/lib/point-cloud-uv-registration';
import type {TextureCorrespondence} from '@/lib/sample-meta';
import {cn} from '@/ui/cn';

interface TextureRegistrationPanelProps {
  textureUrl: string;
  imageWidth: number;
  imageHeight: number;
  points: TextureCorrespondence[];
  /** A 3D point picked in the canvas awaiting its matching pixel. */
  pendingWorld: [number, number, number] | null;
  /** A pixel picked in the image awaiting its matching 3D point. */
  pendingPx: [number, number] | null;
  /** RMS reprojection error (px), or null while unsolvable (< 6 pairs). */
  reprojError: number | null;
  onPickPixel: (px: [number, number]) => void;
  onRemovePoint: (index: number) => void;
  onReset: () => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
}

/**
 * Floating panel for projective texture registration. The 3D canvas stays
 * interactive behind it (correspondences need clicks there), so this is not a
 * modal: click a point in the cloud, then the matching pixel here, and repeat.
 * With ≥6 pairs the camera solves and the cloud previews the texture live.
 */
export default function TextureRegistrationPanel({
  textureUrl,
  imageWidth,
  imageHeight,
  points,
  pendingWorld,
  pendingPx,
  reprojError,
  onPickPixel,
  onRemovePoint,
  onReset,
  onSave,
  onCancel,
  saving,
}: TextureRegistrationPanelProps) {
  const {t} = useEditorI18n();
  const imgRef = useRef<HTMLImageElement>(null);

  const handleImageClick = (e: React.MouseEvent<HTMLImageElement>) => {
    const img = imgRef.current;
    if (!img) return;
    const rect = img.getBoundingClientRect();
    // Map the displayed click to natural pixel coordinates.
    const px = ((e.clientX - rect.left) / rect.width) * imageWidth;
    const py = ((e.clientY - rect.top) / rect.height) * imageHeight;
    onPickPixel([px, py]);
  };

  const enough = points.length >= MIN_CORRESPONDENCES;
  const nextIndex = points.length;

  return (
    <div className="absolute right-2 top-2 z-30 flex max-h-[calc(100%-1rem)] w-72 flex-col overflow-hidden rounded-lg border bg-background/95 shadow-lg backdrop-blur">
      <div className="flex items-center gap-1 border-b px-3 py-2">
        <span className="flex-1 text-sm font-semibold">
          {t('annotate.uvReg.title')}
        </span>
        <button
          type="button"
          className="rounded p-1 hover:bg-accent"
          aria-label={t('common.cancel')}
          onClick={onCancel}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
        <p className="text-xs text-muted-foreground">{t('annotate.uvReg.help')}</p>

        {/* Texture image: click to set the pixel of the current pair. */}
        <div className="relative overflow-hidden rounded border">
          <img
            ref={imgRef}
            src={textureUrl}
            alt={t('annotate.uvReg.title')}
            className="block max-h-56 w-full cursor-crosshair object-contain"
            onClick={handleImageClick}
            draggable={false}
          />
          {points.map((p, i) => (
            <span
              key={i}
              className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white"
              style={{
                left: `${(p.px[0] / imageWidth) * 100}%`,
                top: `${(p.px[1] / imageHeight) * 100}%`,
                backgroundColor: markerColor(i),
              }}
            />
          ))}
          {pendingPx && (
            <span
              className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white ring-2 ring-primary"
              style={{
                left: `${(pendingPx[0] / imageWidth) * 100}%`,
                top: `${(pendingPx[1] / imageHeight) * 100}%`,
                backgroundColor: markerColor(nextIndex),
              }}
            />
          )}
        </div>

        {/* Live status of the pair being collected. */}
        <div className="flex items-center gap-2 rounded bg-muted/50 px-2 py-1 text-xs">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{backgroundColor: markerColor(nextIndex)}}
          />
          <span className="flex-1">
            {t(
              pendingWorld && !pendingPx
                ? 'annotate.uvReg.needPixel'
                : pendingPx && !pendingWorld
                  ? 'annotate.uvReg.needPoint'
                  : 'annotate.uvReg.needBoth'
            )}
          </span>
        </div>

        {/* Correspondence list. */}
        <ul className="flex flex-col gap-1">
          {points.map((p, i) => (
            <li
              key={i}
              className="flex items-center gap-2 rounded border px-2 py-1 text-xs"
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{backgroundColor: markerColor(i)}}
              />
              <span className="shrink-0 font-mono">#{i + 1}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
                ({p.world.map(v => v.toFixed(1)).join(', ')})
              </span>
              <button
                type="button"
                className="shrink-0 rounded p-0.5 text-destructive hover:bg-accent"
                aria-label={t('annotate.uvReg.removePair')}
                onClick={() => onRemovePoint(i)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>

        <div className="text-xs">
          {enough ? (
            <span
              className={cn(
                reprojError !== null && reprojError > 8
                  ? 'text-destructive'
                  : 'text-muted-foreground'
              )}
            >
              {t('annotate.uvReg.error', {
                value: reprojError !== null ? reprojError.toFixed(1) : '—',
              })}
            </span>
          ) : (
            <span className="text-muted-foreground">
              {t('annotate.uvReg.needMore', {
                count: MIN_CORRESPONDENCES - points.length,
              })}
            </span>
          )}
        </div>
        <p className="text-[11px] text-muted-foreground/80">
          {t('annotate.uvReg.backfaceNote')}
        </p>
      </div>

      <div className="flex items-center gap-2 border-t px-3 py-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={onReset}
          disabled={points.length === 0 || saving}
        >
          <RotateCcw className="mr-1 h-3.5 w-3.5" />
          {t('annotate.uvReg.reset')}
        </Button>
        <div className="flex-1" />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={onCancel}
          disabled={saving}
        >
          {t('common.cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={onSave}
          disabled={!enough || saving}
        >
          {saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
          {t('annotate.uvReg.save')}
        </Button>
      </div>
    </div>
  );
}
