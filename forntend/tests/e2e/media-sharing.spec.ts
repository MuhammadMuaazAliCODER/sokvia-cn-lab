import { expect, test, type Page } from '@playwright/test';

const password='SokviaE2E1!';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');

async function login(page:Page,username:string){await page.goto('/login');await page.getByLabel('Username or email').fill(username);await page.getByRole('textbox',{name:'Password',exact:true}).fill(password);const responsePromise=page.waitForResponse(response=>response.url().endsWith('/api/v1/auth/login')&&response.request().method()==='POST');await page.getByRole('button',{name:'Sign in'}).click();const response=await responsePromise;await expect(page.getByRole('heading',{name:'Messages'})).toBeVisible();return (await response.json() as {accessToken:string}).accessToken;}

test('private image, document and voice messages use the socket media path',async({browser,request})=>{
  test.setTimeout(120_000);
  const contextA=await browser.newContext({permissions:['microphone']});const contextB=await browser.newContext();const pageA=await contextA.newPage();const pageB=await contextB.newPage();
  try{
    const[tokenA]=await Promise.all([login(pageA,'e2e_user_d'),login(pageB,'e2e_user_e')]);
    await pageA.getByRole('button',{name:'Start a new chat'}).click();await pageA.getByLabel('Search Sokvia members').fill('e2e_user_e');await pageA.getByRole('button',{name:/E2E User E/}).click();await expect(pageB.getByRole('button',{name:/E2E User D/})).toBeVisible();await pageB.getByRole('button',{name:/E2E User D/}).click();

    await pageA.locator('input[type=file]').setInputFiles({name:'phase11.png',mimeType:'image/png',buffer:png});
    await expect(pageA.getByText('phase11.png')).toBeVisible();
    const localImagePreview=pageA.getByRole('region',{name:'Selected attachments'}).locator('img');
    await expect(localImagePreview).toBeVisible();
    await expect.poll(()=>localImagePreview.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await pageA.getByRole('button',{name:'Send files'}).click();
    await expect(pageB.getByRole('img',{name:'phase11.png'})).toBeVisible({timeout:30_000});
    await pageB.getByRole('button',{name:'Open phase11.png'}).click();await expect(pageB.getByRole('dialog',{name:'Viewing phase11.png'})).toBeVisible();await pageB.getByRole('button',{name:'Close image viewer'}).click();

    await pageA.locator('input[type=file]').setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('Sokvia private document')});await pageA.getByRole('button',{name:'Send files'}).click();await expect(pageB.getByText('notes.txt')).toBeVisible({timeout:30_000});await expect(pageB.getByRole('link',{name:'Download notes.txt'})).toBeVisible();

    const videoBytes=await pageA.evaluate(async()=>{const stream=await navigator.mediaDevices.getUserMedia({video:true});const type=MediaRecorder.isTypeSupported('video/webm;codecs=vp8')?'video/webm;codecs=vp8':'video/webm';const recorder=new MediaRecorder(stream,{mimeType:type});const chunks:Blob[]=[];recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data)};const stopped=new Promise<void>(resolve=>{recorder.onstop=()=>resolve()});recorder.start(100);await new Promise(resolve=>setTimeout(resolve,600));recorder.stop();await stopped;stream.getTracks().forEach(track=>track.stop());return [...new Uint8Array(await new Blob(chunks,{type:'video/webm'}).arrayBuffer())]});
    await pageA.locator('input[type=file]').setInputFiles({name:'clip.webm',mimeType:'video/webm',buffer:Buffer.from(videoBytes)});await pageA.getByRole('button',{name:'Send files'}).click();await expect(pageB.locator('video')).toBeVisible({timeout:30_000});

    await pageA.getByRole('button',{name:'Record voice note'}).click();await expect(pageA.getByText('Recording voice message')).toBeVisible();await pageA.waitForTimeout(1200);await pageA.getByRole('button',{name:'Stop'}).click();await expect(pageA.getByText('Preview voice message')).toBeVisible();await pageA.getByRole('button',{name:'Send',exact:true}).click();await expect(pageB.getByRole('log',{name:'Message history'}).getByText('Voice message',{exact:true})).toBeVisible({timeout:30_000});

    const headersA={Authorization:`Bearer ${tokenA}`};
    const conversationId=await expect.poll(async()=>{const list=await request.get('http://127.0.0.1:8010/api/v1/conversations',{headers:headersA});const data=await list.json() as {items:Array<{id:string}>};return data.items[0]?.id},{timeout:10_000}).not.toBeUndefined().then(()=>request.get('http://127.0.0.1:8010/api/v1/conversations',{headers:headersA}).then(async r=>(await r.json() as {items:Array<{id:string}>}).items[0].id));
    const history=await request.get(`http://127.0.0.1:8010/api/v1/conversations/${conversationId}/messages`,{headers:headersA});const messages=(await history.json() as {items:Array<{attachments?:Array<{id:string;contentType:string;originalName:string}>}>}).items;const attachments=messages.flatMap(message=>message.attachments||[]);const attachmentId=attachments[0].id;
    const authorized=await request.get(`http://127.0.0.1:8010/api/v1/media/${attachmentId}/access`,{headers:headersA});expect(authorized.status()).toBe(200);const mediaUrl=(await authorized.json()).url as string;expect(mediaUrl).toContain(`/api/v1/media/${attachmentId}/content`);const streamed=await request.get(mediaUrl);expect(streamed.status()).toBe(200);expect((await streamed.body()).length).toBeGreaterThan(0);
    const loginC=await request.post('http://127.0.0.1:8010/api/v1/auth/login',{data:{identifier:'e2e_user_f',password}});const tokenC=(await loginC.json()).accessToken as string;const unauthorized=await request.get(`http://127.0.0.1:8010/api/v1/media/${attachmentId}/access`,{headers:{Authorization:`Bearer ${tokenC}`}});expect(unauthorized.status()).toBe(404);

    for(const media of attachments.filter(item=>item.contentType.startsWith('video/')||item.contentType.startsWith('audio/'))){const access=await request.get(`http://127.0.0.1:8010/api/v1/media/${media.id}/access`,{headers:headersA});const url=(await access.json()).url as string;const range=await request.get(url,{headers:{Range:'bytes=0-99'}});expect([200,206]).toContain(range.status());if(range.status()===206)expect(range.headers()['content-range']).toMatch(/^bytes 0-/);}

    await Promise.all([pageA.reload(),pageB.reload()]);await pageB.getByRole('button',{name:/E2E User D/}).click();await expect(pageB.getByRole('img',{name:'phase11.png'})).toBeVisible({timeout:20_000});await expect(pageB.getByText('notes.txt')).toBeVisible();await expect(pageB.locator('video')).toBeVisible();await expect(pageB.getByRole('log',{name:'Message history'}).getByText('Voice message',{exact:true})).toBeVisible();

    const documentAttachment=attachments.find(item=>item.originalName==='notes.txt')!;const removed=await request.delete(`http://127.0.0.1:8010/api/v1/media/${documentAttachment.id}`,{headers:headersA});expect(removed.status()).toBe(204);const removedAccess=await request.get(`http://127.0.0.1:8010/api/v1/media/${documentAttachment.id}/access`,{headers:headersA});expect(removedAccess.status()).toBe(404);const updatedHistory=await request.get(`http://127.0.0.1:8010/api/v1/conversations/${conversationId}/messages`,{headers:headersA});const updatedMessages=(await updatedHistory.json() as {items:Array<{attachments?:Array<{id:string}>}>}).items;expect(updatedMessages.flatMap(message=>message.attachments||[]).some(item=>item.id===documentAttachment.id)).toBe(false);
  }finally{await contextA.close();await contextB.close();}
});
