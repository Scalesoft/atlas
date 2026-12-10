using NHibernate;
using Atlas.Server.Tests.Platform;
using Xunit;

namespace Atlas.Server.Tests.Collaboration;

public sealed class CollaborationPersistenceTests
{
    [PostgreSqlFact]
    public async Task Log_uses_the_composite_key_projects_payload_size_and_follows_the_generation_cascade()
    {
        await using var host = await AtlasTestHost.CreateAsync("atlas_collab_map_");
        var writer = await host.SeedUserAsync("writer");
        var space = await host.SeedSpaceAsync("Collaboration", (writer, SpaceRole.Writer));
        var pageId = Guid.NewGuid();
        var revisionId = Guid.NewGuid();
        var generation = Guid.NewGuid();
        await host.SeedAsync(async session =>
        {
            await session.SaveAsync(new Page { Id = pageId, SpaceId = space, OwnerId = writer.Id });
            await session.FlushAsync();
            await session.SaveAsync(new PageRevision
            {
                Channel = ContentChannels.Web,
                Id = revisionId,
                PageId = pageId,
                Version = 1,
                Title = "Live",
                ContentJson = "{}",
                Markdown = "live",
                AuthorId = writer.Id,
                ActiveFrom = DateTime.UtcNow
            });
            await session.FlushAsync();
            await session.SaveAsync(new PageCollaboration
            {
                PageId = pageId,
                Generation = generation,
                BaseRevisionId = revisionId,
                Sequence = 2,
                SnapshotSequence = 1,
                State = [7, 8],
                StateSha256 = new string('a', 64),
                ProjectionJson = "{}"
            });
            await session.FlushAsync();
            await session.SaveAsync(new CollaborationUpdate
            {
                PageId = pageId,
                Generation = generation,
                Sequence = 1,
                ClientUpdateId = Guid.NewGuid(),
                UserId = writer.Id,
                ReceivedAt = DateTime.UtcNow,
                Payload = [1, 2, 3]
            });
            await session.SaveAsync(new CollaborationUpdate
            {
                PageId = pageId,
                Generation = generation,
                Sequence = 2,
                ClientUpdateId = Guid.NewGuid(),
                UserId = writer.Id,
                ReceivedAt = DateTime.UtcNow,
                Payload = [4, 5, 6, 7, 8]
            });
        });
        using (var read = host.OpenSession())
        {
            var second = await read.GetAsync<CollaborationUpdate>(new CollaborationUpdate { PageId = pageId, Generation = generation, Sequence = 2 });
            Assert.Equal(new byte[] { 4, 5, 6, 7, 8 }, second.Payload);
            Assert.Equal(DateTimeKind.Utc, second.ReceivedAt.Kind);
            Assert.Equal([(2L, 5), (1L, 3)], await new CollaborationLog(read).SizesAsync(pageId, generation, default));
        }
        var next = Guid.NewGuid();
        using (var write = host.OpenSession())
        using (var transaction = write.BeginTransaction())
        {
            var state = await write.GetAsync<PageCollaboration>(pageId, LockMode.Upgrade);
            state.Generation = next;
            await transaction.CommitAsync();
        }
        using (var read = host.OpenSession())
        {
            // ON UPDATE CASCADE (migration 017) moves the log with the generation; DynamicUpdate keeps the snapshot bytes.
            var state = await read.GetAsync<PageCollaboration>(pageId);
            Assert.Equal(new byte[] { 7, 8 }, state.State);
            Assert.Equal("{}", state.ProjectionJson);
            Assert.Equal(2, await read.QueryOver<CollaborationUpdate>().Where(x => x.Generation == next).RowCountAsync());
        }
    }
    [PostgreSqlFact]
    public async Task Sizes_see_a_pending_insert_and_log_entities_need_eviction_after_a_generation_change()
    {
        await using var host = await AtlasTestHost.CreateAsync("atlas_collab_flush_");
        var writer = await host.SeedUserAsync("writer");
        var space = await host.SeedSpaceAsync("Collaboration", (writer, SpaceRole.Writer));
        var pageId = Guid.NewGuid();
        var revisionId = Guid.NewGuid();
        var generation = Guid.NewGuid();
        await host.SeedAsync(async session =>
        {
            await session.SaveAsync(new Page { Id = pageId, SpaceId = space, OwnerId = writer.Id });
            await session.FlushAsync();
            await session.SaveAsync(new PageRevision
            {
                Channel = ContentChannels.Web,
                Id = revisionId,
                PageId = pageId,
                Version = 1,
                Title = "Live",
                ContentJson = "{}",
                Markdown = "live",
                AuthorId = writer.Id,
                ActiveFrom = DateTime.UtcNow
            });
            await session.FlushAsync();
            await session.SaveAsync(new PageCollaboration
            {
                PageId = pageId,
                Generation = generation,
                BaseRevisionId = revisionId,
                Sequence = 0
            });
        });
        using (var session = host.OpenSession())
        using (var transaction = session.BeginTransaction())
        {
            await session.SaveAsync(new CollaborationUpdate
            {
                PageId = pageId,
                Generation = generation,
                Sequence = 1,
                ClientUpdateId = Guid.NewGuid(),
                UserId = writer.Id,
                ReceivedAt = DateTime.UtcNow,
                Payload = [1, 2, 3]
            });
            // The sizes are read from the log's own table, so the pending insert is flushed before they are read.
            Assert.Equal([(1L, 3)], await new CollaborationLog(session).SizesAsync(pageId, generation, default));
            await transaction.CommitAsync();
        }
        var next = Guid.NewGuid();
        using (var session = host.OpenSession())
        using (var transaction = session.BeginTransaction())
        {
            var stale = await session.GetAsync<CollaborationUpdate>(new CollaborationUpdate { PageId = pageId, Generation = generation, Sequence = 1 });
            var state = await session.GetAsync<PageCollaboration>(pageId, LockMode.Upgrade);
            state.Generation = next;
            await session.FlushAsync();
            // ON UPDATE CASCADE moved the log row, but the identity map still keys the loaded entity by the old
            // generation. Clearing the session is what makes the new key readable.
            Assert.Equal(generation, stale.Generation);
            session.Clear();
            var reloaded = await session.GetAsync<CollaborationUpdate>(new CollaborationUpdate { PageId = pageId, Generation = next, Sequence = 1 });
            Assert.NotNull(reloaded);
            Assert.NotSame(stale, reloaded);
            Assert.Equal(next, reloaded.Generation);
            Assert.Equal(new byte[] { 1, 2, 3 }, reloaded.Payload);
            await transaction.CommitAsync();
        }
    }
}
