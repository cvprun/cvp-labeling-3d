import {memo, useState} from 'react';

import {Camera, Loader2, Trash2} from 'lucide-react';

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
import {useSampleThumbnailUrl} from '@/host/hooks';
import type {ThumbnailTarget} from '@/host/host';
import {useEditorI18n} from '@/i18n/useEditorI18n';

interface ThumbnailPanelProps {
  /** The sample whose saved thumbnail to preview (null: none). */
  thumbnail?: ThumbnailTarget | null;
  /** A capture/upload is in flight. */
  capturing?: boolean;
  /** A delete is in flight. */
  deleting?: boolean;
  /** Capture the current 3D view and store it as the sample thumbnail. */
  onCapture?: () => void;
  /** Drop the stored thumbnail; omit to hide the action. */
  onDelete?: () => void;
}

/**
 * Sample thumbnail tab — previews the stored thumbnail and re-captures it from
 * the current 3D view, which frames the cloud by hand instead of relying on the
 * Worker's automatic BEV render. The thumbnail endpoint is Bearer-authenticated
 * so a plain <img src> would 401; the preview fetches it into an object URL,
 * and only while this tab is mounted.
 */
function ThumbnailPanel({
  thumbnail = null,
  capturing = false,
  deleting = false,
  onCapture,
  onDelete,
}: ThumbnailPanelProps) {
  const {t} = useEditorI18n();
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const blobUrl = useSampleThumbnailUrl(thumbnail, 240);

  return (
    <div className="flex flex-col gap-2 p-3">
      <h3 className="text-sm font-semibold">
        {t('annotate.snapshot.currentThumbnail')}
      </h3>

      <div className="overflow-hidden rounded border bg-muted/30">
        {blobUrl ? (
          <img
            src={blobUrl}
            alt={t('annotate.snapshot.currentThumbnail')}
            className="max-h-48 w-full object-contain"
          />
        ) : (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground">
            {t('annotate.snapshot.noThumbnail')}
          </p>
        )}
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 w-full text-xs"
        disabled={capturing}
        onClick={onCapture}
      >
        {capturing ? (
          <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
        ) : (
          <Camera className="mr-1 h-3.5 w-3.5" />
        )}
        {t('annotate.snapshot.button')}
      </Button>

      {/* 삭제는 저장된 썸네일이 실제로 있을 때만 — 삭제해도 원본은 남고 다음에
          열 때 자동 생성 썸네일이 다시 만들어진다. */}
      {onDelete && blobUrl && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 w-full text-xs text-destructive hover:text-destructive"
          disabled={deleting || capturing}
          onClick={() => setRemoveConfirmOpen(true)}
        >
          {deleting ? (
            <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Trash2 className="mr-1 h-3.5 w-3.5" />
          )}
          {t('annotate.snapshot.remove')}
        </Button>
      )}

      <AlertDialog open={removeConfirmOpen} onOpenChange={setRemoveConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('annotate.snapshot.removeConfirm.title')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('annotate.snapshot.removeConfirm.description')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('annotate.snapshot.removeConfirm.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => onDelete?.()}
            >
              {t('annotate.snapshot.removeConfirm.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default memo(ThumbnailPanel);
