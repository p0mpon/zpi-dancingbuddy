import React from 'react';
import {render, screen} from '@testing-library/react';
import {MemoryRouter, Route, Routes} from 'react-router-dom';
import LoginRequiredRoute from '../LoginRequiredRoute';
import {useAuth} from '../../context/AuthContext';

jest.mock('../../context/AuthContext', () => ({
    useAuth: jest.fn(),
}));

describe('LoginRequiredRoute', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('renders loading state when auth is loading', () => {
        useAuth.mockReturnValue({user: null, loading: true});

        render(
            <MemoryRouter initialEntries={['/protected']}>
                <Routes>
                    <Route element={<LoginRequiredRoute/>}>
                        <Route path="/protected" element={<div>Protected Content</div>}/>
                    </Route>
                </Routes>
            </MemoryRouter>
        );

        expect(screen.getByText('Loading...')).toBeInTheDocument();
        expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
    });

    it('renders child route when user is authenticated', () => {
        useAuth.mockReturnValue({user: {username: 'dancer1'}, loading: false});

        render(
            <MemoryRouter initialEntries={['/protected']}>
                <Routes>
                    <Route element={<LoginRequiredRoute/>}>
                        <Route path="/protected" element={<div>Protected Content</div>}/>
                    </Route>
                </Routes>
            </MemoryRouter>
        );

        expect(screen.getByText('Protected Content')).toBeInTheDocument();
    });

    it('redirects to /login when user is not authenticated', () => {
        useAuth.mockReturnValue({user: null, loading: false});

        render(
            <MemoryRouter initialEntries={['/protected']}>
                <Routes>
                    <Route path="/login" element={<div>Login Page</div>}/>
                    <Route element={<LoginRequiredRoute/>}>
                        <Route path="/protected" element={<div>Protected Content</div>}/>
                    </Route>
                </Routes>
            </MemoryRouter>
        );

        expect(screen.getByText('Login Page')).toBeInTheDocument();
        expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
    });
});
