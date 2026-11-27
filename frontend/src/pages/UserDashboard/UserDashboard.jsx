import React, {useEffect, useRef, useState} from "react";
import {Alert, Button, Col, Form, Image, Modal, Row} from "react-bootstrap";
import {Check2, Clipboard, ExclamationTriangleFill, TrashFill} from "react-bootstrap-icons";
import {useAuth} from "../../context/AuthContext";
import {
    changeUserPassword,
    changeUserUsername,
    deleteCurrentUserAccount,
    deleteUserAvatar,
    regenerateUserRecoveryCode,
    updateCurrentUserProfile
} from "../../api/calls.js";
import VideoList from "../../components/PageContent/VideoList";
import './UserDashboard.css'

const DEFAULT_AVATAR = "/default-avatar.png";

function extractAxiosError(err, fallback) {
    const data = err?.response?.data;
    if (!data) return err?.message || fallback;
    if (typeof data.detail === "string") return data.detail;
    if (typeof data.message === "string") return data.message;

    if (typeof data === "object") {
        const formatted = Object.entries(data)
            .map(([field, msgs]) => `${field}: ${Array.isArray(msgs) ? msgs.join(", ") : msgs}`)
            .join(" | ");
        if (formatted) return formatted;
    }
    return fallback;
}

export default function UserDashboard() {
    const auth = useAuth();
    const { user } = auth;

    const syncUser = async (updatedUser) => {
        if (updatedUser && typeof auth.setUser === "function") {
            auth.setUser(updatedUser);
        }
        if (typeof auth.refreshUser === "function") {
            await auth.refreshUser();
        }
    };

    const [activeTab, setActiveTab] = useState("videos");

    const [nickname, setNickname] = useState(user?.nickname || "");
    const [bio, setBio] = useState(user?.bio || "");
    const [avatarFile, setAvatarFile] = useState(null);
    const [avatarPreview, setAvatarPreview] = useState(null);
    const [profileState, setProfileState] = useState({ loading: false, error: "", success: "" });
    const fileInputRef = useRef(null);

    const [newUsername, setNewUsername] = useState(user?.username || "");
    const [usernamePassword, setUsernamePassword] = useState("");
    const [usernameState, setUsernameState] = useState({ loading: false, error: "", success: "" });

    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmNewPassword, setConfirmNewPassword] = useState("");
    const [passwordState, setPasswordState] = useState({ loading: false, error: "", success: "" });

    const [recoveryPassword, setRecoveryPassword] = useState("");
    const [generatedCode, setGeneratedCode] = useState("");
    const [copiedCode, setCopiedCode] = useState(false);
    const [recoveryState, setRecoveryState] = useState({ loading: false, error: "" });

    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [deletePassword, setDeletePassword] = useState("");
    const [deleteState, setDeleteState] = useState({ loading: false, error: "" });

    useEffect(() => {
        if (user) {
            setNickname(user.nickname || "");
            setBio(user.bio || "");
            setNewUsername(user.username || "");
        }
    }, [user]);

    const currentAvatarSrc = avatarPreview || user?.avatar_url || user?.avatar || DEFAULT_AVATAR;

    const handleAvatarChange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (avatarPreview) {
            URL.revokeObjectURL(avatarPreview);
        }
        setAvatarFile(file);
        setAvatarPreview(URL.createObjectURL(file));
    };

    const handleProfileSubmit = async (e) => {
        e.preventDefault();
        setProfileState({ loading: true, error: "", success: "" });

        const payload = {};
        if (nickname !== user.nickname) payload.nickname = nickname;
        if (bio !== (user.bio || "")) payload.bio = bio;
        if (avatarFile) payload.avatar = avatarFile;

        if (Object.keys(payload).length === 0) {
            setProfileState({ loading: false, error: "No profile changes detected.", success: "" });
            return;
        }

        try {
            const updatedUser = await updateCurrentUserProfile(payload);
            await syncUser(updatedUser);
            if (avatarPreview) {
                URL.revokeObjectURL(avatarPreview);
            }
            if (fileInputRef.current) {
                fileInputRef.current.value = "";
            }
            setAvatarFile(null);
            setAvatarPreview(null);
            setProfileState({ loading: false, error: "", success: "Profile updated." });
        } catch (err) {
            setProfileState({
                loading: false,
                error: extractAxiosError(err, "Failed to update profile."),
                success: ""
            });
        }
    };

    const handleDeleteAvatar = async () => {
        if (!user.avatar_url && !user.avatar) {
            if (avatarPreview) {
                URL.revokeObjectURL(avatarPreview);
            }
            if (fileInputRef.current) {
                fileInputRef.current.value = "";
            }
            setAvatarFile(null);
            setAvatarPreview(null);
            return;
        }

        setProfileState({ loading: true, error: "", success: "" });
        try {
            await deleteUserAvatar();
            await syncUser({ ...user, avatar_url: null, avatar: null });
            if (avatarPreview) {
                URL.revokeObjectURL(avatarPreview);
            }
            if (fileInputRef.current) {
                fileInputRef.current.value = "";
            }
            setAvatarFile(null);
            setAvatarPreview(null);
            setProfileState({ loading: false, error: "", success: "Avatar removed." });
        } catch (err) {
            setProfileState({
                loading: false,
                error: extractAxiosError(err, "Failed to remove avatar."),
                success: ""
            });
        }
    };

    const handleUsernameSubmit = async (e) => {
        e.preventDefault();
        setUsernameState({ loading: true, error: "", success: "" });

        try {
            const updatedUser = await changeUserUsername({
                username: newUsername,
                password: usernamePassword
            });
            await syncUser(updatedUser);
            setUsernamePassword("");
            setUsernameState({ loading: false, error: "", success: "Username updated." });
        } catch (err) {
            const status = err?.response?.status;
            const fallback = status === 403 ? "Incorrect password." : "Failed to change username.";
            setUsernameState({
                loading: false,
                error: extractAxiosError(err, fallback),
                success: ""
            });
        }
    };

    const handlePasswordSubmit = async (e) => {
        e.preventDefault();
        if (newPassword !== confirmNewPassword) {
            setPasswordState({ loading: false, error: "New passwords do not match.", success: "" });
            return;
        }

        setPasswordState({ loading: true, error: "", success: "" });

        try {
            await changeUserPassword({
                old_password: currentPassword,
                new_password: newPassword
            });
            setCurrentPassword("");
            setNewPassword("");
            setConfirmNewPassword("");
            setPasswordState({
                loading: false,
                error: "",
                success: "Password updated. Other sessions have been signed out."
            });
        } catch (err) {
            const status = err?.response?.status;
            const fallback =
                status === 405
                    ? "Method not allowed on password endpoint (405)."
                    : status === 403
                      ? "Current password is incorrect."
                      : "Failed to change password.";
            setPasswordState({
                loading: false,
                error: extractAxiosError(err, fallback),
                success: ""
            });
        }
    };

    const handleRecoveryCodeSubmit = async (e) => {
        e.preventDefault();
        setRecoveryState({ loading: true, error: "" });
        setCopiedCode(false);

        try {
            const data = await regenerateUserRecoveryCode({ password: recoveryPassword });
            setGeneratedCode(data?.recovery_code || data?.code || "");
            setRecoveryPassword("");
            setRecoveryState({ loading: false, error: "" });
        } catch (err) {
            const status = err?.response?.status;
            const fallback = status === 403 ? "Incorrect password." : "Failed to generate recovery code.";
            setRecoveryState({
                loading: false,
                error: extractAxiosError(err, fallback)
            });
        }
    };

    const handleCopyCode = () => {
        if (!generatedCode) return;
        navigator.clipboard.writeText(generatedCode);
        setCopiedCode(true);
    };

    const handleDeleteAccountSubmit = async (e) => {
        e.preventDefault();
        setDeleteState({ loading: true, error: "" });

        try {
            await deleteCurrentUserAccount({ password: deletePassword });
            window.location.href = "/";
        } catch (err) {
            const status = err?.response?.status;
            const fallback = status === 403 ? "Incorrect password." : "Failed to delete account.";
            setDeleteState({
                loading: false,
                error: extractAxiosError(err, fallback)
            });
        }
    };

    if (!user) return null;

    return (
        <>
            {/* User Profile Header Card */}
            <div className="ud-container p-4 mb-4 shadow-sm">
                <Row className="align-items-center g-4">
                    <Col xs="auto">
                        <div
                            className="rounded-circle overflow-hidden d-flex align-items-center justify-content-center ud-avatar-ring"
                            style={{width: "92px", height: "92px"}}
                        >
                            <Image
                                src={currentAvatarSrc}
                                alt={user.nickname}
                                style={{width: "100%", height: "100%", objectFit: "cover"}}
                            />
                        </div>
                    </Col>

                    <Col xs={12} sm="auto" className="me-sm-5">
                        <h4 className="fw-bold mb-0 text-white">{user.nickname}</h4>
                        <div className="small ud-muted-text">{user.username}</div>
                    </Col>

                    <Col xs={12} md className="ps-md-3">
                        <div className="fw-semibold mb-1 text-white">About me</div>
                        <p
                            className="mb-0 small ud-muted-text"
                            style={{maxWidth: "600px", whiteSpace: "pre-wrap"}}
                        >
                            {user.bio || "No bio added yet."}
                        </p>
                    </Col>
                </Row>
            </div>

            {/* Main Tabs Container */}
            <div className="ud-container mb-4 shadow-sm">
                {/* Edge-to-Edge Tab Header Bar */}
                <div className="ud-tab-header d-flex align-items-center gap-2">
                    <Button
                        variant="link"
                        className={`px-4 py-2 text-decoration-none border-0 ud-tab-btn ${
                            activeTab === "videos" ? "ud-tab-btn-active" : ""
                        }`}
                        onClick={() => setActiveTab("videos")}
                    >
                        My videos
                    </Button>
                    <Button
                        variant="link"
                        className={`px-4 py-2 text-decoration-none border-0 ud-tab-btn ${
                            activeTab === "account_settings" ? "ud-tab-btn-active" : ""
                        }`}
                        onClick={() => setActiveTab("account_settings")}
                    >
                        Account settings
                    </Button>
                    <Button
                        variant="link"
                        className={`px-4 py-2 text-decoration-none border-0 ud-tab-btn ${
                            activeTab === "credentials" ? "ud-tab-btn-active" : ""
                        }`}
                        onClick={() => setActiveTab("credentials")}
                    >
                        Credentials
                    </Button>
                </div>

                <div className="p-4">
                    {/* Tab: My videos */}
                    {activeTab === "videos" && (
                        <div className="py-1 text-center text-white">
                            <VideoList mode={"user_specific"}/>
                        </div>
                    )}

                    {/* Tab: Account settings */}
                    {activeTab === "account_settings" && (
                        <div className="pt-1 text-white">
                            {profileState.error && (
                                <Alert variant="danger" className="py-2 small text-white">
                                    {profileState.error}
                                </Alert>
                            )}
                            {profileState.success && (
                                <Alert variant="success" className="py-2 small text-white">
                                    {profileState.success}
                                </Alert>
                            )}

                            <Form onSubmit={handleProfileSubmit}>
                                <Form.Group controlId="accountNickname" className="mb-4">
                                    <Form.Label className="d-block mb-2 fw-semibold text-white">
                                        Nickname
                                    </Form.Label>
                                    <Form.Control
                                        type="text"
                                        value={nickname}
                                        onChange={(e) => setNickname(e.target.value)}
                                        className="app-input"
                                        style={{maxWidth: "340px"}}
                                        required
                                    />
                                </Form.Group>

                                <Form.Group controlId="accountAvatar" className="mb-4">
                                    <Form.Label className="d-block mb-2 fw-semibold text-white">
                                        Avatar
                                    </Form.Label>
                                    <div className="d-flex align-items-center gap-3">
                                        <Image
                                            src={currentAvatarSrc}
                                            roundedCircle
                                            className="ud-avatar-sm"
                                            style={{width: "44px", height: "44px", objectFit: "cover"}}
                                        />
                                        <input
                                            ref={fileInputRef}
                                            type="file"
                                            accept="image/*"
                                            onChange={handleAvatarChange}
                                            className="d-none"
                                        />
                                        <Button
                                            type="button"
                                            size="sm"
                                            className="ud-btn-muted px-3 py-1"
                                            onClick={() => fileInputRef.current?.click()}
                                        >
                                            Upload new
                                        </Button>
                                        {(user.avatar_url || user.avatar || avatarPreview) && (
                                            <Button
                                                type="button"
                                                variant="outline-danger"
                                                size="sm"
                                                className="text-white"
                                                disabled={profileState.loading}
                                                onClick={handleDeleteAvatar}
                                            >
                                                <TrashFill size={14} className="me-1" /> Remove
                                            </Button>
                                        )}
                                    </div>
                                </Form.Group>

                                <Form.Group controlId="accountBio" className="mb-4">
                                    <Form.Label className="d-block mb-2 fw-semibold text-white">
                                        Bio
                                    </Form.Label>
                                    <Form.Control
                                        as="textarea"
                                        rows={4}
                                        value={bio}
                                        onChange={(e) => setBio(e.target.value)}
                                        className="app-input ud-muted-text"
                                    />
                                </Form.Group>

                                <div>
                                    <Button
                                        type="submit"
                                        size="sm"
                                        className="ud-btn-muted px-4 py-2"
                                        disabled={profileState.loading}
                                    >
                                        {profileState.loading ? "Saving..." : "Save"}
                                    </Button>
                                </div>
                            </Form>
                        </div>
                    )}

                    {/* Tab: Credentials */}
                    {activeTab === "credentials" && (
                        <div className="pt-1 text-white">
                            {/* Change Username Section */}
                            <h5 className="fw-semibold mb-3 text-white">Change username</h5>
                            {usernameState.error && (
                                <Alert variant="danger" className="py-2 small text-white">
                                    {usernameState.error}
                                </Alert>
                            )}
                            {usernameState.success && (
                                <Alert variant="success" className="py-2 small text-white">
                                    {usernameState.success}
                                </Alert>
                            )}

                            <Form onSubmit={handleUsernameSubmit}>
                                <Form.Group controlId="credUsername" className="mb-3">
                                    <Form.Label className="d-block mb-1 small fw-semibold text-white">
                                        Username
                                    </Form.Label>
                                    <Form.Control
                                        type="text"
                                        value={newUsername}
                                        onChange={(e) => setNewUsername(e.target.value)}
                                        className="app-input ud-muted-text"
                                        style={{maxWidth: "340px"}}
                                        required
                                    />
                                </Form.Group>

                                <Form.Group controlId="credUsernamePassword" className="mb-4">
                                    <Form.Label className="d-block mb-1 small fw-semibold text-white">
                                        Password
                                    </Form.Label>
                                    <Form.Control
                                        type="password"
                                        value={usernamePassword}
                                        onChange={(e) => setUsernamePassword(e.target.value)}
                                        className="app-input"
                                        style={{maxWidth: "340px"}}
                                        required
                                    />
                                </Form.Group>

                                <div>
                                    <Button
                                        type="submit"
                                        size="sm"
                                        className="ud-btn-muted px-4 py-2"
                                        disabled={usernameState.loading}
                                    >
                                        {usernameState.loading ? "Saving..." : "Save"}
                                    </Button>
                                </div>
                            </Form>

                            <hr className="my-4 ud-divider"/>

                            {/* Change Password Section */}
                            <h5 className="fw-semibold mb-3 text-white">Change password</h5>
                            {passwordState.error && (
                                <Alert variant="danger" className="py-2 small text-white">
                                    {passwordState.error}
                                </Alert>
                            )}
                            {passwordState.success && (
                                <Alert variant="success" className="py-2 small text-white">
                                    {passwordState.success}
                                </Alert>
                            )}

                            <Form onSubmit={handlePasswordSubmit}>
                                <Form.Group controlId="credOldPassword" className="mb-3">
                                    <Form.Label className="d-block mb-1 small fw-semibold text-white">
                                        Old password
                                    </Form.Label>
                                    <Form.Control
                                        type="password"
                                        value={currentPassword}
                                        onChange={(e) => setCurrentPassword(e.target.value)}
                                        className="app-input"
                                        style={{maxWidth: "340px"}}
                                        required
                                    />
                                </Form.Group>

                                <Form.Group controlId="credNewPassword" className="mb-3">
                                    <Form.Label className="d-block mb-1 small fw-semibold text-white">
                                        New password
                                    </Form.Label>
                                    <Form.Control
                                        type="password"
                                        value={newPassword}
                                        onChange={(e) => setNewPassword(e.target.value)}
                                        className="app-input"
                                        style={{maxWidth: "340px"}}
                                        required
                                    />
                                </Form.Group>

                                <Form.Group controlId="credConfirmPassword" className="mb-4">
                                    <Form.Label className="d-block mb-1 small fw-semibold text-white">
                                        Confirm password
                                    </Form.Label>
                                    <Form.Control
                                        type="password"
                                        value={confirmNewPassword}
                                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                                        className="app-input"
                                        style={{maxWidth: "340px"}}
                                        required
                                    />
                                </Form.Group>

                                <div>
                                    <Button
                                        type="submit"
                                        size="sm"
                                        className="ud-btn-muted px-4 py-2"
                                        disabled={passwordState.loading}
                                    >
                                        {passwordState.loading ? "Saving..." : "Save"}
                                    </Button>
                                </div>
                            </Form>

                            <hr className="my-4 ud-divider"/>

                            {/* Recovery Code Section */}
                            <h5 className="fw-semibold mb-1 text-white">Recovery Code</h5>
                            <p className="small mb-3 text-white">
                                Generate a new one-time recovery code.
                            </p>

                            {recoveryState.error && (
                                <Alert variant="danger" className="py-2 small text-white">
                                    {recoveryState.error}
                                </Alert>
                            )}

                            {generatedCode && (
                                <Alert variant="warning" className="py-2 mb-3 text-dark">
                                    <div className="small fw-bold mb-1">
                                        Shown once — save it now:
                                    </div>
                                    <div
                                        className="d-flex align-items-center justify-content-between p-2 rounded ud-code-box"
                                        style={{maxWidth: "340px"}}
                                    >
                                        <code className="text-white fs-6">{generatedCode}</code>
                                        <Button
                                            variant="outline-light"
                                            size="sm"
                                            onClick={handleCopyCode}
                                        >
                                            {copiedCode ? <Check2 size={14} /> : <Clipboard size={14} />}
                                        </Button>
                                    </div>
                                </Alert>
                            )}

                            <Form
                                onSubmit={handleRecoveryCodeSubmit}
                                className="d-flex flex-column flex-sm-row gap-2 align-items-sm-end mb-4"
                            >
                                <Form.Group controlId="recoveryPassword" style={{maxWidth: "340px", flex: 1}}>
                                    <Form.Label className="small mb-1 text-white">
                                        Confirm Password
                                    </Form.Label>
                                    <Form.Control
                                        type="password"
                                        value={recoveryPassword}
                                        onChange={(e) => setRecoveryPassword(e.target.value)}
                                        className="app-input"
                                        required
                                    />
                                </Form.Group>
                                <Button
                                    type="submit"
                                    variant="outline-light"
                                    size="sm"
                                    style={{ height: "38px" }}
                                    disabled={recoveryState.loading}
                                >
                                    {recoveryState.loading ? "Generating..." : "Regenerate Code"}
                                </Button>
                            </Form>

                            <hr className="my-4 ud-divider"/>

                            {/* Danger Zone Section */}
                            <div className="p-3 rounded ud-danger-zone" style={{maxWidth: "500px"}}>
                                <h6 className="fw-bold text-white d-flex align-items-center gap-2 mb-1">
                                    <ExclamationTriangleFill /> Danger Zone
                                </h6>
                                <p className="small mb-3 text-white">
                                    Permanently delete your account, videos, likes, and dance attempts.
                                </p>
                                <Button
                                    variant="danger"
                                    size="sm"
                                    className="text-white"
                                    onClick={() => {
                                        setDeletePassword("");
                                        setDeleteState({ loading: false, error: "" });
                                        setShowDeleteModal(true);
                                    }}
                                >
                                    Delete Account
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Delete Account Modal */}
            <Modal
                show={showDeleteModal}
                onHide={() => setShowDeleteModal(false)}
                centered
                contentClassName="text-white border-0 ud-modal-backdrop"
            >
                <div className="ud-container">
                    <Modal.Header closeButton closeVariant="white" className="ud-divider border-top-0">
                        <Modal.Title className="fs-5 text-white fw-bold">
                            Delete Account Permanently
                        </Modal.Title>
                    </Modal.Header>
                    <Form onSubmit={handleDeleteAccountSubmit}>
                        <Modal.Body>
                            <p className="small text-white">
                                This cannot be undone and will delete all associated videos, likes, and dance attempts.
                            </p>
                            {deleteState.error && (
                                <Alert variant="danger" className="py-2 small text-white">
                                    {deleteState.error}
                                </Alert>
                            )}
                            <Form.Group controlId="deleteAccountPassword">
                                <Form.Label className="small text-white">
                                    Confirm your password
                                </Form.Label>
                                <Form.Control
                                    type="password"
                                    value={deletePassword}
                                    onChange={(e) => setDeletePassword(e.target.value)}
                                    className="app-input"
                                    required
                                />
                            </Form.Group>
                        </Modal.Body>
                        <Modal.Footer className="ud-divider border-bottom-0">
                            <Button
                                type="button"
                                size="sm"
                                className="ud-btn-muted"
                                onClick={() => setShowDeleteModal(false)}
                                disabled={deleteState.loading}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                variant="danger"
                                size="sm"
                                className="text-white"
                                disabled={deleteState.loading}
                            >
                                {deleteState.loading ? "Deleting..." : "Permanently Delete"}
                            </Button>
                        </Modal.Footer>
                    </Form>
                </div>
            </Modal>
        </>
    );
}
