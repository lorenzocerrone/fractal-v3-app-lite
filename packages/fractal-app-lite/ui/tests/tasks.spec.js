// The Tasks page: the task packages of the application, for every project. It says
// where each package runs and what uses it, shows each task, and registers and
// unregisters a package. It installs nothing.
import { test, expect } from '@playwright/test';
import { demo, openProject, openStep, runButton } from './helpers.js';

const PACKAGE = 'example-tasks';
const exact = (page, text) => page.getByText(text, { exact: true });

test('a task package: where it runs, its tasks, and it goes and comes back', async ({ page, request }) => {
	await demo(request, 'tasks-a');
	await page.goto('/tasks');
	const list = page.getByTestId('package-list');
	const row = list.getByTestId('package-row').filter({ has: exact(page, PACKAGE) });
	const found = list.getByTestId('found-package').filter({ has: exact(page, PACKAGE) });
	const missing = list.getByTestId('missing-package').filter({ has: exact(page, PACKAGE) });

	// The package is registered, and its environment is there.
	await expect(row).toHaveAttribute('data-state', 'ok');
	await expect(row).toContainText('4 tasks · 1 scan task · used by');
	await expect(found).toHaveCount(0);
	await row.click();
	await expect(page).toHaveURL(/\/tasks\/example-tasks\?version=1\.0\.0$/);
	const detail = page.getByTestId('package-detail');
	await expect(detail.getByRole('heading', { name: PACKAGE })).toBeVisible();
	await expect(detail.getByTestId('package-state')).toHaveText('ready');
	await expect(detail.getByTestId('package-bin')).toHaveText(/\/bin$/);
	await expect(detail).toContainText('the default environment');
	await expect(detail.getByTestId('package-users').getByRole('link', { name: 'tasks-a', exact: true })).toBeVisible();

	// A task: what it does, what it takes, and its parameters with their defaults.
	// The form changes nothing.
	const task = (name) => detail.getByTestId('task-row').filter({ has: exact(page, name) });
	await expect(detail.getByTestId('task-row')).toHaveCount(5);
	await expect(detail.getByTestId('task-row').first()).toContainText('scan task');
	await expect(task('segment')).toHaveAttribute('data-open', 'false');
	await task('segment').getByRole('link').click();
	await expect(page).toHaveURL(/version=1\.0\.0&task=segment$/);
	await expect(task('segment')).toHaveAttribute('data-open', 'true');
	await expect(task('segment').getByTestId('task-doc')).toContainText('Segment the bright objects');
	await expect(task('segment').getByTestId('task-doc')).toContainText('The image to segment.');
	const threshold = task('segment').getByLabel('threshold', { exact: true });
	await expect(threshold).toBeDisabled();
	await expect(threshold).toHaveAttribute('placeholder', '0.5');
	await expect(task('segment').getByTestId('param-default').first()).toHaveAttribute('data-value', '0.5');
	const limits = task('segment').locator('[data-testid="param-limits"][data-name="threshold"]');
	await expect(limits).toHaveAttribute('data-exclusive-minimum', '0');
	await expect(limits).toHaveAttribute('data-exclusive-maximum', '1');
	// The address holds the task: a reload keeps it, and a click folds it.
	await page.reload();
	await expect(task('segment')).toHaveAttribute('data-open', 'true');
	await task('segment').getByRole('link').click();
	await expect(task('segment')).toHaveAttribute('data-open', 'false');
	await expect(page).toHaveURL(/version=1\.0\.0$/);

	// From a step of a project to its task.
	await openProject(page, 'tasks-a');
	const editor = await openStep(page, 'Segment nuclei');
	await editor.getByTestId('section-docs').getByRole('button').first().click();
	await editor.getByTestId('task-link').click();
	await expect(page).toHaveURL(/\/tasks\/example-tasks\?version=1\.0\.0&task=segment$/);
	await expect(task('segment')).toHaveAttribute('data-open', 'true');

	// Unregister: the page says what stays and which projects use the package.
	await detail.getByRole('button', { name: 'unregister…' }).click();
	await expect(detail.getByTestId('unregister-words')).toContainText('Its environment stays as it is');
	await expect(detail.getByTestId('unregister-words')).toContainText(/projects? uses? it/);
	await detail.getByRole('button', { name: 'cancel' }).click();
	await expect(detail.getByTestId('unregister-words')).toHaveCount(0);
	await detail.getByRole('button', { name: 'unregister…' }).click();
	await detail.getByRole('button', { name: 'Unregister', exact: true }).click();
	await expect(page).toHaveURL(/\/tasks$/);
	await expect(row).toHaveCount(0);
	// The environment is as it was: its command is found, and the workflows that
	// name the package miss it.
	await expect(found).toContainText('in the default environment');
	await expect(missing.getByRole('link', { name: 'tasks-a', exact: true })).toBeVisible();

	// The project says it, and leads back here.
	await openProject(page, 'tasks-a');
	await expect(runButton(page)).toContainText('Cannot run');
	await page.getByTestId('outline-row').filter({ has: exact(page, 'Segment nuclei') }).click();
	const lost = page.getByTestId('step-editor');
	await expect(lost).toContainText('No registered manifest has the task');
	await lost.getByRole('link', { name: 'Tasks' }).click();
	await expect(page).toHaveURL(/\/tasks\/example-tasks\?version=1\.0\.0$/);
	await expect(page.getByTestId('no-package')).toContainText('No task package with this name and this version is registered');
	await expect(page.getByTestId('no-package').getByRole('link', { name: 'tasks-a', exact: true })).toBeVisible();

	// A command that no environment has is refused, with the reason on the page.
	await page.getByTestId('no-package').getByRole('link', { name: 'Register a task package' }).click();
	const register = page.getByTestId('register-package');
	await register.getByLabel('the command of the package').fill('no-such-tasks');
	await register.getByRole('button', { name: 'Register', exact: true }).click();
	await expect(page.getByTestId('error')).toContainText('no-such-tasks is not a command of the environment');

	// Register what the place holds: one click, and the package is back.
	await found.getByRole('button', { name: 'Register' }).click();
	await expect(page).toHaveURL(/\/tasks\/example-tasks\?version=1\.0\.0$/);
	await expect(detail.getByTestId('package-state')).toHaveText('ready');
	await expect(row).toHaveAttribute('data-state', 'ok');
	await expect(found).toHaveCount(0);
	await expect(missing).toHaveCount(0);
	await openProject(page, 'tasks-a');
	await expect(runButton(page)).toContainText(/Run · \d+ jobs?/);
});

test('how a package gets an environment, and what the application sees', async ({ page, request }) => {
	await demo(request, 'tasks-b', {}, false);
	await page.goto('/tasks');
	await page.getByRole('link', { name: 'Install a task package' }).click();
	await expect(page).toHaveURL(/\/tasks\?show=install$/);
	const help = page.getByTestId('install-help');
	await expect(help).toContainText('This application installs nothing');
	await expect(help.locator('tr', { hasText: 'the default environment' }).first()).toContainText('/bin');
	await expect(help.locator('tr', { hasText: `${PACKAGE} 1.0.0` })).toContainText('the default environment');
	// The application made its runner: it reads the map of the environments again.
	await help.getByRole('button', { name: /read them now/ }).click();
	await expect(page.getByTestId('error')).toHaveCount(0);
	await expect(page.getByTestId('package-row').filter({ has: exact(page, PACKAGE) })).toHaveAttribute('data-state', 'ok');

	// A manifest as JSON: a text that is no JSON is said on the page, and a manifest
	// that names a program outside the environment is refused.
	await page.getByRole('link', { name: 'Register by a command or a manifest' }).click();
	const register = page.getByTestId('register-package');
	const text = register.getByLabel('the JSON of a manifest');
	await text.fill('{"package": ');
	await register.getByRole('button', { name: 'Register the manifest' }).click();
	await expect(page.getByTestId('error')).toContainText('the manifest is not JSON');
	const manifest = (await (await request.get('/api/packages')).json()).find((one) => one.package === PACKAGE);
	const other = { ...manifest, package: 'other-tasks', tasks: [{ ...manifest.tasks[0], command: '/bin/sh -c x' }], scan_tasks: [] };
	await text.fill(JSON.stringify(other));
	await register.getByRole('button', { name: 'Register the manifest' }).click();
	await expect(page.getByTestId('error')).toContainText('is not a command of the environment');
	await expect(page.getByTestId('package-row').filter({ has: exact(page, 'other-tasks') })).toHaveCount(0);
});
