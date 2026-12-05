export const MOCK_USER = {
    id: 1,
    username: 'dancer123',
    nickname: 'DancerPro',
    email: 'dancer@example.com',
    avatar_url: null,
};

export const MOCK_VIDEOS = [
    {
        id: 101,
        title: 'Salsa Basics',
        description: 'Learn basic salsa steps',
        author_nickname: 'CoachAna',
        difficulty: 'EASY',
        duration: 45,
        likes_count: 12,
        is_liked: false,
        is_public: true,
        status: 'READY',
        thumbnail_url: null,
    },
    {
        id: 102,
        title: 'Hip Hop Groove',
        description: 'Intermediate hip hop routine',
        author_nickname: 'DancerPro',
        difficulty: 'MEDIUM',
        duration: 60,
        likes_count: 8,
        is_liked: true,
        is_public: true,
        status: 'READY',
        thumbnail_url: null,
    },
];

export async function setupApiMocks(page, options = {}) {
    let isAuthenticated = options.authenticated ?? false;
    let currentUser = isAuthenticated ? {...MOCK_USER, ...options.user} : null;
    let videos = [...(options.videos ?? MOCK_VIDEOS)];
    let myVideos = videos.filter((v) => v.author_nickname === MOCK_USER.nickname);

    await page.route('**/api/**', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname.replace(/^\/api\//, '');
        const method = request.method();

        // CSRF
        if (path === 'auth/csrf/' && method === 'GET') {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({detail: 'CSRF cookie set'}),
            });
        }

        // Current user
        if (path === 'users/me/' && method === 'GET') {
            if (!isAuthenticated) {
                return route.fulfill({status: 401, body: JSON.stringify({detail: 'Unauthorized'})});
            }
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify(currentUser),
            });
        }

        // Register
        if (path === 'auth/register/' && method === 'POST') {
            const body = request.postDataJSON();
            currentUser = {...MOCK_USER, username: body.username, nickname: body.nickname};
            return route.fulfill({
                status: 201,
                contentType: 'application/json',
                body: JSON.stringify(currentUser),
            });
        }

        // Login
        if (path === 'auth/login/' && method === 'POST') {
            isAuthenticated = true;
            if (!currentUser) currentUser = {...MOCK_USER};
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({detail: 'Logged in'}),
            });
        }

        // Logout
        if (path === 'auth/logout/' && method === 'POST') {
            isAuthenticated = false;
            currentUser = null;
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({detail: 'Logged out'}),
            });
        }

        // Library videos
        if (path === 'library/' && method === 'GET') {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({count: videos.length, results: videos}),
            });
        }

        // Liked videos
        if (path === 'library/liked/' && method === 'GET') {
            const liked = videos.filter((v) => v.is_liked);
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({count: liked.length, results: liked}),
            });
        }

        // Library video details
        const libDetailMatch = path.match(/^library\/(\d+)\/$/);
        if (libDetailMatch && method === 'GET') {
            const id = Number(libDetailMatch[1]);
            const video = videos.find((v) => v.id === id) || videos[0];
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify(video),
            });
        }

        // My videos (GET & POST upload)
        if (path === 'videos/' && method === 'GET') {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({count: myVideos.length, results: myVideos}),
            });
        }

        if (path === 'videos/' && method === 'POST') {
            const newVideo = {
                id: 200 + myVideos.length + 1,
                title: 'Uploaded Dance',
                description: 'Freshly uploaded routine',
                author_nickname: MOCK_USER.nickname,
                difficulty: 'EASY',
                duration: 30,
                likes_count: 0,
                is_liked: false,
                is_public: true,
                status: 'READY',
                thumbnail_url: null,
            };
            myVideos.unshift(newVideo);
            videos.unshift(newVideo);
            return route.fulfill({
                status: 201,
                contentType: 'application/json',
                body: JSON.stringify(newVideo),
            });
        }

        // My video details (GET, PATCH, DELETE)
        const myVideoMatch = path.match(/^videos\/(\d+)\/$/);
        if (myVideoMatch) {
            const id = Number(myVideoMatch[1]);
            const idx = myVideos.findIndex((v) => v.id === id);
            if (method === 'PATCH' && idx !== -1) {
                const patch = request.postDataJSON();
                myVideos[idx] = {...myVideos[idx], ...patch};
                const vIdx = videos.findIndex((v) => v.id === id);
                if (vIdx !== -1) videos[vIdx] = myVideos[idx];
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify(myVideos[idx]),
                });
            }
            if (method === 'GET' && idx !== -1) {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify(myVideos[idx]),
                });
            }
        }

        // Video analysis
        if (path.match(/^videos\/\d+\/analysis\/$/) && method === 'GET') {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({frames: [], duration: 45}),
            });
        }

        // Dance attempts (GET list, POST create)
        if (path === 'dance-attempts/' && method === 'GET') {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({count: 0, results: []}),
            });
        }

        if (path === 'dance-attempts/' && method === 'POST') {
            return route.fulfill({
                status: 201,
                contentType: 'application/json',
                body: JSON.stringify({id: 501, task_id: 'task-501', status: 'PENDING'}),
            });
        }

        // Dance attempt status
        if (path.match(/^dance-attempts\/[^/]+\/status\/$/) && method === 'GET') {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({status: 'COMPLETED', attempt_id: 501}),
            });
        }

        // Retrieve dance attempt
        if (path.match(/^dance-attempts\/\d+\/$/) && method === 'GET') {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    id: 501,
                    video: videos[0],
                    score: 88.5,
                    accuracy: 90,
                    timing: 87,
                    created_at: '2026-12-05T19:00:00Z',
                }),
            });
        }

        // Fallback for any other API call
        return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({}),
        });
    });
}
