namespace Atlas.Server.Features.Collaboration.Domain;

/// <summary>Inside <see cref="Use"/> a write replaces the actor's own unsaved live edits, which cannot be stored whatever they wait for
/// (<see cref="LivePageWrites.SavingOwnAsync"/>); anyone else's still refuse it. Only server code sets it.</summary>
public static class OwnEditsSuperseded
{
    private static readonly AsyncLocal<bool> s_current = new();

    public static bool Current => s_current.Value;

    public static IDisposable Use()
    {
        s_current.Value = true;
        return new Restore();
    }

    private sealed class Restore : IDisposable
    {
        public void Dispose() => s_current.Value = false;
    }
}
