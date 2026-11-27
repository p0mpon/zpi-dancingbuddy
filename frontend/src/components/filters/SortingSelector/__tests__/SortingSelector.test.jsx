import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import SortingSelector from '../SortingSelector';
import useVideoQueryParams from '../../../../hooks/useVideoListParams';
import {SORTING_OPTIONS} from '../../../../config/filters';

jest.mock('../../../../hooks/useVideoListParams', () => jest.fn());

describe('SortingSelector', () => {
    it('renders all sorting options and marks the active one', () => {
        const setSort = jest.fn();
        const activeKey = SORTING_OPTIONS[0].key;
        useVideoQueryParams.mockReturnValue({sort: activeKey, setSort});

        render(<SortingSelector/>);

        expect(screen.getByRole('radiogroup', {name: 'Sort videos'})).toBeInTheDocument();
        SORTING_OPTIONS.forEach((opt) => {
            const radio = screen.getByRole('radio', {name: opt.value});
            expect(radio).toBeInTheDocument();
            expect(radio).toHaveAttribute('aria-checked', String(opt.key === activeKey));
        });
    });

    it('calls setSort with the clicked option key', () => {
        const setSort = jest.fn();
        useVideoQueryParams.mockReturnValue({sort: SORTING_OPTIONS[0].key, setSort});

        render(<SortingSelector/>);

        const secondOption = SORTING_OPTIONS[1];
        fireEvent.click(screen.getByRole('radio', {name: secondOption.value}));
        expect(setSort).toHaveBeenCalledWith(secondOption.key);
    });
});
