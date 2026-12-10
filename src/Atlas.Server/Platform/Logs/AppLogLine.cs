using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Platform.Logs;

/// <summary>A stored line of the server's log, read by the log queries; written in SQL text by AppLogWriter (a hot-path append).</summary>
public class AppLogLine
{
    public virtual long Id { get; set; }
    public virtual DateTime At { get; set; }
    public virtual short Level { get; set; }
    public virtual string Category { get; set; } = "";
    public virtual int? EventId { get; set; }
    public virtual string Message { get; set; } = "";
    public virtual string? ExceptionType { get; set; }
    public virtual string? ExceptionMessage { get; set; }
    public virtual string? Exception { get; set; }
    public virtual string? TraceId { get; set; }
    public virtual Guid? UserId { get; set; }
    public virtual long? JobRunId { get; set; }
}

public sealed class AppLogLineMap : ClassMapping<AppLogLine>
{
    public AppLogLineMap()
    {
        Table("`AppLog`");
        Mutable(false);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Identity); });
        Property(x => x.At, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.Level);
        Property(x => x.Category);
        Property(x => x.EventId);
        Property(x => x.Message, m => m.Type(NHibernateUtil.StringClob));
        Property(x => x.ExceptionType);
        Property(x => x.ExceptionMessage, m => m.Type(NHibernateUtil.StringClob));
        Property(x => x.Exception, m => m.Type(NHibernateUtil.StringClob));
        Property(x => x.TraceId);
        Property(x => x.UserId);
        Property(x => x.JobRunId);
    }
}
