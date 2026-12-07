import {useTranslation} from 'react-i18next';

import {Button} from '~/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/ui/dialog';

/**
 * 포인트 클라우드가 여럿 든 폴더를 놓았을 때 묻는다: 파일마다 샘플로 넣을지, 폴더마다 시퀀스 하나로 넣을지.
 * 닫으면 아무것도 넣지 않는다.
 */
export default function FolderChoiceDialog({
  folders,
  onChoose,
  onCancel,
}: {
  folders: readonly string[];
  onChoose: (mode: 'files' | 'sequence') => void;
  onCancel: () => void;
}) {
  const {t} = useTranslation();
  return (
    <Dialog open onOpenChange={open => !open && onCancel()}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('folderChoice.title')}</DialogTitle>
          <DialogDescription>
            {t('folderChoice.description', {folders: folders.join(', ')})}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onChoose('files')}>
            {t('folderChoice.perFile')}
          </Button>
          <Button onClick={() => onChoose('sequence')}>
            {t('folderChoice.perFolder')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
