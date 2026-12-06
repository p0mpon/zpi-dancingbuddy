import React from 'react';
import {Dropdown} from "react-bootstrap";
import {BoxArrowRight, Person} from "react-bootstrap-icons";
import {useNavigate} from 'react-router-dom';
import {useAuth} from "../../../context/AuthContext";
import UserAvatar from "../UserAvatar";
import './UserMenu.css'

export default function UserMenu() {
    const navigate = useNavigate();
    const {user} = useAuth();
    return (
        <Dropdown align="end" className="user-menu">
            <Dropdown.Toggle
                as="div"
                id="user-menu-dropdown"
                style={{cursor: 'pointer'}}
                className="d-flex align-items-center justify-content-center"
            >
                <UserAvatar avatarUrl={user?.avatar_url} size={'38px'} />
            </Dropdown.Toggle>

            <Dropdown.Menu className="user-menu__dropdown shadow border-secondary mt-2">
                {user?.nickname ? <>
                    <Dropdown.Header className="small">
                        Signed in as <br />
                        <strong style={{ color: 'var(--purple-6)' }}>{user.nickname}</strong>
                    </Dropdown.Header>
                    <Dropdown.Divider />

                    <Dropdown.Item
                        as="button"
                        type="button"
                        onClick={() => navigate('/account')}
                        className="d-flex align-items-center gap-2"
                    >
                        <Person size={16} />
                        My Account
                    </Dropdown.Item>

                    <Dropdown.Divider />

                    <Dropdown.Item
                        as="button"
                        type="button"
                        onClick={() => navigate('/logout')}
                        className="user-menu__logout d-flex align-items-center gap-2"
                    >
                        <BoxArrowRight size={16} />
                        Logout
                    </Dropdown.Item>
                </> : <>
                    <Dropdown.Header className="small">
                        Not signed in
                    </Dropdown.Header>
                    <Dropdown.Divider />

                    <Dropdown.Item
                        as="button"
                        type="button"
                        onClick={() => navigate('/register')}
                        className="d-flex align-items-center gap-2"
                    >
                        <Person size={16} />
                        Register
                    </Dropdown.Item>

                    <Dropdown.Item
                        as="button"
                        type="button"
                        onClick={() => navigate('/login')}
                        className="d-flex align-items-center gap-2"
                    >
                        <Person size={16} />
                        Login
                    </Dropdown.Item>
                </>
                }
            </Dropdown.Menu>
        </Dropdown>
    )
        ;
}