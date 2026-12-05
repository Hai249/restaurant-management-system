import { usePermissions } from "@/components/permission-provider";
import type { InventoryCatalog } from "@/features/inventory/api";
import { displayDate } from "@/lib/vietnam-date";
import type { components } from "@/lib/api/generated";
import { useRead } from "./api";
import s from "./management.module.css";

type BusinessReport = components["schemas"]["BusinessReport"];
const quantity = (value: number | string | null) =>
    value == null
        ? "—"
        : Number(value).toLocaleString("vi-VN", { maximumFractionDigits: 3 });
const money = (value: number | string | null) =>
    value == null ? "—" : Number(value).toLocaleString("vi-VN") + " đ";

export function ReportDetails({ report }: { report: BusinessReport }) {
    const { can } = usePermissions();
    const catalog = useRead<InventoryCatalog>(
        can("inventory.catalog.manage") && (report.stock?.length ?? 0) > 0
            ? "/api/inventory/catalog"
            : null,
    );
    const ingredients = new Map(
        catalog.data?.ingredients.map((row) => [String(row.id), row.ten]),
    );
    const units = new Map(
        catalog.data?.units.map((row) => [String(row.id), row.ten]),
    );
    const dates = new Map(report.days.map((day) => [day.dayId, day.date]));
    return (
        <>
            <section className={s.card}>
                <h2>Món đã bán</h2>
                {!report.items?.length ? (
                    <p>Kỳ này chưa có món bán.</p>
                ) : (
                    <div className={s.scroll}>
                        <table>
                            <thead>
                                <tr>
                                    <th scope="col">Món</th>
                                    <th scope="col">Số phần</th>
                                    <th scope="col">
                                        Tiền món trước điều chỉnh
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {report.items.map((item) => (
                                    <tr key={item.name}>
                                        <th scope="row">{item.name}</th>
                                        <td>{quantity(item.portions)}</td>
                                        <td>{money(item.charges)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
            <section className={s.card}>
                <h2>Tồn kho theo ngày</h2>
                {!report.stock?.length ? (
                    <p>Kỳ này chưa có dữ liệu tồn kho.</p>
                ) : (
                    <div className={s.scroll}>
                        <table>
                            <thead>
                                <tr>
                                    {[
                                        "Ngày",
                                        "Nguyên liệu",
                                        "Đơn vị",
                                        "Tồn đầu",
                                        "Đã dùng",
                                        "Tồn cuối",
                                        "Giá trị tồn cuối",
                                        "Giá vốn",
                                    ].map((title) => (
                                        <th scope="col" key={title}>
                                            {title}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {report.stock.map((row) => (
                                    <tr
                                        key={`${row.dayId}-${row.ingredientId}`}
                                    >
                                        <td>
                                            {dates.has(row.dayId)
                                                ? displayDate(
                                                      dates.get(row.dayId)!,
                                                  )
                                                : "—"}
                                        </td>
                                        <th scope="row">
                                            {ingredients.get(
                                                String(row.ingredientId),
                                            ) ??
                                                `Nguyên liệu #${row.ingredientId}`}
                                        </th>
                                        <td>
                                            {row.unitId == null
                                                ? "—"
                                                : (units.get(
                                                      String(row.unitId),
                                                  ) ?? `#${row.unitId}`)}
                                        </td>
                                        <td>{quantity(row.openingQuantity)}</td>
                                        <td>{quantity(row.usage)}</td>
                                        <td>{quantity(row.closingQuantity)}</td>
                                        <td>{money(row.closingValue)}</td>
                                        <td>{money(row.cost)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </>
    );
}
