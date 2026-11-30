import { createContext, useContext, useState, useEffect } from 'react';
import {getCSRFToken, getCurrentUser, loginUser, logoutUser, registerUser} from "../api/calls";

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    const refreshUser = async () => {
        try {
            const userData = await getCurrentUser();
            setUser(userData);
            return userData;
        } catch (error) {
            console.error("Failed to refresh user:", error);
            return null;
        }
    };

    useEffect(() => {
        const initializeApp = async () => {
            try {
                await getCSRFToken();
                await refreshUser();
            } catch (error) {
                console.error("Failed to initialize security context:", error);
            } finally {
                setLoading(false);
            }
        };

        initializeApp();
    }, []);

    const login = async (userData) => {
        // userData = { username: '...', password: '...' }
        await loginUser(userData);

        await refreshUser();
    };

    const register = async (userData) => {
        // userData = { nickname: '...', username: '...', password: '...' }

        await registerUser(userData);

        await login({
            username: userData.username,
            password: userData.password
        });
    };

    const logout = async () => {
        try {
            await logoutUser();
        } catch (error) {
            console.error("Logout failed", error);
        } finally {
            setUser(null);
        }
    };

    return (
        <AuthContext.Provider value={{ user, setUser, refreshUser, register, login, logout, loading }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);
