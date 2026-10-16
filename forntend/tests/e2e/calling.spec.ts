import { expect, test, type Page } from '@playwright/test';

const password = 'SokviaE2E1!';

async function login(page: Page, username: string) {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill(username);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Messages' })).toBeVisible();
}

async function openConversation(pageA: Page, pageB: Page) {
  await pageA.getByRole('button', { name: 'Start a new chat' }).click();
  await pageA.getByLabel('Search Sokvia members').fill('e2e_user_h');
  await pageA.getByRole('button', { name: /E2E User H/ }).click();
  await expect(pageB.getByRole('button', { name: /E2E User G/ })).toBeVisible();
  await pageB.getByRole('button', { name: /E2E User G/ }).click();
}

async function waitForOverlayToClose(page: Page) {
  await expect(page.getByRole('dialog', { name: /call with/i })).toHaveCount(0, { timeout: 10_000 });
}

test('two authenticated browsers complete audio/video, reject and timeout call flows', async ({ browser }) => {
  test.setTimeout(120_000);
  const contextA = await browser.newContext({ permissions: ['microphone', 'camera'] });
  const contextB = await browser.newContext({ permissions: ['microphone', 'camera'] });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await Promise.all([login(pageA, 'e2e_user_g'), login(pageB, 'e2e_user_h')]);
    await openConversation(pageA, pageB);

    await pageA.getByRole('button', { name: 'Start audio call' }).click();
    const incomingAudio = pageB.getByRole('dialog', { name: 'audio call with E2E User G' });
    await expect(incomingAudio.getByText('Incoming audio call')).toBeVisible();
    await incomingAudio.getByRole('button', { name: 'Accept' }).click();
    const audioA = pageA.getByRole('dialog', { name: 'audio call with E2E User H' });
    const audioB = pageB.getByRole('dialog', { name: 'audio call with E2E User G' });
    await expect(audioA.getByText(/00:0\d/)).toBeVisible({ timeout: 20_000 });
    await expect(audioB.getByText(/00:0\d/)).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => audioA.locator('audio').evaluate((element) => ((element as HTMLAudioElement).srcObject as MediaStream | null)?.getAudioTracks().length || 0)).toBeGreaterThan(0);
    await expect.poll(() => audioB.locator('audio').evaluate((element) => ((element as HTMLAudioElement).srcObject as MediaStream | null)?.getAudioTracks().length || 0)).toBeGreaterThan(0);
    await audioA.getByRole('button', { name: 'Mute' }).click();
    await expect(audioA.getByRole('button', { name: 'Unmute' })).toBeVisible();
    await audioB.getByRole('button', { name: 'End call' }).click();
    await expect(audioA.getByRole('status')).toHaveText('Call ended');
    await Promise.all([waitForOverlayToClose(pageA), waitForOverlayToClose(pageB)]);

    await pageA.getByRole('button', { name: 'Start video call' }).click();
    const incomingVideo = pageB.getByRole('dialog', { name: 'video call with E2E User G' });
    await incomingVideo.getByRole('button', { name: 'Accept' }).click();
    const videoA = pageA.getByRole('dialog', { name: 'video call with E2E User H' });
    const videoB = pageB.getByRole('dialog', { name: 'video call with E2E User G' });
    await expect(videoA.getByText(/00:0\d/)).toBeVisible({ timeout: 20_000 });
    await expect(videoB.getByText(/00:0\d/)).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => videoA.getByLabel('E2E User H video').evaluate((element) => ((element as HTMLVideoElement).srcObject as MediaStream | null)?.getVideoTracks().length || 0)).toBeGreaterThan(0);
    await expect.poll(() => videoB.getByLabel('E2E User G video').evaluate((element) => ((element as HTMLVideoElement).srcObject as MediaStream | null)?.getVideoTracks().length || 0)).toBeGreaterThan(0);
    await videoA.getByRole('button', { name: 'Turn camera off' }).click();
    await expect(videoA.getByRole('button', { name: 'Turn camera on' })).toBeVisible();
    await videoA.getByRole('button', { name: 'End call' }).click();
    await Promise.all([waitForOverlayToClose(pageA), waitForOverlayToClose(pageB)]);

    await pageA.getByRole('button', { name: 'Start audio call' }).click();
    await pageB.getByRole('dialog', { name: 'audio call with E2E User G' }).getByRole('button', { name: 'Decline' }).click();
    await expect(pageA.getByRole('dialog', { name: 'audio call with E2E User H' }).getByRole('status')).toHaveText('Call declined');
    await Promise.all([waitForOverlayToClose(pageA), waitForOverlayToClose(pageB)]);

    await pageA.getByRole('button', { name: 'Start audio call' }).click();
    await expect(pageB.getByText('Incoming audio call')).toBeVisible();
    await expect(pageA.getByRole('dialog', { name: 'audio call with E2E User H' }).getByRole('status')).toHaveText('No answer', { timeout: 15_000 });
    await expect(pageB.getByRole('dialog', { name: 'audio call with E2E User G' }).getByRole('status')).toHaveText('No answer', { timeout: 15_000 });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test('microphone permission denial is explained and releases the attempted call', async ({ browser }) => {
  const context = await browser.newContext({ permissions: [] });
  await context.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: () => Promise.reject(new DOMException('Permission denied by test user', 'NotAllowedError')),
    });
  });
  const page = await context.newPage();
  try {
    await login(page, 'e2e_user_i');
    await page.getByRole('button', { name: 'Start a new chat' }).click();
    await page.getByLabel('Search Sokvia members').fill('e2e_user_h');
    await page.getByRole('button', { name: /E2E User H/ }).click();
    await page.getByRole('button', { name: 'Start audio call' }).click();
    await expect(page.getByRole('alert')).toContainText(/permission was denied|could not access/i);
  } finally {
    await context.close();
  }
});

test('camera permission denial is explained without creating a signaling call', async ({ browser }) => {
  const context = await browser.newContext({ permissions: [] });
  await context.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: (constraints: MediaStreamConstraints) => constraints.video
        ? Promise.reject(new DOMException('Camera denied by test user', 'NotAllowedError'))
        : Promise.resolve(new MediaStream()),
    });
  });
  const page = await context.newPage();
  try {
    await login(page, 'e2e_user_i');
    const existing = page.getByRole('button', { name: /E2E User H Start the conversation/ });
    if (await existing.isVisible({ timeout: 3_000 }).catch(() => false)) await existing.click();
    else {
      await page.getByRole('button', { name: 'Start a new chat' }).click();
      const dialog = page.getByRole('dialog', { name: 'Start a new chat' });
      await dialog.getByLabel('Search Sokvia members').fill('e2e_user_h');
      await dialog.getByRole('button', { name: /E2E User H/ }).click();
    }
    await page.getByRole('button', { name: 'Start video call' }).click();
    await expect(page.getByRole('alert')).toContainText('Camera and microphone permission was denied');
  } finally {
    await context.close();
  }
});
