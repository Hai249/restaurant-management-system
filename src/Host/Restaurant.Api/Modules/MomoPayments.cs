using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Restaurant.Modules.Billing.Application;
using Restaurant.Modules.Billing.Domain;
using Restaurant.Modules.Billing.Infrastructure.Persistence;

namespace Restaurant.Api.Modules;

public sealed record MomoStart(Guid BusinessDayId, long Amount);
public sealed record MomoNotification(string PartnerCode, string OrderId, string RequestId, long Amount,
    string OrderInfo, string OrderType, long TransId, int ResultCode, string Message, string PayType,
    long ResponseTime, string ExtraData, string Signature);
public sealed record MomoReply(string PartnerCode, string OrderId, string RequestId, int ResultCode, string? PayUrl, long Amount, long TransId);
public sealed class MomoOrder
{
    public required string OrderId { get; init; }
    public long InvoiceId { get; init; }
    public long PaymentId { get; init; }
    public Guid DayId { get; init; }
    public long Amount { get; init; }
    public string? PayUrl { get; init; }
    public long? TransactionId { get; init; }
}

public sealed partial class MomoPayments(IConfiguration config, IHttpClientFactory clients, BillingDbContext db, IBillingLedger ledger)
{
    private string? Partner => config["Momo:PartnerCode"];
    private string? Access => config["Momo:AccessKey"];
    private string? Secret => config["Momo:SecretKey"];
    private bool Production => config.GetValue<bool>("Momo:Production");
    private string Gateway => Production ? "https://payment.momo.vn" : "https://test-payment.momo.vn";
    private bool Configured => !string.IsNullOrWhiteSpace(Partner) && !string.IsNullOrWhiteSpace(Access)
        && !string.IsNullOrWhiteSpace(Secret) && Guid.TryParse(config["Momo:ServiceActorId"], out var actor) && actor != Guid.Empty
        && Https(config["Momo:IpnUrl"]) && Https(config["Momo:RedirectUrl"]);
    private static bool Https(string? text) => Uri.TryCreate(text, UriKind.Absolute, out var uri) && uri.Scheme == "https";
    private string Sign(string raw) => Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(Secret!), Encoding.UTF8.GetBytes(raw)));
    private static IResult Problem(string code, int status = 409) => Results.Problem(statusCode: status, extensions: new Dictionary<string, object?> { ["code"] = code });
    private Task<MomoOrder?> Order(string id, CancellationToken ct) => db.Database.SqlQuery<MomoOrder>(
        $"SELECT OrderId, InvoiceId, PaymentId, DayId, Amount, PayUrl, TransactionId FROM billing.MomoCheckout WHERE OrderId={id}").SingleOrDefaultAsync(ct);

    public async Task<IResult> Start(long invoice, MomoStart input, Guid actor, Guid key, CancellationToken ct)
    {
        if (!Configured) return Problem("billing.momo.unconfigured", 503);
        if (input.Amount is < 1000 or > 50000000) return Problem("billing.momo.amount", 400);
        var orderId = key.ToString("N");
        var collected = await ledger.CollectAsync(invoice, new(input.BusinessDayId, "CHUYEN_KHOAN", input.Amount, null, "MoMo-" + orderId), actor, key, ct);
        if (collected.Error != null) return Problem(collected.Error);
        return await Resume(orderId, ct);
    }

    public async Task<IResult> Resume(string orderId, CancellationToken ct)
    {
        if (!Configured) return Problem("billing.momo.unconfigured", 503);
        if (!Guid.TryParseExact(orderId, "N", out var key) || key == Guid.Empty) return Results.NotFound();
        orderId = key.ToString("N");
        var reference = "MoMo-" + orderId;
        var payment = await db.Set<ThanhToan>().AsNoTracking().SingleOrDefaultAsync(
            p => p.KhoaYeuCau == key && p.MaThamChieuNganHang == reference && p.PhuongThuc == "CHUYEN_KHOAN", ct);
        if (payment is null) return Results.NotFound();
        if (payment.TrangThai != "CHO_XAC_NHAN") return Problem("billing.payment.not_pending");
        var invoice = payment.HoaDonId;
        var amount = (long)payment.SoTien;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO billing.MomoCheckout(OrderId,InvoiceId,PaymentId,DayId,Amount)
            SELECT {orderId},{invoice},{payment.Id},{payment.NgayBanId},{amount}
            WHERE NOT EXISTS (SELECT 1 FROM billing.MomoCheckout WITH(UPDLOCK,HOLDLOCK) WHERE OrderId={orderId})
            """, ct);
        var row = (await Order(orderId, ct))!;
        if (row.PayUrl != null) return Results.Ok(new { row.PayUrl });
        var ipnUrl = config["Momo:IpnUrl"];
        var redirectUrl = config["Momo:RedirectUrl"];
        var orderInfo = $"Thanh toan hoa don {invoice}";
        var signature = Sign(FormattableString.Invariant($"accessKey={Access}&amount={amount}&extraData=&ipnUrl={ipnUrl}&orderId={orderId}&orderInfo={orderInfo}&partnerCode={Partner}&redirectUrl={redirectUrl}&requestId={orderId}&requestType=captureWallet"));
        var response = await Post("create", new
        {
            partnerCode = Partner,
            orderId,
            requestId = orderId,
            amount,
            orderInfo,
            redirectUrl,
            ipnUrl,
            requestType = "captureWallet",
            extraData = "",
            lang = "vi",
            autoCapture = true,
            signature
        }, ct);
        if (response is not { ResultCode: 0 } || response.OrderId != orderId || response.RequestId != orderId
            || response.PartnerCode != Partner || response.Amount != amount || !IsCheckoutUrl(response.PayUrl))
            return Problem("billing.momo.create_unconfirmed", 502);
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE billing.MomoCheckout SET PayUrl={response.PayUrl} WHERE OrderId={orderId}", ct);
        return Results.Ok(new { response.PayUrl });
    }

    private static bool IsCheckoutUrl(string? url) =>
        url is { Length: <= 2048 } && Uri.TryCreate(url, UriKind.Absolute, out var uri)
        && uri.Scheme == "https" && uri.IsDefaultPort && uri.UserInfo.Length == 0
        && uri.Host.EndsWith(".momo.vn", StringComparison.OrdinalIgnoreCase);

    private async Task<MomoReply?> Post(string operation, object body, CancellationToken ct)
    {
        try
        {
            using var response = await clients.CreateClient("MoMo").PostAsJsonAsync(Gateway + "/v2/gateway/api/" + operation, body, ct);
            return response.IsSuccessStatusCode ? await response.Content.ReadFromJsonAsync<MomoReply>(ct) : null;
        }
        catch (HttpRequestException) { return null; }
        catch (JsonException) { return null; }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return null; }
    }

    public async Task<IResult> Notify(MomoNotification n, CancellationToken ct)
    {
        if (!Configured || n.PartnerCode != Partner || n.Signature is not { Length: 64 }) return Results.Unauthorized();
        var expected = Sign($"accessKey={Access}&amount={n.Amount}&extraData={n.ExtraData}&message={n.Message}&orderId={n.OrderId}&orderInfo={n.OrderInfo}&orderType={n.OrderType}&partnerCode={n.PartnerCode}&payType={n.PayType}&requestId={n.RequestId}&responseTime={n.ResponseTime}&resultCode={n.ResultCode}&transId={n.TransId}");
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(expected), Encoding.ASCII.GetBytes(n.Signature.ToLowerInvariant()))) return Results.Unauthorized();
        if (n.ResultCode != 0) return Results.NoContent();
        return await Match(n.OrderId, n.RequestId, n.TransId, n.Amount, ct);
    }

    private async Task<IResult> Confirm(MomoOrder order, long transaction, CancellationToken ct)
    {
        if (order.TransactionId != null && order.TransactionId != transaction) return await Review(order.OrderId, transaction, order.Amount, "duplicate", ct);
        var claimed = await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE billing.MomoCheckout SET TransactionId={transaction}
            WHERE OrderId={order.OrderId} AND (TransactionId IS NULL OR TransactionId={transaction})
            AND NOT EXISTS (SELECT 1 FROM billing.MomoCheckout WITH(UPDLOCK,HOLDLOCK) WHERE TransactionId={transaction} AND OrderId<>{order.OrderId})
            """, ct);
        if (claimed != 1) return await Review(order.OrderId, transaction, order.Amount, "duplicate", ct);
        var key = new Guid(SHA256.HashData(Encoding.UTF8.GetBytes("momo-confirm:" + order.OrderId))[..16]);
        var result = await ledger.DecideAsync(order.InvoiceId, order.PaymentId, new(order.DayId), true, Guid.Parse(config["Momo:ServiceActorId"]!), key, ct);
        if (result.Error is "billing.payment.not_pending" or "billing.invoice.closed" or "salesday.day.not_open")
            return await Review(order.OrderId, transaction, order.Amount, "late", ct);
        return result.Error == null ? Results.NoContent() : Problem(result.Error);
    }

    public static void Map(IEndpointRouteBuilder routes)
    {
        MapReconciliation(routes);
        routes.MapPost("/api/billing/momo/{orderId}/resume", (string orderId, MomoPayments service, CancellationToken ct) =>
            service.Resume(orderId, ct)).RequireAuthorization(p => p.RequireClaim("permission", "billing.payments.collect"));
        routes.MapGet("/api/billing/momo/{orderId}", async (string orderId, MomoPayments service, CancellationToken ct) =>
            await service.Order(orderId, ct) is { } row ? Results.Ok(new { row.PayUrl }) : Results.NotFound())
            .RequireAuthorization(p => p.RequireClaim("permission", "billing.payments.collect"));
        routes.MapPost("/api/billing/invoices/{id:long}/momo", (long id, MomoStart body, HttpContext http, MomoPayments service, CancellationToken ct) =>
            Guid.TryParse(http.Request.Headers["Idempotency-Key"], out var key) && key != Guid.Empty && Guid.TryParse(http.User.FindFirst("sub")?.Value, out var actor)
                ? service.Start(id, body, actor, key, ct) : Task.FromResult<IResult>(Results.BadRequest()))
            .RequireAuthorization(p => p.RequireClaim("permission", "billing.payments.collect"));
        routes.MapPost("/api/billing/momo/ipn", (MomoNotification body, MomoPayments service, CancellationToken ct) => service.Notify(body, ct)).AllowAnonymous();
    }
}
