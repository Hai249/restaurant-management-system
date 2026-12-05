import { useEffect, useRef, useState } from "react";

export type GuestSession = {
    grantId: string;
    tableName: string;
    expiresAt: string;
    canSubmitOrders: boolean;
};

export const guestHeaders = (tableCode: string) => ({
    "X-Guest-Table": encodeURIComponent(tableCode),
});

const errors: Record<string, string> = {
    "qr.code.invalid": "Mã tham gia không hợp lệ hoặc phiên bàn đã đóng.",
    "qr.code.expired": "Mã tham gia đã hết hạn. Hãy xin mã mới từ nhân viên.",
    "qr.code.used": "Mã tham gia đã được dùng. Hãy xin mã mới từ nhân viên.",
    "qr.token.expired": "Quyền xem phiên đã hết hạn. Hãy quét mã mới.",
    "qr.token.revoked":
        "Phiên bàn đã đóng hoặc quyền truy cập đã được thu hồi.",
    "qr.token.invalid": "Quyền truy cập không còn hợp lệ. Hãy quét mã mới.",
};

function request(tableCode: string, path: string, joinCode?: string) {
    return fetch("/api/public/guest-access/" + path, {
        method: joinCode ? "POST" : "GET",
        headers: {
            ...guestHeaders(tableCode),
            ...(joinCode ? { "Content-Type": "application/json" } : {}),
        },
        body: joinCode ? JSON.stringify({ tableCode, joinCode }) : undefined,
        cache: "no-store",
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
    });
}

export function GuestAccessStatus({
    tableCode,
    onSession,
}: {
    tableCode: string;
    onSession: (session: GuestSession | null) => void;
}) {
    const [message, setMessage] = useState("Thực đơn công khai");
    const exchange = useRef<{ code: string; result: Promise<Response> } | null>(
        null,
    );
    useEffect(() => {
        let mounted = true;
        let generation = 0;
        let timer: ReturnType<typeof setTimeout>;
        let signedIn = false;
        let grantExpiry = 0;
        let exchangeNotice = "";

        function begin() {
            clearTimeout(timer);
            const attempt = ++generation;
            void update(
                attempt,
                new URLSearchParams(location.hash.slice(1)).get("j"),
            );
        }

        async function update(attempt: number, code: string | null) {
            const current = () => mounted && attempt === generation;
            const again = (ms: number, invite: string | null = null) => {
                if (current())
                    timer = setTimeout(() => void update(attempt, invite), ms);
            };
            try {
                if (code) {
                    setMessage("Đang kiểm tra mã tham gia…");
                    if (exchange.current?.code !== code)
                        exchange.current = {
                            code,
                            result: request(tableCode, "exchange", code),
                        };
                    const pending = exchange.current;
                    const response = await pending.result;
                    if (!current()) return;
                    exchange.current = null;
                    if (response.status === 429 || response.status >= 500) {
                        const seconds = Number(
                            response.headers.get("Retry-After") ?? 5,
                        );
                        setMessage("Chưa thể đổi mã. Đang thử lại…");
                        again(
                            Number.isFinite(seconds) && seconds > 0
                                ? seconds * 1000
                                : 5000,
                            code,
                        );
                        return;
                    }
                    if (
                        new URLSearchParams(location.hash.slice(1)).get("j") ===
                        code
                    )
                        history.replaceState(
                            history.state,
                            "",
                            location.pathname + location.search,
                        );
                    if (!response.ok) {
                        const problem = await response.json().catch(() => ({}));
                        if (!current()) return;
                        exchangeNotice =
                            errors[problem.code] ??
                            "Không đổi được mã tham gia. Hãy xin mã mới.";
                    } else {
                        exchangeNotice = "";
                    }
                    code = null;
                }

                const response = await request(tableCode, "session");
                if (!current()) return;
                if (response.ok) {
                    const session: GuestSession = await response.json();
                    if (!current()) return;
                    if (
                        !session.grantId ||
                        !Number.isFinite(Date.parse(session.expiresAt))
                    )
                        throw Error("Invalid guest session");
                    grantExpiry = Date.parse(session.expiresAt);
                    if (grantExpiry <= Date.now()) {
                        signedIn = false;
                        onSession(null);
                        setMessage(errors["qr.token.expired"]);
                        return;
                    }
                    signedIn = true;
                    onSession(session);
                    setMessage("Đã vào phiên · " + session.tableName);
                    again(
                        Math.min(
                            20000,
                            Math.max(1000, grantExpiry - Date.now()),
                        ),
                    );
                    return;
                }
                if (response.status === 401 || response.status === 403) {
                    const problem = await response.json().catch(() => ({}));
                    if (!current()) return;
                    const wasSignedIn = signedIn;
                    signedIn = false;
                    onSession(null);
                    setMessage(
                        exchangeNotice ||
                            errors[problem.code] ||
                            (wasSignedIn
                                ? errors["qr.token.invalid"]
                                : "Thực đơn công khai"),
                    );
                    return;
                }
                const wait =
                    response.status === 429
                        ? Number(response.headers.get("Retry-After") ?? 20)
                        : 5;
                if (signedIn && grantExpiry <= Date.now()) {
                    signedIn = false;
                    onSession(null);
                }
                setMessage("Chưa xác minh lại được phiên bàn. Đang thử lại…");
                again(Number.isFinite(wait) && wait > 0 ? wait * 1000 : 5000);
            } catch {
                if (!current()) return;
                if (code && exchange.current?.code === code)
                    exchange.current = null;
                if (signedIn && grantExpiry <= Date.now()) {
                    signedIn = false;
                    onSession(null);
                }
                setMessage("Chưa kết nối được với phiên bàn. Đang thử lại…");
                again(5000, code);
            }
        }

        begin();
        addEventListener("hashchange", begin);
        return () => {
            mounted = false;
            clearTimeout(timer);
            removeEventListener("hashchange", begin);
        };
    }, [tableCode, onSession]);
    return (
        <p role="status" className="text-xs">
            {message}
        </p>
    );
}
