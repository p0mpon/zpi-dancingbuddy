import {expect, test} from '@playwright/test';
import {setupApiMocks} from './helpers/apiMock';

test.describe('Video editing flow', () => {
    test('edits a video from My Videos', async ({page}) => {
        await setupApiMocks(page, {authenticated: true});

        await page.goto('/my-videos');
        await expect(page.getByText('Hip Hop Groove')).toBeVisible();

        // Open edit modal via edit button
        await page.getByRole('button', {name: /edit/i}).first().click();

        const modal = page.getByRole('dialog');
        await expect(modal).toBeVisible();

        const titleInput = modal.locator('input').first();
        await titleInput.fill('Hip Hop Groove Updated');

        await modal.getByRole('button', {name: /save changes/i}).click();
        await modal.getByRole('button', {name: /close/i}).click().catch(() => {
        });
        await expect(page.getByText('Hip Hop Groove Updated')).toBeVisible();
    });
});
