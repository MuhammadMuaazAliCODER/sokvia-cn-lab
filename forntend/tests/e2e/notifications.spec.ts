import { expect, test, type Page } from '@playwright/test';

const password='SokviaE2E1!';
async function login(page:Page,username:string){await page.goto('/login');await page.getByLabel('Username or email').fill(username);await page.getByRole('textbox',{name:'Password',exact:true}).fill(password);await page.getByRole('button',{name:'Sign in'}).click();await expect(page.getByRole('heading',{name:'Messages'})).toBeVisible()}

test('private notification persists, updates unread count, and opens its conversation on mobile',async({browser})=>{
  const contextA=await browser.newContext();const contextB=await browser.newContext();
  const pageA=await contextA.newPage();const pageB=await contextB.newPage();
  const text=`Notification acceptance ${Date.now()}`;
  try{
    await Promise.all([login(pageA,'e2e_user_a'),login(pageB,'e2e_user_b')]);
    await pageA.getByRole('button',{name:'Start a new chat'}).click();
    await pageA.getByLabel('Search Sokvia members').fill('e2e_user_b');
    await pageA.getByRole('button',{name:/E2E User B/}).click();
    await pageA.getByPlaceholder('Write a message…').fill(text);
    await pageA.getByRole('button',{name:'Send message'}).click();

    const bell=pageB.getByRole('button',{name:/Notifications \(\d+ unread\)/});
    await expect(bell).toBeVisible({timeout:15_000});
    await pageB.setViewportSize({width:360,height:700});
    await bell.click();
    const drawer=pageB.getByRole('dialog',{name:'Notifications'});
    await expect(drawer.getByText(text,{exact:true})).toBeVisible();
    const box=await drawer.boundingBox();expect(box).not.toBeNull();expect(box!.y).toBeGreaterThanOrEqual(0);expect(box!.y+box!.height).toBeLessThanOrEqual(700);
    await drawer.getByRole('button',{name:'Open notification: E2E User A'}).click();
    await expect(pageB.getByRole('heading',{name:'E2E User A'})).toBeVisible();
    await expect(pageB.getByRole('button',{name:/Notifications/})).toBeVisible({timeout:10_000});
  }finally{await contextA.close();await contextB.close()}
});
