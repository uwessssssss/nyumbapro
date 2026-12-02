namespace NyumbaPro.Api.Dtos;

public record PagedResult<T>(IReadOnlyList<T> Items, int Total, int Page, int PageSize)
{
    public int TotalPages => PageSize > 0 ? (int)Math.Ceiling((double)Total / PageSize) : 0;
}

public class ListQuery
{
    public string? Search { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 25;

    /// <summary>
    /// "?take=" was used by several screens but never bound to anything — they
    /// silently got the default 25 rows (Units and Owners lists stopped at 25).
    /// Accept it as an alias so old and new callers both work.
    /// </summary>
    [Microsoft.AspNetCore.Mvc.FromQuery(Name = "take")]
    public int? TakeAlias { get; set; }

    // Skip and Take MUST use the same effective size; Skip used to use the raw
    // PageSize while Take clamped it, so page 2 of a large page skipped rows.
    public int Take => Math.Clamp(TakeAlias ?? PageSize, 1, 500);
    public int Skip => Math.Max(0, (Page - 1) * Take);
}

public record DeleteResult(bool Deleted, string? Reason);
