import {memo, useMemo} from 'react';

import {Download} from 'lucide-react';

import {JsonHighlight} from '@/components/JsonHighlight';
import {Button} from '@/ui/button';
import CopyButton from '@/ui/copy-button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/ui/dialog';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {buildFormatPreview} from '@/lib/annotation-formats';
import type {ReplaceAnnotationsItem} from '@/types/annotation';
import type {ClassDef, Sample} from '@/types/dataset';

interface RawDataDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sample: Pick<Sample, 'name' | 'sample_type' | 'dataset_id' | 'width' | 'height'>;
  classes: Pick<ClassDef, 'id' | 'name' | 'color' | 'geometry_type'>[];
  /** Snapshot of the items that would be saved, taken when the popover opened. */
  items: ReplaceAnnotationsItem[];
}

/**
 * Read-only popover showing the current sample's annotations converted to the
 * data that would be saved/exported, in the CVP format. Offers copy and
 * download.
 */
function RawDataDialog({
  open,
  onOpenChange,
  sample,
  classes,
  items,
}: RawDataDialogProps) {
  const {t} = useEditorI18n();

  const preview = useMemo(
    () => buildFormatPreview(sample, classes, items),
    [sample, classes, items]
  );

  const handleDownload = () => {
    const blob = new Blob([preview.content], {type: 'text/plain'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = preview.downloadName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-3xl flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{t('annotate.rawData.title')}</DialogTitle>
          <DialogDescription>{t('annotate.rawData.description')}</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">CVP</span>
            <div className="flex items-center gap-2">
              <CopyButton
                value={preview.content}
                variant="outline"
                text={t('common.copy')}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownload}
              >
                <Download className="mr-1 h-3.5 w-3.5" />
                {t('annotate.rawData.download')}
              </Button>
            </div>
          </div>
          <div className="mt-2 min-h-0 flex-1 overflow-auto rounded-md border bg-muted/30">
            <JsonHighlight json={preview.content} className="p-3" />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default memo(RawDataDialog);
