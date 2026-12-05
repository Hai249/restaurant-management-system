using Microsoft.EntityFrameworkCore;
using Restaurant.Modules.Billing.Application;
using Restaurant.Modules.Sales.Infrastructure.Persistence;

namespace Restaurant.Api.Modules;

internal static class InvoiceLookup
{
    public static void MapInvoiceByOrderCode(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/billing/orders/by-code/{code}/invoice", async (string code, SalesDbContext sales,
            IBillingLedger ledger, CancellationToken ct) =>
        {
            var normalized = code.Trim().ToUpperInvariant();
            var orderId = normalized.Length is > 0 and <= 32
                ? await sales.Orders.AsNoTracking().Where(order => order.MaDon == normalized)
                    .Select(order => (long?)order.Id).SingleOrDefaultAsync(ct)
                : null;
            var invoiceId = orderId is { } id ? await ledger.ForOrderAsync(id, ct) : null;
            return invoiceId is { } found && await ledger.FindAsync(found, ct) is { } invoice
                ? Results.Ok(invoice)
                : Results.Problem(statusCode: 404, title: "billing.invoice.not_found");
        }).RequireAuthorization(policy => policy.RequireClaim("permission", "billing.payments.collect", "billing.waivers.approve"))
            .WithTags("Billing").WithName("BillingOrderCodeInvoice").Produces<InvoiceView>().ProducesProblem(404);
    }
}
