import { expect, test, type Page } from '@playwright/test';

test.describe('Roadmap visual smoke checks', () => {
  test.describe.configure({ timeout: 120_000 });

  test('renders Calendar, Journal Templates, and Statistics at desktop and narrow widths', async (
    { page },
    testInfo
  ) => {
    await page.goto('/');
    await expect(page.getByTestId('habit-calendar')).toBeVisible();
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
      ['calendar', '/?view=week', page.getByTestId('habit-calendar')],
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
      await expect(page.getByTestId('habit-calendar')).toBeVisible();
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
