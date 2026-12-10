import { expect, test } from '@playwright/test';

const adminEmail = process.env.E2E_ADMIN_EMAIL || 'admin@queueguard.local';
const adminPassword = process.env.E2E_ADMIN_PASSWORD || 'ChangeMe123!';
const memberEmail = process.env.E2E_MEMBER_EMAIL || 'member@queueguard.local';
const memberPassword = process.env.E2E_MEMBER_PASSWORD || 'ChangeMe123!';

test.describe('QueueGuard Smoke Suite', () => {
  test('login and organization queue workflow', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(adminEmail);
    await page.getByLabel('Password').fill(adminPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto('/queues');
    await expect(
      page.getByRole('heading', { name: 'Business Queues' }),
    ).toBeVisible();
  });

  test('platform-admin console access for PLATFORM_ADMIN', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(adminEmail);
    await page.getByLabel('Password').fill(adminPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await page.goto('/admin/overview');
    await expect(
      page.getByRole('heading', { name: 'Platform Operations Overview' }),
    ).toBeVisible();
  });

  test('MEMBER is denied platform-admin routes', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(memberEmail);
    await page.getByLabel('Password').fill(memberPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await page.goto('/admin/overview');
    await expect(page).toHaveURL(/\/unauthorized/);
    await expect(
      page.getByText('Access denied for current role'),
    ).toBeVisible();
  });
});
