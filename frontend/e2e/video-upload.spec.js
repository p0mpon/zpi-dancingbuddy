import {expect, test} from '@playwright/test';
import {setupApiMocks} from './helpers/apiMock';

test.describe('Video upload flow', () => {
    test('opens upload modal and submits a new video', async ({page}) => {
        await setupApiMocks(page, {authenticated: true});

        await page.goto('/');
        await page.getByRole('button', {name: /upload video/i}).click();

        const modal = page.getByRole('dialog');
        await expect(modal).toBeVisible();

        // Fill title and description if present
        const titleInput = modal.locator('input[type="text"]').first();
        if (await titleInput.isVisible()) {
            await titleInput.fill('Uploaded Dance');
        }

        // Attach a dummy video file
        const fileInput = modal.locator('input[type="file"]').first();
        await fileInput.setInputFiles({
            name: 'dance.mp4',
            mimeType: 'video/mp4',
            buffer: Buffer.from('fake video content'),
        });

        const difficultySelect = modal.locator('select').first();
        if (await difficultySelect.isVisible()) {
            await difficultySelect.selectOption({index: 1});
        }

        await modal.locator('button[type="submit"]').click();
        await expect(
            modal.getByText(/uploaded successfully/i).or(page.getByText('Uploaded Dance'))
        ).toBeVisible();
    });
});
