import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import ConfirmActionModal from '../ConfirmActionModal';

describe('ConfirmActionModal', () => {
    const baseDetails = {
        title: 'Delete Video',
        body: 'Are you sure you want to delete this video?',
        confirmText: 'Delete',
        variant: 'danger',
    };

    it('renders nothing when details is null', () => {
        const {container} = render(
            <ConfirmActionModal
                show={true}
                details={null}
                onConfirm={jest.fn()}
                onCancel={jest.fn()}
            />
        );
        expect(container.firstChild).toBeNull();
    });

    it('renders title, body, and buttons when details are provided', () => {
        render(
            <ConfirmActionModal
                show={true}
                details={baseDetails}
                onConfirm={jest.fn()}
                onCancel={jest.fn()}
            />
        );

        expect(screen.getByText('Delete Video')).toBeInTheDocument();
        expect(screen.getByText('Are you sure you want to delete this video?')).toBeInTheDocument();
        expect(screen.getByRole('button', {name: 'Cancel'})).toBeInTheDocument();
        expect(screen.getByRole('button', {name: 'Delete'})).toBeInTheDocument();
    });

    it('calls onConfirm and onCancel when respective buttons are clicked', () => {
        const onConfirm = jest.fn();
        const onCancel = jest.fn();

        render(
            <ConfirmActionModal
                show={true}
                details={baseDetails}
                onConfirm={onConfirm}
                onCancel={onCancel}
            />
        );

        fireEvent.click(screen.getByRole('button', {name: 'Cancel'}));
        expect(onCancel).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', {name: 'Delete'}));
        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('displays error alert when error prop is provided', () => {
        render(
            <ConfirmActionModal
                show={true}
                details={baseDetails}
                onConfirm={jest.fn()}
                onCancel={jest.fn()}
                error="Failed to delete video"
            />
        );

        expect(screen.getByText('Failed to delete video')).toBeInTheDocument();
    });

    it('disables buttons and hides confirmText while submitting', () => {
        render(
            <ConfirmActionModal
                show={true}
                details={baseDetails}
                onConfirm={jest.fn()}
                onCancel={jest.fn()}
                isSubmitting={true}
            />
        );

        expect(screen.getByRole('button', {name: 'Cancel'})).toBeDisabled();
        expect(screen.queryByRole('button', {name: 'Delete'})).not.toBeInTheDocument();
    });
});
