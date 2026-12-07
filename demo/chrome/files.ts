/**
 * 끌어다 놓은 것에서 파일을 꺼낸다. 폴더를 놓으면 `webkitGetAsEntry` 로 안의 파일을 모두 읽는다.
 * `dropFromDataTransfer` 는 놓은 순서대로 낱개 파일과 폴더(맨 위 폴더마다 안의 파일과 그 상대 경로)를 준다.
 */

/** 놓은 폴더 하나. `path` 는 폴더 안의 상대 경로(`lidar/000.pcd`)다. */
export interface DroppedFolder {
  name: string;
  files: Array<{path: string; file: File}>;
}

/** 놓은 것. 놓은 순서대로 낱개 파일이거나 폴더다. */
export type DroppedItem = File | DroppedFolder;

function isFolder(item: DroppedItem): item is DroppedFolder {
  return !(item instanceof File) && 'files' in item;
}

function readEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => reader.readEntries(resolve, reject));
}

function entryFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

/** 폴더 안의 파일을 그 폴더 기준의 상대 경로와 함께, 깊이 먼저로 읽는다. */
async function filesUnder(
  entry: FileSystemDirectoryEntry,
  prefix: string
): Promise<Array<{path: string; file: File}>> {
  const reader = entry.createReader();
  const out: Array<{path: string; file: File}> = [];
  // readEntries 는 한 번에 일부만 준다. 빈 배열이 올 때까지 부른다.
  for (
    let batch = await readEntries(reader);
    batch.length > 0;
    batch = await readEntries(reader)
  ) {
    for (const child of batch) {
      if (child.isFile) {
        out.push({
          path: prefix + child.name,
          file: await entryFile(child as FileSystemFileEntry),
        });
      } else if (child.isDirectory) {
        out.push(
          ...(await filesUnder(
            child as FileSystemDirectoryEntry,
            `${prefix}${child.name}/`
          ))
        );
      }
    }
  }
  return out;
}

/** 놓은 것을 놓은 순서대로 낱개 파일과 폴더로 나눈다. `drop` 처리기 안에서 바로 부른다. */
export async function dropFromDataTransfer(data: DataTransfer): Promise<DroppedItem[]> {
  const entries = [...data.items]
    .filter(item => item.kind === 'file')
    .map(item =>
      typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null
    );
  if (!entries.some(entry => entry?.isDirectory)) return [...data.files];
  const items = await Promise.all(
    entries.map(async (entry, i): Promise<DroppedItem | null> => {
      if (entry?.isDirectory) {
        return {
          name: entry.name,
          files: await filesUnder(entry as FileSystemDirectoryEntry, ''),
        };
      }
      if (entry?.isFile) return entryFile(entry as FileSystemFileEntry);
      return data.files[i] ?? null;
    })
  );
  return items.filter((item): item is DroppedItem => item !== null);
}

/** 놓은 것의 폴더. */
export function droppedFolders(items: readonly DroppedItem[]): DroppedFolder[] {
  return items.filter(isFolder);
}

/** 폴더 안의 파일까지 놓은 순서대로 모두 펼친다. */
export function flattenDrop(items: readonly DroppedItem[]): File[] {
  return items.flatMap(item => (isFolder(item) ? item.files.map(f => f.file) : [item]));
}

/** `drop` 처리기 안에서 바로 부른다(항목은 처리기가 끝나면 비워진다). 폴더 안의 파일까지 펼쳐 준다. */
export function filesFromDataTransfer(data: DataTransfer): Promise<File[]> {
  return dropFromDataTransfer(data).then(flattenDrop);
}

/** 끄는 것에 파일이 있는가. */
export function hasFiles(data: DataTransfer | null): boolean {
  return !!data && [...data.types].includes('Files');
}
