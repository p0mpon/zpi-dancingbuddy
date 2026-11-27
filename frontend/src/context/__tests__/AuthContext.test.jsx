import React from "react";
import {act, render, screen, waitFor} from "@testing-library/react";
import {AuthProvider, useAuth} from "../AuthContext";
import {getCSRFToken, getCurrentUser, loginUser, logoutUser, registerUser,} from "../../api/calls";

jest.mock("../../api/calls", () => ({
    getCSRFToken: jest.fn(),
    getCurrentUser: jest.fn(),
    loginUser: jest.fn(),
    registerUser: jest.fn(),
    logoutUser: jest.fn(),
}));

function AuthHarness({onReady}) {
    const auth = useAuth();
    React.useEffect(() => {
        onReady(auth);
    }, [auth, onReady]);
    return <div>{auth.loading ? "loading" : auth.user ? auth.user.username : "anon"}</div>;
}

describe("AuthContext", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        getCSRFToken.mockResolvedValue({});
        getCurrentUser.mockResolvedValue(null);
    });

    test("initializes CSRF and fetches current user on mount", async () => {
        getCurrentUser.mockResolvedValue({username: "alice"});
        let latestAuth;

        render(
            <AuthProvider>
                <AuthHarness onReady={(a) => (latestAuth = a)}/>
            </AuthProvider>
        );

        await waitFor(() => expect(screen.getByText("alice")).toBeInTheDocument());
        expect(getCSRFToken).toHaveBeenCalledTimes(1);
        expect(latestAuth.loading).toBe(false);
    });

    test("login, register, and logout update user state", async () => {
        let latestAuth;
        render(
            <AuthProvider>
                <AuthHarness onReady={(a) => (latestAuth = a)}/>
            </AuthProvider>
        );

        await waitFor(() => expect(screen.getByText("anon")).toBeInTheDocument());

        loginUser.mockResolvedValue({});
        getCurrentUser.mockResolvedValueOnce({username: "bob"});

        await act(async () => {
            await latestAuth.login({username: "bob", password: "123"});
        });
        expect(screen.getByText("bob")).toBeInTheDocument();

        logoutUser.mockResolvedValue({});
        await act(async () => {
            await latestAuth.logout();
        });
        expect(screen.getByText("anon")).toBeInTheDocument();

        registerUser.mockResolvedValue({});
        getCurrentUser.mockResolvedValueOnce({username: "carol"});
        await act(async () => {
            await latestAuth.register({username: "carol", nickname: "Carol", password: "123"});
        });
        expect(registerUser).toHaveBeenCalled();
        expect(loginUser).toHaveBeenCalledWith({username: "carol", password: "123"});
        expect(screen.getByText("carol")).toBeInTheDocument();
    });
});
