using FluentMigrator;

namespace Atlas.Server.Features.Search;

[Migration(2026121310, "A page's search body is computed in code (SearchText.Body): the job search.documents-rebuild indexes a specification its Markdown carries once")]
public sealed class SearchBodyInCodeMigration() : EmbeddedSchemaMigration("2026121310_search_body_in_code.sql");
