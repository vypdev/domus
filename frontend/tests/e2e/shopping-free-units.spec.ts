import {expect, test} from '@playwright/test';
import type {Locator} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {InventorySessionJournal as PreviousJournal, INVENTORY_JOURNAL_KEY} from '../fixtures/edge110-inventory-journal.mjs';
import {entryOrigin} from './entry-origin';

const ingress = '/api/hassio_ingress/fixture_domus_supervisor_1234567890';
const scenarios = ['receipt', 'precision', 'original', 'session'] as const;

for (const mode of ['native', 'standalone'] as const) for (const scenario of scenarios) {
  const touch = scenario === 'precision' || scenario === 'session';
  const locale = touch ? 'es' : 'en';
  test.describe(`exact free-text units ${mode}/${scenario}`, () => {
    test.use({hasTouch: touch, viewport: {width: touch ? 390 : 1280, height: 844}});
    test('preserves canonical quantities, source identity and stock boundaries', async ({page, context, request}, info) => {
      test.setTimeout(120_000);
      page.setDefaultTimeout(15_000);
      const origin = entryOrigin(mode);
      const base = origin + (mode === 'native' ? ingress : '') + '/';
      const commands = base + 'api/v1/inventory/commands';
      const text = (en: string, es: string) => locale === 'es' ? es : en;
      const activate = async (control: Locator) => {
        await expect(control).toBeEnabled();
        if (touch) await control.tap(); else await control.press('Enter');
      };
      const posts: Record<string, unknown>[] = [], external: string[] = [], errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', item => {
        if (item.url() === commands && item.method() === 'POST') posts.push(item.postDataJSON());
      });
      await context.route('**/*', route => {
        if (new URL(route.request().url()).origin === origin) return route.continue();
        external.push(route.request().url()); return route.abort('internetdisconnected');
      });
      if (process.env.DOMUS_BROWSER_IMAGE) {
        const image = await request.get(origin + '/__fixture__/image');
        expect(image.ok()).toBe(true);
        expect(await image.json()).toEqual({source_commit: process.env.DOMUS_TEST_SOURCE_COMMIT,
          architecture: process.env.DOMUS_TEST_ARCH, image_id: expect.stringMatching(/^sha256:[a-f0-9]{64}$/u), mode});
      }
      expect((await request.post(origin + '/__fixture__/reset')).ok()).toBe(true);
      if (mode === 'native') await context.addCookies([{name: 'ingress_session', value: 'f'.repeat(128),
        domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Strict'}]);
      await page.goto(base + '#household');
      if (mode === 'standalone') {
        await page.getByRole('button', {name: 'Sign in with Home Assistant', exact: true}).press('Enter');
        await page.getByRole('link', {name: 'Continue as fixture user', exact: true}).press('Enter');
      }
      await page.getByRole('textbox', {name: 'Household name', exact: true}).fill('Exact Shopping unit QA');
      await page.getByRole('textbox', {name: 'Timezone', exact: true}).fill('UTC');
      await page.getByRole('button', {name: 'Create household', exact: true}).press('Enter');
      await page.locator('vyp-ha-tabs').getByRole('link', {name: 'Household', exact: true}).press('Enter');
      // Creation includes bounded access reads; wait for ownership before changing locale.
      await expect(page.getByRole('heading', {name: 'Household administration', exact: true})).toBeVisible({timeout: 20_000});
      if (locale === 'es') await page.getByLabel('Language', {exact: true}).selectOption(locale);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      const tabs = page.locator('vyp-ha-tabs');
      if (scenario === 'session') {
        await activate(tabs.getByRole('link', {name: text('Inventory', 'Inventario'), exact: true}));
        const stock = page.locator('domus-inventory');
        await stock.getByRole('textbox', {name: text('Product name', 'Nombre del producto'), exact: true}).fill('QA unit rice');
        await activate(stock.getByRole('button', {name: text('Register product', 'Registrar producto'), exact: true}));
        await expect(stock.getByRole('article', {name: 'QA unit rice', exact: true})).toBeVisible();
      }
      await activate(tabs.getByRole('link', {name: text('Shopping', 'Compras'), exact: true}));
      const workspace = page.locator('domus-shopping-workspace');
      const shared = workspace.locator('domus-shopping-list');
      const defaultListId = await shared.locator('#shopping-request-list').evaluate((node: HTMLSelectElement) => node.value);
      expect(defaultListId).toMatch(/^[a-f0-9]{64}$/u);
      const chooseUnit = async (form: Locator, unit: 'gram' | 'kilogram' | 'millilitre' | 'litre') => {
        const labels = {gram: text('grams', 'gramos'), kilogram: text('kilograms', 'kilogramos'),
          millilitre: text('millilitres', 'mililitros'), litre: text('litres', 'litros')};
        const control = form.getByRole('combobox', {name: text('Unit for this amount', 'Unidad de esta cantidad'), exact: true});
        if (touch) {
          await control.tap(); await form.getByRole('option', {name: labels[unit], exact: true}).tap();
        } else {
          await control.focus(); await page.keyboard.press('Home');
          for (let index = 0; index < ['piece', 'gram', 'kilogram', 'millilitre', 'litre'].indexOf(unit); index++)
            await page.keyboard.press('ArrowDown');
          await page.keyboard.press('Enter');
        }
        await expect(control).toContainText(labels[unit]);
      };
      const addExtra = async (name: string, quantity: string, unit: 'kilogram' | 'litre') => {
        await shared.getByRole('textbox', {name: text('Extra item name', 'Nombre del extra'), exact: true}).fill(name);
        await chooseUnit(shared, unit);
        await shared.getByRole('textbox', {name: new RegExp('^' + text('Extra quantity', 'Cantidad del extra'), 'u')}).fill(quantity);
        await activate(shared.getByRole('button', {name: text('Add manual extra', 'Añadir extra manual'), exact: true}));
        await expect(shared.getByRole('textbox', {name: text('Extra item name', 'Nombre del extra'), exact: true})).toHaveValue('');
      };
      if (scenario === 'receipt') {
        await activate(workspace.getByRole('button', {name: 'Show purchases', exact: true}));
        const form = workspace.locator('#purchase-form');
        await form.getByRole('textbox', {name: 'Untracked item name', exact: true}).fill('QA unit juice');
        await chooseUnit(form, 'litre');
        await form.getByRole('textbox', {name: 'Quantity purchased', exact: true}).fill('1.5');
        await activate(form.getByRole('button', {name: 'Record purchase', exact: true}));
        await expect(form.getByRole('textbox', {name: 'Untracked item name', exact: true})).toHaveValue('');
        expect(posts).toEqual([{action: 'shopping.purchase', product_id: null, name: 'QA unit juice',
          quantity: '1500', base_unit: 'millilitre'}]);
        const purchase = workspace.getByRole('listitem').filter({has: page.getByText('QA unit juice', {exact: true})});
        await expect(purchase.locator('dd')).toHaveText(['1500 millilitres', '0 millilitres', '1500 millilitres', '0 millilitres']);
        await activate(purchase.getByRole('button', {name: 'Show physical receipts', exact: true}));
        const detail = workspace.getByRole('region', {name: 'Physical receipts · QA unit juice', exact: true});
        await expect(detail.getByRole('heading', {name: 'Physical receipts · QA unit juice', exact: true})).toBeFocused();
        const arrival = detail.getByRole('textbox', {name: 'Quantity received', exact: true});
        await expect(arrival).toHaveAccessibleDescription('Base unit · millilitres');
        await arrival.fill('500.125');
        await activate(detail.getByRole('button', {name: 'Record physical receipt', exact: true}));
        await expect(detail.locator('dl').first().locator('dd')).toHaveText(['1500 millilitres', '500.125 millilitres', '999.875 millilitres', '0 millilitres']);
        await detail.locator('#cancel-confirmation > summary').press('Enter');
        await detail.getByRole('textbox', {name: 'Reason', exact: true}).fill('QA final balance');
        await activate(detail.getByRole('button', {name: 'Confirm cancellation', exact: true}));
        await expect(detail.locator('dl').first().locator('dd')).toHaveText(['1500 millilitres', '500.125 millilitres', '0 millilitres', '0 millilitres', '999.875 millilitres']);
        await expect(detail.getByRole('button', {name: 'Post to Pantry', exact: true})).toHaveCount(0);
        await expect(detail.getByText('Untracked item received.', {exact: true})).toBeVisible();
        expect(posts.map(item => item.action)).toEqual(['shopping.purchase', 'shopping.receive', 'shopping.cancel-balance']);
      } else if (scenario === 'precision') {
        const name = shared.getByRole('textbox', {name: 'Nombre del extra', exact: true});
        const quantity = shared.getByRole('textbox', {name: /^Cantidad del extra/u});
        const note = shared.getByRole('textbox', {name: 'Nota (opcional)', exact: true});
        const save = shared.getByRole('button', {name: 'Añadir extra manual', exact: true});
        await name.fill('QA exact micro rice'); await chooseUnit(shared, 'kilogram');
        await note.fill('No redondear\n😀');
        const priority = shared.getByRole('combobox', {name: 'Prioridad', exact: true});
        await priority.tap(); await shared.getByRole('option', {name: 'Urgente', exact: true}).tap();
        for (const invalid of ['0,0000000001', '1e3', '1000000000', '1.000,25']) {
          await quantity.fill(invalid); await activate(save);
          await expect(shared.locator('#shopping-extra-error')).toContainText('No se ha redondeado nada');
          await expect(quantity).toBeFocused(); await expect(quantity).toHaveValue(invalid);
          await expect(name).toHaveValue('QA exact micro rice'); await expect(note).toHaveValue('No redondear\n😀');
          await expect(priority).toContainText('Urgente'); expect(posts).toEqual([]);
        }
        await quantity.fill('0,000000001'); await activate(save); await expect(name).toHaveValue('');
        expect(posts).toEqual([{action: 'shopping.add-extra', product_id: null, name: 'QA exact micro rice',
          quantity: '0.000001', base_unit: 'gram', note: 'No redondear\n😀', priority: 'urgent', list_id: defaultListId}]);
        const extra = shared.getByRole('listitem').filter({has: page.getByText('QA exact micro rice', {exact: true})});
        await expect(extra.locator('dd').first()).toHaveText('0,000001 gramos');
        await expect(extra.locator('.manual-note')).toHaveText('No redondear\n😀');
        await expect(shared.getByRole('combobox', {name: 'Unidad de esta cantidad', exact: true})).toContainText('unidades');
      } else if (scenario === 'original') {
        let key = '', operation = '';
        let protectedHeaders: Record<string, string> = {};
        await page.route(commands, async route => {
          expect(route.request().postDataJSON()).toEqual({action: 'shopping.add-extra', product_id: null,
            name: 'QA original milk', quantity: '1250', base_unit: 'millilitre', note: '', priority: 'normal',
            list_id: defaultListId});
          protectedHeaders = await route.request().allHeaders();
          key = protectedHeaders['idempotency-key'];
          const upstream = await route.fetch({maxRetries: 0, maxRedirects: 0}); expect(upstream.status()).toBe(200);
          operation = (await upstream.json()).operation_id; await route.abort('connectionclosed');
        });
        await shared.getByRole('textbox', {name: 'Extra item name', exact: true}).fill('QA original milk');
        await chooseUnit(shared, 'litre'); await shared.getByRole('textbox', {name: /^Extra quantity/u}).fill('1.25');
        await activate(shared.getByRole('button', {name: 'Add manual extra', exact: true}));
        const recover = workspace.getByRole('button', {name: 'Check original operation', exact: true});
        await expect(recover).toBeEnabled(); await expect(workspace.getByRole('status').filter({hasText: 'Original request:'})).toContainText('QA original milk · 1250 millilitres');
        const packet = await page.evaluate(() => sessionStorage.getItem('domus.inventory.v1'));
        await page.unroute(commands); await page.reload(); await expect(recover).toBeEnabled();
        expect(await page.evaluate(() => sessionStorage.getItem('domus.inventory.v1'))).toBe(packet);
        await expect(workspace.getByRole('status').filter({hasText: 'Original request:'})).toContainText('QA original milk · 1250 millilitres');
        const receipts: unknown[] = [];
        await page.route(base + 'api/v1/inventory/requests/shopping.add-extra/' + key, async route => {
          const upstream = await route.fetch({maxRetries: 0, maxRedirects: 0}); expect(upstream.status()).toBe(200);
          const body = await upstream.body(); receipts.push(JSON.parse(body.toString()));
          await info.attach('unit-original-receipt', {body, contentType: 'application/json'});
          await route.fulfill({response: upstream, body});
        });
        await activate(recover); await expect(workspace.getByText('Manual extra added.', {exact: true})).toBeVisible();
        expect(receipts).toEqual([expect.objectContaining({operation_id: operation})]); expect(posts).toHaveLength(1);
        expect(await page.evaluate(() => sessionStorage.getItem('domus.inventory.v1'))).toBeNull();
        await expect(workspace.getByRole('status').filter({hasText: 'Original request:'})).toHaveCount(0);
        await expect(shared.getByRole('listitem').filter({has: page.getByText('QA original milk', {exact: true})}).locator('dd').first()).toHaveText('1250 millilitres');

        // Reopen a genuine older-client packet after its original server commit.
        // Unlike current forms, the old producer omits base_unit entirely.
        const legacyAction = mode === 'native' ? 'shopping.add-extra' : 'shopping.purchase';
        const legacy = {key: randomUUID(), scope: (JSON.parse(packet!) as {scope: string}).scope,
          command: {action: legacyAction, product_id: null, name: 'QA legacy original', quantity: '2'}} as const;
        const storage = new Map<string, string>();
        new PreviousJournal({getItem: key => storage.get(key) ?? null,
          setItem: (key, value) => {storage.set(key, value);}, removeItem: key => {storage.delete(key);}}).save(legacy);
        const legacyBytes = storage.get(INVENTORY_JOURNAL_KEY)!;
        expect(JSON.parse(legacyBytes).command).toEqual(legacy.command);
        expect(JSON.parse(legacyBytes).command).not.toHaveProperty('base_unit');
        const committed = await page.request.post(commands, {headers: {origin,
          'x-domus-context': protectedHeaders['x-domus-context'], 'x-csrf-token': protectedHeaders['x-csrf-token'],
          'idempotency-key': legacy.key}, data: legacy.command});
        expect(committed.status()).toBe(200);
        const legacyOperation = (await committed.json()).operation_id;
        await page.evaluate(value => sessionStorage.setItem('domus.inventory.v1', value), legacyBytes);
        await page.reload(); await expect(recover).toBeEnabled();
        await expect(workspace.getByRole('status').filter({hasText: 'Original request:'}))
          .toContainText('QA legacy original · 2 pieces');
        expect(await page.evaluate(() => sessionStorage.getItem('domus.inventory.v1'))).toBe(legacyBytes);
        await page.screenshot({path: info.outputPath('legacy-original-summary.png'), fullPage: true});
        const legacyReceipts: unknown[] = [];
        await page.route(base + 'api/v1/inventory/requests/' + legacyAction + '/' + legacy.key, async route => {
          const upstream = await route.fetch({maxRetries: 0, maxRedirects: 0}); expect(upstream.status()).toBe(200);
          const body = await upstream.body(); legacyReceipts.push(JSON.parse(body.toString()));
          await info.attach('legacy-original-receipt', {body, contentType: 'application/json'});
          await route.fulfill({response: upstream, body});
        });
        await activate(recover);
        await expect(workspace.getByText(mode === 'native' ? 'Manual extra added.' : 'Purchase recorded.', {exact: true})).toBeVisible();
        expect(legacyReceipts).toEqual([expect.objectContaining({operation_id: legacyOperation})]);
        expect(posts).toHaveLength(1); // The only browser POST was the earlier explicit-unit request.
        expect(await page.evaluate(() => sessionStorage.getItem('domus.inventory.v1'))).toBeNull();
        await expect(workspace.getByRole('status').filter({hasText: 'Original request:'})).toHaveCount(0);
      } else {
        await addExtra('QA unit rice', '0,75', 'kilogram');
        await addExtra('QA unit milk', '1,25', 'litre');
        const rice = shared.getByRole('listitem').filter({has: page.getByText('QA unit rice', {exact: true})});
        const milk = shared.getByRole('listitem').filter({has: page.getByText('QA unit milk', {exact: true})});
        await expect(rice.locator('dd').first()).toHaveText('750 gramos');
        await expect(milk.locator('dd').first()).toHaveText('1250 mililitros');
        await activate(rice.getByRole('button', {name: 'Añadir a la sesión de compra', exact: true}));
        await activate(milk.getByRole('button', {name: 'Añadir a la sesión de compra', exact: true}));
        const form = shared.locator('#purchase-session-form');
        await form.getByRole('textbox', {name: 'QA unit rice · gramos', exact: true}).fill('500,25');
        await form.getByRole('textbox', {name: 'QA unit milk · mililitros', exact: true}).fill('1000');
        await activate(form.getByRole('button', {name: 'Registrar sesión de compra', exact: true}));
        await expect(form).toHaveCount(0);
        expect(posts.at(-1)).toEqual({action: 'shopping.record-session', items: [
          {product_id: null, extra_id: expect.any(String), quantity: '500.25', base_unit: 'gram'},
          {product_id: null, extra_id: expect.any(String), quantity: '1000', base_unit: 'millilitre'}]});
        // A purchase does not clear or partially rewrite an independent manual request.
        await expect(rice.locator('dd').first()).toHaveText('750 gramos');
        await expect(milk.locator('dd').first()).toHaveText('1250 mililitros');
        await activate(workspace.getByRole('button', {name: 'Mostrar sesión registrada', exact: true}));
        const detail = workspace.locator('section[aria-labelledby="purchase-session-title"]');
        await expect(detail.getByRole('listitem').filter({has: page.getByText('QA unit rice', {exact: true})}).locator('dd'))
          .toHaveText(['500,25 gramos', '0 gramos', '500,25 gramos', '0 gramos']);
        await expect(detail.getByRole('listitem').filter({has: page.getByText('QA unit milk', {exact: true})}).locator('dd'))
          .toHaveText(['1000 mililitros', '0 mililitros', '1000 mililitros', '0 mililitros']);
        await activate(tabs.getByRole('link', {name: 'Inventario', exact: true}));
        const product = page.locator('domus-inventory').getByRole('article', {name: 'QA unit rice', exact: true});
        await expect(product.locator('dd')).toHaveText(['0', '0', '0']);
        await activate(tabs.getByRole('link', {name: 'Compras', exact: true}));
        await shared.getByRole('combobox', {name: 'Artículo para añadir como extra', exact: true}).selectOption({label: 'QA unit rice'});
        await expect(shared.getByRole('combobox', {name: 'Unidad de esta cantidad', exact: true})).toHaveCount(0);
        await expect(shared).toContainText('Este artículo conserva su unidad guardada');
      }
      await info.attach('shopping-unit-commands', {body: JSON.stringify(posts, null, 2), contentType: 'application/json'});
      for (const theme of ['light', 'dark'] as const) {
        await page.emulateMedia({colorScheme: theme});
        await expect(workspace).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(touch ? 390 : 1280);
        await page.screenshot({path: info.outputPath(`shopping-units-${mode}-${scenario}-${theme}.png`), fullPage: true});
      }
      expect(external).toEqual([]); expect(errors).toEqual([]);
    });
  });
}
