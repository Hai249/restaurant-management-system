import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
    ValidatedInput,
    ValidatedSelect,
    ValidatedTextarea,
} from "@/components/ui/validated-control";
import { money } from "@/components/ops/controls";
import {
    readOperation,
    useOperationCommand,
} from "@/features/operations/operation-request";
import type { components } from "@/lib/api/generated";
import type { InventoryCatalog } from "./api";

type Schema = components["schemas"];
type Purchase = Schema["PurchaseView"];
type PurchaseHeader = Schema["PurchaseHeader"];
type PurchaseInput = Schema["PurchaseInput"];
type Line = {
    key: number;
    ingredientId: string;
    unitId: string;
    quantity: string;
    unitPrice: string;
};
const endpoint = "/api/inventory/purchases";
const field =
    "min-h-11 w-full min-w-0 rounded-md border bg-background px-3 py-2";
const emptyLine = (key: number): Line => ({
    key,
    ingredientId: "",
    unitId: "",
    quantity: "",
    unitPrice: "",
});
const statuses: Record<string, string> = {
    NHAP: "Nháp",
    HIEU_LUC: "Đã ghi sổ",
    HUY: "Đã hủy",
};

export function InventoryPurchases({
    day,
    open,
    catalog,
}: {
    day: string;
    open: boolean;
    catalog?: InventoryCatalog;
}) {
    const [id, select] = useState<string | null>(null);
    const [editing, setEditing] = useState(false);
    const [notice, setNotice] = useState("");
    const list = useQuery({
        queryKey: ["inventory", "purchases", day],
        queryFn: ({ signal }) =>
            readOperation<PurchaseHeader[]>(endpoint + "?dayId=" + day, signal),
        enabled: !!day,
        retry: false,
    });
    const detail = useQuery({
        queryKey: ["inventory", "purchase", id],
        queryFn: ({ signal }) =>
            readOperation<Purchase>(endpoint + "/" + id, signal),
        enabled: id != null,
        retry: false,
    });
    const refresh = () =>
        Promise.all([list.refetch(), ...(id ? [detail.refetch()] : [])]);
    const write = useOperationCommand(async () => {
        setEditing(false);
        setNotice("Đã cập nhật phiếu nhập.");
        await refresh();
    }, refresh);
    const receipt = detail.data;
    if (!day) return <p>Mở ngày bán để lập và xem phiếu nhập trong ngày.</p>;
    return (
        <section className="grid gap-4 rounded-md border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">Phiếu nhập hàng</h2>
                {open && catalog && (
                    <Button
                        variant="outline"
                        onClick={() => {
                            select(null);
                            setEditing(true);
                            write.reset();
                            setNotice("");
                        }}
                    >
                        Lập phiếu nhập
                    </Button>
                )}
            </div>
            {notice && <p role="status">{notice}</p>}
            {(write.error ?? list.error ?? detail.error) && (
                <p role="alert">
                    {(write.error ?? list.error ?? detail.error)?.message}
                </p>
            )}
            {list.isPending && <p role="status">Đang tải phiếu nhập…</p>}
            {list.data?.length === 0 && <p>Chưa có phiếu nhập trong ngày.</p>}
            <ul className="flex flex-wrap gap-2">
                {list.data?.map((row) => (
                    <li key={row.id}>
                        <Button
                            aria-pressed={id === String(row.id)}
                            variant={
                                id === String(row.id) ? "default" : "outline"
                            }
                            onClick={() => {
                                select(String(row.id));
                                setEditing(false);
                                write.reset();
                                setNotice("");
                            }}
                        >
                            #{row.id} · {statuses[row.status] ?? row.status}
                        </Button>
                    </li>
                ))}
            </ul>
            {id && detail.isPending && (
                <p role="status">Đang tải chi tiết phiếu…</p>
            )}
            {receipt && !editing && (
                <>
                    <h3 className="font-semibold">
                        Phiếu #{receipt.header.id} ·{" "}
                        {statuses[receipt.header.status] ??
                            receipt.header.status}
                    </h3>
                    <p>
                        {receipt.header.cashDrawer
                            ? "Chi từ két"
                            : "Chi ngoài két"}{" "}
                        · {money(Number(receipt.total))} đ
                    </p>
                    {receipt.header.note && <p>{receipt.header.note}</p>}
                    <ul className="grid gap-1">
                        {receipt.lines.map((line) => (
                            <li key={line.id}>
                                {catalog?.ingredients.find(
                                    (item) =>
                                        String(item.id) ===
                                        String(line.nguyenLieuId),
                                )?.ten ?? `Nguyên liệu #${line.nguyenLieuId}`}
                                {" · "}
                                {line.soLuong} ×{" "}
                                {money(Number(line.donGiaNhap))} đ
                            </li>
                        ))}
                    </ul>
                    {open && receipt.header.status === "NHAP" && (
                        <div className="flex flex-wrap gap-2">
                            {catalog && (
                                <Button
                                    variant="outline"
                                    disabled={write.isPending}
                                    onClick={() => setEditing(true)}
                                >
                                    Sửa phiếu nháp
                                </Button>
                            )}
                            <Button
                                disabled={write.isPending}
                                onClick={() =>
                                    write.mutate({
                                        path: `${endpoint}/${receipt.header.id}/post`,
                                        body: {
                                            dayId: day,
                                            version: receipt.header.version,
                                        },
                                    })
                                }
                            >
                                Ghi sổ
                            </Button>
                            <Button
                                variant="outline"
                                disabled={write.isPending}
                                onClick={() =>
                                    write.mutate({
                                        path: `${endpoint}/${receipt.header.id}/cancel`,
                                        body: {
                                            dayId: day,
                                            version: receipt.header.version,
                                        },
                                    })
                                }
                            >
                                Hủy phiếu nháp
                            </Button>
                        </div>
                    )}
                </>
            )}
            {editing &&
                catalog &&
                open &&
                (!id || receipt?.header.status === "NHAP") && (
                    <PurchaseForm
                        key={
                            receipt
                                ? `${receipt.header.id}:${receipt.header.version}`
                                : "new"
                        }
                        catalog={catalog}
                        day={day}
                        receipt={receipt}
                        busy={write.isPending}
                        onClose={() => setEditing(false)}
                        onSave={(body) =>
                            write.mutate(
                                receipt
                                    ? {
                                          path: `${endpoint}/${receipt.header.id}`,
                                          method: "PUT",
                                          body: {
                                              purchase: body,
                                              version: receipt.header.version,
                                          },
                                      }
                                    : { path: endpoint, body },
                            )
                        }
                    />
                )}
        </section>
    );
}

function PurchaseForm({
    catalog,
    day,
    receipt,
    busy,
    onSave,
    onClose,
}: {
    catalog: InventoryCatalog;
    day: string;
    receipt?: Purchase;
    busy: boolean;
    onSave: (purchase: PurchaseInput) => void;
    onClose: () => void;
}) {
    const [lines, setLines] = useState<Line[]>(
        () =>
            receipt?.lines.map((line, index) => ({
                key: index,
                ingredientId: String(line.nguyenLieuId),
                unitId: String(line.donViId),
                quantity: String(line.soLuong),
                unitPrice: String(line.donGiaNhap),
            })) ?? [emptyLine(0)],
    );
    const addLine = () =>
        setLines((current) => [
            ...current,
            emptyLine(Math.max(...current.map((line) => line.key)) + 1),
        ]);
    const update = (key: number, update: Partial<Line>) =>
        setLines((current) =>
            current.map((line) =>
                line.key === key ? { ...line, ...update } : line,
            ),
        );
    const ingredients = catalog.ingredients.filter((row) => !row.luuTru);
    return (
        <form
            className="grid gap-3 border-t pt-3"
            onSubmit={(event) => {
                event.preventDefault();
                if (
                    busy ||
                    !lines.every(
                        (line) =>
                            line.ingredientId &&
                            line.unitId &&
                            Number(line.quantity) > 0 &&
                            /^\d{1,18}$/.test(line.unitPrice),
                    )
                )
                    return;
                const data = new FormData(event.currentTarget);
                const supplier = String(data.get("supplier") ?? "");
                onSave({
                    dayId: day,
                    supplierId: supplier || null,
                    cashDrawer: data.get("source") === "drawer",
                    note: String(data.get("note") ?? "").trim() || null,
                    lines: lines.map(
                        ({ ingredientId, unitId, quantity, unitPrice }) => ({
                            ingredientId,
                            unitId,
                            quantity,
                            unitPrice,
                        }),
                    ),
                });
            }}
        >
            <h3 className="font-semibold">
                {receipt ? "Sửa phiếu nháp" : "Lập phiếu nhập"}
            </h3>
            <fieldset className="grid gap-3" disabled={busy}>
                <div className="grid gap-3 sm:grid-cols-2">
                    <label>
                        Nhà cung cấp
                        <ValidatedSelect
                            className={field}
                            name="supplier"
                            defaultValue={receipt?.header.supplierId ?? ""}
                        >
                            <option value="">Không chọn</option>
                            {catalog.suppliers
                                .filter(
                                    (row) =>
                                        row.hoatDong ||
                                        String(row.id) ===
                                            String(receipt?.header.supplierId),
                                )
                                .map((row) => (
                                    <option value={row.id} key={row.id}>
                                        {row.ten}
                                    </option>
                                ))}
                        </ValidatedSelect>
                    </label>
                    <label>
                        Nguồn chi
                        <ValidatedSelect
                            className={field}
                            name="source"
                            defaultValue={
                                receipt?.header.cashDrawer ? "drawer" : "other"
                            }
                        >
                            <option value="other">Ngoài két</option>
                            <option value="drawer">Tiền trong két</option>
                        </ValidatedSelect>
                    </label>
                </div>
                <label>
                    Ghi chú
                    <ValidatedTextarea
                        className={field}
                        name="note"
                        maxLength={2000}
                        defaultValue={receipt?.header.note ?? ""}
                    />
                </label>
                {lines.map((line, index) => {
                    const material = ingredients.find(
                        (row) => String(row.id) === line.ingredientId,
                    );
                    const units = catalog.units.filter(
                        (unit) =>
                            String(unit.id) ===
                                String(material?.donViChuanId) ||
                            catalog.conversions.some(
                                (conversion) =>
                                    String(conversion.nguyenLieuId) ===
                                        line.ingredientId &&
                                    String(conversion.donViNhapId) ===
                                        String(unit.id),
                            ) ||
                            (String(unit.id) === line.unitId &&
                                receipt?.lines.some(
                                    (old) =>
                                        String(old.nguyenLieuId) ===
                                            line.ingredientId &&
                                        String(old.donViId) === line.unitId,
                                )),
                    );
                    return (
                        <fieldset
                            key={line.key}
                            className="grid min-w-0 gap-2 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-4"
                        >
                            <legend>Dòng {index + 1}</legend>
                            <label>
                                Nguyên liệu
                                <ValidatedSelect
                                    className={field}
                                    required
                                    value={line.ingredientId}
                                    onChange={(event) => {
                                        const ingredientId = event.target.value;
                                        const unit = ingredients.find(
                                            (row) =>
                                                String(row.id) === ingredientId,
                                        )?.donViChuanId;
                                        update(line.key, {
                                            ingredientId,
                                            unitId:
                                                unit == null
                                                    ? ""
                                                    : String(unit),
                                        });
                                    }}
                                >
                                    <option value="">Chọn nguyên liệu</option>
                                    {ingredients.map((row) => (
                                        <option value={row.id} key={row.id}>
                                            {row.ten}
                                        </option>
                                    ))}
                                </ValidatedSelect>
                            </label>
                            <label>
                                Đơn vị
                                <ValidatedSelect
                                    className={field}
                                    required
                                    value={line.unitId}
                                    onChange={(event) =>
                                        update(line.key, {
                                            unitId: event.target.value,
                                        })
                                    }
                                >
                                    <option value="">Chọn đơn vị</option>
                                    {units.map((row) => (
                                        <option value={row.id} key={row.id}>
                                            {row.ten}
                                        </option>
                                    ))}
                                </ValidatedSelect>
                            </label>
                            <label>
                                Số lượng
                                <ValidatedInput
                                    className={field}
                                    type="number"
                                    min="0.0001"
                                    step="0.0001"
                                    required
                                    value={line.quantity}
                                    onChange={(event) =>
                                        update(line.key, {
                                            quantity: event.target.value,
                                        })
                                    }
                                />
                            </label>
                            <label>
                                Đơn giá (đ)
                                <ValidatedInput
                                    className={field}
                                    inputMode="numeric"
                                    pattern="[0-9]{1,18}"
                                    required
                                    value={line.unitPrice}
                                    onChange={(event) =>
                                        update(line.key, {
                                            unitPrice: event.target.value,
                                        })
                                    }
                                />
                            </label>
                            {lines.length > 1 && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    onClick={() =>
                                        setLines((current) =>
                                            current.filter(
                                                (row) => row.key !== line.key,
                                            ),
                                        )
                                    }
                                >
                                    Bỏ dòng {index + 1}
                                </Button>
                            )}
                        </fieldset>
                    );
                })}
                <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" onClick={addLine}>
                        Thêm dòng
                    </Button>
                    <Button type="submit">Lưu nháp</Button>
                    <Button type="button" variant="ghost" onClick={onClose}>
                        Đóng biểu mẫu
                    </Button>
                </div>
            </fieldset>
        </form>
    );
}
