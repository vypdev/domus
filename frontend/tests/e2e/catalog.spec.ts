import {expect, test} from '@playwright/test';
import type {Locator} from '@playwright/test';
import {inventoryMessage} from '../../src/presentation/inventory-messages';
import {message} from '../../src/presentation/messages';
import type {MessageKey} from '../../src/presentation/messages';
import type {DomusApp} from '../../src/presentation/domus-app';
import type {DomusAdministration} from '../../src/presentation/domus-administration';
import type {DomusAutomationDaily} from '../../src/presentation/domus-automation-daily';

const origin = 'http://127.0.0.1:56173';

const metadataUrl=(example:string,locale:string,deployment:string)=>origin
  +'/iframe.html?id=domus-product-metadata--'+example+'&viewMode=story&args='
  +encodeURIComponent(`language:${locale};deployment:${deployment}`);

for(const example of ['default','reader','read-only','loading','empty','unavailable','uncertain','missing-original','saved-unavailable','long-text','spanish']){
  test('product metadata catalog '+example+' preserves current access and literal fields',async({page})=>{
    const errors:string[]=[],unexpected:string[]=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{
      const target=new URL(route.request().url());
      if(target.origin!==origin||target.pathname.includes('/api/')){unexpected.push(target.pathname);return route.abort();}
      return route.continue();
    });
    for(const locale of ['en','es'])for(const deployment of ['native','standalone']){
      await page.goto(metadataUrl(example,locale,deployment));
      const editor=page.locator('domus-product-metadata');
      await expect(editor.getByRole('heading',{name:locale==='es'?'Detalles del producto':'Product details',exact:true})).toBeVisible();
      await expect(editor.getByRole('heading',{name:'Fictional soap',exact:true})).toBeVisible();
      const brand=editor.getByRole('textbox',{name:locale==='es'?'Marca (opcional)':'Brand (optional)',exact:true});
      const description=editor.getByRole('textbox',{name:locale==='es'?'Descripción (opcional)':'Description (optional)',exact:true});
      const save=editor.getByRole('button',{name:locale==='es'?'Guardar cambios':'Save changes',exact:true});
      if(['loading','unavailable','saved-unavailable'].includes(example)){
        await expect(brand).toHaveCount(0);await expect(description).toHaveCount(0);await expect(save).toHaveCount(0);
      }else{
        await expect(brand).toHaveValue(example==='empty'?'':example==='long-text'?'🧼'.repeat(160):'Fictional brand');
        await expect(description).toHaveValue(example==='empty'?'':example==='long-text'?'🧼'.repeat(1000):'Storage notes\nKeep the label: <b>plain text</b>\t🧼');
        if(['reader','read-only'].includes(example)){
          await expect(brand).toHaveJSProperty('readOnly',true);await expect(description).toHaveJSProperty('readOnly',true);
          await expect(save).toHaveCount(0);
        }else await expect(save).toBeDisabled();
      }
      if(example==='missing-original')await expect(page.locator('domus-inventory').getByRole('button',{
        name:locale==='es'?'Reintentar el guardado original':'Retry the original save',exact:true})).toBeEnabled();
      if(example==='saved-unavailable')await expect(page.locator('domus-inventory').getByText(
        locale==='es'?'Detalles del producto guardados.':'Product details saved.',{exact:true})).toBeVisible();
      await expect(editor.locator('b')).toHaveCount(0);
    }
    expect(errors).toEqual([]);expect(unexpected).toEqual([]);
  });
}

for(const locale of ['en','es'])test('product metadata catalog keyboard submits one changed field in '+locale,async({page})=>{
  await page.goto(metadataUrl('default',locale,'native'));
  const editor=page.locator('domus-product-metadata');
  const brand=editor.getByRole('textbox',{name:locale==='es'?'Marca (opcional)':'Brand (optional)',exact:true});
  await editor.evaluate(element=>{
    const state=window as unknown as {metadataIntents:unknown[]};state.metadataIntents=[];
    element.addEventListener('domus-inventory-intent',event=>state.metadataIntents.push((event as CustomEvent).detail));
  });
  await brand.fill('Fictional keyboard brand');
  const save=editor.getByRole('button',{name:locale==='es'?'Guardar cambios':'Save changes',exact:true});
  await expect(save).toBeEnabled();await save.focus();await page.keyboard.press('Enter');
  await expect.poll(()=>page.evaluate(()=>(window as unknown as {metadataIntents:unknown[]}).metadataIntents)).toEqual([
    {type:'submit',command:{action:'inventory.update-product-metadata',product_id:'fictional-soap',expected_revision:'1',changes:{brand:'Fictional keyboard brand'}}},
  ]);
});

test.describe('product metadata mobile catalog',()=>{
  test.use({hasTouch:true,viewport:{width:390,height:844}});
  for(const locale of ['en','es'])test('literal fields and touch actions remain readable in both themes in '+locale,async({page},info)=>{
    for(const colorScheme of ['light','dark'] as const){
      await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
      await page.goto(metadataUrl('long-text',locale,'standalone'));
      const editor=page.locator('domus-product-metadata');
      const brand=editor.getByRole('textbox',{name:locale==='es'?'Marca (opcional)':'Brand (optional)',exact:true});
      const description=editor.getByRole('textbox',{name:locale==='es'?'Descripción (opcional)':'Description (optional)',exact:true});
      await expect(brand).toHaveValue('🧼'.repeat(160));await expect(description).toHaveValue('🧼'.repeat(1000));
      expect(await readableContrast(editor.locator('h4'))).toBeGreaterThanOrEqual(4.5);
      expect(await readableContrast(editor.locator('vyp-ha-field [part="help"]'))).toBeGreaterThanOrEqual(4.5);
      const refresh=editor.getByRole('button',{name:locale==='es'?'Actualizar detalles del producto':'Refresh product details',exact:true});
      expect((await refresh.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await refresh.tap();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await page.screenshot({path:info.outputPath(`product-metadata-${locale}-${colorScheme}.png`),fullPage:true});
    }
  });
});

test.describe('sign-in recovery catalog', () => {
  test.use({hasTouch:true,viewport:{width:390,height:844}});
  for (const locale of ['en','es'] as const) test('localized recovery is readable and deliberate in ' + locale, async ({page}) => {
    const unexpected: string[] = [], errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const target = new URL(route.request().url());
      if (target.origin !== origin || target.pathname.includes('/api/')) {
        unexpected.push(target.pathname); await route.abort();
      } else await route.continue();
    });
    for (const colorScheme of ['light','dark'] as const) {
      await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
      await page.goto(origin + '/iframe.html?id=domus-household-entry--sign-in-recovery&viewMode=story&args='
        + encodeURIComponent('language:' + locale + ';deployment:standalone'));
      const app = page.locator('domus-app');
      await expect(app.getByRole('heading',{name:locale === 'en'
        ? 'Sign-in was not completed' : 'No se ha completado el inicio de sesión',level:1,exact:true})).toBeVisible();
      const action = app.getByRole('button',{name:locale === 'en'
        ? 'Sign in with Home Assistant' : 'Iniciar sesión con Home Assistant',exact:true});
      await expect(action).toHaveCount(1); await expect(action).toBeFocused();
      expect(await readableContrast(app.locator('#overview > .intro'))).toBeGreaterThanOrEqual(4.5);
      expect(await readableContrast(action)).toBeGreaterThanOrEqual(4.5);
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await app.evaluate(element => {
        const state = window as unknown as {recoveryIntents:unknown[]}; state.recoveryIntents = [];
        element.addEventListener('domus-intent', event => state.recoveryIntents.push((event as CustomEvent).detail));
      });
      expect(await page.evaluate(() => (window as unknown as {recoveryIntents:unknown[]}).recoveryIntents)).toEqual([]);
      if (locale === 'en') await page.keyboard.press('Enter'); else await action.tap();
      expect(await page.evaluate(() => (window as unknown as {recoveryIntents:unknown[]}).recoveryIntents)).toEqual([{type:'sign_in'}]);
      await page.screenshot({path:'test-results/sign-in-recovery-' + locale + '-390-' + colorScheme + '.png',fullPage:true});
    }
    expect(unexpected).toEqual([]); expect(errors).toEqual([]);
  });
});

async function readableContrast(locator:Locator):Promise<number>{
  const colors=await locator.evaluate(element=>{
    const foreground=getComputedStyle(element).color;let current:Element|null=element,background='';
    while(current!==null){
      const style=getComputedStyle(current);
      if(style.backgroundColor!=='rgba(0, 0, 0, 0)'&&style.backgroundColor!=='transparent'){background=style.backgroundColor;break;}
      const root=current.getRootNode();current=(current as HTMLElement).assignedSlot??current.parentElement??(root instanceof ShadowRoot?root.host:null);
    }
    return{foreground,background};
  });
  const luminance=(rgb:string)=>{const channels=rgb.match(/[\d.]+/gu)!.slice(0,3).map(Number).map(value=>{
    const v=value/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;};
  const fore=luminance(colors.foreground),back=luminance(colors.background);
  return(Math.max(fore,back)+.05)/(Math.min(fore,back)+.05);
}
const shoppingUrl = (example:string,locale:string,deployment:string) => origin
  + '/iframe.html?id=domus-manual-shopping-annotations--'+example+'&viewMode=story&args='
  + encodeURIComponent(`language:${locale};deployment:${deployment}`);

for (const example of ['default','reader','read-only','uncertain','rejected','long-note','empty','spanish']) {
  test('shopping catalog '+example+' preserves separate annotated requests in both entry modes',async ({page}) => {
    const errors:string[]=[],unexpected:string[]=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',async route=>{
      const request=new URL(route.request().url());
      if(request.origin!==origin||request.pathname.includes('/api/')){unexpected.push(request.pathname);await route.abort();}
      else await route.continue();
    });
    for(const [locale,deployment] of [['en','native'],['en','standalone'],['es','native'],['es','standalone']] as const){
      await page.goto(shoppingUrl(example,locale,deployment));
      const shared=page.locator('domus-shopping-list');
      await expect(shared.getByRole('heading',{name:locale==='es'?'Lista compartida de compras':'Shared shopping list',exact:true})).toBeVisible();
      const priority=shared.getByRole('combobox',{name:locale==='es'?'Prioridad':'Priority',exact:true});
      const note=shared.getByRole('textbox',{name:locale==='es'?'Nota (opcional)':'Note (optional)',exact:true});
      if(['reader','read-only'].includes(example)){await expect(priority).toHaveCount(0);await expect(note).toHaveCount(0);}
      else if(example==='uncertain'){await expect(priority).toBeDisabled();await expect(note).toBeDisabled();}
      else{await expect(priority).toBeEnabled();await expect(note).toBeEnabled();}
      if(!['reader','read-only'].includes(example)){
        const noteFont=await note.evaluate(element=>getComputedStyle(element).fontFamily);
        for(const selector of ['#shopping-extra-priority','#shopping-extra-unit']) {
          const labelFont=await shared.locator(selector+' [part="label"]').evaluate(element=>getComputedStyle(element).fontFamily);
          expect(labelFont).toMatch(/system-ui|sans-serif/u);
          expect(labelFont).toBe(noteFont);
        }
      }
      if(example==='empty')await expect(shared.locator('.manual-annotation')).toHaveCount(0);
      else{
        await expect(shared.locator('.manual-annotation')).toHaveCount(3);
        await expect(shared.getByText(locale==='es'?'Cantidad solicitada':'Requested quantity',{exact:true})).toHaveCount(3);
        for(const label of locale==='es'?['Prioridad: Urgente','Prioridad: Alta','Prioridad: Baja']:['Priority: Urgent','Priority: High','Priority: Low'])
          await expect(shared.getByText(label,{exact:true})).toBeVisible();
        const notes=await shared.locator('.manual-note').allTextContents();
        expect(notes[1]).toBe('Breakfast tea\nLoose leaves 😀');
        expect(notes[2]).toBe('Keep this separate from the breakfast request.');
        await expect(shared.locator('.manual-note b')).toHaveCount(0);
        if(example==='long-note')expect(Array.from(notes[0]).length).toBe(1000);
        else expect(notes[0]).toContain('<b>Tea</b>');
      }
      if(example==='rejected')await expect(page.locator('domus-shopping-workspace').getByText(locale==='es'
        ?'Tus permisos actuales no permiten añadir solicitudes de compra. Pide a una persona administradora del hogar que revise tu acceso.'
        :'Your current permissions do not allow adding shopping requests. Ask a household administrator to review your access.',{exact:true})).toBeVisible();
    }
    expect(errors).toEqual([]);expect(unexpected).toEqual([]);
  });
}

test('shopping catalog keyboard selection submits the exact priority and entered quantity',async ({page})=>{
  await page.goto(shoppingUrl('default','en','native'));
  const shared=page.locator('domus-shopping-list');
  await shared.evaluate(element=>{
    const state=window as unknown as {shoppingIntents:unknown[]};state.shoppingIntents=[];
    element.addEventListener('domus-inventory-intent',event=>state.shoppingIntents.push((event as CustomEvent).detail));
  });
  await shared.getByRole('textbox',{name:'Extra item name',exact:true}).fill('Fictional keyboard tea');
  await shared.getByRole('textbox',{name:/^Extra quantity/u}).fill('2');
  const note=shared.getByRole('textbox',{name:'Note (optional)',exact:true});
  await note.pressSequentially('First');await note.press('Enter');await note.pressSequentially('Second');
  await page.keyboard.insertText('\t😀');await expect(note).toHaveValue('First\nSecond\t😀');
  expect(await page.evaluate(()=>(window as unknown as {shoppingIntents:unknown[]}).shoppingIntents)).toEqual([]);
  const priority=shared.getByRole('combobox',{name:'Priority',exact:true});
  await priority.focus();await page.keyboard.press('End');await page.keyboard.press('Enter');
  await expect(priority).toContainText('Urgent');
  const save=shared.getByRole('button',{name:'Add manual extra',exact:true});
  await save.focus();await page.keyboard.press('Enter');
  await expect.poll(()=>page.evaluate(()=>(window as unknown as {shoppingIntents:unknown[]}).shoppingIntents)).toEqual([
    {type:'submit',command:{action:'shopping.add-extra',product_id:null,name:'Fictional keyboard tea',quantity:'2',base_unit:'piece',note:'First\nSecond\t😀',priority:'urgent'}},
  ]);
});

test.describe('shopping mobile catalog',()=>{
  test.use({hasTouch:true,viewport:{width:390,height:844}});
  for(const locale of ['en','es'])test('shopping touch, literal notes and readable themes in '+locale,async ({page})=>{
    for(const colorScheme of ['light','dark'] as const){
      await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
      await page.goto(shoppingUrl('default',locale,'standalone'));
      const shared=page.locator('domus-shopping-list');
      const priority=shared.getByRole('combobox',{name:locale==='es'?'Prioridad':'Priority',exact:true});
      await priority.tap();await shared.getByRole('option',{name:locale==='es'?'Alta':'High',exact:true}).tap();
      await expect(priority).toContainText(locale==='es'?'Alta':'High');
      const bounds=await priority.boundingBox();expect(bounds!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      expect(await readableContrast(shared.locator('.manual-note').first())).toBeGreaterThanOrEqual(4.5);
      await shared.evaluate(element=>{
        const state=window as unknown as {shoppingIntents:unknown[]};state.shoppingIntents=[];
        element.addEventListener('domus-inventory-intent',event=>state.shoppingIntents.push((event as CustomEvent).detail));
      });
      await shared.getByRole('textbox',{name:locale==='es'?'Nombre del extra':'Extra item name',exact:true}).fill('Fictional touch tea');
      await shared.getByRole('textbox',{name:new RegExp('^'+(locale==='es'?'Cantidad del extra':'Extra quantity'),'u')}).fill('1');
      const note=shared.getByRole('textbox',{name:locale==='es'?'Nota (opcional)':'Note (optional)',exact:true});
      await note.tap();await note.fill('😀'.repeat(1001));
      const save=shared.getByRole('button',{name:locale==='es'?'Añadir extra manual':'Add manual extra',exact:true});
      const field=shared.locator('vyp-ha-textarea');
      const error=field.getByText(inventoryMessage('invalid_shopping_note',locale==='es'?'es':'en'),{exact:true});
      // Validation must be visible before the touch starts, keeping its target stable.
      await expect(error).toBeVisible();
      await save.tap();await expect(note).toHaveValue('😀'.repeat(1001));await expect(note).toBeFocused();
      await expect(error).toBeVisible();expect(await readableContrast(error)).toBeGreaterThanOrEqual(4.5);
      expect(await readableContrast(note)).toBeGreaterThanOrEqual(4.5);
      expect(await readableContrast(field.locator('[part="help"]'))).toBeGreaterThanOrEqual(4.5);
      expect(await page.evaluate(()=>(window as unknown as {shoppingIntents:unknown[]}).shoppingIntents)).toEqual([]);
      await page.screenshot({path:`test-results/shopping-note-error-${locale}-390-${colorScheme}.png`,fullPage:true});
      await note.fill('Touch\n\t😀');await note.press('Enter');await expect(error).toHaveCount(0);
      await save.tap();
      await expect.poll(()=>page.evaluate(()=>(window as unknown as {shoppingIntents:unknown[]}).shoppingIntents)).toEqual([
        {type:'submit',command:{action:'shopping.add-extra',product_id:null,name:'Fictional touch tea',quantity:'1',base_unit:'piece',note:'Touch\n\t😀\n',priority:'high'}},
      ]);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await page.screenshot({path:`test-results/shopping-${locale}-390-${colorScheme}.png`,fullPage:true});
    }
  });
});

const dailyUrl = (example: string, locale: string, deployment: string) => origin
  + '/iframe.html?id=domus-daily-automations--' + example + '&viewMode=story&args='
  + encodeURIComponent(`language:${locale};deployment:${deployment}`);

for (const example of ['review', 'enabled', 'timing-changed', 'timing-unavailable', 'no-task-create', 'uncertain', 'history', 'spanish']) {
  test('daily catalog ' + example + ' preserves localized rule authority in both entry modes', async ({page}) => {
    const errors: string[] = [], unexpected: string[] = [];
    page.on('pageerror', error => {errors.push(error.message);});
    await page.route('**/*', async route => {
      const request = new URL(route.request().url());
      if (request.origin !== origin || request.pathname.includes('/api/')) {
        unexpected.push(route.request().url()); await route.abort();
      } else await route.continue();
    });
    for (const [locale, mode] of [['en', 'native'], ['es', 'native'], ['en', 'standalone'], ['es', 'standalone']]) {
      await page.goto(dailyUrl(example, locale, mode));
      const app = page.locator('domus-app');
      await expect(app).toHaveAttribute('lang', locale);
      await expect(page.getByText('Fictional daily automation state.', {exact: false})).toBeVisible();
      await expect(app.getByRole('heading', {level: 2, name: example === 'history'
        ? locale === 'es' ? 'Historial de ejecuciones diarias' : 'Daily run history'
        : locale === 'es' ? 'Automatización diaria' : 'Daily automation', exact: true})).toBeVisible();
      if (example === 'timing-unavailable' || example === 'no-task-create')
        await expect(app.getByRole('button', {name: locale === 'es' ? 'Deshabilitar automatización diaria' : 'Disable daily automation', exact: true})).toBeEnabled();
      if (example === 'uncertain')
        await expect(app.getByRole('button', {name: locale === 'es' ? 'Consultar solicitud diaria original' : 'Check original daily request', exact: true})).toBeEnabled();
      if (example === 'history') {
        const facts = await app.evaluate(element => {
          const component = element as DomusApp;
          return {items: component.automationDailyHistory!.items, serverTime: component.view!.session!.serverTime};
        });
        expect(new Set(facts.items.map(item => item.requestedLocal.slice(0, 10))).size).toBe(facts.items.length);
        expect(new Set(facts.items.map(item => item.key)).size).toBe(facts.items.length);
        expect(facts.items).toEqual([...facts.items].sort((left, right) =>
          right.admittedAt - left.admittedAt || right.key.localeCompare(left.key)));
        for (const item of facts.items) {
          expect(item.scheduledAt).toBeLessThanOrEqual(item.admittedAt);
          expect(item.admittedAt).toBeLessThanOrEqual(facts.serverTime);
          if (item.finishedAt !== null) {
            expect(item.finishedAt).toBeGreaterThanOrEqual(item.admittedAt);
            expect(item.finishedAt).toBeLessThanOrEqual(facts.serverTime);
          }
        }
        await expect(app.getByText(locale === 'es' ? 'Esta admisión histórica no es trabajo pendiente actual.'
          : 'This historical admission is not current queued work.', {exact: true})).toBeVisible();
        await expect(app.getByRole('link', {name: locale === 'es' ? 'Abrir tarea creada' : 'Open created task', exact: true})).toHaveCount(1);
      }
    }
    expect(errors).toEqual([]); expect(unexpected).toEqual([]);
  });
}

test('daily catalog keyboard confirmation restores focus and emits only the explicit user intent', async ({page}) => {
  await page.goto(dailyUrl('review', 'en', 'native'));
  const widget = page.locator('domus-automation-daily');
  await widget.evaluate(element => {
    const state = window as unknown as {dailyIntents: string[]}; state.dailyIntents = [];
    element.addEventListener('domus-automation-daily-intent', event => state.dailyIntents.push((event as CustomEvent<string>).detail));
  });
  const enable = widget.getByRole('button', {name: 'Enable this daily revision', exact: true});
  await enable.focus(); await page.keyboard.press('Enter');
  await widget.evaluate(element => {
    const component = element as DomusAutomationDaily, view = component.view!, review = view.review!;
    component.view = {...view, confirmation: {kind: 'enable', ruleId: review.ruleId, ruleRevision: review.ruleRevision,
      controlRevision: review.controlRevision, scheduleRevision: review.scheduleRevision, reviewed: review.proposedTimes[0]}};
  });
  await expect(widget.getByRole('heading', {name: 'Confirm daily automation', exact: true})).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(widget.getByRole('button', {name: 'Confirm', exact: true})).toBeFocused();
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  await widget.evaluate(element => {const component = element as DomusAutomationDaily;
    component.view = {...component.view!, confirmation: null};});
  await expect(enable).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as {dailyIntents: string[]}).dailyIntents)).toEqual(['enable', 'cancel']);
});

test.describe('daily mobile catalog', () => {
  test.use({hasTouch: true, viewport: {width: 390, height: 844}});
  for (const locale of ['en', 'es']) test('daily touch, focus and contrast in ' + locale, async ({page}) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({colorScheme, reducedMotion: 'reduce'});
      await page.goto(dailyUrl('review', locale, 'standalone'));
      const widget = page.locator('domus-automation-daily');
      const enable = widget.getByRole('button', {name: locale === 'es' ? 'Habilitar esta revisión diaria' : 'Enable this daily revision', exact: true});
      await expect(enable).toBeVisible();
      await widget.getByText(locale === 'es' ? 'Próximas cinco fechas' : 'Next five times', {exact: true}).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      const colors = await widget.evaluate(element => {
        const button = element.shadowRoot!.querySelector('vyp-ha-button')!;
        const surface = button.shadowRoot!.querySelector('[part="surface"]')!;
        const style = getComputedStyle(surface);
        return {foreground: style.color, background: style.backgroundColor};
      });
      const luminance = (rgb: string) => {
        const values = rgb.match(/[\d.]+/gu)!.slice(0, 3).map(Number).map(value => {
          const v = value / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
        });
        return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
      };
      const fore = luminance(colors.foreground), back = luminance(colors.background);
      expect((Math.max(fore, back) + .05) / (Math.min(fore, back) + .05)).toBeGreaterThanOrEqual(4.5);
      await widget.evaluate(element => {const state = window as unknown as {dailyTap: string | null}; state.dailyTap = null;
        element.addEventListener('domus-automation-daily-intent', event => {state.dailyTap = (event as CustomEvent<string>).detail;});});
      await enable.tap();
      expect(await page.evaluate(() => (window as unknown as {dailyTap: string | null}).dailyTap)).toBe('enable');
      await page.screenshot({path: `test-results/daily-${locale}-390-${colorScheme}.png`, fullPage: true});
    }
  });
});
test.beforeAll(async ({browser}) => {console.info('Catalog Chromium version: ' + browser.version());});
const examples: readonly [string, MessageKey][] = [
  ['loading', 'loading'], ['setup', 'state_unconfigured'], ['joining', 'state_not_enrolled'],
  ['pending', 'state_pending'], ['active', 'state_active'], ['suspended', 'state_suspended'],
  ['archived', 'state_archived'], ['denied', 'state_unconfigured'], ['unavailable', 'state_unavailable'],
  ['read-only', 'state_active'], ['invalid', 'state_unconfigured'], ['uncertain', 'state_active'],
  ['historical', 'state_active'], ['spanish', 'state_unconfigured'],
];
function url(example: string, locale: string, deployment: string) {
  return origin + '/iframe.html?id=domus-household-entry--' + example
    + '&viewMode=story&args=' + encodeURIComponent(`language:${locale};deployment:${deployment}`);
}

for (const [example, key] of examples) {
  test(`built ${example} renders both languages/deployments without server or foreign requests`, async ({page}) => {
    const errors: string[] = [], foreign: string[] = [];
    page.on('pageerror', error => {errors.push(error.message);});
    await page.route('**/*', async route => {
      if (new URL(route.request().url()).origin !== origin) {foreign.push(route.request().url()); await route.abort();}
      else await route.continue();
    });
    for (const [locale, deployment] of [['en', 'native'], ['en', 'standalone'], ['es', 'native'], ['es', 'standalone']] as const) {
      await page.goto(url(example, locale, deployment));
      const app = page.locator('domus-app');
      await expect(app.getByRole('heading', {level: 1})).toHaveText(message(key, locale));
      await expect(app).toHaveAttribute('lang', locale);
      await expect(page.getByText('Fictional interface state.', {exact: false})).toBeVisible();
      if (example === 'pending') await expect(app.getByText(message('body_pending', locale), {exact: true})).toBeVisible();
      if (example === 'historical') await expect(app.getByText(message('historicalBody', locale), {exact: true})).toBeVisible();
      if (example === 'setup' && locale === 'en' && deployment === 'native') await page.screenshot({path: 'test-results/setup-en.png', fullPage: true});
      if (example === 'historical' && locale === 'es' && deployment === 'standalone') await page.screenshot({path: 'test-results/historical-es.png', fullPage: true});
    }
    expect(errors).toEqual([]); expect(foreign).toEqual([]);
  });
}

test('the built form supports actual keyboard submission and retains its draft across locale change', async ({page}) => {
  await page.goto(url('setup', 'en', 'native'));
  await page.locator('domus-app').evaluate(element => {
    const state = window as unknown as {capturedIntents: unknown[]}; state.capturedIntents = [];
    element.addEventListener('domus-intent', event => {state.capturedIntents.push((event as CustomEvent).detail);});
  });
  const app = page.locator('domus-app');
  await app.getByLabel('Household name', {exact: true}).fill('  Maple House  ');
  await app.getByLabel('Timezone', {exact: true}).fill('Europe/Madrid');
  await page.keyboard.press('Tab'); await expect(app.getByRole('button', {name: 'Create household', exact: true})).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => (window as unknown as {capturedIntents: unknown[]}).capturedIntents))
    .toEqual([{type: 'setup', name: '  Maple House  ', timeZone: 'Europe/Madrid'}]);
  await app.getByLabel('Language', {exact: true}).selectOption('es');
  await expect(app.getByRole('heading', {level: 1})).toHaveText('Configura tu hogar');
  await expect(app.getByLabel('Nombre del hogar', {exact: true})).toHaveValue('  Maple House  ');
  await expect(app.getByLabel('Zona horaria', {exact: true})).toHaveValue('Europe/Madrid');
});
test('the built validation state provides actual focus and associated accessible errors', async ({page}) => {
  await page.goto(url('invalid', 'es', 'standalone'));
  const app = page.locator('domus-app'), input = app.getByLabel('Nombre del hogar', {exact: true});
  await expect(input).toBeFocused(); await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toHaveAttribute('aria-describedby', 'name-help name-error');
  await expect(app.locator('#name-error')).toBeVisible();
});
test('the built view clears a rapid private edit before rendering a different verified account', async ({page}) => {
  await page.goto(url('setup', 'en', 'standalone'));
  const app = page.locator('domus-app'); await expect(app.getByLabel('Household name', {exact: true})).toBeVisible();
  await app.evaluate(element => {
    const component = element as DomusApp, current = component.view!;
    const name = component.shadowRoot!.querySelector<HTMLInputElement>('#name')!;
    const zone = component.shadowRoot!.querySelector<HTMLInputElement>('#time_zone')!;
    name.value = 'Private prior household'; name.dispatchEvent(new InputEvent('input', {bubbles: true}));
    zone.value = 'Europe/Madrid'; zone.dispatchEvent(new InputEvent('input', {bubbles: true}));
    component.view = {...current, session: {...current.session!, context: {...current.session!.context, subject: 'b'.repeat(32)}}};
  });
  await expect(app.getByLabel('Household name', {exact: true})).toHaveValue('');
  await expect(app.getByLabel('Timezone', {exact: true})).toHaveValue('');
});
test('the built interface fits 360 pixels with light/dark contrast and reduced-motion preferences', async ({page}) => {
  await page.setViewportSize({width: 360, height: 800});
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({colorScheme, reducedMotion: 'reduce'});
    await page.goto(url('setup', 'es', 'native'));
    const app = page.locator('domus-app');
    await expect(app.getByRole('button', {name: 'Crear hogar', exact: true})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const contrast = await app.locator('button.primary').evaluate(button => {
      const style = getComputedStyle(button);
      function luminance(rgb: string): number {
        const values = rgb.match(/[\d.]+/gu)!.slice(0, 3).map(Number).map(value => {
          const v = value / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
      }
      const a = luminance(style.color), b = luminance(style.backgroundColor);
      return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({path: `test-results/setup-es-360-${colorScheme}.png`, fullPage: true});
  }
});

const administrationUrl=(example:string,locale:string,deployment:string)=>origin+'/iframe.html?id=domus-household-administration--'+example
  +'&viewMode=story&args='+encodeURIComponent(`language:${locale};deployment:${deployment}`);
for(const example of ['active','read-only','sources-unavailable','uncertain','historical','maximum-labels'])test('HADB-03: built administration '+example+' is localized in both deployments without external requests',async({page})=>{
  const errors:string[]=[],foreign:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{if(new URL(route.request().url()).origin!==origin){foreign.push(route.request().url());await route.abort();}else await route.continue();});
  for(const [locale,deployment] of [['en','native'],['en','standalone'],['es','native'],['es','standalone']]) {
    await page.goto(administrationUrl(example,locale,deployment));const widget=page.locator('domus-administration');
    await expect(widget.getByRole('heading',{name:locale==='es'?'Administración del hogar':'Household administration',exact:true})).toBeVisible();
    await expect(widget).toHaveAttribute('lang',locale);await expect(page.getByText('Fictional administration state.',{exact:false})).toBeVisible();
    const preferencesButton=widget.getByRole('button',{name:locale==='es'?'Editar preferencias':'Edit preferences',exact:true});
    if(example==='read-only'||example==='uncertain')await expect(preferencesButton).toBeDisabled();
    else await expect(preferencesButton).toBeEnabled();
    if(example==='historical')await expect(widget.getByText(locale==='es'?'Esta operación se procesó antes de la restauración. Su efecto no está presente en el estado actual.':'This operation was processed before restoration. Its effect is absent from current state.',{exact:true})).toBeVisible();
    if(example==='sources-unavailable')await expect(widget.getByText(locale==='es'?'Nombre de Home Assistant: Acceso al nombre de HA denegado':'Home Assistant name: HA name access denied',{exact:true})).toBeVisible();
  }
  expect(foreign).toEqual([]);expect(errors).toEqual([]);
});
test('HADB-03: built administration supports keyboard review, focus, locale retention and one exact immutable intent',async({page})=>{
  await page.goto(administrationUrl('active','en','native'));const widget=page.locator('domus-administration');
  await widget.evaluate(element=>{const current=window as unknown as {administrationIntents:unknown[]};current.administrationIntents=[];
    element.addEventListener('domus-administration-intent',event=>current.administrationIntents.push((event as CustomEvent).detail));});
  await widget.getByRole('button',{name:'Edit own alias',exact:true}).click();await expect(widget.getByLabel('Use Home Assistant name',{exact:true})).toBeFocused();
  await page.keyboard.press('Space');await page.keyboard.press('Tab');await expect(widget.getByRole('textbox',{name:'Domus alias',exact:true})).toBeFocused();
  const alias='<img src=x onerror=alert(1)> & Maple';await page.keyboard.insertText(alias);await page.keyboard.press('Tab');await page.keyboard.press('Enter');
  await expect(widget.getByRole('heading',{name:'Confirm this household change',exact:true})).toBeFocused();await expect(widget.locator('img,script')).toHaveCount(0);
  await widget.evaluate(element=>{(element as HTMLElement & {language:string}).language='es';});
  await expect(widget.getByRole('heading',{name:'Confirma este cambio del hogar',exact:true})).toBeVisible();
  await page.keyboard.press('Tab');await expect(widget.getByRole('button',{name:'Guardar cambios',exact:true})).toBeFocused();await page.keyboard.press('Enter');
  const intents=await page.evaluate(()=>(window as unknown as {administrationIntents:unknown[]}).administrationIntents);
  expect(intents).toEqual([{type:'submit',command:{action:'member.presentation.update',memberId:'fictional-owner',payload:{expected_revision:'11',alias}}}]);
  await expect(widget.getByRole('button',{name:'Guardar cambios',exact:true})).toBeDisabled();
});
test('HADB-03: built administration forms fit 360 pixels in both themes with reduced motion and readable action contrast',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  for(const colorScheme of ['light','dark'] as const) {
    await page.emulateMedia({colorScheme,reducedMotion:'reduce'});await page.goto(administrationUrl('active','es','standalone'));const widget=page.locator('domus-administration');
    for(const name of ['Editar hogar','Editar preferencias','Editar reglas de acceso','Gestionar participante: Fictional pending participant'])
      await widget.getByRole('button',{name,exact:true}).click();
    await expect(widget.getByLabel('Nuevo nombre del hogar',{exact:true})).toHaveValue('Maple House');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const contrast=await widget.locator('button.primary').first().evaluate(button=>{
      const style=getComputedStyle(button);const luminance=(rgb:string)=>{
        const v=rgb.match(/[\d.]+/gu)!.slice(0,3).map(Number).map(value=>{const x=value/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});
        return v[0]*.2126+v[1]*.7152+v[2]*.0722;};
      const a=luminance(style.color),b=luminance(style.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    });expect(contrast).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({path:`test-results/administration-es-360-${colorScheme}.png`,fullPage:true});
  }
});
test('household-admin-C58: built keyboard validation associates errors and restores field focus after review and back',async({page})=>{
  for(const locale of ['en','es']) {
    const names=locale==='en'?{edit:'Edit own alias',clear:'Use Home Assistant name',alias:'Domus alias',review:'Review changes',back:'Back to editing',heading:'Confirm this household change'}
      :{edit:'Editar mi alias',clear:'Usar el nombre de Home Assistant',alias:'Alias de Domus',review:'Revisar cambios',back:'Volver a editar',heading:'Confirma este cambio del hogar'};
    await page.goto(administrationUrl('active',locale,'native'));const widget=page.locator('domus-administration');
    await widget.getByRole('button',{name:names.edit,exact:true}).click();await page.keyboard.press('Space');await page.keyboard.press('Tab');await page.keyboard.press('Tab');
    await expect(widget.getByRole('button',{name:names.review,exact:true})).toBeFocused();await page.keyboard.press('Enter');
    await expect(widget.getByRole('checkbox',{name:names.clear,exact:true})).toBeFocused();const error=widget.getByRole('alert');await expect(error).toBeVisible();
    const id=await error.getAttribute('id');expect(id).not.toBeNull();await expect(widget.getByRole('textbox',{name:names.alias,exact:true})).toHaveAttribute('aria-describedby',id!);
    await page.keyboard.press('Tab');await page.keyboard.insertText('Keyboard draft');await page.keyboard.press('Tab');await page.keyboard.press('Enter');
    await expect(widget.getByRole('heading',{name:names.heading,exact:true})).toBeFocused();await page.keyboard.press('Tab');await page.keyboard.press('Tab');
    await expect(widget.getByRole('button',{name:names.back,exact:true})).toBeFocused();await page.keyboard.press('Enter');
    await expect(widget.getByRole('checkbox',{name:names.clear,exact:true})).toBeFocused();await expect(widget.getByRole('textbox',{name:names.alias,exact:true})).toHaveValue('Keyboard draft');
    await expect(widget.getByRole('textbox',{name:names.alias,exact:true})).not.toHaveAttribute('aria-describedby');
  }
});


test('household-browser-C02: built drafts and detached saves retire when the verified household changes',async({page})=>{
  for(const locale of ['en','es']) {
    const labels=locale==='en'?{edit:'Edit household',name:'New household name',review:'Review changes',save:'Save changes'}
      :{edit:'Editar hogar',name:'Nuevo nombre del hogar',review:'Revisar cambios',save:'Guardar cambios'};
    await page.goto(administrationUrl('active',locale,'native'));const widget=page.locator('domus-administration');
    await widget.getByRole('button',{name:labels.edit,exact:true}).click();await widget.getByRole('textbox',{name:labels.name,exact:true}).fill('Former household intent');
    await widget.getByRole('button',{name:labels.review,exact:true}).click();
    const intents=await widget.evaluate(async(element,saveLabel)=>{
      const component=element as DomusAdministration,current=component.view!,intents:unknown[]=[];
      component.addEventListener('domus-administration-intent',event=>intents.push((event as CustomEvent).detail));
      const detached=[...component.shadowRoot!.querySelectorAll('button')].find(button=>button.textContent?.trim()===saveLabel)!;
      component.view={...current,capabilities:{...current.capabilities!,householdId:'replacement-home'},
        household:{...current.household!,householdId:'replacement-home',name:'Replacement household'},
        policy:{...current.policy!,householdId:'replacement-home'}};
      detached.dispatchEvent(new MouseEvent('click'));await component.updateComplete;detached.dispatchEvent(new MouseEvent('click'));await component.updateComplete;
      return intents;
    },labels.save);
    expect(intents).toEqual([]);await expect(widget.locator('form')).toHaveCount(0);
    await expect(widget.getByText('Former household intent',{exact:true})).toHaveCount(0);
    await widget.getByRole('button',{name:labels.edit,exact:true}).click();await expect(widget.getByRole('textbox',{name:labels.name,exact:true})).toHaveValue('Replacement household');
  }
});

for(const locale of ['en','es'] as const)for(const deployment of ['native','standalone'] as const)for(const colorScheme of ['light','dark'] as const)
test(`household-admin-C57: maximum Unicode roster remains readable and keeps its selected member at 360px in ${locale}/${deployment}/${colorScheme}`,async({page})=>{
  const errors:string[]=[],foreign:string[]=[],mutations:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(/^(POST|PUT|PATCH|DELETE)$/u.test(request.method()))mutations.push(request.url());});
  await page.route('**/*',async route=>{if(new URL(route.request().url()).origin!==origin){foreign.push(route.request().url());await route.abort();}else await route.continue();});
  await page.setViewportSize({width:360,height:900});await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
  await page.goto(administrationUrl('maximum-labels',locale,deployment));const widget=page.locator('domus-administration');
  await expect(widget.locator('ul.people>li')).toHaveCount(256);
  const fixture=await widget.evaluate(element=>{
    const component=element as DomusAdministration,members=component.view!.roster!.members,encoder=new TextEncoder();
    const state=window as unknown as {unicodeIntents:unknown[]};state.unicodeIntents=[];
    component.addEventListener('domus-administration-intent',event=>state.unicodeIntents.push((event as CustomEvent).detail));
    const aliases=members.filter(row=>row.presentation.alias!==null);
    return {names:members.map(row=>Array.from(row.metadata.name!).length),nameBytes:members.map(row=>encoder.encode(row.metadata.name!).byteLength),
      aliases:aliases.map(row=>Array.from(row.presentation.alias!).length),aliasBytes:aliases.map(row=>encoder.encode(row.presentation.alias!).byteLength)};
  });
  expect(fixture.names).toEqual(Array.from({length:256},()=>256));expect(fixture.nameBytes).toEqual(Array.from({length:256},()=>1024));
  expect(fixture.aliases).toEqual(Array.from({length:128},()=>80));expect(fixture.aliasBytes).toEqual(Array.from({length:128},()=>320));
  const rows=widget.locator('ul.people>li');await expect(rows).toHaveCount(256);
  const geometry=await rows.evaluateAll(items=>{
    const offenders:string[]=[];let textLines=0,buttons=0;
    items.forEach((item,index)=>{
      const bounds=item.getBoundingClientRect();if(bounds.left<0||bounds.right>360)offenders.push('row:'+index);
      const walker=document.createTreeWalker(item,NodeFilter.SHOW_TEXT);let text:Node|null;
      while((text=walker.nextNode())!==null)if(text.textContent?.trim()){
        const range=document.createRange();range.selectNodeContents(text);
        for(const line of range.getClientRects()){textLines++;if(line.left<bounds.left-1||line.right>bounds.right+1)offenders.push('text:'+index);}
      }
      for(const control of item.querySelectorAll('strong,p,button')){
        const style=getComputedStyle(control);
        if(style.display==='none'||style.visibility!=='visible'||style.overflowX==='hidden'||style.overflowX==='clip'||style.textOverflow==='ellipsis')offenders.push('hidden:'+index);
        if(control instanceof HTMLButtonElement){buttons++;if(control.getBoundingClientRect().height<44||control.disabled)offenders.push('action:'+index);}
      }
    });
    return {offenderCount:offenders.length,examples:offenders.slice(0,8),textLines,buttons};
  });
  expect(geometry).toMatchObject({offenderCount:0,examples:[],buttons:511});expect(geometry.textLines).toBeGreaterThan(256);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const names=locale==='en'?{manage:'Manage participant',alias:'Change alias',cancel:'Cancel',field:'Domus alias',review:'Review changes',save:'Save changes',status:'Stored profile: Restricted · Active'}
    :{manage:'Gestionar participante',alias:'Cambiar alias',cancel:'Cancelar',field:'Alias de Domus',review:'Revisar cambios',save:'Guardar cambios',status:'Perfil guardado: Restringido · Activo'};
  const selectedAlias='🏡'.repeat(78)+'😏😏',selectedName='😀'.repeat(254)+'😏😏',memberId='fictional-roster-255';
  const manage=widget.getByRole('button',{name:names.manage+': '+selectedAlias,exact:true});
  const selected=rows.filter({has:page.getByRole('button',{name:names.manage+': '+selectedAlias,exact:true})});
  await expect(selected.getByText(selectedAlias,{exact:true})).toBeVisible();await expect(selected.getByText(names.status,{exact:true})).toBeVisible();
  await expect(selected.locator('p.source')).toContainText(selectedName);await expect(manage).toBeEnabled();
  if(locale==='es'&&deployment==='standalone')await selected.screenshot({path:`test-results/unicode-roster-${colorScheme}.png`});
  await manage.click();const editor=widget.getByRole('region',{name:names.manage,exact:true});
  await expect(editor.getByText(selectedAlias,{exact:true})).toBeVisible();await expect(editor.getByText(memberId,{exact:true})).toBeVisible();
  await editor.getByRole('button',{name:names.cancel,exact:true}).click();await expect(manage).toBeFocused();
  await widget.getByRole('button',{name:names.alias+': '+selectedAlias,exact:true}).click();
  const replacement='🚀'+Array.from(selectedAlias).slice(1).join(''),field=widget.getByRole('textbox',{name:names.field,exact:true});
  await expect(field).toHaveValue(selectedAlias);await field.fill(replacement);await expect(field).toHaveValue(replacement);
  await widget.evaluate(async element=>{const component=element as DomusAdministration,view=component.view!;component.view={...view,roster:{...view.roster!,members:[...view.roster!.members].reverse()}};await component.updateComplete;});
  await expect(rows.first().getByText(selectedAlias,{exact:true})).toBeVisible();await expect(field).toHaveValue(replacement);
  await widget.getByRole('button',{name:names.review,exact:true}).click();
  await expect(widget.locator('section.card').filter({has:page.getByRole('button',{name:names.save,exact:true})}).getByText(memberId,{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if(locale==='es'&&deployment==='standalone')await widget.locator('section.card').filter({has:page.getByRole('button',{name:names.save,exact:true})}).screenshot({path:`test-results/unicode-selected-${colorScheme}.png`});
  await widget.getByRole('button',{name:names.save,exact:true}).click();
  expect(await page.evaluate(()=>(window as unknown as {unicodeIntents:unknown[]}).unicodeIntents)).toEqual([
    {type:'submit',command:{action:'member.presentation.update',memberId,payload:{expected_revision:'11',alias:replacement}}}]);
  expect(errors).toEqual([]);expect(foreign).toEqual([]);expect(mutations).toEqual([]);
});


for (const example of ['available', 'loading', 'empty', 'pending-approval', 'read-only', 'spanish', 'materials']) {
  test(`built task ${example} supports both languages without contacting an API`, async ({page}) => {
    const errors: string[] = [], foreign: string[] = [], api: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const address = new URL(route.request().url()); if (address.pathname.includes('/api/')) api.push(address.href);
      if (address.origin !== origin) {foreign.push(address.href); await route.abort();} else await route.continue();
    });
    for (const locale of ['en', 'es']) {
      await page.goto(origin + '/iframe.html?id=domus-tasks--' + example + '&viewMode=story&args=' + encodeURIComponent('language:' + locale));
      const widget = page.locator('domus-tasks'); await expect(widget.getByRole('heading', {name: locale === 'es' ? 'Tareas' : 'Tasks', exact: true})).toBeVisible();
      await expect(widget).toHaveAttribute('lang', locale);
      if (example === 'available' || example === 'spanish') {
        const editor = widget.locator('domus-task-template');
        await expect(editor.getByText('Clean the kitchen — later work', {exact:true})).toBeVisible();
        await editor.getByRole('button', {name:locale === 'es' ? 'Editar plantilla' : 'Edit template', exact:true}).click();
        const save = editor.getByRole('button', {name:locale === 'es' ? 'Guardar plantilla' : 'Save template', exact:true});
        await expect(save).toBeDisabled();
        await editor.getByRole('textbox', {name:locale === 'es' ? 'Título' : 'Title', exact:true}).fill('Fictional later draft');
        await expect(save).toBeEnabled();
        await editor.getByRole('button', {name:locale === 'es' ? 'Cancelar' : 'Cancel', exact:true}).click();
        await expect(editor.locator('form')).toHaveCount(0);
      }
      if (example === 'pending-approval') await expect(widget.getByText(locale === 'es' ? 'Pendiente de aprobación' : 'Pending approval', {exact: true})).toBeVisible();
      if (example === 'materials') {
        for (const name of locale === 'es' ? ['Consumo contabilizado','Sin utilizar · sin movimiento de existencias','Requiere revisión de Inventario']
          : ['Consumption confirmed','Not used · no stock movement','Inventory review required'])
          await expect(widget.getByRole('status').filter({hasText:name})).toBeVisible();
        await expect(widget.getByRole('button',{name:locale==='es'?'Contabilizar consumo pendiente':'Settle pending usage',exact:true})).toBeEnabled();
        await widget.locator('.new-task > summary').click();
        await expect(widget.getByRole('combobox',{name:locale==='es'?'Producto de Despensa':'Pantry product',exact:true})).toBeVisible();
        await expect(widget.getByRole('textbox',{name:locale==='es'?'Cantidad prevista':'Planned quantity',exact:true})).toHaveValue('1.25');
      }
      if (example === 'read-only') {await widget.locator('.new-task > summary').click();
        await expect(widget.getByRole('button', {name: locale === 'es' ? 'Crear tarea' : 'Create task', exact: true})).toBeDisabled();}
    }
    expect(errors).toEqual([]); expect(foreign).toEqual([]); expect(api).toEqual([]);
  });
}
test('the built task workspace fits a narrow viewport in both color schemes', async ({page}) => {
  await page.setViewportSize({width: 360, height: 800});
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({colorScheme, reducedMotion: 'reduce'});
    await page.goto(origin + '/iframe.html?id=domus-tasks--pending-approval&viewMode=story&args=language:es');
    const widget = page.locator('domus-tasks'); await expect(widget.getByRole('button', {name: 'Aprobar', exact: true})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
});

for (const example of [
  {
    story: 'pending-processing', view: 'Calendar view', apply: 'Show calendar',
    kinds: ['Planned', 'Due', 'Performed', 'Approval'],
    pending: 'Recurrence processing is pending. More entries may appear.',
    review: 'Review recurrence. The source task changed.',
  },
  {
    story: 'spanish', view: 'Vista del calendario', apply: 'Mostrar calendario',
    kinds: ['Previsto', 'Vencimiento', 'Realizado', 'Aprobación'],
    pending: 'Hay recurrencias pendientes de procesar. Pueden aparecer más entradas.',
    review: 'Revisa la recurrencia. La tarea de origen cambió.',
  },
] as const) {
  test(`C35: the ${example.story} calendar supports keyboard navigation to a populated agenda`, async ({page}) => {
    await page.setViewportSize({width: 320, height: 720});
    await page.goto(origin + '/iframe.html?id=domus-calendar--' + example.story + '&viewMode=story');
    const calendar = page.locator('domus-calendar');
    const view = calendar.getByRole('combobox', {name: example.view, exact: true});
    const submit = calendar.getByRole('button', {name: example.apply, exact: true});
    await expect(view).toHaveValue('month');
    await expect(calendar.locator('.calendar-grid')).toBeVisible();
    await expect(calendar.getByRole('status').filter({hasText: example.pending})).toBeVisible();

    await page.keyboard.press('Tab');
    await expect(view).toBeFocused();
    await page.keyboard.press('a');
    await expect(view).toHaveValue('agenda');
    for (let i = 0; i < 14 && !await submit.evaluate(button => button.matches(':focus')); i++) {
      await page.keyboard.press('Tab');
    }
    await expect(submit).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(calendar.locator('.calendar-grid')).toHaveCount(0);
    const agenda = calendar.locator('.calendar-entries');
    const task = agenda.getByRole('listitem').filter({hasText: 'Check the kitchen filter'});
    await expect(task).toHaveCount(4);
    await expect(task.filter({hasText: example.review})).toHaveCount(1);
    for (const [index, time] of ['08:30', null, '09:15', '10:45'].entries()) {
      const entry = task.filter({hasText: example.kinds[index]});
      await expect(entry).toHaveCount(1);
      if (time === null) await expect(entry.locator('time')).toHaveCount(0);
      else await expect(entry.locator('time')).toHaveText(time);
    }
    await expect(agenda.getByText('<img src=x onerror=alert(1)>', {exact: true})).toBeVisible();
    await expect(calendar.locator('img')).toHaveCount(0);
    await expect(calendar.getByRole('status').filter({hasText: example.pending})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
}
