using Atlas.Markdown.Sync;
using Atlas.Server.Features.Collaboration;
using Atlas.Server.Features.Collaboration.Contracts;
using Atlas.Server.Features.Collaboration.Domain;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atlas.Server.Tests.Collaboration;

/// <summary>
/// F1 of docs/collaboration-unification-analysis.md: a live document goes to the kind its id names in its first segment (page:…, and
/// board-item:… with F2), which brings its store, password-reference guard and authorization; a document of no registered kind is
/// refused as an unknown id always was. The page kind's own behaviour is what the page collaboration tests pin, unchanged.
/// </summary>
public sealed class CollaborationDocumentKindsTests
{
    [Fact]
    public async Task A_document_goes_to_the_kind_its_prefix_names_and_one_of_no_registered_kind_is_refused()
    {
        var store = new RecordingStore();
        var services = new ServiceCollection();
        services.AddKeyedSingleton<IDocumentStore>("test", store);
        services.AddKeyedSingleton<IReservedNodeGuard>("test", new AdmittingGuard());
        services.AddKeyedScoped<ICollaborationDocumentAuthorizer>("test", (_, _) => new WritingAuthorizer());
        services.AddSingleton<CollaborationDocumentStore>();
        services.AddSingleton<CollaborationReservedNodes>();
        await using var provider = services.BuildServiceProvider();
        var sessions = new CollaborationSessions();
        var user = sessions.Register(new CollaboratorIdentity(Guid.NewGuid(), "Jana", "stamp", Guid.NewGuid()));
        var authenticator = new AtlasCollaborationAuthenticator(provider.GetRequiredService<IServiceScopeFactory>(), sessions);
        var documents = provider.GetRequiredService<CollaborationDocumentStore>();
        var reserved = provider.GetRequiredService<CollaborationReservedNodes>();

        Assert.Equal(DocAccess.Write, await authenticator.AuthorizeAsync(user, "test:1", default));
        Assert.Null(await documents.LoadAsync("test:1", default));
        Assert.Equal(["test:1"], store.Loaded);
        Assert.True(await reserved.AdmitAsync(Request("test:1"), default));
        foreach (var other in new[] { "board-item:1:2", "test", "testing:1", ":1" })
        {
            Assert.Equal(DocAccess.Denied, await authenticator.AuthorizeAsync(user, other, default));
            await Assert.ThrowsAsync<FormatException>(() => documents.LoadAsync(other, default));
            Assert.False(await reserved.AdmitAsync(Request(other), default));
        }
        Assert.Equal(["test:1"], store.Loaded);
    }

    private static ReservedNodeRequest Request(string documentId) => new(documentId, Guid.NewGuid().ToString(), [], []);

    private sealed class RecordingStore : IDocumentStore
    {
        public List<string> Loaded { get; } = [];

        public Task<StoredDocument?> LoadAsync(string documentId, CancellationToken ct)
        {
            Loaded.Add(documentId);
            return Task.FromResult<StoredDocument?>(null);
        }

        public Task<FlushResult> FlushAsync(string documentId, DocSnapshot snapshot, CancellationToken ct) => throw new NotSupportedException();

        public Task<AppendUpdateResult> AppendUpdateAsync(string documentId, Guid clientUpdateId, string userId, DateTimeOffset receivedAtUtc,
            ReadOnlyMemory<byte> update, CancellationToken ct) => throw new NotSupportedException();
    }

    private sealed class AdmittingGuard : IReservedNodeGuard
    {
        public ValueTask<bool> AdmitAsync(ReservedNodeRequest request, CancellationToken ct) => ValueTask.FromResult(true);
    }

    private sealed class WritingAuthorizer : ICollaborationDocumentAuthorizer
    {
        public Task<CollaboratorAuthorization?> AuthorizeAsync(string documentId, Guid userId, Guid? sessionId, CancellationToken ct)
            => Task.FromResult<CollaboratorAuthorization?>(new CollaboratorAuthorization(CanWrite: true, "stamp", CanRead: true));
    }
}
