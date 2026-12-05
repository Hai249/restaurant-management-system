using System.Security.Cryptography;
using System.Text;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Restaurant.Api.Modules;
using Restaurant.Modules.Billing.Application;
using Restaurant.Modules.Billing.Domain;
using Restaurant.Modules.Billing.Infrastructure.Persistence;
using Xunit;

namespace Restaurant.IntegrationTests;

public sealed class MomoBillingSqlServerTests : DayLedgerSqlFixture
{
    [SqlServerFact]
    public async Task Signed_notifications_match_amount_and_issue_one_receipt_and_audit_entry()
    {
        await using var scope = services!.CreateAsyncScope();
        var p = scope.ServiceProvider;
        var cfg = p.GetRequiredService<IConfiguration>();
        cfg["Momo:PartnerCode"] = "merchant";
        cfg["Momo:AccessKey"] = "access";
        cfg["Momo:SecretKey"] = "test-only";
        cfg["Momo:IpnUrl"] = "https://example.test/ipn";
        cfg["Momo:RedirectUrl"] = "https://example.test/done";
        cfg["Momo:ServiceActorId"] = Guid.NewGuid().ToString();
        var db = p.GetRequiredService<BillingDbContext>();
        var invoice = new HoaDon { DonHangId = 1, MaHoaDon = "HD-1", NgayBanLapId = day, TaoLuc = DateTime.UtcNow };
        db.Add(invoice);
        await db.SaveChangesAsync();
        db.Add(new DongHoaDon { HoaDonId = invoice.Id, ChiTietDonId = 1, TenMonChot = "Tea", ThanhTienGoc = 10000 });
        await db.SaveChangesAsync();
        var ledger = p.GetRequiredService<IBillingLedger>();
        var key = Guid.NewGuid();
        var order = key.ToString("N");
        var payment = (await ledger.CollectAsync(invoice.Id, new(day, "CHUYEN_KHOAN", 10000, null, "MoMo-" + order), actor, key, default)).ResourceId!.Value;
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO billing.MomoCheckout(OrderId,InvoiceId,PaymentId,DayId,Amount) VALUES ({order},{invoice.Id},{payment},{day},10000)");
        MomoNotification Notice(long amount, long transaction)
        {
            var raw = $"accessKey=access&amount={amount}&extraData=&message=OK&orderId={order}&orderInfo=Tea&orderType=momo_wallet&partnerCode=merchant&payType=qr&requestId={order}&responseTime=1&resultCode=0&transId={transaction}";
            var signature = Convert.ToHexStringLower(HMACSHA256.HashData("test-only"u8.ToArray(), Encoding.UTF8.GetBytes(raw)));
            return new("merchant", order, order, amount, "Tea", "momo_wallet", transaction, 0, "OK", "qr", 1, "", signature);
        }
        var momo = p.GetRequiredService<MomoPayments>();
        var good = Notice(10000, 101);
        Assert.Equal(401, ((IStatusCodeHttpResult)await momo.Notify(good with { Amount = 123 }, default)).StatusCode);
        await momo.Notify(Notice(9000, 100), default);
        Assert.Equal(10000, (await ledger.FindAsync(invoice.Id, default))!.Due);
        await momo.Notify(good, default);
        await momo.Notify(good, default);
        await momo.Notify(Notice(10000, 102), default);
        var bill = (await ledger.FindAsync(invoice.Id, default))!;
        Assert.Equal(0, bill.Due);
        Assert.Single(bill.Documents);
        Assert.Equal(2, await db.Database.SqlQuery<int>($"SELECT COUNT(*) AS Value FROM billing.MomoReview").SingleAsync());
        Assert.Equal(1, await db.Database.SqlQuery<int>($"SELECT COUNT(*) AS Value FROM audit.NhatKy WHERE Action='billing.transfer.confirmed'").SingleAsync());

        // A second charge receives no IPN. Query the provider and reconcile the reserved amount.
        db.Add(new DongHoaDon { HoaDonId = invoice.Id, ChiTietDonId = 2, TenMonChot = "Tea", ThanhTienGoc = 5000 });
        await db.SaveChangesAsync();
        var recovery = new MomoPayments(cfg, new GatewayFactory(), db, ledger);
        var next = Guid.NewGuid();
        Assert.Equal(502, ((IStatusCodeHttpResult)await recovery.Start(invoice.Id, new(day, 5000), actor, next, default)).StatusCode);
        Assert.Equal(5000, (await ledger.FindAsync(invoice.Id, default))!.Reserved);
        Assert.Equal(200, ((IStatusCodeHttpResult)await recovery.Resume(next.ToString("N"), default)).StatusCode);
        Assert.Equal(2, (await ledger.FindAsync(invoice.Id, default))!.Payments.Count);
        Assert.Equal(204, ((IStatusCodeHttpResult)await recovery.Query(next.ToString("N"), default)).StatusCode);
        var reconciled = (await ledger.FindAsync(invoice.Id, default))!;
        Assert.Equal(0, reconciled.Due);
        Assert.Equal(2, reconciled.Documents.Count);
        Assert.Equal(409, ((IStatusCodeHttpResult)await recovery.Resume(next.ToString("N"), default)).StatusCode);
    }

    private sealed class GatewayFactory : HttpMessageHandler, IHttpClientFactory
    {
        private int createAttempts;
        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            using var body = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(ct));
            var fields = body.RootElement;
            Assert.Equal("test-payment.momo.vn", request.RequestUri!.Host);
            Assert.Equal(64, fields.GetProperty("signature").GetString()!.Length);
            if (request.RequestUri.AbsolutePath.EndsWith("/create", StringComparison.Ordinal))
            {
                Assert.Equal(5000, fields.GetProperty("amount").GetInt64());
                if (++createAttempts == 1) throw new HttpRequestException("Simulated gateway connection failure");
            }
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new MomoReply("merchant", fields.GetProperty("orderId").GetString()!,
                    fields.GetProperty("requestId").GetString()!, 0, "https://test.momo.vn/test", 5000, 200))
            };
        }
    }
}
