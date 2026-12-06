import React, {useEffect, useState} from "react";
import {Button, Form, InputGroup, Nav, Navbar} from "react-bootstrap";
import {Search, Upload} from "react-bootstrap-icons";
import UserMenu from "../UserMenu/UserMenu";
import {Link} from "react-router-dom";
import {ReactComponent as AppLogo} from "../../../assets/ob-logo.svg";
import useVideoListParams from "../../../hooks/useVideoListParams";
import './TopBar.css'

export default function TopBar({ showSearch, onOpenUpload }) {
    const { query, setQuery } = useVideoListParams();
    const [inputValue, setInputValue] = useState(query);

    useEffect(() => {
        setInputValue(query);
    }, [query]);

    useEffect(() => {
        const timer = setTimeout(() => {
            if (inputValue.trim() !== query) {
                setQuery(inputValue);
            }
        }, 350);

        return () => clearTimeout(timer);
    }, [inputValue, query, setQuery]);

    return (
        <Navbar
            expand="md"
            sticky="top"
            className="topbar-navbar border-bottom border-secondary px-3 px-lg-4 py-2"
        >
            <Link to="/" className="text-decoration-none">
                <Navbar.Brand className="d-flex align-items-center gap-2 fw-bold">
                    <AppLogo style={{width: '40px', height: '40px'}} aria-label="App logo" role="img"/>
                    <span>OnBeat</span>
                </Navbar.Brand>
            </Link>

            <Navbar.Toggle aria-controls="main-navbar" data-bs-theme="dark"/>

            <Navbar.Collapse id="main-navbar" className="topbar-collapse gap-2">
                {showSearch && (
                    <Form
                        className="topbar-search-form d-flex my-2 my-md-0 mx-auto gap-3"
                        onSubmit={(e) => {
                            e.preventDefault();
                            setQuery(inputValue);
                        }}
                    >
                        <InputGroup className="gradient-search">
                            <Form.Control
                                type="search"
                                aria-label="Video search bar"
                                placeholder="Search videos"
                                value={inputValue}
                                onChange={(e) => setInputValue(e.target.value)}
                            />
                            <Button type="submit" className="gradient-search-btn" aria-label="Search">
                                <Search/>
                            </Button>
                        </InputGroup>
                    </Form>
                )}

                <Nav className="ms-md-auto align-items-center gap-2 gap-md-3 mt-2 mt-md-0">
                    <Button
                        variant="primary"
                        onClick={onOpenUpload}
                        className="d-flex align-items-center justify-content-center gap-2 px-3 py-2 fw-semibold shadow-sm text-nowrap flex-shrink-0"
                    >
                        <Upload size={16} />
                        <span>Upload Video</span>
                    </Button>

                    <UserMenu />
                </Nav>
            </Navbar.Collapse>
        </Navbar>
    );
}