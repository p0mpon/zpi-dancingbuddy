import React from 'react';
import {render, screen} from '@testing-library/react';
import UserAvatar from '../UserAvatar';

describe('UserAvatar', () => {
    it('renders image with provided avatarUrl', () => {
        render(<UserAvatar avatarUrl="https://example.com/avatar.png" size="48px"/>);
        const img = screen.getByAltText('User Avatar');
        expect(img).toHaveAttribute('src', 'https://example.com/avatar.png');
    });

    it('renders placeholder image when avatarUrl is not provided', () => {
        render(<UserAvatar avatarUrl={null} size="48px"/>);
        const img = screen.getByAltText('User Avatar');
        expect(img).toHaveAttribute('src', 'https://placehold.co/100x100/3b82f6/ffffff?text=NA');
    });
});
