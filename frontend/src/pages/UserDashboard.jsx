import React, { useState, useEffect, useRef } from "react";
import {
    Button,
    Row,
    Col,
    Card,
    Image,
    Form,
    Alert,
    Modal
} from "react-bootstrap";
import {
    TrashFill,
    Clipboard,
    Check2,
    ExclamationTriangleFill
} from "react-bootstrap-icons";
import { useAuth } from "../context/AuthContext";
import {
    updateCurrentUserProfile,
    deleteUserAvatar,
    changeUserUsername,
    changeUserPassword,
    regenerateUserRecoveryCode,
    deleteCurrentUserAccount
} from "../api/calls.js";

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
            <Card bg="black" text="light" className="border-secondary shadow-sm mb-4">
                <Card.Body className="p-4">
                    <Row className="align-items-center g-4">
                        <Col xs="auto">
                            <div
                                className="rounded-circle border border-2 overflow-hidden d-flex align-items-center justify-content-center bg-dark shadow-sm"
                                style={{ width: "96px", height: "96px" }}
                            >
                                <Image
                                    src={currentAvatarSrc}
                                    alt={user.nickname}
                                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                                />
                            </div>
                        </Col>

                        <Col xs={12} sm="auto" className="me-sm-4">
                            <h3 className="fw-bold mb-1">{user.nickname}</h3>
                            <div className="text-secondary">{user.username}</div>
                        </Col>

                        <Col xs={12} md className="ps-md-4">
                            <div className="fw-semibold text-light mb-1">About me</div>
                            <p className="text-secondary mb-0 small" style={{ maxWidth: "600px", whiteSpace: "pre-wrap" }}>
                                {user.bio || "No bio added yet."}
                            </p>
                        </Col>
                    </Row>
                </Card.Body>
            </Card>

            {/* Navigation Tabs */}
            <div className="d-flex align-items-center gap-2 mb-2">
                <Button
                    variant={activeTab === "videos" ? "light" : "link"}
                    className={`px-4 py-2 text-decoration-none fw-semibold border-0 ${
                        activeTab === "videos" ? "text-dark" : "text-secondary"
                    }`}
                    style={{
                        borderRadius: "8px 8px 0 0",
                        opacity: activeTab === "videos" ? 1 : 0.8
                    }}
                    onClick={() => setActiveTab("videos")}
                >
                    My videos
                </Button>
                <Button
                    variant={activeTab === "account_settings" ? "light" : "link"}
                    className={`px-4 py-2 text-decoration-none fw-semibold border-0 ${
                        activeTab === "account_settings" ? "text-dark" : "text-secondary"
                    }`}
                    style={{
                        borderRadius: "8px 8px 0 0",
                        opacity: activeTab === "account_settings" ? 1 : 0.8
                    }}
                    onClick={() => setActiveTab("account_settings")}
                >
                    Account settings
                </Button>
                <Button
                    variant={activeTab === "credentials" ? "light" : "link"}
                    className={`px-4 py-2 text-decoration-none fw-semibold border-0 ${
                        activeTab === "credentials" ? "text-dark" : "text-secondary"
                    }`}
                    style={{
                        borderRadius: "8px 8px 0 0",
                        opacity: activeTab === "credentials" ? 1 : 0.8
                    }}
                    onClick={() => setActiveTab("credentials")}
                >
                    Credentials
                </Button>
            </div>

            {/* Main Tabs Container */}
            <Card bg="black" text="light" className="border-secondary shadow-sm mb-4">
                <Card.Body className="p-4">
                    {/* Tab: My videos */}
                    {activeTab === "videos" && (
                        <div className="py-5 text-center text-secondary">
                            {/* Video list intentionally left empty for now */}
                        </div>
                    )}

                    {/* Tab: Account settings */}
                    {activeTab === "account_settings" && (
                        <div>
                            {profileState.error && (
                                <Alert variant="danger" className="py-2 small">
                                    {profileState.error}
                                </Alert>
                            )}
                            {profileState.success && (
                                <Alert variant="success" className="py-2 small">
                                    {profileState.success}
                                </Alert>
                            )}

                            <Form onSubmit={handleProfileSubmit}>
                                <Form.Group controlId="accountNickname" className="mb-4">
                                    <Form.Label className="d-block mb-2">Nickname</Form.Label>
                                    <Form.Control
                                        type="text"
                                        value={nickname}
                                        onChange={(e) => setNickname(e.target.value)}
                                        className="bg-dark text-light border-secondary"
                                        style={{ maxWidth: "420px" }}
                                        required
                                    />
                                </Form.Group>

                                <Form.Group controlId="accountAvatar" className="mb-4">
                                    <Form.Label className="d-block mb-2">Avatar</Form.Label>
                                    <div className="d-flex align-items-center gap-3">
                                        <Image
                                            src={currentAvatarSrc}
                                            roundedCircle
                                            style={{ width: "48px", height: "48px", objectFit: "cover" }}
                                            className="border border-secondary"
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
                                            variant="secondary"
                                            size="sm"
                                            onClick={() => fileInputRef.current?.click()}
                                        >
                                            Upload new
                                        </Button>
                                        {(user.avatar_url || user.avatar || avatarPreview) && (
                                            <Button
                                                type="button"
                                                variant="outline-danger"
                                                size="sm"
                                                disabled={profileState.loading}
                                                onClick={handleDeleteAvatar}
                                            >
                                                <TrashFill size={14} className="me-1" /> Remove
                                            </Button>
                                        )}
                                    </div>
                                </Form.Group>

                                <Form.Group controlId="accountBio" className="mb-4">
                                    <Form.Label className="d-block mb-2">Bio</Form.Label>
                                    <Form.Control
                                        as="textarea"
                                        rows={4}
                                        value={bio}
                                        onChange={(e) => setBio(e.target.value)}
                                        className="bg-dark text-light border-secondary"
                                    />
                                </Form.Group>

                                <div>
                                    <Button
                                        type="submit"
                                        variant="primary"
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
                        <div>
                            {/* Change Username Section */}
                            <h5 className="fw-bold mb-3">Change username</h5>
                            {usernameState.error && (
                                <Alert variant="danger" className="py-2 small">
                                    {usernameState.error}
                                </Alert>
                            )}
                            {usernameState.success && (
                                <Alert variant="success" className="py-2 small">
                                    {usernameState.success}
                                </Alert>
                            )}

                            <Form onSubmit={handleUsernameSubmit}>
                                <Form.Group controlId="credUsername" className="mb-3">
                                    <Form.Label className="d-block mb-1">Username</Form.Label>
                                    <Form.Control
                                        type="text"
                                        value={newUsername}
                                        onChange={(e) => setNewUsername(e.target.value)}
                                        className="bg-dark text-light border-secondary"
                                        style={{ maxWidth: "420px" }}
                                        required
                                    />
                                </Form.Group>

                                <Form.Group controlId="credUsernamePassword" className="mb-3">
                                    <Form.Label className="d-block mb-1">Password</Form.Label>
                                    <Form.Control
                                        type="password"
                                        value={usernamePassword}
                                        onChange={(e) => setUsernamePassword(e.target.value)}
                                        className="bg-dark text-light border-secondary"
                                        style={{ maxWidth: "420px" }}
                                        required
                                    />
                                </Form.Group>

                                <div>
                                    <Button
                                        type="submit"
                                        variant="primary"
                                        disabled={usernameState.loading}
                                    >
                                        {usernameState.loading ? "Saving..." : "Save"}
                                    </Button>
                                </div>
                            </Form>

                            <hr className="my-4 border-secondary opacity-25" />

                            {/* Change Password Section */}
                            <h5 className="fw-bold mb-3">Change password</h5>
                            {passwordState.error && (
                                <Alert variant="danger" className="py-2 small">
                                    {passwordState.error}
                                </Alert>
                            )}
                            {passwordState.success && (
                                <Alert variant="success" className="py-2 small">
                                    {passwordState.success}
                                </Alert>
                            )}

                            <Form onSubmit={handlePasswordSubmit}>
                                <Form.Group controlId="credOldPassword" className="mb-3">
                                    <Form.Label className="d-block mb-1">Old password</Form.Label>
                                    <Form.Control
                                        type="password"
                                        value={currentPassword}
                                        onChange={(e) => setCurrentPassword(e.target.value)}
                                        className="bg-dark text-light border-secondary"
                                        style={{ maxWidth: "420px" }}
                                        required
                                    />
                                </Form.Group>

                                <Form.Group controlId="credNewPassword" className="mb-3">
                                    <Form.Label className="d-block mb-1">New password</Form.Label>
                                    <Form.Control
                                        type="password"
                                        value={newPassword}
                                        onChange={(e) => setNewPassword(e.target.value)}
                                        className="bg-dark text-light border-secondary"
                                        style={{ maxWidth: "420px" }}
                                        required
                                    />
                                </Form.Group>

                                <Form.Group controlId="credConfirmPassword" className="mb-3">
                                    <Form.Label className="d-block mb-1">Confirm password</Form.Label>
                                    <Form.Control
                                        type="password"
                                        value={confirmNewPassword}
                                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                                        className="bg-dark text-light border-secondary"
                                        style={{ maxWidth: "420px" }}
                                        required
                                    />
                                </Form.Group>

                                <div>
                                    <Button
                                        type="submit"
                                        variant="primary"
                                        disabled={passwordState.loading}
                                    >
                                        {passwordState.loading ? "Saving..." : "Save"}
                                    </Button>
                                </div>
                            </Form>

                            <hr className="my-4 border-secondary opacity-25" />

                            {/* Recovery Code Section */}
                            <h5 className="fw-bold mb-1">Recovery Code</h5>
                            <p className="text-secondary small mb-3">
                                Generate a new one-time recovery code.
                            </p>

                            {recoveryState.error && (
                                <Alert variant="danger" className="py-2 small">
                                    {recoveryState.error}
                                </Alert>
                            )}

                            {generatedCode && (
                                <Alert variant="warning" className="py-2 mb-3">
                                    <div className="small fw-bold mb-1">
                                        Shown once — save it now:
                                    </div>
                                    <div className="d-flex align-items-center justify-content-between bg-black p-2 rounded border border-warning" style={{ maxWidth: "420px" }}>
                                        <code className="text-warning fs-6">{generatedCode}</code>
                                        <Button
                                            variant="outline-warning"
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
                                <Form.Group controlId="recoveryPassword" style={{ maxWidth: "420px", flex: 1 }}>
                                    <Form.Label className="text-secondary small mb-1">
                                        Confirm Password
                                    </Form.Label>
                                    <Form.Control
                                        type="password"
                                        value={recoveryPassword}
                                        onChange={(e) => setRecoveryPassword(e.target.value)}
                                        className="bg-dark text-light border-secondary"
                                        required
                                    />
                                </Form.Group>
                                <Button
                                    type="submit"
                                    variant="outline-warning"
                                    size="sm"
                                    style={{ height: "38px" }}
                                    disabled={recoveryState.loading}
                                >
                                    {recoveryState.loading ? "Generating..." : "Regenerate Code"}
                                </Button>
                            </Form>

                            <hr className="my-4 border-secondary opacity-25" />

                            {/* Danger Zone Section */}
                            <div className="p-3 rounded border border-danger bg-danger bg-opacity-10" style={{ maxWidth: "500px" }}>
                                <h6 className="fw-bold text-danger d-flex align-items-center gap-2 mb-1">
                                    <ExclamationTriangleFill /> Danger Zone
                                </h6>
                                <p className="text-secondary small mb-3">
                                    Permanently delete your account, videos, likes, and dance attempts.
                                </p>
                                <Button
                                    variant="danger"
                                    size="sm"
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
                </Card.Body>
            </Card>

            {/* Delete Account Modal */}
            <Modal
                show={showDeleteModal}
                onHide={() => setShowDeleteModal(false)}
                centered
                contentClassName="bg-dark text-light border-secondary"
            >
                <Modal.Header closeButton closeVariant="white" className="border-secondary">
                    <Modal.Title className="fs-5 text-danger fw-bold">
                        Delete Account Permanently
                    </Modal.Title>
                </Modal.Header>
                <Form onSubmit={handleDeleteAccountSubmit}>
                    <Modal.Body>
                        <p className="small text-secondary">
                            This cannot be undone and will delete all associated videos, likes, and dance attempts.
                        </p>
                        {deleteState.error && (
                            <Alert variant="danger" className="py-2 small">
                                {deleteState.error}
                            </Alert>
                        )}
                        <Form.Group controlId="deleteAccountPassword">
                            <Form.Label className="small">Confirm your password</Form.Label>
                            <Form.Control
                                type="password"
                                value={deletePassword}
                                onChange={(e) => setDeletePassword(e.target.value)}
                                className="bg-black text-light border-secondary"
                                required
                            />
                        </Form.Group>
                    </Modal.Body>
                    <Modal.Footer className="border-secondary">
                        <Button
                            variant="outline-secondary"
                            size="sm"
                            onClick={() => setShowDeleteModal(false)}
                            disabled={deleteState.loading}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="danger"
                            size="sm"
                            disabled={deleteState.loading}
                        >
                            {deleteState.loading ? "Deleting..." : "Permanently Delete"}
                        </Button>
                    </Modal.Footer>
                </Form>
            </Modal>
        </>
    );
}
