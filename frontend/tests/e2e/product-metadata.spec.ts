import {expect,test} from '@playwright/test';
import type {Locator, Route} from '@playwright/test';

const ingress='/api/hassio_ingress/fixture_domus_supervisor_1234567890';

for(const mode of ['native','standalone'] as const)for(const locale of ['en','es'] as const){
  test.describe(`Product metadata ${mode}/${locale}`,()=>{
    test.use({hasTouch:locale==='es',viewport:{width:locale==='es'?390:1120,height:844}});
    test('literal fields, deliberate conflict review and original recovery preserve independent drafts',async({page,context,request,playwright},info)=>{
      test.setTimeout(120_000);page.setDefaultTimeout(15_000);
      const port=Number(process.env.DOMUS_METADATA_FIXTURE_PORT_BASE??56174)+(mode==='native'?0:1);
      const origin=`http://127.0.0.1:${port}`;
      const base=origin+(mode==='native'?ingress:'')+'/',commands=base+'api/v1/inventory/commands';
      const text=(en:string,es:string)=>locale==='es'?es:en;
      const activate=async(control:Locator)=>{await expect(control).toBeEnabled();
        if(locale==='es')await control.tap();else await control.press('Enter');};
      const errors:string[]=[],external:string[]=[],posts:Record<string,unknown>[]=[],reads:string[]=[];
      page.on('pageerror',error=>errors.push(error.message));
      page.on('request',item=>{
        if(item.url()===commands&&item.method()==='POST')posts.push(item.postDataJSON());
        if(item.method()==='GET'&&item.url().endsWith('/metadata'))reads.push(item.url());
      });
      await context.route('**/*',route=>{
        if(new URL(route.request().url()).origin===origin)return route.continue();
        external.push(route.request().url());return route.abort('internetdisconnected');
      });
      if(process.env.DOMUS_BROWSER_IMAGE){
        const image=await request.get(origin+'/__fixture__/image');expect(image.ok()).toBe(true);
        expect(await image.json()).toEqual({source_commit:process.env.DOMUS_TEST_SOURCE_COMMIT,
          architecture:process.env.DOMUS_TEST_ARCH,image_id:expect.stringMatching(/^sha256:[a-f0-9]{64}$/u),mode});
      }
      expect((await request.post(origin+'/__fixture__/reset')).ok()).toBe(true);
      if(mode==='native')await context.addCookies([{name:'ingress_session',value:'f'.repeat(128),domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Strict'}]);
      await page.emulateMedia({colorScheme:locale==='es'?'dark':'light'});
      await page.goto(base+'#household');
      if(mode==='standalone'){
        await page.getByRole('button',{name:'Sign in with Home Assistant',exact:true}).press('Enter');
        await page.getByRole('link',{name:'Continue as fixture user',exact:true}).press('Enter');
      }
      await page.getByRole('textbox',{name:'Household name',exact:true}).fill('Product metadata QA');
      await page.getByRole('textbox',{name:'Timezone',exact:true}).fill('UTC');
      await page.getByRole('button',{name:'Create household',exact:true}).press('Enter');
      await page.locator('vyp-ha-tabs').getByRole('link',{name:'Inventory',exact:true}).press('Enter');
      const stock=page.locator('domus-inventory');let setupHeaders:Record<string,string>={};
      for(const name of ['QA metadata soap','QA metadata tea']){
        await stock.getByRole('textbox',{name:'Product name',exact:true}).fill(name);
        const pending=page.waitForResponse(item=>item.url()===commands&&item.request().method()==='POST');
        await stock.getByRole('button',{name:'Register product',exact:true}).press('Enter');
        const response=await pending;expect(response.status()).toBe(200);setupHeaders=await response.request().allHeaders();
        await expect(stock.getByRole('article',{name,exact:true})).toBeVisible();
      }
      expect(reads).toEqual([]);expect(posts).toHaveLength(2);
      const headers={'X-Domus-Context':setupHeaders['x-domus-context'],'X-CSRF-Token':setupHeaders['x-csrf-token'],Origin:origin};
      const catalog=await page.request.get(base+'api/v1/inventory',{headers});expect(catalog.status()).toBe(200);
      const products=(await catalog.json()).products as {product_id:string;name:string}[];
      const soap=products.find(product=>product.name==='QA metadata soap')!.product_id;
      const details=base+'api/v1/inventory/products/'+soap+'/metadata';
      const command=(revision:string,changes:Record<string,string>)=>({action:'inventory.update-product-metadata',product_id:soap,expected_revision:revision,changes});
      const protectedSave=async(key:string,revision:string,changes:Record<string,string>)=>{
        const response=await page.request.post(commands,{headers:{...headers,'Idempotency-Key':key},data:command(revision,changes)});
        expect(response.status()).toBe(200);return response.json();
      };
      if(locale==='es')await page.getByLabel('Language',{exact:true}).selectOption('es');
      const editor=stock.locator('domus-product-metadata');
      const brand=editor.getByRole('textbox',{name:text('Brand (optional)','Marca (opcional)'),exact:true});
      const description=editor.getByRole('textbox',{name:text('Description (optional)','Descripción (opcional)'),exact:true});
      const save=editor.getByRole('button',{name:text('Save changes','Guardar cambios'),exact:true});
      const refresh=editor.getByRole('button',{name:text('Refresh product details','Actualizar detalles del producto'),exact:true});
      const saveToServer=async(status=200)=>{
        const response=page.waitForResponse(item=>item.url()===commands&&item.request().method()==='POST');
        const fresh=page.waitForResponse(details);
        await activate(save);expect((await response).status()).toBe(status);
        expect((await fresh).status()).toBe(200);await expect(refresh).toBeEnabled();
      };
      const open=async(name:string)=>{
        const product=products.find(item=>item.name===name)!;
        const read=page.waitForResponse(item=>item.url()===base+'api/v1/inventory/products/'
          +product.product_id+'/metadata'&&item.request().method()==='GET');
        await activate(stock.getByRole('article',{name,exact:true})
          .getByRole('button',{name:text('Product details','Detalles del producto'),exact:true}));
        expect((await read).status()).toBe(200);
        // A retained draft is visible before its fresh read finishes. Finish that
        // read before the second writer advances the revision tested below.
        await expect(editor.locator('section')).toHaveAttribute('aria-busy','false');
        await expect(editor.getByRole('heading',{name,exact:true})).toBeVisible();
      };
      await open('QA metadata soap');await expect(brand).toHaveValue('');await expect(description).toHaveValue('');
      await expect(save).toBeDisabled();expect(reads).toEqual([details]);
      // Correctable supplementary values exceed the product limit without DOM clipping.
      await brand.fill('😀'.repeat(161));await activate(save);await expect(brand).toBeFocused();
      await expect(brand).toHaveValue('😀'.repeat(161));expect(posts).toHaveLength(2);
      for(const separator of ['\u2028','\u2029']){
        const retained='One'+separator+'Two';await brand.fill(retained);await activate(save);
        await expect(brand).toBeFocused();await expect(brand).toHaveValue(retained);expect(posts).toHaveLength(2);
      }
      await brand.fill('😀'.repeat(160));await description.fill('😀'.repeat(1001));await activate(save);
      await expect(description).toBeFocused();await expect(description).toHaveValue('😀'.repeat(1001));expect(posts).toHaveLength(2);
      await description.fill('😀'.repeat(1000));await saveToServer();await expect(save).toBeDisabled();
      expect(posts[2]).toEqual(command('0',{brand:'😀'.repeat(160),description:'😀'.repeat(1000)}));
      const literal='First\r\nSecond\t😀 <b>plain text</b>\rThird';
      // A protected API seed supplies CRLF, which native textarea entry normalizes.
      await protectedSave('qa-metadata-crlf-seed','1',{description:literal});await activate(refresh);
      await expect(description).toHaveValue(literal.replace(/\r\n?/gu,'\n'));await expect(save).toBeDisabled();
      await brand.fill('Brand only');await saveToServer();await expect(save).toBeDisabled();
      expect(posts[3]).toEqual(command('2',{brand:'Brand only'}));
      const current=await page.request.get(details,{headers});expect(current.status()).toBe(200);
      expect(await current.json()).toMatchObject({brand:'Brand only',description:literal,revision:'3'});
      await expect(editor.locator('b')).toHaveCount(0);
      await open('QA metadata tea');await brand.fill('Independent tea draft');
      await open('QA metadata soap');await brand.fill('My soap draft');
      await open('QA metadata tea');await expect(brand).toHaveValue('Independent tea draft');
      await open('QA metadata soap');await expect(brand).toHaveValue('My soap draft');
      // A real second authorized writer advances the revision; no automatic rebase.
      await protectedSave('qa-metadata-concurrent','3',{description:'Other member notes'});
      await saveToServer(409);await expect(editor.getByText(text('Current saved values','Valores guardados actuales'),{exact:true})).toBeVisible();
      await expect(brand).toHaveValue('My soap draft');await expect(save).toBeDisabled();
      expect(posts[4]).toEqual(command('3',{brand:'My soap draft'}));
      await activate(editor.getByRole('button',{name:text('Review current values','Revisar valores actuales'),exact:true}));
      await expect(description).toHaveValue('Other member notes');await expect(brand).toHaveValue('My soap draft');
      await saveToServer();await expect(save).toBeDisabled();expect(posts[5]).toEqual(command('4',{brand:'My soap draft'}));
      // Lose a successful response. A lookup, rather than another POST, recovers it.
      let originalKey='',operation='',submitted:unknown=null;
      await page.route(commands,async route=>{
        submitted=route.request().postDataJSON();originalKey=(await route.request().allHeaders())['idempotency-key'];
        const upstream=await route.fetch({maxRetries:0,maxRedirects:0});expect(upstream.status()).toBe(200);
        operation=(await upstream.json()).operation_id;await route.abort('connectionclosed');
      });
      await brand.fill('Saved reply lost');await activate(save);
      const recover=stock.getByRole('button',{name:text('Recover original request','Recuperar la solicitud original'),exact:true});
      await expect(recover).toBeEnabled();await expect(brand).toHaveValue('Saved reply lost');expect(posts).toHaveLength(7);
      await brand.fill('Later local draft');await page.unroute(commands);
      const original=base+'api/v1/inventory/requests/inventory.update-product-metadata/'+originalKey;
      // Capture the one real upstream reply before fulfilling the UI's GET;
      // Chromium can retire its CDP body even during an immediate callback.
      let recoveredBody:unknown,recoveryReads=0;
      const captureOriginal=async(route:Route)=>{
        expect(route.request().method()).toBe('GET');recoveryReads++;
        const upstream=await route.fetch({maxRetries:0,maxRedirects:0});
        expect(upstream.status()).toBe(200);recoveredBody=await upstream.json();
        await route.fulfill({response:upstream});
      };
      await page.route(original,captureOriginal);
      try{
        const recovered=page.waitForResponse(original);await activate(recover);
        expect((await recovered).status()).toBe(200);expect(recoveryReads).toBe(1);
        expect(recoveredBody).toMatchObject({operation_id:operation});
      }finally{await page.unroute(original,captureOriginal);}
      await expect(brand).toHaveValue('Later local draft');expect(posts).toHaveLength(7);
      expect(await page.evaluate(()=>sessionStorage.getItem('domus.inventory.v1'))).toBeNull();
      await expect(editor.getByText(text('Current saved values','Valores guardados actuales'),{exact:true})).toBeVisible();
      await activate(editor.getByRole('button',{name:text('Review current values','Revisar valores actuales'),exact:true}));
      await expect(save).toBeEnabled();await saveToServer();await expect(save).toBeDisabled();
      expect(posts[7]).toEqual(command('6',{brand:'Later local draft'}));
      await brand.fill('');await description.fill('');await saveToServer();await expect(save).toBeDisabled();
      expect(posts[8]).toEqual(command('7',{brand:'',description:''}));
      // An uncommitted original survives a failed current catalog read; only an
      // explicit retry with current authority may resend that exact request.
      let missingKey='';
      await page.route(commands,async route=>{
        missingKey=(await route.request().allHeaders())['idempotency-key'];
        await route.abort('connectionclosed');
      });
      await brand.fill('Deliberate retry');await activate(save);await expect(recover).toBeEnabled();
      expect(posts).toHaveLength(10);await page.unroute(commands);
      const missing=base+'api/v1/inventory/requests/inventory.update-product-metadata/'+missingKey;
      const missingResponse=page.waitForResponse(missing);await activate(recover);
      expect((await missingResponse).status()).toBe(404);
      const retry=stock.getByRole('button',{name:text('Retry the original save','Reintentar el guardado original'),exact:true});
      await expect(retry).toBeEnabled();
      const catalogURL=new URL(base+'api/v1/inventory');
      const catalogRead=(url:URL)=>url.origin===catalogURL.origin&&url.pathname===catalogURL.pathname;
      await page.route(catalogRead,route=>route.abort('connectionclosed'));
      const refreshInventory=stock.getByRole('button',{name:text('Refresh inventory','Actualizar inventario'),exact:true});
      await activate(refreshInventory);await expect(retry).toBeDisabled();
      await expect(brand).toHaveValue('Deliberate retry');expect(posts).toHaveLength(10);
      await expect(refreshInventory).toBeEnabled();await expect(recover).toBeEnabled();
      await page.unroute(catalogRead);
      const selectedRecoveryReads=reads.length;
      await activate(refresh);await expect(retry).toBeEnabled();
      expect(reads).toHaveLength(selectedRecoveryReads+1);
      await expect(brand).toHaveValue('Deliberate retry');expect(posts).toHaveLength(10);
      const retried=page.waitForResponse(item=>item.url()===commands&&item.request().method()==='POST');
      const retryFresh=page.waitForResponse(details);
      await activate(retry);const retryResponse=await retried;expect(retryResponse.status()).toBe(200);
      expect((await retryResponse.request().allHeaders())['idempotency-key']).toBe(missingKey);
      expect(posts[10]).toEqual(posts[9]);
      expect((await retryFresh).status()).toBe(200);await expect(refresh).toBeEnabled();
      await expect(save).toBeDisabled();
      await brand.fill('');await saveToServer();await expect(save).toBeDisabled();
      expect(posts[11]).toEqual(command('9',{brand:''}));
      // Refresh, restart and re-open never manufacture a no-op save or stock movement.
      await activate(refresh);await expect(save).toBeDisabled();expect(posts).toHaveLength(12);
      // The setup client can be idle at the fixture server's keep-alive boundary.
      // Isolate this one control mutation; never retry an uncertain restart.
      const restartControl=await playwright.request.newContext();
      try{
        expect((await restartControl.post(origin+'/__fixture__/operator',
          {data:{action:'restart'},maxRetries:0})).ok()).toBe(true);
      }finally{await restartControl.dispose();}
      await page.reload();
      if(mode==='standalone'){
        await page.getByRole('button',{name:/^(Sign in with Home Assistant|Iniciar sesión con Home Assistant)$/u,exact:true}).press('Enter');
        await page.getByRole('link',{name:'Continue as fixture user',exact:true}).press('Enter');
        await page.locator('vyp-ha-tabs').getByRole('link',{name:/^(Inventory|Inventario)$/u,exact:true}).press('Enter');
      }
      await expect(stock.getByRole('article',{name:'QA metadata soap',exact:true})).toBeVisible();
      await page.getByLabel(/^(Language|Idioma)$/u,{exact:true}).selectOption(locale);
      await open('QA metadata soap');await expect(brand).toHaveValue('');await expect(description).toHaveValue('');
      await expect(save).toBeDisabled();expect(posts).toHaveLength(12);
      const final=await page.request.get(details,{headers});expect(final.status()).toBe(200);
      expect(await final.json()).toMatchObject({brand:'',description:'',revision:'10'});
      // Deny only the browser's post-save details response after a real commit.
      // Backend grant revocation is covered separately by the protected HTTP cases.
      const completedBeforeDenial=text(
        'An earlier save completed before access changed. Restore access and refresh Inventory to check current details.',
        'Un guardado anterior se completó antes de cambiar el acceso. Recupera el acceso y actualiza Inventario para consultar los datos actuales.');
      await page.route(details,route=>route.fulfill({status:403,headers:{'Cache-Control':'no-store'},
        json:{state:'blocked',code:'permission_denied',message:'Product details denied.',
          action_required:'Refresh current household access.',correlation_id:'cor_metadata_denied'}}));
      await brand.fill('Saved before access changed');
      const committedBeforeDenial=page.waitForResponse(item=>item.url()===commands&&item.request().method()==='POST');
      const deniedDetails=page.waitForResponse(item=>item.url()===details&&item.status()===403);
      await activate(save);const committedResponse=await committedBeforeDenial;expect(committedResponse.status()).toBe(200);
      // Browser response bodies may retire after restart/reauthentication. Read
      // the admitted save through its durable original key without another write.
      const committedKey=committedResponse.request().headers()['idempotency-key'];
      expect(committedKey).toBeTruthy();
      const committedOriginal=await page.request.get(
        base+'api/v1/inventory/requests/inventory.update-product-metadata/'+encodeURIComponent(committedKey),{headers});
      expect(committedOriginal.status()).toBe(200);
      const committedReceipt=await committedOriginal.json();
      expect(committedReceipt).toMatchObject({state:'committed',archived_by:null,
        result:{product_id:soap,brand:'Saved before access changed',description:'',revision:'11'}});
      const committedOperation=committedReceipt.operation_id;
      expect(committedOperation).toMatch(/^domus_[A-Za-z0-9_-]+$/u);
      expect((await deniedDetails).status()).toBe(403);
      await expect(stock.getByText(completedBeforeDenial,{exact:true})).toBeVisible();
      await expect(brand).toHaveCount(0);
      await expect(stock.getByRole('article',{name:'QA metadata soap',exact:true})).toHaveCount(0);
      await expect(stock.getByText(committedOperation,{exact:true})).toHaveCount(0);
      for(const colorScheme of ['light','dark'] as const){
        await page.emulateMedia({colorScheme});
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(locale==='es'?390:1120);
        await page.screenshot({path:info.outputPath(`metadata-saved-access-denied-${colorScheme}.png`),fullPage:true});
      }
      const persistedAfterDenial=await page.request.get(details,{headers});expect(persistedAfterDenial.status()).toBe(200);
      expect(await persistedAfterDenial.json()).toMatchObject({brand:'Saved before access changed',description:'',revision:'11'});
      expect(posts).toHaveLength(13);
      await page.unroute(details);await activate(refreshInventory);await open('QA metadata soap');
      await expect(brand).toHaveValue('Saved before access changed');expect(posts).toHaveLength(13);
      await expect(stock.getByText(completedBeforeDenial,{exact:true})).toHaveCount(0);
      await brand.fill('');await saveToServer();await expect(save).toBeDisabled();
      expect(posts[13]).toEqual(command('11',{brand:''}));
      const afterDenialRecovery=await page.request.get(details,{headers});expect(afterDenialRecovery.status()).toBe(200);
      expect(await afterDenialRecovery.json()).toMatchObject({brand:'',description:'',revision:'12'});
      expect(posts).toHaveLength(14);
      const ledger=await page.request.get(base+'api/v1/inventory/products/'+soap+'/movements',{headers});
      expect(ledger.status()).toBe(200);expect((await ledger.json()).movements).toEqual([]);
      for(const colorScheme of ['light','dark'] as const){
        await page.emulateMedia({colorScheme});
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(locale==='es'?390:1120);
        await page.screenshot({path:info.outputPath(`product-metadata-${colorScheme}.png`),fullPage:true});
      }
      await info.attach('product-metadata-command-evidence',{body:JSON.stringify({posts,submitted,originalKey,operation,recoveryReads,
        literalSeed:'protected-api-crlf',postCommitDetailsDenial:'browser-response-403-simulation',
        genericCompletionVisibleWithoutPrivateReceipt:true,explicitReadRecoveryWithoutPost:true,
        selectedDetailsRefreshRecoveredCatalog:true},null,2),contentType:'application/json'});
      expect(errors).toEqual([]);expect(external).toEqual([]);
    });
  });
}
