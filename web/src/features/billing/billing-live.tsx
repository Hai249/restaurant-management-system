"use client";
import {
    ValidatedInput,
    ValidatedTextarea,
} from "@/components/ui/validated-control";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/components/permission-provider";
import { MoneyInput, money } from "@/components/ops/controls";
import {
    BillingApiError,
    createBillingApi,
    type BillingPaymentInput,
} from "./api";
import { RequestAttempts } from "./request-attempts";

export function BillingLive(
    props: {
        orderId?: number;
        businessDayId?: string;
        children?: ReactNode;
    } = {},
) {
    if (!props.orderId)
        return (
            <p>
                Chọn đơn tại{" "}
                <Link href="/orders" className="underline">
                    màn đơn hàng
                </Link>{" "}
                để thu tiền.
            </p>
        );
    return <BillingWorkspace key={props.orderId} {...props} />;
}

function BillingWorkspace({
    orderId,
    businessDayId,
    children,
}: { orderId?: number; businessDayId?: string; children?: ReactNode } = {}) {
    const api = useMemo(() => createBillingApi(), []);
    const { can } = usePermissions();
    const attempts = useRef(new RequestAttempts());
    const invoice = useQuery({
        queryKey: ["billing-live", orderId],
        queryFn: () => api.invoiceForOrder(orderId!),
        enabled: !!orderId,
        refetchInterval: 3000,
        retry: false,
    });
    const [method, setMethod] =
        useState<BillingPaymentInput["method"]>("TIEN_MAT");
    const [amount, setAmount] = useState<number | null>(null);
    const [tendered, setTendered] = useState<number | null>(null);
    const [reference, setReference] = useState("");
    const [waiver, setWaiver] = useState<number | null>(null);
    const [reason, setReason] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [qr, setQr] = useState<{
        order: string;
        image: string;
        payUrl: string;
    } | null>(null);
    const [openingQr, setOpeningQr] = useState<string | null>(null);
    async function showQr(order: string, payUrl: string) {
        setQr({ order, payUrl, image: await QRCode.toDataURL(payUrl) });
    }
    async function resumeQr(order: string) {
        setOpeningQr(order);
        setError("");
        try {
            const { payUrl } = await api.resumeMomo(order);
            await showQr(order, payUrl);
        } catch {
            setError(
                "Chưa mở được QR MoMo. Hãy thử lại trên khoản thu này hoặc tra soát nếu khách đã trả.",
            );
        } finally {
            setOpeningQr(null);
            await invoice.refetch();
        }
    }
    async function write(
        operation: string,
        payload: unknown,
        action: (key: string) => Promise<unknown>,
    ) {
        if (busy) return;
        const key = attempts.current.begin(operation, payload);
        setBusy(true);
        setError("");
        setNotice("");
        try {
            await action(key);
            attempts.current.complete(operation, key);
            setNotice("Đã ghi nhận thành công.");
            setAmount(null);
            setTendered(null);
            setWaiver(null);
            await invoice.refetch();
        } catch (cause) {
            const messages: Record<string, string> = {
                "billing.amount.exceeds_available":
                    "Số tiền vượt phần còn được phép thu hoặc miễn thu. Hãy tải lại hóa đơn.",
                "billing.idempotency.conflict":
                    "Yêu cầu đã được dùng cho nội dung khác. Kiểm tra lại trạng thái.",
                "salesday.day.not_open": "Ngày bán không còn mở.",
                "billing.momo.unconfigured":
                    "Cửa hàng chưa cấu hình thanh toán MoMo.",
                "billing.momo.create_unconfirmed":
                    "MoMo chưa trả về mã QR. Hãy mở lại QR từ khoản thu đang chờ.",
            };
            setError(
                cause instanceof BillingApiError
                    ? (messages[cause.code] ??
                          "Không thể ghi nhận. Hãy kiểm tra trạng thái và thử lại cùng nội dung nếu chưa rõ kết quả.")
                    : "Mất kết nối. Kiểm tra hóa đơn trước khi thử lại; yêu cầu đang giữ mã chống trùng.",
            );
            if (operation === "momo") await invoice.refetch();
        } finally {
            setBusy(false);
        }
    }
    if (!orderId)
        return (
            <p>
                Chọn đơn tại{" "}
                <Link href="/orders" className="underline">
                    màn đơn hàng
                </Link>{" "}
                để thu tiền.
            </p>
        );
    if (invoice.isLoading) return <p role="status">Đang tải hóa đơn…</p>;
    if (
        invoice.error instanceof BillingApiError &&
        invoice.error.status === 404
    )
        return (
            <div className="space-y-3">
                <p role="status">
                    Xác nhận ít nhất một đợt món để lập hóa đơn.
                </p>
                {children}
            </div>
        );
    if (!invoice.data)
        return (
            <p role="alert">
                Không tải được hóa đơn.{" "}
                <Button
                    variant="outline"
                    onClick={() => void invoice.refetch()}
                >
                    Thử lại
                </Button>
            </p>
        );
    const bill = invoice.data;
    const due = Number(bill.due);
    const available = Number(bill.available);
    const paymentValid =
        amount !== null &&
        amount > 0 &&
        amount <= available &&
        (method === "TIEN_MAT"
            ? tendered !== null && tendered >= amount
            : !!reference.trim());
    const waiverValid =
        waiver !== null && waiver > 0 && waiver <= available && !!reason.trim();
    return (
        <section
            className="min-w-0 space-y-4 border-t pt-4"
            aria-label="Hóa đơn và thu tiền"
        >
            <h2 className="text-xl font-semibold">Hóa đơn và thu tiền</h2>
            <div className="grid gap-3 border-y py-4 sm:grid-cols-3">
                <p>
                    Tổng nghĩa vụ
                    <strong className="block">
                        {money(Number(bill.obligation))} VND
                    </strong>
                </p>
                <p>
                    Đã thu
                    <strong className="block">
                        {money(Number(bill.netCollected))} VND
                    </strong>
                </p>
                <p>
                    Còn phải thu
                    <strong
                        className="block text-xl text-primary"
                        data-testid="invoice-due"
                    >
                        {money(due)} VND
                    </strong>
                </p>
            </div>
            {error && (
                <p role="alert" className="rounded bg-red-50 p-3">
                    {error}
                </p>
            )}
            {notice && (
                <p role="status" className="rounded bg-emerald-50 p-3">
                    {notice}
                </p>
            )}
            {due <= 0 && (
                <p
                    role="status"
                    className="border-l-4 border-emerald-600 bg-emerald-50 p-3 font-semibold"
                >
                    {Number(bill.netCollected) >= Number(bill.obligation)
                        ? "Đã thu đủ"
                        : "Không còn nghĩa vụ phải thu"}
                </p>
            )}
            {Number(bill.reserved) > 0 && (
                <p
                    role="status"
                    className="border-l-4 border-amber-600 bg-amber-50 p-3"
                >
                    Chuyển khoản chờ xác nhận: {money(Number(bill.reserved))}{" "}
                    VND
                </p>
            )}
            {due <= 0 && Number(bill.reserved) === 0 && children}
            {can("billing.payments.collect") && available > 0 && (
                <form
                    className="grid gap-3 sm:grid-cols-2"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (
                            busy ||
                            !paymentValid ||
                            amount === null ||
                            !businessDayId
                        )
                            return;
                        const input: BillingPaymentInput = {
                            businessDayId,
                            method,
                            amount,
                            tendered:
                                method === "TIEN_MAT"
                                    ? (tendered ?? undefined)
                                    : undefined,
                            bankReference:
                                method === "CHUYEN_KHOAN"
                                    ? reference
                                    : undefined,
                        };
                        void write("collect", [bill.id, input], (key) =>
                            api.collect(bill.id, input, key),
                        );
                    }}
                >
                    <label>
                        Phương thức
                        <select
                            className="mt-1 min-h-11 w-full rounded border p-2"
                            value={method}
                            disabled={busy}
                            onChange={(event) =>
                                setMethod(
                                    event.target
                                        .value as BillingPaymentInput["method"],
                                )
                            }
                        >
                            <option value="TIEN_MAT">Tiền mặt</option>
                            <option value="CHUYEN_KHOAN">Chuyển khoản</option>
                        </select>
                    </label>
                    <label>
                        Số tiền thu
                        <MoneyInput
                            id="live-payment-amount"
                            min={1}
                            max={available}
                            value={amount}
                            onChange={setAmount}
                            disabled={busy}
                        />
                    </label>
                    {method === "TIEN_MAT" ? (
                        <label>
                            Khách đưa
                            <MoneyInput
                                id="live-tendered"
                                min={amount ?? 0}
                                value={tendered}
                                onChange={setTendered}
                                disabled={busy}
                            />
                        </label>
                    ) : (
                        <label>
                            Mã tham chiếu
                            <ValidatedInput
                                required
                                maxLength={150}
                                pattern={"[\\x20-\\x7E]*"}
                                title="Chỉ nhập chữ không dấu, số, khoảng trắng hoặc ký hiệu ASCII in được."
                                className="mt-1 min-h-11 w-full rounded border p-2"
                                value={reference}
                                disabled={busy}
                                onChange={(event) =>
                                    setReference(event.target.value)
                                }
                            />
                        </label>
                    )}
                    {method === "TIEN_MAT" &&
                        amount !== null &&
                        tendered !== null &&
                        tendered >= amount && (
                            <p className="self-center text-sm" role="status">
                                Tiền trả khách:{" "}
                                <strong>{money(tendered - amount)} VND</strong>
                            </p>
                        )}
                    <div className="flex flex-wrap items-end gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            disabled={busy || available <= 0}
                            onClick={() => {
                                setAmount(available);
                                setTendered(available);
                            }}
                        >
                            Điền số tiền còn lại
                        </Button>
                        <Button
                            disabled={busy || !businessDayId || !paymentValid}
                        >
                            {busy ? "Đang xử lý…" : "Ghi nhận khoản thu"}
                        </Button>
                    </div>
                </form>
            )}
            <section aria-label="Lịch sử thanh toán">
                {can("billing.payments.collect") &&
                    businessDayId &&
                    available >= 1000 && (
                        <Button
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                                const charge = amount ?? available;
                                if (
                                    charge < 1000 ||
                                    charge > available ||
                                    charge > 50000000
                                ) {
                                    setError(
                                        "Số tiền MoMo phải từ 1.000 đến 50.000.000 đồng và nằm trong số còn được thu.",
                                    );
                                    return;
                                }
                                void write(
                                    "momo",
                                    [bill.id, businessDayId, charge],
                                    async (key) => {
                                        const { payUrl } = await api.momo(
                                            bill.id,
                                            businessDayId,
                                            charge,
                                            key,
                                        );
                                        await showQr(
                                            key.replaceAll("-", ""),
                                            payUrl,
                                        );
                                    },
                                );
                            }}
                        >
                            Tạo QR MoMo · {money(amount ?? available)} VND
                        </Button>
                    )}
                <h3 className="font-semibold">Lịch sử thanh toán</h3>
                {bill.payments.length === 0 && <p>Chưa có khoản thu.</p>}
                {bill.payments.map((payment) => (
                    <div
                        key={String(payment.id)}
                        className="flex flex-wrap items-center justify-between gap-2 border-b py-2"
                    >
                        <span>
                            {money(Number(payment.amount))} VND ·{" "}
                            {payment.method === "TIEN_MAT"
                                ? "Tiền mặt"
                                : "Chuyển khoản"}{" "}
                            ·{" "}
                            {payment.status === "THANH_CONG"
                                ? "Thành công"
                                : payment.status === "CHO_XAC_NHAN"
                                  ? "Chờ xác nhận"
                                  : "Đã hủy"}
                        </span>
                        {payment.status === "CHO_XAC_NHAN" &&
                            payment.bankReference?.startsWith("MoMo-") && (
                                <div>
                                    {qr?.order ===
                                    payment.bankReference.slice(5) ? (
                                        <div className="grid justify-items-start gap-2">
                                            <img
                                                width={220}
                                                height={220}
                                                src={qr.image}
                                                alt={
                                                    "QR MoMo thanh toán " +
                                                    money(
                                                        Number(payment.amount),
                                                    ) +
                                                    " VND"
                                                }
                                            />
                                            <a
                                                className="inline-flex min-h-11 items-center underline"
                                                href={qr.payUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                            >
                                                Mở trang thanh toán MoMo
                                            </a>
                                        </div>
                                    ) : (
                                        <Button
                                            variant="outline"
                                            disabled={
                                                busy || openingQr !== null
                                            }
                                            onClick={() =>
                                                void resumeQr(
                                                    payment.bankReference!.slice(
                                                        5,
                                                    ),
                                                )
                                            }
                                        >
                                            {openingQr ===
                                            payment.bankReference.slice(5)
                                                ? "Đang mở QR MoMo…"
                                                : "Hiện QR MoMo"}
                                        </Button>
                                    )}
                                    <Button
                                        type="button"
                                        variant="outline"
                                        disabled={busy}
                                        onClick={async () => {
                                            setBusy(true);
                                            try {
                                                setNotice(
                                                    await api.reconcileMomo(
                                                        payment.bankReference!.slice(
                                                            5,
                                                        ),
                                                    ),
                                                );
                                                await invoice.refetch();
                                            } catch {
                                                setError(
                                                    "Không tra cứu được trạng thái từ MoMo. Vui lòng thử lại.",
                                                );
                                            } finally {
                                                setBusy(false);
                                            }
                                        }}
                                    >
                                        Tra soát MoMo
                                    </Button>
                                </div>
                            )}
                        {payment.status === "CHO_XAC_NHAN" &&
                            can("billing.payments.collect") &&
                            businessDayId && (
                                <div className="flex gap-2">
                                    {(payment.bankReference?.startsWith("MoMo-")
                                        ? [false]
                                        : [true, false]
                                    ).map((confirm) => (
                                        <Button
                                            key={String(confirm)}
                                            variant="outline"
                                            disabled={busy}
                                            onClick={() =>
                                                void write(
                                                    "transfer-" + payment.id,
                                                    [businessDayId, confirm],
                                                    (key) =>
                                                        api.decide(
                                                            bill.id,
                                                            payment.id,
                                                            businessDayId,
                                                            confirm,
                                                            key,
                                                        ),
                                                )
                                            }
                                        >
                                            {confirm
                                                ? "Xác nhận chuyển khoản"
                                                : "Hủy khoản chờ"}
                                        </Button>
                                    ))}
                                </div>
                            )}
                    </div>
                ))}
            </section>
            {can("billing.waivers.approve") && available > 0 && (
                <form
                    className="grid gap-3 border-t pt-3"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (
                            busy ||
                            !waiverValid ||
                            waiver === null ||
                            !businessDayId
                        )
                            return;
                        const input = {
                            businessDayId,
                            amount: waiver,
                            reason: reason.trim(),
                        };
                        void write("waive", [bill.id, input], (key) =>
                            api.waive(bill.id, input, key),
                        );
                    }}
                >
                    <h3 className="font-semibold">Miễn thu có lý do</h3>
                    <label>
                        Số tiền miễn thu
                        <MoneyInput
                            id="live-waiver"
                            min={1}
                            max={available}
                            value={waiver}
                            onChange={setWaiver}
                            disabled={busy}
                        />
                    </label>
                    <label>
                        Lý do miễn thu
                        <ValidatedTextarea
                            required
                            maxLength={1000}
                            className="w-full rounded border p-2"
                            value={reason}
                            disabled={busy}
                            onChange={(event) => setReason(event.target.value)}
                        />
                    </label>
                    <Button
                        variant="outline"
                        disabled={busy || !businessDayId || !waiverValid}
                    >
                        Xác nhận miễn thu
                    </Button>
                </form>
            )}
        </section>
    );
}
