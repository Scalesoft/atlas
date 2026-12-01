namespace Atlas.Server.Features.Skills;

/// <summary>The five categories migration 2026120130 made (plan §2.1); only the product one has a meaning of its own: a topic in it is a
/// product, so a query naming it beside another topic asks for knowledge in that product (§2.4).</summary>
public static class TopicCategories
{
    public static readonly Guid Products = Guid.Parse("0193e5c0-5300-7000-8000-000000000004");

    /// <summary>The tones a category may have: the page tag tones (page-tags.css).</summary>
    public static readonly string[] Tones = ["blue", "violet", "teal", "amber", "rose"];

    /// <summary>The five of migration 2026120130, for the restore of an older backup (InstallationModules.DataMigrations).</summary>
    public const string DefaultsSql = """
        INSERT INTO "TopicCategory"("Id","Name","Tone","Icon","Order","CreatedAt") VALUES
          ('0193e5c0-5300-7000-8000-000000000001', 'Technologie', 'blue', 'code', 1, now()),
          ('0193e5c0-5300-7000-8000-000000000002', 'Obor a legislativa', 'teal', 'scale', 2, now()),
          ('0193e5c0-5300-7000-8000-000000000003', 'Procesy a řízení', 'amber', 'workflow', 3, now()),
          ('0193e5c0-5300-7000-8000-000000000004', 'Produkty a systémy', 'violet', 'box', 4, now()),
          ('0193e5c0-5300-7000-8000-000000000005', 'Komunikace a jazyky', 'rose', 'message', 5, now())
        ON CONFLICT DO NOTHING
        """;
}
