import {Outlet} from 'react-router-dom';
import {Container} from "react-bootstrap";
import TopBar from "../components/PageContent/TopBar/TopBar";
import {useState} from "react";
import {VideoUploadModal} from "../components/Modals/VideoUpdateModals/VideoUploadModal";

export default function MainLayout({showSearch}) {
    const [showUpload, setShowUpload] = useState(false);
    const [refreshKey, setRefreshKey] = useState(0);
    return (
        <>
            <TopBar
                showSearch={showSearch}
                onOpenUpload={() => setShowUpload(true)}
            />
            <main className="main-content top-bar">
                <Container className="py-4">
                    <Outlet context={{refreshKey}}/>
                </Container>
            </main>

            <VideoUploadModal
                show={showUpload}
                onClose={() => setShowUpload(false)}
                onUploadSuccess={() => setRefreshKey(prev => prev + 1)}
            />
        </>
    );
}