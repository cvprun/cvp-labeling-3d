import {useEffect, useState} from 'react';

import {dropFromDataTransfer, hasFiles, type DroppedItem} from '~/chrome/files';

/**
 * 창 어디에 놓아도 파일을 받는다. 파일을 끌고 있는 동안 `dragging` 이 참이다. 대화상자 위에 놓은 것도 받는다.
 * 놓은 것은 놓은 순서대로 낱개 파일과 폴더로 준다.
 */
export function useFileDrop(onDrop: (items: DroppedItem[]) => void): {
  dragging: boolean;
} {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    let depth = 0;
    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      depth++;
      setDragging(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onDropEvent = (event: DragEvent) => {
      if (!event.dataTransfer || !hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      void dropFromDataTransfer(event.dataTransfer).then(items => {
        if (items.length > 0) onDrop(items);
      });
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDropEvent);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDropEvent);
    };
  }, [onDrop]);
  return {dragging};
}
