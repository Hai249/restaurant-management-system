import { expect, test } from "@playwright/test";
import { mockIdentity } from "./helpers/identity";

const day = { id: "day", status: "DANG_BAN", businessDate: "2026-12-05" };

test("manager drafts, edits and posts a purchase through Inventory", async ({
    page,
}) => {
    await mockIdentity(page, {
        roles: ["Manager"],
        permissions: ["inventory.catalog.manage", "inventory.purchases.manage"],
    });
    await page.route("**/api/salesday/current", (route) =>
        route.fulfill({ json: day }),
    );
    await page.route("**/api/inventory/catalog", (route) =>
        route.fulfill({
            json: {
                units: [{ id: 2, ten: "kg" }],
                ingredients: [
                    { id: 1, ma: "GAO", ten: "Gạo", donViChuanId: 2 },
                ],
                conversions: [],
                suppliers: [{ id: 3, ten: "Nhà cung cấp UAT", hoatDong: true }],
            },
        }),
    );
    let header = {
        id: 5,
        dayId: day.id,
        status: "NHAP",
        cashDrawer: true,
        supplierId: 3,
        version: "AQ==",
    };
    let quantity = "2";
    let created = false;
    await page.route("**/api/inventory/purchases**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (request.method() === "GET") {
            if (path.endsWith("/purchases"))
                return route.fulfill({ json: created ? [header] : [] });
            return route.fulfill({
                json: {
                    header,
                    total: Number(quantity) * 5000,
                    lines: [
                        {
                            id: 1,
                            nguyenLieuId: 1,
                            donViId: 2,
                            soLuong: quantity,
                            donGiaNhap: 5000,
                        },
                    ],
                },
            });
        }
        if (path.endsWith("/post")) {
            expect(request.postDataJSON()).toEqual({
                dayId: day.id,
                version: "Ag==",
            });
            header = { ...header, status: "HIEU_LUC" };
        } else if (request.method() === "PUT") {
            const body = request.postDataJSON();
            expect(body.version).toBe("AQ==");
            quantity = body.purchase.lines[0].quantity;
            header = { ...header, version: "Ag==" };
        } else {
            expect(request.postDataJSON()).toMatchObject({
                dayId: day.id,
                cashDrawer: true,
                supplierId: "3",
            });
            expect(await request.headerValue("Idempotency-Key")).toBeTruthy();
            created = true;
        }
        return route.fulfill({ json: { id: 5 } });
    });
    await page.goto("/inventory");
    await page.getByRole("button", { name: "Nhập hàng", exact: true }).click();
    await page.getByRole("button", { name: "Lập phiếu nhập" }).click();
    await page.getByLabel("Nhà cung cấp").selectOption("3");
    await page.getByLabel("Nguồn chi").selectOption("drawer");
    await page
        .getByRole("combobox", { name: "Nguyên liệu", exact: true })
        .selectOption("1");
    await page.getByLabel("Số lượng").fill("2");
    await page.getByLabel("Đơn giá (đ)").fill("5000");
    await page.getByRole("button", { name: "Lưu nháp" }).click();
    await page.getByRole("button", { name: "#5 · Nháp" }).click();
    await page.getByRole("button", { name: "Sửa phiếu nháp" }).click();
    await page.getByLabel("Số lượng").fill("3");
    await page.getByRole("button", { name: "Lưu nháp" }).click();
    await expect(page.getByText(/Chi từ két.*15.000/)).toBeVisible();
    await page.getByRole("button", { name: "Ghi sổ" }).click();
    await expect(
        page.getByRole("heading", { name: "Phiếu #5 · Đã ghi sổ" }),
    ).toBeVisible();
});

test("finds a closed invoice by order code, adjusts its obligation and prints each document", async ({
    page,
}) => {
    await mockIdentity(page, {
        roles: ["Manager"],
        permissions: [
            "sales.orders.manage",
            "billing.refunds.approve",
            "billing.waivers.approve",
        ],
    });
    await page.route("**/api/salesday/current", (r) =>
        r.fulfill({ json: day }),
    );
    let obligation = 45000;
    const documents = [
        { id: 1, kind: "HOA_DON", number: "HD-UAT" },
        { id: 2, kind: "PHIEU_THU", number: "PT-UAT" },
        { id: 3, kind: "PHIEU_HOAN", number: "PH-UAT" },
    ];
    await page.route("**/api/billing/orders/by-code/DH-0040/invoice", (r) =>
        r.fulfill({
            json: {
                id: 7,
                orderId: 92,
                number: "HD-UAT",
                obligation,
                netCollected: 35000,
                due: obligation - 35000,
                payments: [],
                documents,
            },
        }),
    );
    await page.route("**/api/billing/invoices/7/refunds", (r) =>
        r.fulfill({ json: [] }),
    );
    await page.route(
        "**/api/billing/invoices/7/obligation-adjustments",
        (r) => {
            expect(r.request().postDataJSON()).toEqual({
                businessDayId: day.id,
                amount: -10000,
                reason: "Giảm sau hoàn tiền",
            });
            obligation = 35000;
            return r.fulfill({ json: { resourceId: 1 } });
        },
    );
    await page.route("**/api/billing/documents/*", (r) => {
        const id = Number(
            new URL(r.request().url()).pathname.split("/").at(-1),
        );
        return r.fulfill({
            json: {
                ...documents[id - 1],
                invoiceNumber: "HD-UAT",
                orderId: 92,
                issued: "2026-12-05T06:00:00Z",
                obligation,
                netCollected: 35000,
                due: 0,
                lines: [{ portionId: 1, description: "Cơm gà", amount: 45000 }],
                waivers: [],
            },
        });
    });
    await page.goto("/orders?view=refunds");
    await page.getByLabel("Mã đơn hàng").fill("dh-0040");
    await page.getByRole("button", { name: "Tìm hóa đơn" }).click();
    await expect(
        page.getByRole("heading", { name: "Hóa đơn HD-UAT" }),
    ).toBeVisible();
    await page.getByText("Điều chỉnh nghĩa vụ thu", { exact: true }).click();
    await page.getByLabel("Số tiền điều chỉnh").fill("10000");
    await page.getByLabel("Lý do điều chỉnh").fill("Giảm sau hoàn tiền");
    await page.getByRole("button", { name: "Lưu điều chỉnh" }).click();
    await expect(page.getByText("Đã điều chỉnh nghĩa vụ thu.")).toBeVisible();
    await expect(
        page.getByText("35.000 đ", { exact: true }).first(),
    ).toBeVisible();

    for (const viewport of [
        { width: 1440, height: 1000 },
        { width: 390, height: 844 },
    ]) {
        await page.setViewportSize(viewport);
        for (const { id, number } of documents) {
            await page.getByLabel("Chọn chứng từ").selectOption(String(id));
            await expect(page.locator("[data-billing-print]")).toContainText(
                number,
            );
            await page.emulateMedia({ media: "print" });
            await expect(page.locator("[data-billing-print]")).toBeVisible();
            await expect(
                page.locator("[data-billing-print]").getByText("Cơm gà"),
            ).toBeVisible();
            expect((await page.pdf()).byteLength).toBeGreaterThan(2000);
            await page.emulateMedia({ media: "screen" });
        }
    }
});

test("shows closed-day item sales and stock details at mobile width", async ({
    page,
}) => {
    await page.setViewportSize({ width: 320, height: 750 });
    await mockIdentity(page, {
        roles: ["Manager"],
        permissions: ["reporting.read", "inventory.catalog.manage"],
    });
    await page.route("**/api/reporting/daily?*", (r) =>
        r.fulfill({
            json: {
                netRevenue: 45000,
                cost: 15000,
                grossProfit: 30000,
                drawerPurchases: 0,
                days: [
                    {
                        dayId: day.id,
                        date: day.businessDate,
                        receipts: 45000,
                        refunds: 0,
                        netRevenue: 45000,
                        drawerPurchases: 0,
                    },
                ],
                items: [{ name: "Cơm gà UAT", portions: 2, charges: 45000 }],
                stock: [
                    {
                        dayId: day.id,
                        ingredientId: 1,
                        unitId: 2,
                        openingQuantity: 2,
                        closingQuantity: 1.5,
                        closingValue: 45000,
                        usage: 0.5,
                        cost: 15000,
                    },
                ],
            },
        }),
    );
    await page.route("**/api/inventory/catalog", (r) =>
        r.fulfill({
            json: {
                ingredients: [{ id: 1, ten: "Gạo UAT" }],
                units: [{ id: 2, ten: "kg" }],
            },
        }),
    );
    await page.goto("/reports");
    await expect(
        page.getByRole("heading", { name: "Món đã bán" }),
    ).toBeVisible();
    await expect(
        page.getByRole("row", { name: /Cơm gà UAT.*2.*45.000/ }),
    ).toBeVisible();
    await expect(
        page.getByRole("row", { name: /Gạo UAT.*kg.*1,5/ }),
    ).toBeVisible();
    expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
});
