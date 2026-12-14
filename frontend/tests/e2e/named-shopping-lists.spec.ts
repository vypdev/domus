import {expect, test} from '@playwright/test';
import type {Locator} from '@playwright/test';
import {entryOrigin} from './entry-origin';

const ingress = '/api/hassio_ingress/fixture_domus_supervisor_1234567890';

for (const mode of ['native','standalone'] as const) {
  for (const locale of ['en','es'] as const) {
    test.describe(`named shopping lists ${mode}/${locale}`, () => {
      const touch = locale === 'es';
      test.use({hasTouch:touch, viewport:touch ? {width:390,height:844} : {width:1280,height:900}});

      test('keeps draft destinations through navigation, original recovery and rename', async ({page,context,request}, info) => {
        test.setTimeout(90_000);
        const origin = entryOrigin(mode);
        const base = origin + (mode === 'native' ? ingress : '') + '/';
        const commands = base + 'api/v1/inventory/commands';
        const text = (en:string,es:string) => touch ? es : en;
        const activate = async (button:Locator) => {
          await expect(button).toBeEnabled();
          if (touch) await button.tap();
          else await button.press('Enter');
        };
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        if (process.env.DOMUS_BROWSER_IMAGE) {
          const identity = await request.get(origin + '/__fixture__/image');
          expect(identity.ok()).toBe(true);
          expect(await identity.json()).toEqual({source_commit:process.env.DOMUS_TEST_SOURCE_COMMIT,
            architecture:process.env.DOMUS_TEST_ARCH,image_id:expect.stringMatching(/^sha256:[a-f0-9]{64}$/u),mode});
        }
        expect((await request.post(origin + '/__fixture__/reset')).ok()).toBe(true);
        if (mode === 'native') await context.addCookies([{name:'ingress_session',value:'f'.repeat(128),domain:'127.0.0.1',
          path:'/',httpOnly:true,sameSite:'Strict'}]);
        await page.emulateMedia({colorScheme:touch ? 'dark' : 'light'});
        await page.goto(base + '#household');
        if (mode === 'standalone') {
          await page.getByRole('button',{name:'Sign in with Home Assistant',exact:true}).press('Enter');
          await page.getByRole('link',{name:'Continue as fixture user',exact:true}).press('Enter');
        }
        await page.getByRole('textbox',{name:'Household name',exact:true}).fill('Named lists QA');
        await page.getByRole('textbox',{name:'Timezone',exact:true}).fill('UTC');
        await page.getByRole('button',{name:'Create household',exact:true}).press('Enter');
        const tabs = page.locator('vyp-ha-tabs');
        await activate(tabs.getByRole('link',{name:'Inventory',exact:true}));
        const inventory = page.locator('domus-inventory');
        await inventory.getByRole('textbox',{name:'Product name',exact:true}).fill('QA camping tea');
        await activate(inventory.getByRole('button',{name:'Register product',exact:true}));
        await expect(inventory.getByRole('article',{name:'QA camping tea',exact:true})).toBeVisible();
        await page.getByLabel('Language',{exact:true}).selectOption(locale);
        await activate(tabs.getByRole('link',{name:text('Shopping','Compras'),exact:true}));
        const workspace = page.locator('domus-shopping-workspace');
        const button = (en:string,es:string) => workspace.getByRole('button',{name:text(en,es),exact:true});
        const shared = workspace.locator('domus-shopping-list');
        const browse = workspace.locator('#shopping-view');
        const target = shared.locator('#shopping-request-list');
        const select = async (control:Locator,label:string) => {
          const combo = control.getByRole('combobox');
          await expect(control).toHaveAttribute('aria-busy','false');
          await expect(combo).toBeEnabled();
          if (touch) {
            await combo.tap();
            await control.getByRole('option',{name:label,exact:true}).tap();
          } else {
            await combo.press('Home');
            const options = await control.getByRole('option').allTextContents();
            const index = options.findIndex(option => option.replace(/\s+/gu,' ').trim() === label);
            expect(index).toBeGreaterThanOrEqual(0);
            for (let step = 0; step < index; step++) await combo.press('ArrowDown');
            await combo.press('Enter');
            await expect(combo).toBeFocused();
          }
          await expect(combo).toContainText(label);
        };
        const general = text('Default · General','Predeterminada · General');
        await expect(target.getByRole('combobox')).toContainText(general);
        await activate(button('New list','Nueva lista'));
        const listName = workspace.getByRole('textbox',{name:text('List name','Nombre de la lista'),exact:true});
        const saveList = button('Save list','Guardar lista');
        await expect(listName).toBeFocused();
        await expect(saveList).toBeDisabled();
        await listName.fill('Camping');
        const saved = page.waitForResponse(response => response.url() === commands && response.request().method() === 'POST');
        await activate(saveList);
        const creation = await saved;
        expect(creation.status()).toBe(200);
        const headers = {'X-Domus-Context':(await creation.request().allHeaders())['x-domus-context']};
        const firstPage = await page.request.get(base + 'api/v1/inventory/shopping-lists', {headers});
        expect(firstPage.ok()).toBe(true);
        const listId = (await firstPage.json()).lists.find((list: {label:string}) => list.label === 'Camping').list_id;

        const camp = text('Shared list · Camping','Lista compartida · Camping');
        await select(target,camp);
        const name = shared.getByRole('textbox',{name:text('Extra item name','Nombre del extra'),exact:true});
        const quantity = shared.getByRole('textbox',{name:new RegExp('^'+text('Extra quantity','Cantidad del extra'),'u')});
        const note = shared.getByRole('textbox',{name:text('Note (optional)','Nota (opcional)'),exact:true});
        await name.fill('QA tent pegs'); await quantity.fill('2'); await note.fill('Keep\n  the spare ones 🧼');
        await select(browse,camp);
        await expect(shared.locator('#shopping-list-title')).toHaveText('Camping');
        await expect(name).toHaveValue('QA tent pegs');
        await select(target,general);
        await expect(name).toHaveValue('');
        await name.fill('QA household apples'); await quantity.fill('3');
        await select(target,camp);
        await expect(name).toHaveValue('QA tent pegs');
        await expect(quantity).toHaveValue('2');
        await expect(note).toHaveValue('Keep\n  the spare ones 🧼');

        let writes = 0;
        page.on('request', outgoing => {if (outgoing.url() === commands && outgoing.method() === 'POST') writes++;});
        let operation = '';
        await page.route(commands, async route => {
          const payload = route.request().postDataJSON();
          expect(payload).toMatchObject({action:'shopping.add-extra',list_id:listId,name:'QA tent pegs',
            quantity:'2',note:'Keep\n  the spare ones 🧼'});
          const response = await route.fetch({maxRetries:0,maxRedirects:0});
          expect(response.status()).toBe(200);
          operation = (await response.json()).operation_id;
          await route.abort('connectionclosed');
        });
        await activate(button('Add manual extra','Añadir extra manual'));
        const recover = button('Check original operation','Consultar operación original');
        await expect(recover).toBeEnabled();
        await expect(workspace).toContainText(text('Original request list','Lista de la solicitud original'));
        await page.unroute(commands);
        await select(target,general);
        await expect(name).toHaveValue('QA household apples');
        await select(target,camp);
        await expect(name).toHaveValue('QA tent pegs');
        await activate(recover);
        await expect(shared.getByText('QA tent pegs',{exact:true})).toBeVisible();
        await expect(name).toHaveValue('');
        await expect(quantity).toHaveValue('');
        await expect(note).toHaveValue('');
        await select(target,general);
        await expect(name).toHaveValue('QA household apples');
        expect(writes).toBe(1);
        expect(operation).toBeTruthy();

        await activate(button('Rename list','Renombrar lista'));
        await expect(listName).toHaveValue('Camping');
        await expect(saveList).toBeDisabled();
        await listName.fill('General');
        let renameKey = '';
        await page.route(commands, async route => {
          renameKey = (await route.request().allHeaders())['idempotency-key'];
          await route.abort('connectionclosed');
        }, {times:1});
        await activate(saveList);
        const cancel = button('Cancel','Cancelar');
        await expect(recover).toBeEnabled();
        await expect(cancel).toBeDisabled();
        await expect(listName).toHaveValue('General');
        await activate(recover);
        const retry = button('Retry original operation','Reintentar la operación original');
        await expect(retry).toBeEnabled();
        await expect(cancel).toBeDisabled();
        expect(writes).toBe(2);
        expect(renameKey).toBeTruthy();
        await page.route(commands, async route => {
          expect((await route.request().allHeaders())['idempotency-key']).toBe(renameKey);
          // Check the real reply before Chromium can discard its response body.
          const response = await route.fetch({maxRetries:0,maxRedirects:0});
          expect(response.status()).toBe(409);
          expect(await response.json()).toMatchObject({code:'shopping_list_duplicate'});
          await route.fulfill({response});
        }, {times:1});
        await activate(retry);
        await expect(listName).toBeEnabled();
        await expect(listName).toHaveValue('General');
        await expect(cancel).toBeEnabled();

        const long = '  ' + '⛺'.repeat(158);
        await listName.fill(long);
        const catalogPath = new URL(base + 'api/v1/inventory').pathname;
        await page.route(url => url.pathname === catalogPath, route => route.abort('failed'), {times:1});
        const refresh = button('Refresh Shopping','Actualizar Compras');
        await activate(refresh);
        const stale = workspace.getByText(text(
          'This is the last loaded information. Your draft is retained. Refresh before making changes.',
          'Esta es la última información cargada. Tu borrador se conserva. Actualiza antes de hacer cambios.',
        ), {exact:true});
        await expect(stale).toBeVisible();
        await expect(listName).toHaveValue(long);
        await expect(listName).toBeDisabled();
        await expect(saveList).toBeDisabled();
        await expect(browse.getByRole('combobox')).toBeDisabled();
        expect(writes).toBe(3);
        await activate(refresh);
        await expect(stale).toHaveCount(0);
        await expect(listName).toHaveValue(long);
        const renamed = page.waitForResponse(response => response.url() === commands && response.request().method() === 'POST');
        await activate(saveList);
        const renameResponse = await renamed;
        expect(renameResponse.status()).toBe(200);
        const identity = await page.request.get(base + 'api/v1/inventory/shopping-lists/' + listId,{headers});
        expect(identity.ok()).toBe(true);
        expect(await identity.json()).toMatchObject({list_id:listId,label:long,revision:'2'});
        await expect.poll(() => shared.locator('#shopping-list-title').textContent()).toBe(long);
        await expect(shared.getByText('QA tent pegs',{exact:true})).toBeVisible();
        await select(target,text('Shared list','Lista compartida') + ' · ' + long.trimStart());
        await shared.getByRole('combobox',{name:text('Item to add as an extra','Artículo para añadir como extra'),exact:true})
          .selectOption({label:'QA camping tea'});
        await quantity.fill('4');
        await activate(button('Add manual extra','Añadir extra manual'));
        const product = shared.locator('[data-shopping-item^="product:"]');
        await expect(product).toHaveText('QA camping tea');
        await activate(button('Show shopping sources','Mostrar orígenes de compra'));
        const sources = shared.locator('section[aria-labelledby="shopping-sources-title"]');
        await expect(sources).toContainText('QA camping tea');
        await activate(button('Show purchases','Mostrar compras'));
        const purchase = workspace.locator('#purchase-form');
        await purchase.getByRole('combobox',{name:text('Item purchased','Artículo comprado'),exact:true})
          .selectOption({label:'QA camping tea'});
        await purchase.getByRole('textbox',{name:text('Quantity purchased','Cantidad comprada'),exact:true}).fill('2');
        await activate(button('Record purchase','Registrar compra'));
        await expect(workspace.getByText(text('Purchase recorded.','Compra registrada.'),{exact:true})).toBeVisible();
        await expect(product).toBeVisible();
        const writesBeforeClear = writes;
        await page.route(commands, async route => {
          const clear = route.request().postDataJSON();
          expect(clear.action).toBe('shopping.clear-extra');
          expect(Object.keys(clear).sort()).toEqual(['action','extra_id']);
          const response = await route.fetch({maxRetries:0,maxRedirects:0});
          expect(response.status()).toBe(200);
          await route.abort('connectionclosed');
        }, {times:1});
        await activate(sources.getByRole('button',{name:text('Clear manual extra','Retirar extra manual'),exact:true}));
        await expect(recover).toBeEnabled();
        const originalList = workspace.locator('.original-list');
        await expect(originalList).toContainText(long.trim());
        await select(browse,text('All lists','Todas las listas'));
        await expect(originalList).toContainText(long.trim());
        await activate(recover);
        await expect(originalList).toHaveCount(0);
        expect(writes).toBe(writesBeforeClear + 1);
        await select(browse,text('Shared list','Lista compartida') + ' · ' + long.trimStart());
        await expect(product).toHaveCount(0);
        await expect(shared.getByText('QA tent pegs',{exact:true})).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        expect(errors).toEqual([]);
        await info.attach('named-list-projection',{body:await page.screenshot(),contentType:'image/png'});
      });
    });
  }
}
