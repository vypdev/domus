import {expect, test} from '@playwright/test';
import type {Locator} from '@playwright/test';

const ingress = '/api/hassio_ingress/fixture_domus_supervisor_1234567890';
const nativePort = Number(process.env.DOMUS_ENTRY_NATIVE_PORT ?? '56174');
const standalonePort = Number(process.env.DOMUS_ENTRY_STANDALONE_PORT ?? '56175');

for (const mode of ['native', 'standalone'] as const) {
  for (const language of ['en', 'es'] as const) {
    test.describe(`automation sequences ${mode}/${language}`, () => {
      const touch = language === 'es';
      test.use({hasTouch: touch, viewport: touch ? {width: 390, height: 844} : {width: 1280, height: 900}});

      test('authors, recovers an admitted original and resumes a wait after reopening', async ({page, context, request}) => {
        test.setTimeout(100_000);
        const origin = `http://127.0.0.1:${mode === 'native' ? nativePort : standalonePort}`;
        const base = origin + (mode === 'native' ? ingress : '') + '/';
        const api = base + 'api/v1/automation/sequences';
        const label = (english: string, spanish: string) => touch ? spanish : english;
        const activate = async (target: Locator) => {
          await expect(target).toBeEnabled();
          if (touch) await target.tap();
          else await target.press('Enter');
        };
        if (process.env.DOMUS_BROWSER_IMAGE) {
          const identity = await request.get(origin + '/__fixture__/image');
          expect(identity.ok()).toBe(true);
          expect(await identity.json()).toEqual({source_commit: process.env.DOMUS_TEST_SOURCE_COMMIT,
            architecture: process.env.DOMUS_TEST_ARCH, image_id: expect.stringMatching(/^sha256:[a-f0-9]{64}$/u), mode});
        }
        expect((await request.post(origin + '/__fixture__/reset')).ok()).toBe(true);
        if (mode === 'native') await context.addCookies([{name: 'ingress_session', value: 'f'.repeat(128), domain: '127.0.0.1',
          path: '/', httpOnly: true, sameSite: 'Strict'}]);
        await page.emulateMedia({colorScheme: touch ? 'dark' : 'light'});
        await page.goto(base + '#household');
        if (mode === 'standalone') {
          await page.getByRole('button', {name: 'Sign in with Home Assistant', exact: true}).press('Enter');
          await page.getByRole('link', {name: 'Continue as fixture user', exact: true}).press('Enter');
        }
        await page.getByRole('textbox', {name: 'Household name', exact: true}).fill('Sequence automation QA');
        await page.getByRole('textbox', {name: 'Timezone', exact: true}).fill('UTC');
        await page.getByRole('button', {name: 'Create household', exact: true}).press('Enter');
        await expect(page.locator('vyp-ha-tabs').getByRole('link',
          {name: 'Household', exact: true})).toBeVisible();
        await page.getByLabel('Language', {exact: true}).selectOption(language);
        await expect(page.locator('html')).toHaveAttribute('lang', language);
        const household = page.locator('vyp-ha-tabs').getByRole('link',
          {name: label('Household', 'Hogar'), exact: true});
        await activate(household);

        const workspace = page.locator('domus-automation-sequences');
        const button = (english: string, spanish: string) => workspace.getByRole('button', {name: label(english, spanish), exact: true});
        const first = 'QA sequence start';
        const last = 'QA sequence follow up';
        await activate(button('Show sequences', 'Mostrar secuencias'));
        await workspace.getByRole('textbox', {name: label('1. Task title', '1. Título de la tarea')}).fill(first);
        await activate(button('Add task', 'Añadir tarea'));
        await workspace.getByRole('textbox', {name: label('2. Task title', '2. Título de la tarea')}).fill(last);
        await activate(button('Add wait', 'Añadir espera'));
        await workspace.getByRole('textbox', {name: label('3. Wait in seconds', '3. Espera en segundos')}).fill('12');
        await activate(button('Move up · 3. Wait in seconds', 'Subir · 3. Espera en segundos'));
        const deadlineInput = workspace.getByRole('textbox', {name: label('2. Wait in seconds', '2. Espera en segundos')});
        await expect(deadlineInput).toBeFocused();
        await expect(deadlineInput).toHaveValue('12');
        await activate(button('Preview', 'Previsualizar'));
        await expect(workspace.getByText(label('The condition is met now.', 'La condición se cumple ahora.'))).toBeVisible();
        let ruleId = '';
        let contextAssertion = '';
        // Keep the upstream receipt before Chromium can discard its body during a navigation.
        await page.route(api, async route => {
          if (route.request().method() !== 'POST') return route.continue();
          const response = await route.fetch({maxRetries: 0, maxRedirects: 0});
          expect(response.status()).toBe(200);
          ruleId = (await response.json()).result.rule_id as string;
          contextAssertion = (await route.request().allHeaders())['x-domus-context'];
          await route.fulfill({response});
        });
        const saving = page.waitForResponse(response => response.url() === api && response.request().method() === 'POST');
        await activate(button('Save draft', 'Guardar borrador'));
        expect((await saving).status()).toBe(200);
        await page.unroute(api);
        expect(ruleId).toMatch(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/u);
        expect(contextAssertion).toBeTruthy();
        const assertion = {'X-Domus-Context': contextAssertion};
        await activate(button('Enable revision', 'Activar revisión'));
        await expect(workspace.getByText(label('This household rule can create the tasks shown in the saved plan.',
          'Esta regla del hogar puede crear las tareas que se muestran en el plan guardado.'))).toBeVisible();
        await activate(button('Confirm', 'Confirmar'));
        expect((await request.post(origin + '/__fixture__/automation-start')).ok()).toBe(true);

        const admit = api + '/' + ruleId + '/commands/admit';
        let runId = '';
        await page.route(admit, async route => {
          const response = await route.fetch();
          expect(response.status()).toBe(200);
          runId = (await response.json()).result.run_id as string;
          await route.abort('failed');
        }, {times: 1});
        await activate(button('Run sequence', 'Ejecutar secuencia'));
        await expect(workspace.getByText(label('The request result is unknown. Check the original request before making another change.',
          'No se conoce el resultado. Consulta la solicitud original antes de hacer otro cambio.'))).toBeVisible();
        await activate(button('Check original request', 'Consultar solicitud original'));
        expect(runId).toMatch(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/u);
        const runURL = api + '/runs/' + runId;
        type Run = {status: string; wait_until_ms: number | null;
          results: {deadline_ms: number | null; task_operation_id: string | null}[]};
        const waitForStatus = async (status: 'waiting' | 'completed', timeout: number) => {
          let run: Run | undefined;
          await expect.poll(async () => {
            const response = await page.request.get(runURL, {headers: assertion});
            if (response.status() === 503) {
              // The real worker can hold the SQLite write lock while the test reads.
              expect(await response.json()).toMatchObject({state: 'blocked', code: 'storage_busy'});
              return null;
            }
            expect(response.ok()).toBe(true);
            run = await response.json() as Run;
            return run.status;
          }, {timeout}).toBe(status);
          return run!;
        };
        const waiting = await waitForStatus('waiting', 24_000);
        expect(waiting.wait_until_ms).toBeGreaterThan(0);
        expect(waiting.results[0].task_operation_id).toBeTruthy();
        await page.reload();
        // Select the temporary language after the reopened member's preferences have loaded.
        const preferences = page.getByRole('button', {name: /^(Edit preferences|Editar preferencias)$/u});
        await expect(preferences).toBeEnabled({timeout: 15_000});
        await page.getByRole('combobox', {name: /^(Language|Idioma)$/u}).selectOption(language);
        await expect(page.locator('html')).toHaveAttribute('lang', language);
        await activate(household);
        await activate(button('Show sequences', 'Mostrar secuencias'));
        await activate(button('Open sequence · ' + first, 'Abrir secuencia · ' + first));
        await activate(button('Run history', 'Historial de ejecuciones'));
        const result = await waitForStatus('completed', 32_000);
        expect(result.results[0].task_operation_id).toBe(waiting.results[0].task_operation_id);
        expect(result.results[1].deadline_ms).toBe(waiting.wait_until_ms);
        expect(result.results[2].task_operation_id).toBeTruthy();
        await activate(button('Run history', 'Historial de ejecuciones'));
        await activate(workspace.getByRole('button', {name: new RegExp('^' + label('Completed', 'Completada'))}));
        await expect(workspace.getByRole('link', {name: label('Open task', 'Abrir tarea'), exact: true})).toHaveCount(2);
      });

      test('requests a Pantry product in the reviewed named list and opens the retained Shopping result', async ({page, context, request}) => {
        test.setTimeout(100_000);
        const origin = 'http://127.0.0.1:' + (mode === 'native' ? nativePort : standalonePort);
        const base = origin + (mode === 'native' ? ingress : '') + '/';
        const api = base + 'api/v1/automation/sequences';
        const commands = base + 'api/v1/inventory/commands';
        const label = (english: string, spanish: string) => touch ? spanish : english;
        const activate = async (target: Locator) => {
          await expect(target).toBeEnabled();
          if (touch) await target.tap();
          else await target.press('Enter');
        };
        const select = async (control: Locator, name: string) => {
          const combo = control.getByRole('combobox');
          await expect(combo).toBeEnabled();
          if (touch) {
            await combo.tap();
            await control.getByRole('option', {name, exact: true}).tap();
          } else {
            await combo.press('Home');
            const options = await control.getByRole('option').allTextContents();
            const index = options.findIndex(option => option.replace(/\s+/gu, ' ').trim() === name);
            expect(index).toBeGreaterThanOrEqual(0);
            for (let step = 0; step < index; step++) await combo.press('ArrowDown');
            await combo.press('Enter');
            await expect(combo).toBeFocused();
          }
          await expect(combo).toContainText(name);
        };
        expect((await request.post(origin + '/__fixture__/reset')).ok()).toBe(true);
        if (mode === 'native') await context.addCookies([{name: 'ingress_session', value: 'f'.repeat(128),
          domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Strict'}]);
        await page.goto(base + '#household');
        if (mode === 'standalone') {
          await page.getByRole('button', {name: 'Sign in with Home Assistant', exact: true}).press('Enter');
          await page.getByRole('link', {name: 'Continue as fixture user', exact: true}).press('Enter');
        }
        await page.getByRole('textbox', {name: 'Household name', exact: true}).fill('Shopping sequence QA');
        await page.getByRole('textbox', {name: 'Timezone', exact: true}).fill('UTC');
        await page.getByRole('button', {name: 'Create household', exact: true}).press('Enter');
        const tabs = page.locator('vyp-ha-tabs');
        await activate(tabs.getByRole('link', {name: 'Inventory', exact: true}));
        const inventory = page.locator('domus-inventory');
        await inventory.getByRole('textbox', {name: 'Product name', exact: true}).fill('QA filters');
        await activate(inventory.getByRole('button', {name: 'Register product', exact: true}));
        await expect(inventory.getByRole('article', {name: 'QA filters', exact: true})).toBeVisible();
        await activate(tabs.getByRole('link', {name: 'Shopping', exact: true}));
        const shopping = page.locator('domus-shopping-workspace');
        await activate(shopping.getByRole('button', {name: 'New list', exact: true}));
        await shopping.getByRole('textbox', {name: 'List name', exact: true}).fill('QA supplies');
        const creatingList = page.waitForResponse(value => value.url() === commands && value.request().method() === 'POST');
        await activate(shopping.getByRole('button', {name: 'Save list', exact: true}));
        const createdList = await creatingList;
        expect(createdList.status()).toBe(200);
        const assertion = {'X-Domus-Context': (await createdList.request().allHeaders())['x-domus-context']};
        const catalog = await page.request.get(base + 'api/v1/inventory/shopping-lists', {headers: assertion});
        expect(catalog.ok()).toBe(true);
        const listId = (await catalog.json()).lists.find((list: {label: string}) => list.label === 'QA supplies').list_id;
        await page.getByLabel('Language', {exact: true}).selectOption(language);
        await expect(page.locator('html')).toHaveAttribute('lang', language);
        await activate(tabs.getByRole('link', {name: label('Household', 'Hogar'), exact: true}));
        const workspace = page.locator('domus-automation-sequences');
        const button = (english: string, spanish: string) => workspace.getByRole('button',
          {name: label(english, spanish), exact: true});
        await activate(button('Show sequences', 'Mostrar secuencias'));
        await activate(button('Add Shopping request', 'Añadir solicitud de compra'));
        await activate(button('Remove · 1. Task title', 'Quitar · 1. Título de la tarea'));
        await select(workspace.locator('#step-0'), 'QA filters');
        await select(workspace.locator('#shopping-list-0'), 'QA supplies');
        await workspace.getByRole('textbox', {name: label('Quantity to request · pieces', 'Cantidad solicitada · unidades')}).fill('2');
        const saving = page.waitForResponse(value => value.url() === api && value.request().method() === 'POST');
        await activate(button('Save draft', 'Guardar borrador'));
        expect((await saving).status()).toBe(200);
        await activate(button('Enable revision', 'Activar revisión'));
        await expect(workspace.getByRole('dialog')).toContainText(/QA filters.*2.*QA supplies/u);
        const enabling = page.waitForResponse(value => value.url().endsWith('/commands/enable'));
        await activate(button('Confirm', 'Confirmar'));
        expect((await enabling).status()).toBe(200);
        expect((await request.post(origin + '/__fixture__/automation-start')).ok()).toBe(true);
        const admitting = page.waitForResponse(value => value.url().endsWith('/commands/admit'));
        await activate(button('Run sequence', 'Ejecutar secuencia'));
        const admitted = await admitting;
        expect(admitted.status()).toBe(200);
        const history = admitted.url().replace(/\/commands\/admit$/u, '/runs?limit=1');
        await expect.poll(async () => {
          const response = await page.request.get(history, {headers: assertion});
          if (response.status() === 503) {
            expect(await response.json()).toMatchObject({state: 'blocked', code: 'storage_busy'});
            return null;
          }
          expect(response.ok()).toBe(true);
          return (await response.json()).runs[0]?.status;
        }, {timeout: 24_000}).toBe('completed');
        await activate(button('Refresh run', 'Actualizar ejecución'));
        const result = workspace.getByRole('link', {name: label('Open request in Shopping', 'Abrir solicitud en Compras'), exact: true});
        await expect(result).toHaveAttribute('href', new RegExp('^#shopping/list:' + listId + '/product:'));
        await activate(result);
        await expect(shopping.locator('#shopping-list-title')).toHaveText('QA supplies');
        await expect(shopping.getByText(label('Automation request · QA filters', 'Solicitud de automatización · QA filters'),
          {exact: true})).toBeVisible();
      });

      test('previews and executes both conditional paths from the advanced editor', async ({page, context, request}) => {
        test.setTimeout(110_000);
        page.setDefaultTimeout(10_000);
        const origin = `http://127.0.0.1:${mode === 'native' ? nativePort : standalonePort}`;
        const base = origin + (mode === 'native' ? ingress : '') + '/';
        const api = base + 'api/v1/automation/sequences';
        const inventoryCommands = base + 'api/v1/inventory/commands';
        const label = (english: string, spanish: string) => touch ? spanish : english;
        const activate = async (target: Locator) => {
          await expect(target).toBeEnabled();
          if (touch) await target.tap();
          else await target.press('Enter');
        };
        expect((await request.post(origin + '/__fixture__/reset')).ok()).toBe(true);
        if (mode === 'native') await context.addCookies([{name: 'ingress_session', value: 'f'.repeat(128),
          domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Strict'}]);
        await page.goto(base + '#household');
        if (mode === 'standalone') {
          await page.getByRole('button', {name: 'Sign in with Home Assistant', exact: true}).press('Enter');
          await page.getByRole('link', {name: 'Continue as fixture user', exact: true}).press('Enter');
        }
        await page.getByRole('textbox', {name: 'Household name', exact: true}).fill('Conditional sequence QA');
        await page.getByRole('textbox', {name: 'Timezone', exact: true}).fill('UTC');
        await page.getByRole('button', {name: 'Create household', exact: true}).press('Enter');
        const tabs = page.locator('vyp-ha-tabs');
        await activate(tabs.getByRole('link', {name: 'Inventory', exact: true}));
        const inventory = page.locator('domus-inventory');
        await inventory.getByRole('textbox', {name: 'Product name', exact: true}).fill('QA choice soap');
        let product = '', assertion = '';
        await page.route(inventoryCommands, async route => {
          if (route.request().method() !== 'POST') return route.continue();
          const response = await route.fetch({maxRetries: 0, maxRedirects: 0});
          expect(response.status()).toBe(200);
          product = (await response.json()).result.product_id as string;
          assertion = (await route.request().allHeaders())['x-domus-context'];
          await route.fulfill({response});
        }, {times: 1});
        const registering = page.waitForResponse(response => response.url() === inventoryCommands
          && response.request().method() === 'POST');
        await activate(inventory.getByRole('button', {name: 'Register product', exact: true}));
        expect((await registering).status()).toBe(200);
        await page.unroute(inventoryCommands);
        expect(product).toBeTruthy();
        expect(assertion).toBeTruthy();
        const csrf = await page.request.get(base + 'api/v1/auth/csrf');
        expect(csrf.ok()).toBe(true);
        const inventoryWrite = async (key: string, data: object) => {
          const response = await page.request.post(inventoryCommands, {data, headers: {
            Origin: origin, 'X-Domus-Context': assertion, 'X-CSRF-Token': (await csrf.json()).csrf_token,
            'Idempotency-Key': key,
          }});
          expect(response.ok(), await response.text()).toBe(true);
        };
        await inventoryWrite('choice-minimum', {action: 'inventory.configure-replenishment',
          product_id: product, minimum: '2', target: '4', expected_revision: '0'});
        await page.getByLabel('Language', {exact: true}).selectOption(language);
        await activate(tabs.getByRole('link', {name: label('Household', 'Hogar'), exact: true}));
        const workspace = page.locator('domus-automation-sequences');
        const button = (english: string, spanish: string) => workspace.getByRole('button',
          {name: label(english, spanish), exact: true});
        const field = (id: string) => workspace.locator('#' + id).getByRole('textbox');
        await activate(button('Show sequences', 'Mostrar secuencias'));
        await activate(button('Advanced editor', 'Editor avanzado'));
        await field('step-0').fill('Before choice');
        await activate(button('Add conditional choice', 'Añadir elección condicional'));
        await field('stock-product-choice-1').fill(product);
        await field('step-1-matching-0').fill('Only when low');
        const otherwise = workspace.getByRole('group', {name: label('Otherwise', 'Si no se cumple'), exact: true});
        await activate(otherwise.getByRole('button', {name: label('Add task to this path', 'Añadir tarea a esta ruta')}));
        await field('step-1-otherwise-0').fill('Only when stocked');
        await activate(button('Add task', 'Añadir tarea'));
        await field('step-2').fill('After choice');
        await activate(button('Preview', 'Previsualizar'));
        await expect(workspace.getByText(label('Possible paths in this plan', 'Rutas posibles en este plan'))).toBeVisible();
        await expect(workspace.getByText(label('Choice condition matches now', 'La condición de elección se cumple ahora'))).toBeVisible();
        let ruleId = '';
        await page.route(api, async route => {
          if (route.request().method() !== 'POST') return route.continue();
          const response = await route.fetch({maxRetries: 0, maxRedirects: 0});
          expect(response.status()).toBe(200);
          ruleId = (await response.json()).result.rule_id as string;
          await route.fulfill({response});
        }, {times: 1});
        const saving = page.waitForResponse(response => response.url() === api && response.request().method() === 'POST');
        await activate(button('Save draft', 'Guardar borrador'));
        const saved = await saving;
        expect(saved.status()).toBe(200);
        await page.unroute(api);
        expect(ruleId).toBeTruthy();
        await expect(workspace.getByText(label('This plan has a conditional choice. Open Advanced to edit it; switching views keeps your changes.',
          'Este plan tiene una elección condicional. Ábrelo en Avanzado para editarlo; cambiar de vista conserva tus cambios.'))).toBeVisible();
        await activate(button('Open Advanced editor', 'Abrir editor avanzado'));
        await expect(field('step-1-otherwise-0')).toHaveValue('Only when stocked');
        await activate(button('Simple editor', 'Editor sencillo'));
        await activate(button('Open Advanced editor', 'Abrir editor avanzado'));
        await expect(field('step-1-otherwise-0')).toHaveValue('Only when stocked');
        await activate(button('Enable revision', 'Activar revisión'));
        await activate(button('Confirm', 'Confirmar'));
        expect((await request.post(origin + '/__fixture__/automation-start')).ok()).toBe(true);
        const run = async (chosen: 'matching' | 'otherwise', positions: number[], viaUI: boolean) => {
          const admit = api + '/' + ruleId + '/commands/admit';
          let runId = '';
          if (viaUI) {
            await page.route(admit, async route => {
              const response = await route.fetch({maxRetries: 0, maxRedirects: 0});
              expect(response.status()).toBe(200);
              runId = (await response.json()).result.run_id as string;
              await route.fulfill({response});
            }, {times: 1});
            const admitting = page.waitForResponse(response => response.url() === admit);
            await activate(button('Run sequence', 'Ejecutar secuencia'));
            expect((await admitting).status()).toBe(200);
            await page.unroute(admit);
          } else {
            const response = await page.request.post(admit, {data: {revision: '1', expected_control_revision: '1'},
              headers: {Origin: origin, 'X-Domus-Context': assertion,
                'X-CSRF-Token': (await csrf.json()).csrf_token, 'Idempotency-Key': 'second-choice-run'}});
            expect(response.ok(), await response.text()).toBe(true);
            runId = (await response.json()).result.run_id as string;
          }
          expect(runId).toBeTruthy();
          let detail: {status: string; chosen_path: string; skipped_steps: number; results: {index: number}[]} | undefined;
          await expect.poll(async () => {
            const response = await page.request.get(api + '/runs/' + runId, {headers: {'X-Domus-Context': assertion}});
            if (response.status() === 503) return null;
            expect(response.ok()).toBe(true);
            detail = await response.json();
            return detail!.status;
          }, {timeout: 30_000}).toBe('completed');
          expect(detail).toMatchObject({chosen_path: chosen, skipped_steps: 1});
          expect(detail!.results.map(item => item.index)).toEqual(positions);
          await activate(button('Run history', 'Historial de ejecuciones'));
          await activate(workspace.getByRole('button', {name: new RegExp('^' + label('Completed', 'Completada'))}).first());
          await expect(workspace.getByText(label('Chosen path', 'Ruta elegida'))).toBeVisible();
          await expect(workspace).toContainText(label('Skipped', 'Omitido'));
        };
        await run('matching', [0, 2, 4], true);
        await inventoryWrite('choice-restock', {action: 'inventory.intake', product_id: product, quantity: '4'});
        await run('otherwise', [0, 3, 4], false);
      });
    });
  }
}
