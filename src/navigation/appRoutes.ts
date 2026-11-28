/**
 * One mapping from the backend's links to app screens.
 *
 * The server writes PWA paths into notifications and announcements (`pwa_action_url`, e.g.
 * `/employee/leave?tab=approvals`). The app shares that vocabulary so a notification tap, a push
 * tap, an announcement button and a deep link all land on the same screen.
 */

export type TabName = 'HomeTab' | 'CalendarTab' | 'ScanTab' | 'NotiTab' | 'ProfileTab';

export type AppRoute =
    | { kind: 'screen'; tab: TabName; screen?: string; params?: Record<string, any> }
    | { kind: 'external'; url: string };

const home = (screen?: string, params?: Record<string, any>): AppRoute => ({ kind: 'screen', tab: 'HomeTab', screen, params });

/** Host of the API server; links to it are treated as in-app paths, not external pages. */
function apiHost(): string | null {
    const match = /^https?:\/\/([^/]+)/i.exec(process.env.EXPO_PUBLIC_API_URL || '');
    return match ? match[1].toLowerCase() : null;
}

/**
 * Resolve a PWA path or URL to a screen. Unknown `/employee/*` paths open the dashboard; links to
 * other sites are returned as external so the caller can open them in the browser.
 */
export function resolveAppUrl(url?: string | null): AppRoute | null {
    if (!url || typeof url !== 'string') return null;
    let raw = url.trim();
    if (!raw) return null;

    const abs = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)(.*)$/i.exec(raw);
    if (abs) {
        const [, scheme, host, rest] = abs;
        const isOurs =
            scheme.toLowerCase() === 'sccghrms' ||
            (/^https?$/i.test(scheme) && host.toLowerCase() === apiHost());
        if (!isOurs) return { kind: 'external', url: raw };
        // sccghrms://employee/leave → /employee/leave ; https://host/employee/leave → /employee/leave
        raw = scheme.toLowerCase() === 'sccghrms' ? `/${host}${rest}` : rest || '/';
    }

    const [pathPart, queryPart = ''] = raw.split('?');
    const path = pathPart.replace(/\/+$/, '').toLowerCase();
    const query = new URLSearchParams(queryPart.split('#')[0]);
    const tab = query.get('tab') === 'approvals' ? 'approvals' : undefined;
    const seg = path.split('/').filter(Boolean); // ['employee', 'leave', ...]

    if (seg[0] !== 'employee') return null;

    switch (seg[1]) {
        case undefined:
        case 'dashboard':
            return home();
        case 'leave':
            return seg[2] === 'create' ? home('CreateLeave') : home('LeaveList', tab ? { tab } : undefined);
        case 'day-off':
            return home('DayOff', tab ? { tab } : undefined);
        case 'announcements':
            return seg[2] ? home('AnnouncementDetail', { id: seg[2] }) : { kind: 'screen', tab: 'NotiTab' };
        case 'celebrations':
            return seg[2]
                ? home('CelebrationWish', { id: seg[2], type: query.get('type') === 'anniversary' ? 'anniversary' : 'birthday' })
                : home();
        case 'wishes':
            return home('WishesInbox');
        case 'quiz':
            if (seg[2] === 'take' && seg[3]) return home('TakeQuiz', { token: seg[3] });
            if (seg[2] === 'result' && seg[3]) return home('QuizResult', { token: seg[3] });
            return home('QuizList');
        case 'quizzes':
            return home('QuizList');
        case 'activity':
            return seg[2] === 'create' ? home('CreateActivity') : home('ActivityList');
        case 'history':
            return home('History');
        case 'subordinate-notices':
            return home('SubordinateNotices');
        case 'feedback':
            return { kind: 'screen', tab: 'ProfileTab', screen: 'Feedback' };
        case 'calendar':
            return { kind: 'screen', tab: 'CalendarTab' };
        case 'scan':
            return { kind: 'screen', tab: 'ScanTab' };
        case 'notifications':
            return { kind: 'screen', tab: 'NotiTab' };
        case 'profile':
            return { kind: 'screen', tab: 'ProfileTab' };
        case 'settings':
            return { kind: 'screen', tab: 'ProfileTab', screen: 'Settings' };
        default:
            return home();
    }
}

/**
 * Route for a notification row or push payload: its `pwa_action_url` first (what the PWA does),
 * then the notification type and ids for rows the server sent without a link.
 */
export function resolveNotificationRoute(type: string | undefined, data: Record<string, any> = {}): AppRoute | null {
    const fromUrl = resolveAppUrl(data.pwa_action_url);
    if (fromUrl) return fromUrl;

    const kind = (type || '').toLowerCase();
    if (kind.startsWith('quiz')) {
        return data.token ? home('TakeQuiz', { token: data.token }) : home('QuizList');
    }
    if (kind.startsWith('leave')) {
        return home('LeaveList', kind === 'leave_request' ? { tab: 'approvals' } : undefined);
    }
    if (kind.startsWith('day_off')) {
        return home('DayOff', kind === 'day_off_request' ? { tab: 'approvals' } : undefined);
    }
    if (kind === 'wish_received') {
        return home('WishesInbox');
    }
    if (data.celebrant_id) {
        return home('CelebrationWish', { id: data.celebrant_id, type: data.celebration_type === 'anniversary' ? 'anniversary' : 'birthday' });
    }
    if (data.announcement_id) {
        return home('AnnouncementDetail', { id: data.announcement_id });
    }
    return null;
}

/**
 * Navigate to a resolved route from any screen inside the tabs. Stays in the current stack when it
 * already has the screen (so Back returns to where the user was), otherwise switches tab.
 */
export function navigateToAppRoute(navigation: any, route: AppRoute | null, openExternal?: (url: string) => void): boolean {
    if (!route) return false;
    if (route.kind === 'external') {
        openExternal?.(route.url);
        return !!openExternal;
    }
    const { tab, screen, params } = route;
    if (screen && navigation.getState?.()?.routeNames?.includes(screen)) {
        navigation.navigate(screen, params);
    } else if (screen) {
        navigation.navigate(tab, { screen, params });
    } else {
        navigation.navigate(tab);
    }
    return true;
}
