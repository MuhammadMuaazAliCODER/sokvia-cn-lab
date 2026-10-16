import { expect, test, type Page } from '@playwright/test';

const password='SokviaE2E1!';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');

async function login(page:Page,username:string){await page.goto('/login');await page.getByLabel('Username or email').fill(username);await page.getByRole('textbox',{name:'Password',exact:true}).fill(password);const responsePromise=page.waitForResponse(response=>response.url().endsWith('/api/v1/auth/login')&&response.request().method()==='POST');await page.getByRole('button',{name:'Sign in'}).click();const response=await responsePromise;await expect(page.getByRole('heading',{name:'Messages'})).toBeVisible();return (await response.json() as {accessToken:string}).accessToken;}

test('private image, document and voice messages use the socket media path',async({browser,request})=>{
  const contextA=await browser.newContext({permissions:['microphone']});const contextB=await browser.newContext();const pageA=await contextA.newPage();const pageB=await contextB.newPage();
  try{
    const[tokenA]=await Promise.all([login(pageA,'e2e_user_a'),login(pageB,'e2e_user_b')]);
    await pageA.getByRole('button',{name:'Start a new chat'}).click();await pageA.getByLabel('Search Sokvia members').fill('e2e_user_b');await pageA.getByRole('button',{name:/E2E User B/}).click();await expect(pageB.getByRole('button',{name:/E2E User A/})).toBeVisible();await pageB.getByRole('button',{name:/E2E User A/}).click();

    await pageA.locator('input[type=file]').setInputFiles({name:'phase11.png',mimeType:'image/png',buffer:png});
    await expect(pageA.getByText('phase11.png')).toBeVisible();await pageA.getByRole('button',{name:'Send files'}).click();
    await expect(pageB.getByRole('img',{name:'phase11.png'})).toBeVisible({timeout:30_000});
    await pageB.getByRole('button',{name:'Open phase11.png'}).click();await expect(pageB.getByRole('dialog',{name:'Viewing phase11.png'})).toBeVisible();await pageB.getByRole('button',{name:'Close image viewer'}).click();

    await pageA.locator('input[type=file]').setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('Sokvia private document')});await pageA.getByRole('button',{name:'Send files'}).click();await expect(pageB.getByText('notes.txt')).toBeVisible({timeout:30_000});await expect(pageB.getByRole('link',{name:'Download notes.txt'})).toBeVisible();

    await pageA.getByRole('button',{name:'Record voice note'}).click();await expect(pageA.getByText('Recording voice message')).toBeVisible();await pageA.waitForTimeout(1200);await pageA.getByRole('button',{name:'Stop'}).click();await expect(pageA.getByText('Preview voice message')).toBeVisible();await pageA.getByRole('button',{name:'Send',exact:true}).click();await expect(pageB.getByText('Voice message',{exact:true})).toBeVisible({timeout:30_000});

    const headersA={Authorization:`Bearer ${tokenA}`};
    const conversationId=await expect.poll(async()=>{const list=await request.get('http://127.0.0.1:8010/api/v1/conversations',{headers:headersA});const data=await list.json() as {items:Array<{id:string}>};return data.items[0]?.id},{timeout:10_000}).not.toBeUndefined().then(()=>request.get('http://127.0.0.1:8010/api/v1/conversations',{headers:headersA}).then(async r=>(await r.json() as {items:Array<{id:string}>}).items[0].id));
    const history=await request.get(`http://127.0.0.1:8010/api/v1/conversations/${conversationId}/messages`,{headers:headersA});const messages=(await history.json() as {items:Array<{attachments?:Array<{id:string}>}>}).items;const attachmentId=messages.flatMap(message=>message.attachments||[])[0].id;
    const authorized=await request.get(`http://127.0.0.1:8010/api/v1/media/${attachmentId}/access`,{headers:headersA});expect(authorized.status()).toBe(200);expect((await authorized.json()).url).toContain('cloudinary.com');
    const loginC=await request.post('http://127.0.0.1:8010/api/v1/auth/login',{data:{identifier:'e2e_user_c',password}});const tokenC=(await loginC.json()).accessToken as string;const unauthorized=await request.get(`http://127.0.0.1:8010/api/v1/media/${attachmentId}/access`,{headers:{Authorization:`Bearer ${tokenC}`}});expect(unauthorized.status()).toBe(404);

    await Promise.all([pageA.reload(),pageB.reload()]);await pageB.getByRole('button',{name:/E2E User A/}).click();await expect(pageB.getByRole('img',{name:'phase11.png'})).toBeVisible({timeout:20_000});await expect(pageB.getByText('notes.txt')).toBeVisible();await expect(pageB.getByText('Voice message',{exact:true})).toBeVisible();
  }finally{await contextA.close();await contextB.close();}
});
