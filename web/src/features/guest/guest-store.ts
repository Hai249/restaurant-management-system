export function loadGuestValue<T>(key: string): T | null {
    try {
        const value = sessionStorage.getItem(key);
        return value ? (JSON.parse(value) as T) : null;
    } catch {
        return null;
    }
}

export function saveGuestValue(key: string, value: unknown) {
    try {
        if (value == null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, JSON.stringify(value));
    } catch {
        // The current tab still works when browser storage is disabled.
    }
}
