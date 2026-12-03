import {Loader2} from 'lucide-react';

import {Button} from '@/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/dialog';
import {Progress} from '@/ui/progress';
import {useEditorI18n} from '@/i18n/useEditorI18n';

interface OctreeBuildDialogProps {
  open: boolean;
  /** 0–100 while the conversion/upload runs. */
  percent: number;
  /** Fired by the cancel button and by any attempt to close the dialog. */
  onCancel: () => void;
}

/**
 * Progress popup for the editor's post-hoc "3D optimization (octree)" action.
 * The build runs in a worker and the upload is abortable, so closing the
 * dialog (button, X, Esc, outside click) cancels the whole pipeline.
 */
export default function OctreeBuildDialog({
  open,
  percent,
  onCancel,
}: OctreeBuildDialogProps) {
  const {t} = useEditorI18n();
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!next) {
          onCancel();
        }
      }}
    >
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('annotate.octree.button')}</DialogTitle>
          <DialogDescription>
            {t('annotate.octree.dialogDescription')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-3">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
          <Progress value={percent} className="h-2 flex-1" />
          <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
            {percent}%
          </span>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            {t('annotate.octree.cancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
