using Microsoft.EntityFrameworkCore;
using Restaurant.Modules.Billing.Infrastructure.Persistence;

namespace Restaurant.Api.Modules;

public sealed record MomoReviewRow(string OrderId, long TransactionId, long Amount, string Reason, DateTime ReceivedAt);

public sealed partial class MomoPayments
{
    private async Task<IResult> Review(string orderId, long transaction, long amount, string reason, CancellationToken ct)
    {
        if (orderId.Length > 200) return Results.BadRequest();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO billing.MomoReview(OrderId,TransactionId,Amount,Reason)
            SELECT {orderId},{transaction},{amount},{reason}
            WHERE NOT EXISTS (SELECT 1 FROM billing.MomoReview WITH(UPDLOCK,HOLDLOCK)
              WHERE OrderId={orderId} AND TransactionId={transaction} AND Amount={amount} AND Reason={reason})
            """, ct);
        return Results.NoContent();
    }

    public async Task<IResult> Query(string orderId, CancellationToken ct)
    {
        if (!Configured) return Problem("billing.momo.unconfigured", 503);
        var row = await Order(orderId, ct);
        if (row == null) return Results.NotFound();
        var requestId = Guid.NewGuid().ToString("N");
        var signature = Sign($"accessKey={Access}&orderId={orderId}&partnerCode={Partner}&requestId={requestId}");
        var response = await Post("query", new { partnerCode = Partner, orderId, requestId, lang = "vi", signature }, ct);
        if (response == null || response.PartnerCode != Partner || response.OrderId != orderId || response.RequestId != requestId)
            return Problem("billing.momo.query_failed", 502);
        if (response.ResultCode != 0) return Results.Ok(new { status = "Chưa xác nhận đã nhận tiền", resultCode = response.ResultCode });
        var result = await Match(orderId, orderId, response.TransId, response.Amount, ct);
        return result;
    }

    private async Task<IResult> Match(string orderId, string requestId, long transaction, long amount, CancellationToken ct)
    {
        var row = await Order(orderId, ct);
        if (row == null || requestId != orderId || transaction <= 0)
            return await Review(orderId, transaction, amount, "wrong_code", ct);
        if (row.Amount != amount)
            return await Review(orderId, transaction, amount, amount < row.Amount ? "underpaid" : "overpaid", ct);
        return await Confirm(row, transaction, ct);
    }

    public static void MapReconciliation(IEndpointRouteBuilder routes)
    {
        routes.MapPost("/api/billing/momo/{orderId}/query", (string orderId, MomoPayments service, CancellationToken ct) => service.Query(orderId, ct))
            .RequireAuthorization(p => p.RequireClaim("permission", "billing.payments.collect"));
        routes.MapGet("/api/billing/momo/reviews", (BillingDbContext db, CancellationToken ct) => db.Database.SqlQuery<MomoReviewRow>(
            $"SELECT TOP (100) OrderId,TransactionId,Amount,Reason,ReceivedAt FROM billing.MomoReview ORDER BY ReceivedAt DESC").ToListAsync(ct))
            .RequireAuthorization(p => p.RequireRole("Manager"));
    }
}
