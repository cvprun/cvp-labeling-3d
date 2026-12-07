import {readFileSync} from 'node:fs';

import type {Locator, Page} from '@playwright/test';

import {dropFiles, fixture} from './files';
import {expect, test} from './fixtures';

/**
 * 시퀀스(docs/plans/lidar-sequence.md): zip 하나를 놓으면 프레임 5개(점 461 · 481 · 501 · 521 · 541개)의 샘플
 * 하나가 된다. 폴더 놓기는 단위 시험(demo/App.test.tsx)이 본다.
 */

/** 바닥줄의 점 수(`461 점 · 0 라벨됨`). 프레임을 다 풀어 그린 뒤에 뜬다. */
const pointStats = (page: Page) => page.getByText(/^[\d,]+ 점 · [\d,]+ 라벨됨$/);
const zoomReadout = (page: Page) =>
  page.locator('footer').getByRole('button', {name: /^\d+%$/});
const timeline = (page: Page) => page.getByRole('region', {name: '시간줄'});
const frameNumber = (page: Page) => page.getByTestId('timeline-frame');
const trackGroup = (page: Page) => page.getByTestId('track-group');
/** 객체 패널의 행(묶음 머리가 아닌 것) 가운데 프레임 배지가 `f<frame>` 인 것. */
const keyframeRow = (page: Page, frame: number) =>
  page
    .locator('[role=button][aria-pressed]')
    .filter({has: page.getByText(`f${frame}`, {exact: true})});

interface Cvp {
  annotations: {
    sample_name: string;
    geometry_type: string;
    geometry: {position: [number, number, number]};
    frame_index: number | null;
    track_id: string | null;
  }[];
}

/** 맞는 클래스가 없는 도구를 누르면 뜨는 빠른 만들기 창에서 클래스를 만든다. */
async function createClassFromTool(page: Page, tool: string, name: string) {
  await page.getByRole('button', {name: tool}).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#class-name').fill(name);
  await dialog.getByRole('button', {name: '저장', exact: true}).click();
  await expect(dialog).toBeHidden();
}

/** 원근 보기(가장 큰 캔버스)를 비율 자리에서 끈다. 왼쪽 아래는 도구 안내 카드가 덮는다. */
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const boxes = await Promise.all(
    (await page.locator('canvas').all()).map(canvas => canvas.boundingBox())
  );
  const box = boxes
    .filter(b => b !== null)
    .sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (!box) throw new Error('no canvas');
  const at = ([fx, fy]: [number, number]) => [
    box.x + box.width * fx,
    box.y + box.height * fy,
  ];
  const [sx, sy] = at(from);
  const [ex, ey] = at(to);
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(ex, ey, {steps: 10});
  await page.mouse.up();
}

/** 바닥줄에서 라벨된 점 수를 읽는다. */
async function labeledPoints(page: Page): Promise<number> {
  const text = await pointStats(page).innerText();
  return Number(/· ([\d,]+) 라벨됨/.exec(text)?.[1].replace(/,/g, '') ?? NaN);
}

/** 행의 속성을 펼쳐 위치 X 칸을 준다. */
async function positionX(page: Page, row: Locator) {
  await row.dblclick();
  return page.getByRole('spinbutton', {name: 'X', exact: true}).first();
}

/** 입력 칸 밖으로 초점을 옮긴다(입력 칸 안에서는 편집기가 단축키를 받지 않는다). */
async function blur(page: Page) {
  await page.getByRole('tab', {name: '오브젝트', exact: true}).first().click();
}

async function openSequence(page: Page) {
  await page.goto('/');
  await dropFiles(page, [fixture('seq.zip')]);
  await expect(pointStats(page)).toHaveText('461 점 · 0 라벨됨');
}

test('opens a dropped zip as one sequence with a timeline', async ({page}) => {
  await openSequence(page);
  await expect(timeline(page)).toBeVisible();
  await expect(frameNumber(page)).toHaveText('0 / 4');
  await expect(page.getByTestId('sequence-badge')).toHaveText('5 프레임 · 10 Hz');

  // 샘플 목록에는 샘플 하나와 그 프레임 수가 보인다.
  await page.getByRole('combobox', {name: '샘플'}).selectOption({index: 0});
  await expect(
    page.getByRole('region', {name: '샘플 목록'}).getByRole('button')
  ).toHaveCount(1);
  await expect(page.getByTestId('sample-frames')).toContainText('5 프레임');
});

test('steps frames with the arrows and keeps the camera', async ({page}) => {
  await openSequence(page);
  const zoom = await zoomReadout(page).innerText();

  await page.keyboard.press('ArrowRight');
  await expect(frameNumber(page)).toHaveText('1 / 4');
  await expect(pointStats(page)).toHaveText('481 점 · 0 라벨됨');
  await page.keyboard.press('End');
  await expect(frameNumber(page)).toHaveText('4 / 4');
  await expect(pointStats(page)).toHaveText('541 점 · 0 라벨됨');
  await page.keyboard.press('ArrowLeft');
  await expect(pointStats(page)).toHaveText('521 점 · 0 라벨됨');
  await expect(zoomReadout(page)).toHaveText(zoom);
});

test('plays with Space and stops on the last frame', async ({page}) => {
  await openSequence(page);
  await page.keyboard.press('Space');
  await expect(frameNumber(page)).toHaveText('4 / 4');
  await expect(pointStats(page)).toHaveText('541 점 · 0 라벨됨');
  await expect(timeline(page).getByRole('button', {name: '재생'})).toBeVisible();
});

test('tracks a cuboid across frames, exports its keyframes and interpolates on resume', async ({
  page,
}) => {
  test.slow();
  await openSequence(page);
  await createClassFromTool(page, '큐보이드 (B)', 'car');
  await drag(page, [0.6, 0.3], [0.68, 0.42]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');

  // 0 프레임에 그린 큐보이드를 골라 마지막 프레임으로 가서 N: 그 프레임의 키프레임이 생기고 트랙이 된다.
  await blur(page);
  await keyframeRow(page, 0).click();
  await page.keyboard.press('End');
  await expect(frameNumber(page)).toHaveText('4 / 4');
  await page.keyboard.press('n');
  await expect(trackGroup(page)).toHaveCount(1);
  await expect(trackGroup(page)).toContainText('f0–4');

  // 마지막 키프레임을 X 로 2 m 옮긴다.
  const x4 = await positionX(page, keyframeRow(page, 4));
  const start = Number(await x4.inputValue());
  await x4.fill(String(start + 2));
  await blur(page);
  await page.keyboard.press('Control+s');
  await expect(page.getByText(/\d+:\d{2}:\d{2}.*저장됨$/)).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: '모두 내보내기'}).click();
  const cvp = JSON.parse(readFileSync(await (await download).path(), 'utf8')) as Cvp;
  const keys = cvp.annotations
    .filter(a => a.geometry_type === 'cuboid')
    .sort((a, b) => (a.frame_index ?? 0) - (b.frame_index ?? 0));
  expect(keys.map(a => [a.sample_name, a.frame_index])).toEqual([
    ['seq.zip', 0],
    ['seq.zip', 4],
  ]);
  expect(keys[0].track_id).toBeTruthy();
  expect(keys[1].track_id).toBe(keys[0].track_id);
  const [x0, x1] = keys.map(a => a.geometry.position[0]);
  expect(x1 - x0).toBeCloseTo(2, 1);

  // 다시 놓으면 트랙을 이어서 연다. 사이 프레임(2)에서 N 을 누르면 보간한 자리에 키프레임이 생긴다.
  await page.goto('/');
  await dropFiles(page, [
    fixture('seq.zip'),
    {name: 'seq.cvp.json', content: JSON.stringify(cvp)},
  ]);
  await expect(pointStats(page)).toHaveText('461 점 · 0 라벨됨');
  await expect(trackGroup(page)).toContainText('f0–4');
  await trackGroup(page).click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(frameNumber(page)).toHaveText('2 / 4');
  await page.keyboard.press('n');
  await expect(trackGroup(page)).toContainText('키프레임 3개');
  const x2 = await positionX(page, keyframeRow(page, 2));
  expect(Number(await x2.inputValue())).toBeCloseTo((x0 + x1) / 2, 1);
});

test('keeps point labels per frame through an export and a resume', async ({page}) => {
  test.slow();
  await openSequence(page);
  await createClassFromTool(page, '사각형 세그먼트 (X)', 'ground');

  // 0 프레임은 작게, 2 프레임은 크게 칠한다. 1 프레임은 칠하지 않는다.
  await drag(page, [0.5, 0.4], [0.58, 0.48]);
  await expect.poll(() => labeledPoints(page)).toBeGreaterThan(0);
  const small = await labeledPoints(page);
  await page.keyboard.press('ArrowRight');
  await expect(pointStats(page)).toHaveText('481 점 · 0 라벨됨');
  await page.keyboard.press('ArrowRight');
  await expect(frameNumber(page)).toHaveText('2 / 4');
  await expect(pointStats(page)).toHaveText('501 점 · 0 라벨됨');
  await drag(page, [0.4, 0.3], [0.7, 0.55]);
  await expect.poll(() => labeledPoints(page)).toBeGreaterThan(small);
  const large = await labeledPoints(page);

  // 0 프레임으로 돌아가면 그 프레임의 칠이 그대로다.
  await page.keyboard.press('Home');
  await expect(pointStats(page)).toHaveText(`461 점 · ${small} 라벨됨`);
  await expect(page.getByTestId('timeline-seg-frame')).toHaveCount(2);

  await page.keyboard.press('Control+s');
  await expect(page.getByText(/\d+:\d{2}:\d{2}.*저장됨$/)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: '모두 내보내기'}).click();
  const exported = readFileSync(await (await download).path(), 'utf8');
  const segs = (JSON.parse(exported) as Cvp).annotations.filter(
    a => a.geometry_type === 'point_segmentation'
  );
  expect(segs.map(a => a.frame_index).sort()).toEqual([0, 2]);

  // 다시 놓으면 프레임마다 맞게 칠해 보인다.
  await page.goto('/');
  await dropFiles(page, [
    fixture('seq.zip'),
    {name: 'seq.cvp.json', content: exported},
  ]);
  await expect(pointStats(page)).toHaveText(`461 점 · ${small} 라벨됨`);
  await page.keyboard.press('ArrowRight');
  await expect(pointStats(page)).toHaveText('481 점 · 0 라벨됨');
  await page.keyboard.press('ArrowRight');
  await expect(pointStats(page)).toHaveText(`501 점 · ${large} 라벨됨`);
});

/**
 * 둘째 줄의 시퀀스 샘플(PandaSet, `scripts/pandaset-sequences.py`): 카드를 눌러 열면 프레임 40개(점 1만 5천 개씩)와
 * 큐보이드 트랙이 붙는다. 프레임을 넘기고, 재생했다 멈추고, 마지막 프레임으로 간다.
 */
test.describe('sequence samples', () => {
  // 셋 다 소프트웨어 WebGL 에서 무겁다. 한꺼번에 돌면 다른 시험이 시간을 넘기므로 한 일꾼에서 차례로 돈다.
  test.describe.configure({mode: 'default'});

  for (const sample of [
    // inBox: 첫 트랙의 0 프레임 상자 안 점 수(스크립트가 파일 좌표로 센 값). segClass: 칠할 점 분할 클래스가
    // 없어 만들어야 하는가(115 는 Car 가 분할도 받는 클래스다).
    {
      card: 'PandaSet Intersection',
      labels: 256,
      tracks: 82,
      labeled: '0',
      inBox: 73,
      inBoxLast: 60,
      segClass: true,
    },
    {
      card: 'PandaSet Street',
      labels: 296,
      tracks: 41,
      labeled: '0',
      inBox: 150,
      inBoxLast: 95,
      segClass: true,
    },
    {
      card: 'PandaSet Driving',
      labels: 684,
      tracks: 49,
      labeled: '15,000',
      inBox: 28,
      inBoxLast: 9,
      segClass: false,
    },
  ]) {
    test(`opens the ${sample.card} sequence sample with its tracks`, async ({page}) => {
      test.slow();
      await page.goto('/');
      await page.getByRole('button', {name: new RegExp(`^${sample.card}`)}).click();
      await expect(
        page.getByText(`라벨 ${sample.labels}개를 불러왔습니다.`)
      ).toBeVisible();
      await expect(frameNumber(page)).toHaveText('0 / 39');
      await expect(page.getByTestId('sequence-badge')).toHaveText('40 프레임 · 10 Hz');
      await expect(pointStats(page)).toHaveText(
        `15,000 점 · ${sample.labeled} 라벨됨`,
        {
          timeout: 20_000,
        }
      );
      await expect(trackGroup(page)).toHaveCount(sample.tracks);

      // 라벨이 점과 맞는다: 편집기가 상자 안에서 칠하는 점 수가 파일 좌표로 센 수와 같다. inBox · inBoxLast 는 0 · 39
      // 프레임에 키프레임이 있는 첫 트랙의 값이다. LAZ 는 읽으며 파일의 경계 최솟값을 빼는데 39 프레임 파일의 값은
      // 0 프레임과 달라, 시퀀스가 프레임을 첫 프레임의 이동량에 맞추지 않으면 수가 달라진다.
      if (sample.segClass) {
        await createClassFromTool(page, '사각형 세그먼트 (X)', 'paint');
        await page.keyboard.press('v');
      }
      await blur(page);
      await keyframeRow(page, 0).first().click();
      await page.keyboard.press('Shift+P');
      await expect(
        page.getByText(new RegExp(`^${sample.inBox}개 점을 인스턴스`))
      ).toBeVisible();
      await page.keyboard.press('Control+z');

      await page.keyboard.press('ArrowRight');
      await expect(frameNumber(page)).toHaveText('1 / 39');
      // 재생은 프레임을 다 그린 뒤에만 넘어간다. 헤드리스의 소프트웨어 WebGL 은 느려 몇 프레임만 보고 멈춘다.
      await page.keyboard.press('Space');
      await expect(frameNumber(page)).toHaveText(/^([3-9]|[1-3]\d) \/ 39$/, {
        timeout: 30_000,
      });
      await page.keyboard.press('Space');
      await expect(timeline(page).getByRole('button', {name: '재생'})).toBeVisible();
      await page.keyboard.press('End');
      await expect(frameNumber(page)).toHaveText('39 / 39');
      await expect(pointStats(page)).toHaveText(`15,000 점 · ${sample.labeled} 라벨됨`);

      await blur(page);
      await keyframeRow(page, 39).first().click();
      await page.keyboard.press('Shift+P');
      await expect(
        page.getByText(new RegExp(`^${sample.inBoxLast}개 점을 인스턴스`))
      ).toBeVisible();
    });
  }
});
