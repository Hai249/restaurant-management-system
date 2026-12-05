using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Http;
using Restaurant.Modules.Seating.Application;

namespace Restaurant.Modules.Seating.Presentation;

public static class GuestBrowserSession
{
    public const string TableHeader = "X-Guest-Table";
    private const string Path = "/api/public/guest-access";

    public static string? Read(HttpContext http)
    {
        var authorization = http.Request.Headers.Authorization.ToString();
        if (authorization.Length != 0)
            return authorization.StartsWith("Guest ", StringComparison.OrdinalIgnoreCase) ? authorization[6..] : null;
        var table = Table(http);
        if (table is null || (!HttpMethods.IsGet(http.Request.Method) && !SameOrigin(http))) return null;
        return http.Request.Cookies[CookieName(table)];
    }

    public static bool WantsCookie(HttpContext http) => http.Request.Headers.ContainsKey(TableHeader);

    public static bool CanExchange(HttpContext http, string code) =>
        string.Equals(Table(http), code.Trim(), StringComparison.OrdinalIgnoreCase) && SameOrigin(http);

    public static void Store(HttpContext http, string code, GuestToken grant) =>
        http.Response.Cookies.Append(CookieName(code), grant.Token, new CookieOptions
        {
            Path = Path,
            Expires = grant.ExpiresAt,
            HttpOnly = true,
            Secure = true,
            SameSite = SameSiteMode.Strict
        });

    private static string? Table(HttpContext http)
    {
        var encoded = http.Request.Headers[TableHeader].ToString();
        if (encoded.Length > 1200) return null;
        var code = Uri.UnescapeDataString(encoded).Trim();
        return code.Length is > 0 and <= 100 ? code : null;
    }

    private static string CookieName(string code)
    {
        var key = SHA256.HashData(Encoding.UTF8.GetBytes(code.Trim().ToUpperInvariant()));
        return "__Secure-restaurant-guest-" + Convert.ToHexString(key);
    }

    private static bool SameOrigin(HttpContext http)
    {
        var request = http.Request;
        return string.Equals(request.Headers.Origin.ToString(), $"{request.Scheme}://{request.Host}", StringComparison.OrdinalIgnoreCase);
    }
}
