using FluentMigrator;

namespace Atlas.Server.Features.Pages.Persistence;

[Migration(2026121330, "A page the 5.4.0 release candidate rewrote on open keeps nothing to publish: the job pages.publication-heal moves its publication")]
public sealed class PublicationHealMigration() : EmbeddedSchemaMigration("2026121330_publication_heal.sql");
