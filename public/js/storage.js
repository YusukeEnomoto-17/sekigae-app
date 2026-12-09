/**
 * ブラウザの sessionStorage を用いたセッション管理ヘルパー
 * タブ・ウィンドウを閉じると自動的にデータが消去される。
 */

const PREFIX = 'sekigae_';

export function getSession(key, defaultValue = null) {
    try {
        const raw = sessionStorage.getItem(PREFIX + key);
        return raw !== null ? JSON.parse(raw) : defaultValue;
    } catch {
        return defaultValue;
    }
}

export function setSession(key, value) {
    sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
}

export function clearSession() {
    const keysToRemove = [];
    for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(PREFIX)) {
            keysToRemove.push(k);
        }
    }
    keysToRemove.forEach(k => sessionStorage.removeItem(k));
}

export function requireSession(keys, redirectUrl = 'index.html') {
    for (const key of keys) {
        if (getSession(key) === null) {
            window.location.href = redirectUrl;
            return false;
        }
    }
    return true;
}
