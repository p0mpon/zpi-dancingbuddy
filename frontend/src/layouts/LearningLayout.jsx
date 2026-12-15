import {Outlet} from 'react-router-dom';
import {Container} from "react-bootstrap";

export default function LearningLayout() {
    return (
        <>
            <main className="main-content">
                <Container>
                    <Outlet />
                </Container>
            </main>
        </>
    );
}