import {expect, test} from '@playwright/test';
import {setupApiMocks} from './helpers/apiMock';

test.describe('Practice and scoring flow', () => {
    test('opens practice page and views score page', async ({page}) => {
        await setupApiMocks(page, {authenticated: true});

        await page.goto('/video/101');
        await expect(page.getByRole('button', {name: /exit dance/i})).toBeVisible();

        // Navigate to score page for an attempt
        await page.goto('/score/501');
        await expect(page.getByText(/88\.5|89/)).toBeVisible();
    });
});
