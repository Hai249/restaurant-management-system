using Microsoft.Extensions.DependencyInjection;
using Restaurant.Modules.Inventory.Application;
using Restaurant.Modules.SalesDay.Application;
using Xunit;

namespace Restaurant.IntegrationTests;

public sealed class InventoryPurchaseReplaySqlServerTests : DayLedgerSqlFixture
{
    [SqlServerFact]
    public async Task Updating_a_draft_replaces_its_lines_and_requires_a_current_version_to_post()
    {
        await using var scope = services!.CreateAsyncScope();
        var provider = scope.ServiceProvider;
        var stock = provider.GetRequiredService<IInventory>();
        var (ingredient, unit) = await MaterialAsync(provider, "BOX", expense: true);
        var original = new PurchaseInput(day, null, false, null, [new(ingredient, unit, 1, 5)]);
        var key = Guid.NewGuid();
        var id = (await stock.DraftAsync(original, actor, key, default)).Id!.Value;
        var before = (await stock.PurchaseAsync(id, default))!;
        var edited = original with { Lines = [new(ingredient, unit, 3, 7)] };
        Assert.Null((await stock.EditDraftAsync(id, new(edited, before.Header.Version), default)).Error);
        var after = (await stock.PurchaseAsync(id, default))!;
        Assert.Equal(21m, after.Total);
        Assert.Equal(3m, Assert.Single(after.Lines).SoLuong);
        Assert.False(after.Header.Version.SequenceEqual(before.Header.Version));
        Assert.Equal("inventory.write.conflict", (await stock.EditDraftAsync(id, new(original, before.Header.Version), default)).Error);
        Assert.Equal("inventory.write.conflict", (await stock.TransitionAsync(id, day, true, default, before.Header.Version)).Error);
        Assert.Equal(id, (await stock.DraftAsync(original, actor, key, default)).Id);
        Assert.Null((await stock.TransitionAsync(id, day, true, default, after.Header.Version)).Error);
        Assert.Equal("inventory.purchase.invalid_transition", (await stock.EditDraftAsync(id, new(original, after.Header.Version), default)).Error);
    }

    [SqlServerFact]
    public async Task Posting_and_cancelling_receipts_are_replayable_after_closing()
    {
        await using var scope = services!.CreateAsyncScope();
        var provider = scope.ServiceProvider;
        var stock = provider.GetRequiredService<IInventory>();
        var (ingredient, unit) = await MaterialAsync(provider, "BOX", expense: true);
        var input = new PurchaseInput(day, null, false, null, [new(ingredient, unit, 1, 5)]);
        var posted = (await stock.DraftAsync(input, actor, Guid.NewGuid(), default)).Id!.Value;
        var cancelled = (await stock.DraftAsync(input, actor, Guid.NewGuid(), default)).Id!.Value;
        Assert.Null((await stock.TransitionAsync(posted, day, true, default)).Error);
        Assert.Null((await stock.TransitionAsync(cancelled, day, false, default)).Error);
        await BeginAsync(provider);
        var closed = await provider.GetRequiredService<IDaySettlement>().FinalizeAsync(day,
            new(500, null, false, null), actor, Guid.NewGuid(), default);
        Assert.Null(closed.Error);

        Assert.Equal(posted, (await stock.TransitionAsync(posted, day, true, default)).Id);
        Assert.Equal(cancelled, (await stock.TransitionAsync(cancelled, day, false, default)).Id);
        Assert.Equal("salesday.day.not_open", (await stock.TransitionAsync(posted, day, false, default)).Error);
        Assert.Equal("salesday.day.not_open", (await stock.TransitionAsync(cancelled, day, true, default)).Error);
        Assert.Equal("salesday.day.not_open", (await stock.TransitionAsync(posted, Guid.NewGuid(), true, default)).Error);
    }

    [SqlServerFact]
    public async Task Draft_retry_returns_the_original_receipt_after_its_day_closes()
    {
        await using var scope = services!.CreateAsyncScope();
        var provider = scope.ServiceProvider;
        var stock = provider.GetRequiredService<IInventory>();
        var (ingredient, unit) = await MaterialAsync(provider, "BOX", expense: true);
        var input = new PurchaseInput(day, null, true, null, [new(ingredient, unit, 2, 5)]);
        var key = Guid.NewGuid();
        var draft = await stock.DraftAsync(input, actor, key, default);
        Assert.Null(draft.Error);
        Assert.Null((await stock.TransitionAsync(draft.Id!.Value, day, true, default)).Error);
        await BeginAsync(provider);
        var settled = await provider.GetRequiredService<IDaySettlement>().FinalizeAsync(day,
            new(490, null, false, null), actor, Guid.NewGuid(), default);
        Assert.Null(settled.Error);

        Assert.Equal(draft, await stock.DraftAsync(input, actor, key, default));
        Assert.Equal("inventory.idempotency.conflict", (await stock.DraftAsync(input with { Note = "Changed" }, actor, key, default)).Error);
        Assert.Equal("salesday.day.not_open", (await stock.DraftAsync(input, actor, Guid.NewGuid(), default)).Error);
        Assert.Single(await stock.PurchasesAsync(day, default));
    }
}
