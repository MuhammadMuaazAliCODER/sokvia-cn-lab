import { expect, test } from '@playwright/test';

const password='SokviaE2E1!';

test('administrator can operate members, monitoring, reports, audit logs, and settings',async({page,request})=>{
  await page.goto('/login');
  await page.getByLabel('Username or email').fill('e2e_admin');
  await page.locator('#password').fill(password);
  await page.getByRole('button',{name:/sign in/i}).click();
  await expect(page.getByRole('heading',{name:'Messages'})).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByRole('heading',{name:'System overview'})).toBeVisible();
  await expect(page.getByText('Total members')).toBeVisible();

  await page.getByRole('link',{name:'Members'}).click();
  await page.getByLabel('Search members').fill('e2e_user_i');
  await page.getByRole('button',{name:/E2E User I/}).click();
  await page.getByRole('button',{name:'Suspend account'}).click();
  await page.getByRole('button',{name:'Confirm'}).click();
  await expect(page.getByRole('status')).toContainText('updated');
  await page.getByLabel('Search members').fill('e2e_user_i');
  await page.getByRole('button',{name:/E2E User I/}).click();
  await page.getByRole('button',{name:'Reactivate account'}).click();
  await page.getByRole('button',{name:'Confirm'}).click();

  const login=await request.post('http://127.0.0.1:8010/api/v1/auth/login',{data:{identifier:'e2e_user_a',password}});
  const token=(await login.json()).accessToken as string;
  await request.post('http://127.0.0.1:8010/api/v1/reports',{headers:{Authorization:`Bearer ${token}`},data:{targetType:'user',targetId:'e2e-user-b',category:'spam',detail:'Repeated unsolicited messages during acceptance testing.'}});
  await page.getByRole('link',{name:'Reports'}).click();
  await page.getByText('Repeated unsolicited messages').click();
  await page.getByLabel('Administrative note').fill('Reviewed in browser acceptance.');
  await page.getByRole('button',{name:'Resolve'}).click();
  await page.locator('select').first().selectOption('resolved');
  await expect(page.getByText('resolved',{exact:true})).toBeVisible();

  await page.getByRole('link',{name:'Monitoring'}).click();
  await expect(page.getByText('instance-local')).toBeVisible();
  await expect(page.getByText('Events processed')).toBeVisible();
  await page.getByRole('link',{name:'Audit logs'}).click();
  await expect(page.getByText('user.suspended')).toBeVisible();
  await page.getByRole('link',{name:'Settings'}).click();
  await expect(page.getByLabel('Maximum group members')).toBeVisible();
  await page.getByRole('button',{name:'Save settings'}).click();
  await expect(page.getByRole('status')).toContainText('saved');
});

test('avatar crop dialog opens and cancel preserves the current profile',async({page})=>{
  await page.goto('/login');
  await page.getByLabel('Username or email').fill('e2e_admin');
  await page.locator('#password').fill(password);
  await page.getByRole('button',{name:/sign in/i}).click();
  await expect(page.getByRole('heading',{name:'Messages'})).toBeVisible();
  await page.goto('/app/profile');
  await page.locator('input[type=file]').setInputFiles({name:'avatar.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
  await expect(page.getByRole('heading',{name:'Choose what people see'})).toBeVisible();
  await page.getByLabel('Zoom').fill('2');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Choose what people see'})).toBeHidden();
  await expect(page.getByText('Your cropped photo is ready to upload.')).toHaveCount(0);
});

test('group creation uses the confirmed cropped icon preview',async({page})=>{
  await page.goto('/login');
  await page.getByLabel('Username or email').fill('e2e_admin');
  await page.locator('#password').fill(password);
  await page.getByRole('button',{name:/sign in/i}).click();
  await expect(page.getByRole('heading',{name:'Messages'})).toBeVisible();
  await page.goto('/app/groups');
  await page.getByRole('button',{name:'Create group'}).click();
  await page.locator('input[type=file]').setInputFiles({name:'group.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
  await expect(page.getByRole('heading',{name:'Choose what people see'})).toBeVisible();
  await page.getByRole('button',{name:'Use this photo'}).click();
  await expect(page.getByAltText('Group avatar preview')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Choose what people see'})).toBeHidden();
});

test('cropped profile and group avatars upload and persist after refresh',async({page})=>{
  test.setTimeout(120_000);
  const image={name:'persistent-avatar.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')};
  await page.goto('/login');
  await page.getByLabel('Username or email').fill('e2e_admin');
  await page.locator('#password').fill(password);
  await page.getByRole('button',{name:/sign in/i}).click();
  await expect(page.getByRole('heading',{name:'Messages'})).toBeVisible();
  await page.goto('/app/profile');
  await page.locator('input[type=file]').setInputFiles(image);
  await page.getByRole('button',{name:'Use this photo'}).click();
  await page.getByRole('button',{name:'Save profile'}).click();
  await expect(page.getByRole('status')).toContainText('up to date');
  await page.reload();
  await expect(page.getByAltText('E2E Administrator avatar')).toBeVisible();

  const groupName=`Crop Crew ${Date.now()}`;
  await page.getByRole('link',{name:'Groups'}).click();
  await page.getByRole('button',{name:'Create group'}).click();
  await page.getByLabel('Group name').fill(groupName);
  for(const [username,name] of [['e2e_user_a','E2E User A'],['e2e_user_b','E2E User B']] as const){
    await page.getByLabel('Search members').fill(username);
    await page.getByRole('button',{name:new RegExp(name)}).click();
  }
  await page.locator('input[type=file]').setInputFiles(image);
  await page.getByRole('button',{name:'Use this photo'}).click();
  await page.getByRole('dialog',{name:'Create a group'}).getByRole('button',{name:'Create group',exact:true}).click();
  await expect(page.getByRole('heading',{name:groupName})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading',{name:groupName})).toBeVisible();
  await page.getByRole('link',{name:'Groups'}).click();
  await expect(page.getByRole('button',{name:new RegExp(groupName)}).locator('img')).toBeVisible();
});
