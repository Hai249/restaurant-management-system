import { expect, it, vi } from "vitest";
import { createInventoryApi } from "./api";

it("loads the inventory catalog", async () => {
    const request = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ units: [], ingredients: [] }), {
            status: 200,
        }),
    );
    await expect(createInventoryApi(request).catalog()).resolves.toEqual({
        units: [],
        ingredients: [],
    });
});

it("keeps conversion precision and uses the selected business day", async () => {
    const request = vi.fn().mockResolvedValue(new Response('{"id":7}'));
    await createInventoryApi(request).saveConversion("7", "9007199254740993", {
        dayId: "active-day",
        factor: "123456789012.123456",
    });
    const [path, init] = request.mock.calls[0];
    expect(path).toBe(
        "/api/inventory/ingredients/7/conversions/9007199254740993",
    );
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).toEqual({
        dayId: "active-day",
        factor: "123456789012.123456",
    });
});
