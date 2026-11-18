import { expect, test, type Page } from '@playwright/test';

test.describe('Roadmap visual smoke checks', () => {
  test.describe.configure({ timeout: 120_000 });

  test('renders Calendar, Journal Templates, and Statistics at desktop and narrow widths', async (
    { page },
    testInfo
  ) => {
    await page.goto('/');
    await expect(page.locator('[data-testid="habit-calendar"]:visible')).toBeVisible();
    await page.getByRole('button', { name: 'Week', exact: true }).click();
    await expect(page).toHaveURL(/view=week/);
    await expect(
      page.getByRole('button', { name: 'Week', exact: true })
    ).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Day', exact: true }).click();
    await expect(page).toHaveURL(/view=day/);
    await page.screenshot({
      path: testInfo.outputPath('calendar-desktop.png'),
      fullPage: true,
    });

    await page.goto('/settings/journal-templates');
    await expect(
      page.getByRole('heading', { name: 'Journal templates' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'New template' }).click();
    await expect(page.getByRole('dialog', { name: 'New template' })).toBeVisible();
    await expect(page.getByLabel('Template text')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.screenshot({
      path: testInfo.outputPath('templates-desktop.png'),
      fullPage: true,
    });

    await page.goto('/stats');
    await expect(page.getByRole('heading', { name: 'Statistics' })).toBeVisible();
    await expect(page.getByRole('form', { name: 'Statistics filters' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Day tasks' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText(
      'Private habits are hidden'
    );
    await page.screenshot({
      path: testInfo.outputPath('statistics-desktop.png'),
      fullPage: true,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    for (const [name, url, ready] of [
      ['calendar', '/?view=week', page.locator('[data-testid="habit-calendar"]:visible')],
      [
        'templates',
        '/settings/journal-templates',
        page.getByRole('heading', { name: 'Journal templates' }),
      ],
      [
        'statistics',
        '/stats',
        page.getByRole('heading', { name: 'Statistics' }),
      ],
      [
        'quotes',
        '/settings/quotes',
        page.getByRole('heading', { name: 'Quote library' }),
      ],
    ] as const) {
      await page.goto(url);
      await expect(ready).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: testInfo.outputPath(`${name}-narrow.png`),
      });
    }

    for (const viewport of [
      { name: 'phone-375', width: 375, height: 812 },
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'landscape', width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/?view=month');
      await expect(page.locator('[data-testid="habit-calendar"]:visible')).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({ path: testInfo.outputPath(`calendar-${viewport.name}.png`) });
    }

    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?view=week');
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('body')).toHaveCSS('font-family', /Plus Jakarta Sans/);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath('calendar-dark-reduced-motion.png') });
  });

  test('shows both locked and unlocked privacy states and restores the test account', async (
    { page },
    testInfo
  ) => {
    const testPin = '246810';
    let pinConfigured = false;

    try {
      await page.goto('/private');
      await expect(page.getByRole('heading', { name: /Private|Create your privacy PIN/ })).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath('privacy-locked.png'),
        fullPage: true,
      });

      const pinInput = page.getByLabel(/^(New six|Six)-digit PIN$/);
      await pinInput.fill(testPin);
      const createPin = page.getByRole('button', { name: 'Create PIN and unlock' });
      if (await createPin.isVisible()) {
        await clickServerAction(page, 'Create PIN and unlock');
      } else {
        await clickServerAction(page, 'Change PIN');
      }
      pinConfigured = true;

      await page.goto('/private');
      await expect(page.getByText('Unlocked temporarily on this device.')).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath('privacy-unlocked.png'),
        fullPage: true,
      });

      await page.goto('/settings');
      await clickServerAction(page, 'Lock now');
      await expect(page.getByText('Private items are locked.')).toBeVisible();
      await page.goto('/private');
      await expect(page.getByText('Private items stay hidden')).toBeVisible();
    } finally {
      if (pinConfigured) {
        await page.goto('/settings');
        const removePin = page.getByRole('button', { name: 'Remove PIN' });
        if (await removePin.isVisible()) {
          await page.getByLabel('Six-digit PIN').fill(testPin);
          await clickServerAction(page, 'Remove PIN');
          await expect(page.getByRole('button', { name: 'Create PIN and unlock' })).toBeVisible();
        }
      }
    }
  });

  test('renders Planner V1 in both orientations across responsive widths', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/planner?orientation=vertical&view=week');
    await expect(page.getByRole('heading', { name: 'Planner', level: 1 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Weekly schedule, vertical time axis' })).toBeVisible();
    await expect(page.getByLabel('All-day events', { exact: true }).getByText('All day', { exact: true })).toBeVisible();
    // Orientation, Calendars and the Daily log live in the "More planner options" menu.
    await page.getByRole('button', { name: 'More planner options' }).click();
    await expect(page.getByRole('button', { name: 'vertical', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Add event' }).click();
    const eventDialog = page.getByRole('dialog', { name: 'New event' });
    await expect(eventDialog.getByLabel('Title')).toBeVisible();
    await expect(eventDialog.getByLabel('Start time')).toBeVisible();
    await eventDialog.getByRole('combobox', { name: 'Repeat' }).click();
    await page.getByRole('option', { name: 'Weekly' }).click();
    await expect(eventDialog.getByRole('group', { name: 'Recurrence' })).toBeVisible();
    await eventDialog.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Manage' }).click();
    const calendarsDialog = page.getByRole('dialog', { name: 'Calendars' });
    await expect(calendarsDialog.getByRole('button', { name: 'Edit' })).toBeVisible();
    await expect(calendarsDialog.getByRole('button', { name: 'Create calendar' })).toBeVisible();
    await calendarsDialog.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'More planner options' }).click();
    await page.getByRole('button', { name: 'horizontal', exact: true }).click();
    await expect(page).toHaveURL(/orientation=horizontal/);
    await expect(page.getByRole('region', { name: 'Weekly schedule, horizontal time axis' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('planner-horizontal-desktop.png') });

    for (const viewport of [
      { name: 'phone-375', width: 375, height: 812 },
      { name: 'phone-390', width: 390, height: 844 },
      { name: 'tablet-portrait', width: 768, height: 1024 },
      { name: 'tablet-landscape', width: 1024, height: 768 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/planner?orientation=vertical&view=week');
      await expect(page.getByRole('heading', { name: 'Planner', level: 1 })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      if (viewport.width < 768) {
        await expect(page.getByLabel(/All-day events for/)).toBeVisible();
      }
      if (viewport.width === 1024) {
        // The full week's day headers fit at this width (the dates change with the current week).
        await expect(page.getByRole('row').getByRole('button', { name: /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+/ })).toHaveCount(7);
      }
      if (viewport.width < 1024) {
        await page.getByRole('button', { name: 'More planner options' }).click();
        await page.getByRole('menuitem', { name: 'Day log' }).click();
        await expect(page.getByRole('dialog', { name: 'Daily log' })).toBeVisible();
        await page.getByRole('button', { name: 'Close modal' }).click();
      }
      await page.screenshot({ path: testInfo.outputPath(`planner-${viewport.name}.png`) });
    }

    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/planner?orientation=horizontal&view=week');
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expectNoHorizontalOverflow(page);
    await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath('planner-dark-reduced-motion.png') });

    await page.goto('/settings/planner');
    await expect(page.getByRole('heading', { name: 'Connected accounts' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Google Calendar' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Microsoft Outlook' })).toBeVisible();
    await expect(page.getByText('Setup required')).toHaveCount(2);
    await expect(page.getByRole('link', { name: /Connect Google Calendar/ })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Daily-log templates' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Weekday defaults' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath('planner-integrations-settings.png'), fullPage: true });
  });
});

async function expectNoHorizontalOverflow(page: Page) {
  const layout = await page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const overflowingElements = [...document.querySelectorAll<HTMLElement>('body *')]
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          className: element.className,
          text: element.innerText?.slice(0, 80),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
        };
      })
      .filter((element) => element.left < -1 || element.right > viewportWidth + 1)
      .slice(0, 8);

    return {
      viewportWidth,
      scrollWidth: document.documentElement.scrollWidth,
      overflowingElements,
    };
  });

  expect(layout.scrollWidth, JSON.stringify(layout, null, 2)).toBeLessThanOrEqual(
    layout.viewportWidth + 1
  );
}

async function clickServerAction(page: Page, buttonName: string) {
  const responsePromise = page.waitForResponse((response) => {
    const headers = response.request().headers();
    return response.request().method() === 'POST' && Boolean(headers['next-action']);
  });
  await page.getByRole('button', { name: buttonName, exact: true }).click();
  const response = await responsePromise;
  expect(response.ok(), `${buttonName} server action failed`).toBe(true);
}
