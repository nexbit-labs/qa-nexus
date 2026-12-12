// Sample output of `npx playwright codegen --target playwright-test http://localhost:4599` on tests/fixtures/app (sign-up flow).
// The gmail address is invented: it stands in for personal data a person types while recording.
import { test, expect } from '@playwright/test';

test('test', async ({ page }) => {
  await page.goto('http://localhost:4599/');
  await expect(page.getByRole('heading', { name: 'Welcome to Fixture Shop' })).toBeVisible();
  await page.getByRole('link', { name: 'Sign up' }).click();
  await expect(page.getByRole('heading', { name: 'Create account' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Email' }).click();
  await page.getByRole('textbox', { name: 'Email' }).fill('priya.sharma1987@gmail.com');
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByText('"ok":true')).toBeVisible();
});
