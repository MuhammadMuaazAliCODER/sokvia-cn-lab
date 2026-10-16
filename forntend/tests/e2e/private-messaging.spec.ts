import { expect, test, type Page } from '@playwright/test';

const password = 'SokviaE2E1!';

async function login(page: Page, username: string) {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill(username);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
  const responsePromise = page.waitForResponse((response) => response.url().endsWith('/api/v1/auth/login') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Sign in' }).click();
  const response = await responsePromise;
  const session = await response.json() as { accessToken: string };
  await expect(page.getByRole('heading', { name: 'Messages' })).toBeVisible();
  return session.accessToken;
}

test('two verified users exchange persistent private messages without duplicates', async ({ browser, request }) => {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const messageA = `A to B ${Date.now()}`;
  const messageB = `B to A ${Date.now()}`;
  let conversationListRequests = 0;
  const countConversationList = (requestUrl: string, method: string) => {
    if (method === 'GET' && new URL(requestUrl).pathname === '/api/v1/conversations') conversationListRequests += 1;
  };
  pageA.on('request', (request) => countConversationList(request.url(), request.method()));
  pageB.on('request', (request) => countConversationList(request.url(), request.method()));

  try {
    const [tokenA] = await Promise.all([login(pageA, 'e2e_user_a'), login(pageB, 'e2e_user_b')]);

    await pageA.getByRole('button', { name: 'Start a new chat' }).click();
    await pageA.getByLabel('Search Sokvia members').fill('e2e_user_b');
    await expect(pageA.getByRole('button', { name: /E2E User B/ })).toBeVisible();
    const conversationResponse = pageA.waitForResponse((response) => response.url().endsWith('/api/v1/conversations') && response.request().method() === 'POST');
    await pageA.getByRole('button', { name: /E2E User B/ }).click();
    const conversation = await (await conversationResponse).json() as { id: string };
    await expect(pageA.getByRole('heading', { name: 'E2E User B' })).toBeVisible();

    const composer = pageA.getByPlaceholder('Write a message…');
    const logoutButton = pageA.getByRole('button', { name: 'Log out' });
    await expect(composer).toBeVisible();
    await expect(logoutButton).toBeVisible();
    const viewport = pageA.viewportSize();
    const composerBox = await composer.boundingBox();
    const logoutBox = await logoutButton.boundingBox();
    expect(viewport).not.toBeNull();
    expect(composerBox).not.toBeNull();
    expect(logoutBox).not.toBeNull();
    expect(composerBox!.y + composerBox!.height).toBeLessThanOrEqual(viewport!.height);
    expect(logoutBox!.y + logoutBox!.height).toBeLessThanOrEqual(viewport!.height);

    await pageA.setViewportSize({ width: 360, height: 700 });
    const mobileNavigation = pageA.getByRole('navigation', { name: 'Mobile navigation' });
    await expect(mobileNavigation).toBeVisible();
    await expect(composer).toBeVisible();
    const mobileComposerSurface = composer.locator('..').locator('..');
    const mobileComposerBox = await mobileComposerSurface.boundingBox();
    const mobileNavigationBox = await mobileNavigation.boundingBox();
    expect(mobileComposerBox).not.toBeNull();
    expect(mobileNavigationBox).not.toBeNull();
    expect(mobileNavigationBox!.y - (mobileComposerBox!.y + mobileComposerBox!.height)).toBeLessThan(12);
    await pageA.setViewportSize({ width: 1280, height: 720 });

    await expect(pageB.getByRole('button', { name: /E2E User A/ })).toBeVisible({ timeout: 10_000 });
    await pageB.getByRole('button', { name: /E2E User A/ }).click();

    await pageA.getByPlaceholder('Write a message…').fill(messageA);
    await pageA.getByRole('button', { name: 'Send message' }).click();
    await expect(pageA.getByPlaceholder('Write a message…')).toHaveValue('');
    await expect(pageA.getByRole('log', { name: 'Message history' }).getByText(messageA, { exact: true })).toBeVisible();
    await expect(pageB.getByRole('log', { name: 'Message history' }).getByText(messageA, { exact: true })).toBeVisible({ timeout: 10_000 });

    await pageB.getByPlaceholder('Write a message…').fill(messageB);
    await pageB.getByRole('button', { name: 'Send message' }).click();
    await expect(pageB.getByPlaceholder('Write a message…')).toHaveValue('');
    await expect(pageA.getByRole('log', { name: 'Message history' }).getByText(messageB, { exact: true })).toBeVisible({ timeout: 10_000 });

    await Promise.all([pageA.reload(), pageB.reload()]);
    await expect(pageA.getByRole('heading', { name: 'Messages' })).toBeVisible();
    await expect(pageB.getByRole('heading', { name: 'Messages' })).toBeVisible();
    await pageA.getByRole('button', { name: /E2E User B/ }).click();
    await pageB.getByRole('button', { name: /E2E User A/ }).click();
    const historyA = pageA.getByRole('log', { name: 'Message history' });
    const historyB = pageB.getByRole('log', { name: 'Message history' });
    await expect(historyA.getByText(messageA, { exact: true })).toHaveCount(1);
    await expect(historyA.getByText(messageB, { exact: true })).toHaveCount(1);
    await expect(historyB.getByText(messageA, { exact: true })).toHaveCount(1);
    await expect(historyB.getByText(messageB, { exact: true })).toHaveCount(1);

    const authorizationA = { Authorization: `Bearer ${tokenA}` };
    const search = await request.get('http://127.0.0.1:8010/api/v1/users/search?q=e2e&limit=1', { headers: authorizationA });
    expect(search.status()).toBe(200);
    expect((await search.json()).nextCursor).toBeTruthy();
    const reused = await request.post('http://127.0.0.1:8010/api/v1/conversations', { headers: authorizationA, data: { memberId: 'e2e-user-b' } });
    expect(reused.status()).toBe(201);
    expect((await reused.json()).id).toBe(conversation.id);
    const idempotencyId = `e2e-idempotent-${Date.now()}`;
    const firstSend = await request.post(`http://127.0.0.1:8010/api/v1/conversations/${conversation.id}/messages`, { headers: authorizationA, data: { body: 'idempotent REST message', clientId: idempotencyId } });
    const secondSend = await request.post(`http://127.0.0.1:8010/api/v1/conversations/${conversation.id}/messages`, { headers: authorizationA, data: { body: 'idempotent REST message', clientId: idempotencyId } });
    expect((await firstSend.json()).id).toBe((await secondSend.json()).id);
    const history = await request.get(`http://127.0.0.1:8010/api/v1/conversations/${conversation.id}/messages?limit=1`, { headers: authorizationA });
    expect(history.status()).toBe(200);
    expect((await history.json()).nextCursor).toBeTruthy();
    const ticket = await request.post('http://127.0.0.1:8010/api/v1/auth/ws-ticket', { headers: authorizationA });
    expect(ticket.status()).toBe(200);

    const loginC = await request.post('http://127.0.0.1:8010/api/v1/auth/login', { data: { identifier: 'e2e_user_c', password } });
    const tokenC = (await loginC.json()).accessToken as string;
    const unauthorized = await request.get(`http://127.0.0.1:8010/api/v1/conversations/${conversation.id}/messages`, { headers: { Authorization: `Bearer ${tokenC}` } });
    expect(unauthorized.status()).toBe(404);
    expect(conversationListRequests).toBeLessThan(20);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
