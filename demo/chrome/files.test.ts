import {describe, expect, it} from 'vitest';

import {dropFromDataTransfer, filesFromDataTransfer, hasFiles} from '~/chrome/files';

/** `webkitGetAsEntry` 가 돌려주는 항목의 대역. 폴더는 `readEntries` 를 두 번에 나눠 준다. */
function fileEntry(file: File): FileSystemFileEntry {
  return {
    isFile: true,
    isDirectory: false,
    name: file.name,
    file: (resolve: (f: File) => void) => resolve(file),
  } as unknown as FileSystemFileEntry;
}

function dirEntry(name: string, children: FileSystemEntry[]): FileSystemDirectoryEntry {
  return {
    isFile: false,
    isDirectory: true,
    name,
    createReader: () => {
      const batches = [children.slice(0, 1), children.slice(1), []];
      return {
        readEntries: (resolve: (entries: FileSystemEntry[]) => void) =>
          resolve(batches.shift() ?? []),
      };
    },
  } as unknown as FileSystemDirectoryEntry;
}

function transfer(
  items: Array<{file?: File; entry: FileSystemEntry | null}>
): DataTransfer {
  return {
    items: items.map(item => ({
      kind: 'file',
      webkitGetAsEntry: () => item.entry,
    })),
    files: items.map(item => item.file),
    types: ['Files'],
  } as unknown as DataTransfer;
}

const file = (name: string) => new File(['x'], name);

describe('filesFromDataTransfer', () => {
  it('returns the dropped files as they are when no folder is dropped', async () => {
    const a = file('a.ply');
    const b = file('b.pcd');
    const files = await filesFromDataTransfer(
      transfer([
        {file: a, entry: fileEntry(a)},
        {file: b, entry: fileEntry(b)},
      ])
    );
    expect(files).toEqual([a, b]);
  });

  it('flattens every file inside a dropped folder, nested ones too', async () => {
    const a = file('000.pcd');
    const b = file('001.pcd');
    const c = file('labels.json');
    const loose = file('scan.ply');
    const folder = dirEntry('seq', [
      fileEntry(a),
      dirEntry('more', [fileEntry(b)]),
      fileEntry(c),
    ]);
    const files = await filesFromDataTransfer(
      transfer([{entry: folder}, {file: loose, entry: fileEntry(loose)}])
    );
    expect(files.map(f => f.name)).toEqual([
      '000.pcd',
      '001.pcd',
      'labels.json',
      'scan.ply',
    ]);
  });
});

describe('dropFromDataTransfer', () => {
  it('keeps the drop order and gives each folder its files with relative paths', async () => {
    const a = file('000.pcd');
    const b = file('001.pcd');
    const loose = file('scan.ply');
    const items = await dropFromDataTransfer(
      transfer([
        {file: loose, entry: fileEntry(loose)},
        {entry: dirEntry('seq', [fileEntry(a), dirEntry('more', [fileEntry(b)])])},
      ])
    );
    expect(items).toEqual([
      loose,
      {
        name: 'seq',
        files: [
          {path: '000.pcd', file: a},
          {path: 'more/001.pcd', file: b},
        ],
      },
    ]);
  });
});

describe('hasFiles', () => {
  it('tells a file drag from other drags', () => {
    expect(hasFiles(null)).toBe(false);
    expect(hasFiles({types: ['text/plain']} as unknown as DataTransfer)).toBe(false);
    expect(hasFiles({types: ['Files']} as unknown as DataTransfer)).toBe(true);
  });
});
