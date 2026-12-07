import {readFileSync, writeFileSync} from 'node:fs';

import type {Page} from '@playwright/test';

import {dropFiles, fixture} from './files';
import {expect, test} from './fixtures';

interface Cvp {
  classes: {name: string; geometry_type: string; hotkey: string | null}[];
  samples: {name: string; sample_type: string}[];
  annotations: {
    sample_name: string;
    class_name: string;
    geometry_type: string;
    geometry: Record<string, unknown>;
    frame_index: number | null;
    track_id: string | null;
  }[];
  x_labeling_3d: Record<
    string,
    {dimensions: {kind: string}[]; guides: {kind: string; geometry: unknown}[]}
  >;
}

const editor = (page: Page) => page.getByTestId('annotate-root');
const objectCount = (page: Page) => page.getByText(/^\d+ 오브젝트$/);
/** 바닥줄의 점 수(`2,407 점 · 0 라벨됨`). 원본을 다 풀어 그린 뒤에 뜬다. */
const pointStats = (page: Page) => page.getByText(/^[\d,]+ 점 · [\d,]+ 라벨됨$/);

/** 바닥줄에서 라벨된 점 수를 읽는다. */
async function labeledPoints(page: Page): Promise<number> {
  const text = await pointStats(page).innerText();
  return Number(/· ([\d,]+) 라벨됨/.exec(text)?.[1].replace(/,/g, '') ?? NaN);
}

/** 맞는 클래스가 없는 도구를 누르면 뜨는 빠른 만들기 창에서 클래스를 만든다. */
async function createClassFromTool(page: Page, tool: string, name: string) {
  await page.getByRole('button', {name: tool}).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#class-name').fill(name);
  await dialog.getByRole('button', {name: '저장', exact: true}).click();
  await expect(dialog).toBeHidden();
}

/** 가장 큰 캔버스(원근 보기)의 비율 자리. 왼쪽의 작은 셋은 평면 · 정면 · 측면이다. */
async function mainView(page: Page) {
  const boxes = await Promise.all(
    (await page.locator('canvas').all()).map(canvas => canvas.boundingBox())
  );
  const box = boxes
    .filter(b => b !== null)
    .sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (!box) throw new Error('no canvas');
  return (fx: number, fy: number) => ({
    x: box.x + box.width * fx,
    y: box.y + box.height * fy,
  });
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const at = await mainView(page);
  const start = at(...from);
  const end = at(...to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, {steps: 10});
  await page.mouse.up();
}

/** 점을 고르는 도구(치수 · 가이드)는 커서 아래의 점을 잡아 두고 누를 때 쓴다. 먼저 올려 둔다. */
async function clickPoint(page: Page, at: readonly [number, number]) {
  const {x, y} = (await mainView(page))(...at);
  await page.mouse.move(x - 5, y, {steps: 3});
  await page.mouse.move(x, y, {steps: 3});
  await page.waitForTimeout(250);
  await page.mouse.click(x, y);
}

/** 바닥줄의 저장 시각(`오후 3:04:05 저장됨`). 머리줄의 저장 단추도 "저장됨" 이라 시각으로 가린다. */
async function save(page: Page) {
  await page.keyboard.press('Control+s');
  await expect(page.getByText(/\d+:\d{2}:\d{2}.*저장됨$/)).toBeVisible();
}

async function exportAll(page: Page): Promise<Cvp> {
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: '모두 내보내기'}).click();
  return JSON.parse(readFileSync(await (await download).path(), 'utf8')) as Cvp;
}

async function sidePanel(page: Page, tab: '치수' | '가이드') {
  await page.getByRole('tab', {name: tab}).click();
  return page.getByRole('tabpanel', {name: tab});
}

test('labels a dropped PLY, saves dimensions and guides, and resumes from the export', async ({
  page,
}) => {
  // 그리기 → 저장 → 내보내기 → 이어하기를 한 번에 도는 긴 시나리오다(혼자 돌면 약 17초). 다른 시험 · 다른 일과
  // CPU 를 나누면 기본 30초를 넘길 수 있어 한도를 세 배로 둔다.
  test.slow();
  await page.goto('/');
  await dropFiles(page, [fixture('scene.ply'), fixture('grid.laz')]);
  await expect(editor(page)).toBeVisible();
  await expect(page.getByText('샘플 2개를 더했습니다.')).toBeVisible();
  await expect(pointStats(page)).toHaveText('2,407 점 · 0 라벨됨');

  // 큐보이드: 상자(원근 보기의 오른쪽 위) 위를 끌어 만든다.
  await createClassFromTool(page, '큐보이드 (B)', 'box');
  await drag(page, [0.6, 0.3], [0.68, 0.42]);
  await expect(objectCount(page)).toHaveText('1 오브젝트');
  // 큐보이드를 놓고 선택 도구로 돌아간다(큐보이드 도구에 남으면 다음 끌기가 큐보이드를 옮긴다).
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');

  // 사각형 분할: 상자 왼쪽 아래의 바닥을 칠한다. 원근 보기의 왼쪽 아래는 도구 안내 카드가 덮는다.
  await createClassFromTool(page, '사각형 세그먼트 (X)', 'ground');
  await drag(page, [0.45, 0.4], [0.65, 0.55]);
  await expect.poll(() => labeledPoints(page)).toBeGreaterThan(50);
  const labeled = await labeledPoints(page);

  // 가이드: 점 하나(축 가이드). 치수: 두 점 + 치수선 자리.
  await page.getByRole('button', {name: '가이드 라인 (U)'}).click();
  await clickPoint(page, [0.4, 0.3]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: '치수 (D)'}).click();
  for (const at of [
    [0.32, 0.25],
    [0.55, 0.25],
    [0.55, 0.2],
  ] as const) {
    await clickPoint(page, at);
  }
  await expect((await sidePanel(page, '치수')).getByText('직선')).toBeVisible();
  await expect(
    (await sidePanel(page, '가이드')).getByText('X · 축 가이드')
  ).toBeVisible();

  // 치수선 · 가이드는 자동 저장(30초)을 기다리지 않고 Ctrl+S 로 함께 저장된다.
  await save(page);
  const cvp = await exportAll(page);
  expect(cvp.samples).toEqual([
    expect.objectContaining({name: 'scene.ply', sample_type: 'point_cloud'}),
    expect.objectContaining({name: 'grid.laz', sample_type: 'point_cloud'}),
  ]);
  expect(cvp.classes).toEqual([
    expect.objectContaining({name: 'box', geometry_type: 'cuboid'}),
    expect.objectContaining({name: 'ground', geometry_type: 'point_segmentation'}),
  ]);
  expect(cvp.annotations.map(a => [a.sample_name, a.geometry_type])).toEqual([
    ['scene.ply', 'cuboid'],
    ['scene.ply', 'point_segmentation'],
  ]);
  expect(cvp.x_labeling_3d).toEqual({
    'scene.ply': {
      dimensions: [expect.objectContaining({kind: 'aligned'})],
      guides: [expect.objectContaining({kind: 'axis'})],
    },
  });

  // 새로 고치면 사라진다. 내보낸 파일을 원본보다 먼저 놓아도 이어서 작업한다.
  await page.reload();
  await expect(page.getByText(/끌어다 놓으면/)).toBeVisible();
  const exported = test.info().outputPath('cvp.json');
  writeFileSync(exported, JSON.stringify(cvp));
  await page
    .getByTestId('file-input')
    .setInputFiles([exported, fixture('scene.ply'), fixture('grid.laz')]);
  await expect(page.getByText('라벨 2개를 불러왔습니다.')).toBeVisible();
  await expect(page.getByText('치수선 · 가이드 2개를 불러왔습니다.')).toBeVisible();
  await expect(objectCount(page)).toHaveText('1 오브젝트');
  await expect(pointStats(page)).toHaveText(
    `2,407 점 · ${labeled.toLocaleString('en-US')} 라벨됨`
  );
  await expect((await sidePanel(page, '치수')).getByText('직선')).toBeVisible();
  await expect(
    (await sidePanel(page, '가이드')).getByText('X · 축 가이드')
  ).toBeVisible();
  const again = await exportAll(page);
  expect(again.annotations).toEqual(cvp.annotations);
  expect(again.x_labeling_3d).toEqual(cvp.x_labeling_3d);
  expect(again.classes.map(c => [c.name, c.hotkey])).toEqual(
    cvp.classes.map(c => [c.name, c.hotkey])
  );
});

test('opens every point cloud format, LAZ through WebAssembly', async ({page}) => {
  await page.goto('/');
  const names = [
    'scene.ply',
    'scene.pcd',
    'scene.las',
    'grid.laz',
    'scene.npy',
    'scene.xyz',
  ];
  await page.getByTestId('file-input').setInputFiles(names.map(fixture));
  await expect(editor(page)).toBeVisible();
  const sample = page.getByRole('combobox', {name: '샘플'});
  for (const name of names) {
    // 고르기로 옮긴다. PageDown 은 무거운 시험(PandaSet)과 함께 돌 때 가끔 씹혔다(원인은 아직 모른다).
    await sample.selectOption({label: name});
    await expect(sample.locator('option:checked')).toHaveText(name);
    await expect(pointStats(page)).toHaveText(
      name === 'grid.laz' ? '1,600 점 · 0 라벨됨' : '2,407 점 · 0 라벨됨'
    );
  }
});

test('builds an octree in the browser and streams it from memory', async ({page}) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture('scene.ply'));
  await expect(pointStats(page)).toBeVisible();
  await page.getByRole('tab', {name: '샘플'}).click();
  // 서버 묶음(태그 · 썸네일)의 부탭이 없다.
  await expect(page.getByRole('tab', {name: '태그'})).toHaveCount(0);
  await expect(page.getByRole('tab', {name: '썸네일'})).toHaveCount(0);

  // 텍스처를 붙이고 뗀다.
  await page.getByRole('tab', {name: '텍스처'}).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('텍스처 이미지를 여기에 드롭하거나 클릭해 선택').click();
  await (await chooser).setFiles(fixture('photo.png'));
  await expect(page.getByRole('button', {name: '텍스처 교체'})).toBeVisible();
  await expect(page.getByText('photo.png')).toBeVisible();
  await page.getByRole('button', {name: '제거', exact: true}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: '제거'}).click();
  await expect(
    page.getByText('텍스처 이미지를 여기에 드롭하거나 클릭해 선택')
  ).toBeVisible();

  // 옥트리를 만들고 스트리밍 모드(`blob:` 주소에 Range 요청)로 연다.
  await page.getByRole('tab', {name: '옥트리'}).click();
  await page.getByRole('button', {name: '3D 최적화(octree) 생성'}).click();
  await expect(page.getByText(/3D 최적화가 생성되었습니다/)).toBeVisible();
  const panel = page.getByRole('tabpanel', {name: '옥트리'});
  await expect(panel.getByText('CVPO')).toBeVisible();
  await expect(panel.getByText('2,407')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await panel.getByRole('button', {name: '스트리밍 모드로 전환'}).click();
  await expect(panel.getByText('스트리밍 (LOD)')).toBeVisible();
  await expect(page.getByText('2.4K / 2.4K pts')).toBeVisible();
  // 캔버스가 그리는 포인트 수는 전체 포인트 수와 따로 한 줄로 나온다.
  await expect(
    panel
      .getByText('표시 포인트 수', {exact: true})
      .locator('xpath=following-sibling::dd[1]')
  ).toHaveText('2,407');

  await panel.getByRole('button', {name: '옥트리 삭제'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: '삭제'}).click();
  await expect(page.getByText('이 샘플에는 아직 옥트리가 없습니다.')).toBeVisible();
  await expect(pointStats(page)).toHaveText('2,407 점 · 0 라벨됨');
});

test('skips unknown and repeated files', async ({page}) => {
  await page.goto('/');
  await dropFiles(page, [
    fixture('scan.e57'),
    fixture('photo.png'),
    fixture('scene.ply'),
  ]);
  await expect(editor(page)).toBeVisible();
  const skipped = page.getByText(/파일 2개를 열지 못했습니다/);
  await expect(skipped).toContainText('scan.e57 (모르는 형식)');
  await expect(skipped).toContainText('photo.png (모르는 형식)');
  await dropFiles(page, [fixture('scene.ply')]);
  await expect(page.getByText('같은 이름의 샘플 1개는 건너뛰었습니다.')).toBeVisible();
});

test('goes back to the sample list and opens another sample', async ({page}) => {
  await page.goto('/');
  await page
    .getByTestId('file-input')
    .setInputFiles([fixture('scene.ply'), fixture('grid.laz')]);
  await expect(pointStats(page)).toHaveText('2,407 점 · 0 라벨됨');
  // 편집기를 닫았다 열기를 되풀이해도 WebGL 문맥이 쌓이지 않는다(쌓이면 콘솔 경고가 남는다).
  for (let round = 0; round < 5; round++) {
    await page.getByRole('button', {name: '샘플 목록으로'}).click();
    const list = page.getByRole('region', {name: '샘플 목록'});
    await expect(list.getByRole('button')).toHaveCount(2);
    await list
      .getByRole('button', {name: round % 2 ? /scene\.ply/ : /grid\.laz/})
      .click();
    await expect(pointStats(page)).toHaveText(
      round % 2 ? '2,407 점 · 0 라벨됨' : '1,600 점 · 0 라벨됨'
    );
  }
});

test('hides server features and switches language and theme', async ({page}) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture('scene.ply'));
  await expect(pointStats(page)).toBeVisible();

  // 이슈 · 태그 · 작업 상태 묶음이 없다.
  await expect(page.getByRole('tab', {name: '이슈'})).toHaveCount(0);
  await expect(page.getByRole('button', {name: /코멘트/})).toHaveCount(0);
  await expect(page.getByRole('radiogroup')).toHaveCount(0);
  // 3D 키포인트 클래스는 내장 프리셋에서 고르고, 프리셋 관리 링크는 없다.
  await page.getByRole('button', {name: '3D 키포인트 (K)'}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('스켈레톤 프리셋 편집')).toHaveCount(0);
  await dialog.locator('#class-skeleton-preset').click();
  await expect(page.getByRole('option')).toHaveText(['Human3.6M', 'InterHand2.6M']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.getByRole('combobox', {name: '언어'}).click();
  await page.getByRole('option', {name: 'English'}).click();
  await expect(page.getByRole('button', {name: 'Export all'})).toBeVisible();
  await expect(page.getByText('2,407 pts · 0 labeled')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByRole('combobox', {name: 'Theme'}).click();
  await page.getByRole('option', {name: 'Dark'}).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('folds the display settings into nine groups', async ({page}) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture('scene.ply'));
  await expect(pointStats(page)).toBeVisible();

  await page.getByRole('tab', {name: '설정'}).click();
  const panel = page.getByRole('tabpanel', {name: '설정'});
  const group = (title: string) =>
    panel.getByRole('button', {name: new RegExp(`^${title}`)});

  // 묶음 아홉 개가 그대로 있다. 첫 묶음만 펼쳐 있고, 접힌 묶음은 제목 옆에 지금 값을 적는다.
  await expect(panel.getByRole('heading', {level: 3})).toHaveText([
    /^외형/,
    /^오버레이/,
    /^카메라·뷰/,
    /^가시성/,
    /^치수 표시/,
    /^치수 스타일/,
    /^치수 형식/,
    /^가이드 라인/,
    /^스냅/,
  ]);
  await expect(group('외형')).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByRole('group', {name: '색 기준'})).toBeVisible();
  await expect(group('오버레이')).toHaveText('오버레이라벨 켬');
  await expect(group('치수 형식')).toContainText('1.254 m');
  await expect(group('스냅')).toContainText('점·박스·도형·가이드');

  // 다른 묶음을 펼치면 앞의 묶음은 접힌다. 꺼 둔 설정에 딸린 줄은 사라진다.
  await group('가이드 라인').click();
  await expect(group('외형')).toHaveAttribute('aria-expanded', 'false');
  await expect(group('외형')).toContainText('채움 10% · 클래스별');
  await expect(panel.getByText('선 굵기', {exact: true})).toBeVisible();
  await panel.getByRole('switch', {name: '가이드 라인 보기'}).click();
  await expect(panel.getByText('선 굵기', {exact: true})).toHaveCount(0);
  await expect(group('가이드 라인')).toContainText('기본값에서 바뀜');

  // 설명문은 "설명" 을 켠 동안에만 보인다.
  const hint = panel.getByText('치수를 맞춰 붙일 수 있는 점선 기준선을 표시합니다.');
  await expect(hint).toHaveCount(0);
  await panel.getByRole('button', {name: '설명'}).click();
  await expect(hint).toBeVisible();

  // 기본값 단추는 확인을 받고 모든 설정을 되돌린다.
  await panel.getByRole('button', {name: '기본값', exact: true}).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', {name: '기본값으로 되돌리기'})
    .click();
  await expect(panel.getByRole('switch', {name: '가이드 라인 보기'})).toBeChecked();
  await expect(group('가이드 라인')).not.toContainText('기본값에서 바뀜');
  await expect(panel.getByRole('button', {name: '기본값', exact: true})).toBeDisabled();
});

test('opens a demo sample from the empty state', async ({page}) => {
  await page.goto('/');
  await expect(page.getByRole('link', {name: 'CVP 홈페이지'})).toHaveAttribute(
    'href',
    'https://www.cvp.run'
  );
  await page.getByRole('button', {name: /Stanford Bunny/}).click();
  await expect(page.getByText('35,947 점 · 0 라벨됨')).toBeVisible();
  await expect(page.getByRole('combobox', {name: '샘플'})).toContainText('bunny.ply');

  // 다른 샘플은 샘플 목록이 아니라 파일 추가로 더한다. 빈 화면에만 샘플 카드가 있다.
  await page.getByRole('combobox', {name: '샘플'}).selectOption({index: 0});
  await expect(page.getByRole('button', {name: /Stanford Bunny/})).toHaveCount(0);
});

test('opens the PandaSet LiDAR sample with its labels', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button', {name: /PandaSet LiDAR/}).click();
  await expect(page.getByText('라벨 67개를 불러왔습니다.')).toBeVisible();
  // 점별 분류가 6만 점을 모두 덮고, 큐보이드 47개가 오브젝트로 붙는다. 점 6만 개를 풀고 분류 20개를 칠하는 데
  // 소프트웨어 WebGL 에서 몇 초 걸린다.
  await expect(pointStats(page)).toHaveText('60,000 점 · 60,000 라벨됨', {
    timeout: 20_000,
  });
  await expect(objectCount(page)).toHaveText('47 오브젝트');
});

/** 바닥줄의 배율 단추(`100%`). */
const zoomReadout = (page: Page) =>
  page.locator('footer').getByRole('button', {name: /^\d+%$/});

test('keeps a single cloud free of sequence controls and frames', async ({page}) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture('scene.ply'));
  await expect(pointStats(page)).toHaveText('2,407 점 · 0 라벨됨');
  await expect(page.getByRole('region', {name: '시간줄'})).toHaveCount(0);
  await expect(page.getByRole('button', {name: '재생'})).toHaveCount(0);

  await createClassFromTool(page, '큐보이드 (B)', 'box');
  await drag(page, [0.6, 0.3], [0.68, 0.42]);
  await expect(objectCount(page)).toHaveText('1 오브젝트');
  await page.getByRole('button', {name: '선택 (V)'}).click();

  // 시퀀스의 키를 눌러도 단일 클라우드에서는 아무 일도 없다.
  const zoom = await zoomReadout(page).innerText();
  for (const key of ['Space', 'ArrowRight', 'ArrowLeft', 'Home', 'End', 'n']) {
    await page.keyboard.press(key);
  }
  await expect(objectCount(page)).toHaveText('1 오브젝트');
  await expect(pointStats(page)).toHaveText('2,407 점 · 0 라벨됨');
  await expect(zoomReadout(page)).toHaveText(zoom);
  await expect(page.getByRole('combobox', {name: '샘플'})).toContainText('scene.ply');

  await save(page);
  const cvp = await exportAll(page);
  expect(
    cvp.annotations.map(a => [a.geometry_type, a.frame_index, a.track_id])
  ).toEqual([['cuboid', null, null]]);
});

test('frames the camera again when another sample opens', async ({page}) => {
  await page.goto('/');
  await page
    .getByTestId('file-input')
    .setInputFiles([fixture('scene.ply'), fixture('grid.laz')]);
  await expect(pointStats(page)).toHaveText('2,407 점 · 0 라벨됨');
  const fitted = await zoomReadout(page).innerText();
  expect(fitted).toBe('100%');

  await zoomReadout(page).click();
  await page.getByRole('button', {name: '200%', exact: true}).click();
  await expect(zoomReadout(page)).toHaveText('200%');

  await page.keyboard.press('PageDown');
  await expect(pointStats(page)).toHaveText('1,600 점 · 0 라벨됨');
  await expect(zoomReadout(page)).toHaveText(fitted);
});

test('asks before leaving with unexported work', async ({page}) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(fixture('scene.ply'));
  await expect(pointStats(page)).toBeVisible();
  await createClassFromTool(page, '큐보이드 (B)', 'box');
  await drag(page, [0.6, 0.3], [0.68, 0.42]);
  await expect(objectCount(page)).toHaveText('1 오브젝트');
  await save(page);

  const dialog = page.waitForEvent('dialog');
  await page.close({runBeforeUnload: true});
  const shown = await dialog;
  expect(shown.type()).toBe('beforeunload');
  await shown.accept();
});
