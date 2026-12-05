import {expect, test} from '@playwright/test';
import {setupApiMocks} from './helpers/apiMock';

test.describe('Navigation and video selection', () => {
    test('navigates between pages and selects a video', async ({page}) => {
        await setupApiMocks(page, {authenticated: true});

        await page.goto('/');
        await expect(page.getByText('Salsa Basics')).toBeVisible();

        // Navigate to My Videos
        await page.goto('/my-videos');
        await expect(page.getByText('Hip Hop Groove')).toBeVisible();

        // Navigate back home and click the PLAY button on a video card to go to practice page
        await page.goto('/');
        await page.getByRole('button', {name: /play salsa basics/i}).click();
        await expect(page).toHaveURL(/\/video\/101/);
    });
});
