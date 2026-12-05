import { useState } from "react";
import { Button } from "@/components/ui/button";
import { MoneyInput, money } from "@/components/ops/controls";
import { ValidatedTextarea } from "@/components/ui/validated-control";
import { useOperationCommand } from "@/features/operations/operation-request";
import type { components } from "@/lib/api/generated";

type Schema = components["schemas"];

export function ObligationAdjustment({
    invoice,
    dayId,
    refresh,
}: {
    invoice: Schema["InvoiceView"];
    dayId: string | null;
    refresh: () => Promise<unknown>;
}) {
    const [increase, setIncrease] = useState(false);
    const [amount, setAmount] = useState<number | null>(null);
    const [reason, setReason] = useState("");
    const [saved, setSaved] = useState(false);
    const command = useOperationCommand(async () => {
        setAmount(null);
        setReason("");
        setSaved(true);
        await refresh();
    }, refresh);
    const maximum = increase
        ? Number.MAX_SAFE_INTEGER
        : Math.min(Number.MAX_SAFE_INTEGER, Number(invoice.obligation));
    const valid =
        !!dayId &&
        amount != null &&
        Number.isSafeInteger(amount) &&
        amount > 0 &&
        amount <= maximum &&
        !!reason.trim();

    return (
        <details className="space-y-3 border-t pt-4">
            <summary className="cursor-pointer font-semibold">
                Điều chỉnh nghĩa vụ thu
            </summary>
            <dl className="grid grid-cols-3 gap-2 text-sm">
                <div>
                    <dt>Phải thu</dt>
                    <dd>{money(Number(invoice.obligation))} đ</dd>
                </div>
                <div>
                    <dt>Thực thu ròng</dt>
                    <dd>{money(Number(invoice.netCollected))} đ</dd>
                </div>
                <div>
                    <dt>Còn thu</dt>
                    <dd>{money(Number(invoice.due))} đ</dd>
                </div>
            </dl>
            {saved && <p role="status">Đã điều chỉnh nghĩa vụ thu.</p>}
            {command.error && <p role="alert">{command.error.message}</p>}
            <form
                className="grid max-w-md gap-3"
                onSubmit={(event) => {
                    event.preventDefault();
                    if (!valid || !dayId || amount == null || command.isPending)
                        return;
                    setSaved(false);
                    command.mutate({
                        path: `/api/billing/invoices/${invoice.id}/obligation-adjustments`,
                        body: {
                            businessDayId: dayId,
                            amount: increase ? amount : -amount,
                            reason: reason.trim(),
                        } satisfies Schema["ObligationChange"],
                    });
                }}
            >
                <fieldset
                    className="grid gap-3"
                    disabled={!dayId || command.isPending}
                >
                    <label className="grid gap-1">
                        Hướng điều chỉnh
                        <select
                            className="min-h-11 rounded border p-2"
                            value={increase ? "increase" : "decrease"}
                            onChange={(event) =>
                                setIncrease(event.target.value === "increase")
                            }
                        >
                            <option value="decrease">Giảm phải thu</option>
                            <option value="increase">Tăng phải thu</option>
                        </select>
                    </label>
                    <label htmlFor="obligation-amount">
                        Số tiền điều chỉnh
                    </label>
                    <MoneyInput
                        id="obligation-amount"
                        value={amount}
                        onChange={setAmount}
                        min={1}
                        max={maximum}
                    />
                    <label className="grid gap-1">
                        Lý do điều chỉnh
                        <ValidatedTextarea
                            className="rounded border p-2"
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                            required
                            maxLength={1000}
                        />
                    </label>
                    <Button
                        type="submit"
                        disabled={!valid || command.isPending}
                    >
                        Lưu điều chỉnh
                    </Button>
                </fieldset>
            </form>
        </details>
    );
}
