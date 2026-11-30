using FluentMigrator;

namespace Atlas.Server.Features.PageDecorations.Persistence;

[Migration(2026120160, "5.3 page header image: the space's setting and the page's own choice")]
public sealed class PageHeaderImageMigration() : EmbeddedSchemaMigration("2026120160_page_header_image.sql");
