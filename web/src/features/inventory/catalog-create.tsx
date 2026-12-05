import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
    ValidatedInput,
    ValidatedSelect,
} from "@/components/ui/validated-control";
import { useOperationCommand } from "@/features/operations/operation-request";
import type { InventoryCatalog } from "./api";

const field = "min-h-11 w-full rounded-md border bg-background px-3 py-2";
const sections = [
    ["units", "Thêm đơn vị"],
    ["suppliers", "Thêm nhà cung cấp"],
    ["ingredients", "Thêm nguyên liệu"],
] as const;
type CatalogType = (typeof sections)[number][0];

export function InventoryCatalogCreate({
    catalog,
    day,
    refresh,
}: {
    catalog: InventoryCatalog;
    day: string | null;
    refresh: () => Promise<unknown>;
}) {
    const [selected, select] = useState<CatalogType | null>(null);
    const [notice, setNotice] = useState("");
    const command = useOperationCommand(async () => {
        select(null);
        setNotice("Đã lưu danh mục kho.");
        await refresh();
    }, refresh);
    return (
        <section className="grid gap-3 rounded-md border bg-card p-3">
            <div className="flex flex-wrap gap-2">
                {sections.map(([key, title]) => (
                    <Button
                        key={key}
                        type="button"
                        variant={selected === key ? "default" : "outline"}
                        disabled={command.isPending}
                        aria-expanded={selected === key}
                        onClick={() => {
                            command.reset();
                            setNotice("");
                            select(selected === key ? null : key);
                        }}
                    >
                        {title}
                    </Button>
                ))}
            </div>
            {notice && <p role="status">{notice}</p>}
            {command.error && <p role="alert">{command.error.message}</p>}
            {selected === "ingredients" && !day && (
                <p>Mở ngày bán để thêm nguyên liệu.</p>
            )}
            {selected && (
                <form
                    key={selected}
                    onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        const value = (name: string) =>
                            String(data.get(name) ?? "").trim();
                        const name = value("name");
                        if (!name || command.isPending) return;
                        if (
                            selected === "ingredients" &&
                            (!day || !value("baseUnitId") || !value("code"))
                        )
                            return;
                        if (selected === "units" && !value("code")) return;
                        const body =
                            selected === "units"
                                ? {
                                      name,
                                      code: value("code"),
                                      dimension: value("dimension"),
                                  }
                                : selected === "suppliers"
                                  ? {
                                        name,
                                        phone: value("phone") || null,
                                        address: value("address") || null,
                                        active: true,
                                    }
                                  : {
                                        name,
                                        dayId: day,
                                        code: value("code"),
                                        baseUnitId: value("baseUnitId"),
                                        mode: value("mode"),
                                        archived: false,
                                    };
                        command.mutate({
                            path: "/api/inventory/" + selected,
                            body,
                        });
                    }}
                >
                    <fieldset
                        className="grid max-w-xl gap-3"
                        disabled={
                            command.isPending ||
                            (selected === "ingredients" && !day)
                        }
                    >
                        {selected !== "suppliers" && (
                            <label>
                                Mã
                                <ValidatedInput
                                    className={field}
                                    name="code"
                                    required
                                    maxLength={32}
                                />
                            </label>
                        )}
                        <label>
                            Tên
                            <ValidatedInput
                                className={field}
                                name="name"
                                required
                                maxLength={150}
                            />
                        </label>
                        {selected === "units" && (
                            <label>
                                Đại lượng
                                <ValidatedSelect
                                    className={field}
                                    name="dimension"
                                >
                                    <option value="KHOI_LUONG">
                                        Khối lượng
                                    </option>
                                    <option value="THE_TICH">Thể tích</option>
                                    <option value="DEM">Đếm</option>
                                </ValidatedSelect>
                            </label>
                        )}
                        {selected === "suppliers" && (
                            <>
                                <label>
                                    Điện thoại
                                    <ValidatedInput
                                        className={field}
                                        type="tel"
                                        name="phone"
                                        maxLength={30}
                                    />
                                </label>
                                <label>
                                    Địa chỉ
                                    <ValidatedInput
                                        className={field}
                                        name="address"
                                        maxLength={300}
                                    />
                                </label>
                            </>
                        )}
                        {selected === "ingredients" && (
                            <>
                                <label>
                                    Đơn vị chuẩn
                                    <ValidatedSelect
                                        className={field}
                                        name="baseUnitId"
                                        required
                                        defaultValue=""
                                    >
                                        <option value="">Chọn đơn vị</option>
                                        {catalog.units.map((unit) => (
                                            <option
                                                key={unit.id}
                                                value={unit.id}
                                            >
                                                {unit.ten}
                                            </option>
                                        ))}
                                    </ValidatedSelect>
                                </label>
                                <label>
                                    Chế độ theo dõi
                                    <ValidatedSelect
                                        className={field}
                                        name="mode"
                                    >
                                        <option value="THEO_DOI_TON">
                                            Theo dõi tồn
                                        </option>
                                        <option value="TINH_KHI_MUA">
                                            Tính khi mua
                                        </option>
                                    </ValidatedSelect>
                                </label>
                            </>
                        )}
                        <Button className="justify-self-start" type="submit">
                            Lưu danh mục
                        </Button>
                    </fieldset>
                </form>
            )}
        </section>
    );
}
