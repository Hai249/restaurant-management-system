"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { readOperation } from "@/features/operations/operation-request";
import { Button } from "@/components/ui/button";

type Review = {
    orderId: string;
    transactionId: number;
    amount: number;
    reason: string;
    receivedAt: string;
};
const reasons: Record<string, string> = {
    underpaid: "Thiếu tiền",
    overpaid: "Thừa tiền",
    wrong_code: "Sai mã thanh toán",
    late: "Tiền đến sau khi đóng hoặc hủy",
    duplicate: "Trùng giao dịch",
};
export function MomoReviews() {
    const [open, setOpen] = useState(false);
    const result = useQuery({
        queryKey: ["momo-reviews"],
        queryFn: ({ signal }) =>
            readOperation<Review[]>("/api/billing/momo/reviews", signal),
        enabled: open,
    });
    return (
        <section>
            <Button
                variant="outline"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                Giao dịch MoMo cần tra soát
            </Button>
            {open && (
                <div>
                    {result.isPending ? (
                        <p role="status">Đang tải…</p>
                    ) : result.isError ? (
                        <p role="alert">Không tải được giao dịch.</p>
                    ) : !result.data.length ? (
                        <p>Chưa có giao dịch cần tra soát.</p>
                    ) : (
                        <ul>
                            {result.data.map((r) => (
                                <li
                                    className="break-all border-b py-2"
                                    key={[
                                        r.orderId,
                                        r.transactionId,
                                        r.amount,
                                        r.reason,
                                    ].join(":")}
                                >
                                    {reasons[r.reason] ?? r.reason} ·{" "}
                                    {r.amount.toLocaleString("vi-VN")} VND ·
                                    Giao dịch {r.transactionId} · Mã {r.orderId}
                                </li>
                            ))}
                        </ul>
                    )}
                    <Button
                        variant="outline"
                        onClick={() => void result.refetch()}
                    >
                        Tải lại
                    </Button>
                </div>
            )}
        </section>
    );
}
