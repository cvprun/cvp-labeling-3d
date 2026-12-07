import type {Page} from '@playwright/test';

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
