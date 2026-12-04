import {Navigate, Outlet, useOutletContext} from 'react-router-dom';
import {useAuth} from '../context/AuthContext';

export default function LoginRequiredRoute() {
    const { user, loading } = useAuth();
    const context = useOutletContext() || {};

    if (loading) return <div>Loading...</div>;

    return user?.username ? <Outlet context={context}/> : <Navigate to="/login" replace/>;
}