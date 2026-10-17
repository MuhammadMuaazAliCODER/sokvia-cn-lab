import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

const password = 'SokviaE2E1!';

async function login(browser: Browser, username: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByLabel('Username or email').fill(username);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
  const responsePromise = page.waitForResponse(
    (response) => response.url().endsWith('/api/v1/auth/login') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Sign in' }).click();
  const session = await (await responsePromise).json() as { accessToken: string };
  await expect(page.getByRole('heading', { name: 'Messages' })).toBeVisible();
  return { context, page, token: session.accessToken };
}

async function selectMember(page: Page, query: string, displayName: string) {
  const search = page.getByLabel('Search members');
  await search.fill(query);
  await expect(page.getByRole('button', { name: new RegExp(displayName) })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(displayName) }).click();
  await search.fill('');
}

test('three users exchange persistent group messages and removal revokes access', async ({ browser, request }) => {
  test.setTimeout(90_000);
  const sessions: BrowserContext[] = [];
  const groupName = `Phase 13 ${Date.now()}`;
  const firstMessage = `Group hello ${Date.now()}`;
  const secondMessage = `Post-join hello ${Date.now()}`;
  try {
    const [a, b, c, d] = await Promise.all([
      login(browser, 'e2e_user_a'), login(browser, 'e2e_user_b'),
      login(browser, 'e2e_user_c'), login(browser, 'e2e_user_d'),
    ]);
    sessions.push(a.context, b.context, c.context, d.context);

    await a.page.getByRole('link', { name: 'Groups' }).click();
    await a.page.getByRole('button', { name: 'Create group' }).click();
    await a.page.getByLabel('Group name').fill(groupName);
    await selectMember(a.page, 'e2e_user_b', 'E2E User B');
    await selectMember(a.page, 'e2e_user_c', 'E2E User C');
    const createdResponse = a.page.waitForResponse(
      (response) => response.url().endsWith('/api/v1/groups') && response.request().method() === 'POST',
    );
    await a.page.getByRole('button', { name: 'Create group' }).last().click();
    const created = await (await createdResponse).json() as { id: string; memberCount: number };
    expect(created.memberCount).toBe(3);
    await expect(a.page.getByRole('heading', { name: groupName })).toBeVisible();

    for (const page of [b.page, c.page]) {
      const conversation = page.getByRole('button', { name: `Open conversation ${groupName}` });
      await expect(conversation).toBeVisible();
      await conversation.click();
    }
    await a.page.getByPlaceholder('Write a message…').fill(firstMessage);
    await a.page.getByRole('button', { name: 'Send message' }).click();
    for (const page of [a.page, b.page, c.page]) {
      await expect(page.getByRole('log', { name: 'Message history' }).getByText(firstMessage, { exact: true })).toHaveCount(1);
    }

    await b.page.reload();
    await expect(b.page.getByRole('heading', { name: 'Messages' })).toBeVisible();
    await b.page.getByRole('button', { name: `Open conversation ${groupName}` }).click();
    await expect(b.page.getByRole('log', { name: 'Message history' }).getByText(firstMessage, { exact: true })).toHaveCount(1);

    const nonMemberHistory = await request.get(
      `http://127.0.0.1:8010/api/v1/conversations/${created.id}/messages`,
      { headers: { Authorization: `Bearer ${d.token}` } },
    );
    expect(nonMemberHistory.status()).toBe(404);

    await a.page.getByRole('button', { name: 'Open group details' }).click();
    await a.page.getByLabel('Find someone to add').fill('e2e_user_d');
    await a.page.getByRole('button', { name: /E2E User D/ }).click();
    await expect(a.page.getByText('4 members')).toBeVisible();
    await expect(d.page.getByRole('button', { name: `Open conversation ${groupName}` })).toBeVisible();
    await d.page.getByRole('button', { name: `Open conversation ${groupName}` }).click();
    await expect(d.page.getByRole('log', { name: 'Message history' }).getByText(firstMessage, { exact: true })).toHaveCount(0);

    await a.page.getByRole('button', { name: 'Close group details' }).click();
    await a.page.getByPlaceholder('Write a message…').fill(secondMessage);
    await a.page.getByRole('button', { name: 'Send message' }).click();
    await expect(d.page.getByRole('log', { name: 'Message history' }).getByText(secondMessage, { exact: true })).toBeVisible();

    await a.page.getByRole('button', { name: 'Open group details' }).click();
    await a.page.getByRole('button', { name: 'Remove E2E User D' }).click();
    await a.page.getByRole('button', { name: 'Confirm' }).click();
    await expect(a.page.getByText('3 members')).toBeVisible();
    const removedHistory = await request.get(
      `http://127.0.0.1:8010/api/v1/conversations/${created.id}/messages`,
      { headers: { Authorization: `Bearer ${d.token}` } },
    );
    expect(removedHistory.status()).toBe(404);

    const memberCannotPromote = await request.patch(
      `http://127.0.0.1:8010/api/v1/groups/${created.id}/members/e2e-user-b/role`,
      { headers: { Authorization: `Bearer ${c.token}` }, data: { role: 'admin' } },
    );
    expect(memberCannotPromote.status()).toBe(403);
    const promoted = await request.patch(
      `http://127.0.0.1:8010/api/v1/groups/${created.id}/members/e2e-user-b/role`,
      { headers: { Authorization: `Bearer ${a.token}` }, data: { role: 'admin' } },
    );
    expect(promoted.status()).toBe(200);
    const adminCannotTransfer = await request.post(
      `http://127.0.0.1:8010/api/v1/groups/${created.id}/transfer-owner`,
      { headers: { Authorization: `Bearer ${b.token}` }, data: { userId: 'e2e-user-c' } },
    );
    expect(adminCannotTransfer.status()).toBe(403);
    const transferred = await request.post(
      `http://127.0.0.1:8010/api/v1/groups/${created.id}/transfer-owner`,
      { headers: { Authorization: `Bearer ${a.token}` }, data: { userId: 'e2e-user-b' } },
    );
    expect(transferred.status()).toBe(200);
    expect((await transferred.json() as { ownerId: string }).ownerId).toBe('e2e-user-b');
    const previousOwnerLeaves = await request.post(
      `http://127.0.0.1:8010/api/v1/groups/${created.id}/leave`,
      { headers: { Authorization: `Bearer ${a.token}` } },
    );
    expect(previousOwnerLeaves.status()).toBe(204);
    const previousOwnerHistory = await request.get(
      `http://127.0.0.1:8010/api/v1/conversations/${created.id}/messages`,
      { headers: { Authorization: `Bearer ${a.token}` } },
    );
    expect(previousOwnerHistory.status()).toBe(404);
    const deleted = await request.delete(
      `http://127.0.0.1:8010/api/v1/groups/${created.id}`,
      { headers: { Authorization: `Bearer ${b.token}` } },
    );
    expect(deleted.status()).toBe(204);
    const memberAfterDeletion = await request.get(
      `http://127.0.0.1:8010/api/v1/conversations/${created.id}/messages`,
      { headers: { Authorization: `Bearer ${c.token}` } },
    );
    expect(memberAfterDeletion.status()).toBe(404);
  } finally {
    await Promise.all(sessions.map((context) => context.close()));
  }
});
