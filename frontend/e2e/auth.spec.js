import {expect, test} from '@playwright/test';
import {setupApiMocks} from './helpers/apiMock';

test.describe('Authentication flow', () => {
    test('register -> logout', async ({page}) => {
        await setupApiMocks(page, {authenticated: false});

        await page.goto('/register');
        await page.locator('input[name="username"]').fill('newdancer1');
        await page.locator('input[name="nickname"]').fill('NewDancer');
        await page.locator('input[name="password"]').fill('StrongPass123!');
        await page.locator('input[name="confirmPassword"]').fill('StrongPass123!');
        await page.getByRole('button', {name: /create account/i}).click();

        await expect(page).toHaveURL('/');

        // Logout via /logout route
        await page.goto('/logout');
        await expect(page).toHaveURL('/');
    });

    test('login -> logout', async ({page}) => {
        await setupApiMocks(page, {authenticated: false});

        await page.goto('/login');
        await page.locator('input[name="username"]').fill('dancer123');
        await page.locator('input[name="password"]').fill('StrongPass123!');
        await page.getByRole('button', {name: /sign in/i}).click();

        await expect(page).toHaveURL('/');

        // Logout via UserMenu or /logout
        await page.goto('/logout');
        await expect(page).toHaveURL('/');
    });
});
