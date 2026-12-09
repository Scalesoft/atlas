using System.Reflection;
using System.Text.RegularExpressions;
using Atlas.Server.Features.Boards.Domain;
using Atlas.Server.Features.Pages.Domain;
using Atlas.Server.Features.Spaces.Domain;
using Atlas.Server.Features.TreeReferences;
using Atlas.Server.Platform;
using Atlas.Server.Tests.Platform;
using Xunit;

namespace Atlas.Server.Tests.Conventions;

/// <summary>
/// docs/architecture.md (Konvence kódu) and docs/persistence-queryover-plan.md: data is read and written through mapped entities with
/// QueryOver or LINQ; SQL text is a justified exception or debt that only shrinks. This test reads the IL of the server assembly for
/// everything that runs SQL text: native queries (CreateSQLQuery, ReadRowsAsync), HQL, SQL fragments in criteria and mappings
/// (Expression.Sql, SqlProjection, SQLCriterion, Subselect, Formula, mapping Where/OrderBy/Loader/SqlInsert…, filters), function
/// templates and SqlString, the driver's commands, Weasel and the migration processor. A server method that runs a statement it takes as
/// an argument (sql, where, statement) counts at its callers too. Each call site is either Justified (its reason, the alternative that was
/// ruled out and, for performance, the test that measures it) or Debt (the batch of the plan that converts it), with its exact number of
/// calls, both ways; the totals have ceilings that only fall.
/// What it cannot see: SQL in the embedded files of the migrations (out of scope); overloads of one method share one site. The second
/// ratchet counts the SQL-looking literals of every method, for SQL handed on in another way.
/// </summary>
[Trait("Category", "Guard")]
public sealed partial class SqlTextConventionTests
{
    /// <summary>Why a call site may keep SQL text for good (docs/persistence-queryover-plan.md § 3).</summary>
    private enum Why
    {
        /// <summary>F: a statement, clause or call form neither QueryOver nor LINQ emits, even with a function registered in the dialect.</summary>
        NoQueryApi,
        /// <summary>P: measured performance; the record names the test that measures it.</summary>
        Measured,
        /// <summary>N: no NHibernate session exists there (startup before the session factory, a dedicated connection).</summary>
        NoSession,
        /// <summary>Calls a command API but runs no SQL of its own (the driver's command, the transaction handed to Wolverine).</summary>
        NoSql,
    }

    private sealed record Native(Why Why, int Calls, string Reason, string RuledOut, Type? Evidence = null);

    private sealed record Owed(int Calls, int Batch);

    private static readonly Lazy<(Dictionary<string, int> Calls, HashSet<string> TextParameters)> Scanned = new(Scan);

    private static readonly Lazy<Dictionary<string, int>> Found = new(() => Scanned.Value.Calls);

    [Fact]
    public void SQL_text_is_run_only_where_it_is_justified_or_owed()
    {
        var problems = new List<string>();
        foreach (var (site, calls) in Found.Value.OrderBy(pair => pair.Key, StringComparer.Ordinal))
        {
            var listed = Justified.TryGetValue(site, out var native) ? native.Calls : Debt.TryGetValue(site, out var owed) ? owed.Calls : (int?)null;
            if (listed is null)
            {
                problems.Add($"{site}: runs SQL text in {calls} call(s). Use QueryOver or LINQ over mapped entities; a justified exception goes "
                    + "into Justified with its reason, the ruled-out alternative and, for performance, its measuring test.");
            }
            else if (listed != calls)
            {
                problems.Add($"{site}: listed with {listed} call(s) running SQL text, but has {calls}.");
            }
        }
        problems.AddRange(Justified.Keys.Concat(Debt.Keys).Where(site => !Found.Value.ContainsKey(site))
            .Select(site => $"{site}: listed, but runs no SQL text any more; remove it and lower its ceiling."));
        problems.AddRange(Justified.Keys.Intersect(Debt.Keys, StringComparer.Ordinal).Select(site => $"{site}: both justified and owed."));
        Assert.True(problems.Count == 0, string.Join("\n", problems));
        // The scan sees the places where SQL text belongs, so finding none elsewhere is not a scan that sees nothing.
        Assert.Contains(Found.Value.Keys, site => site.StartsWith("Atlas.Server.Platform.Persistence.AtlasLocks.", StringComparison.Ordinal));
    }

    [Fact]
    public void Every_parameter_listed_as_carrying_no_SQL_is_a_text_parameter_of_a_method_that_runs_SQL()
    {
        var stale = NotSqlParameters.Where(name => !Scanned.Value.TextParameters.Contains(name)).ToArray();
        Assert.True(stale.Length == 0, "Listed as carrying no SQL, but no longer a text parameter of a method that runs SQL text: " + string.Join(", ", stale));
    }

    [Fact]
    public void Every_justified_exception_carries_its_reason()
    {
        var problems = Justified.Where(pair => string.IsNullOrWhiteSpace(pair.Value.Reason) || string.IsNullOrWhiteSpace(pair.Value.RuledOut))
            .Select(pair => $"{pair.Key}: a justified exception names its reason and the alternative that was ruled out.")
            .Concat(Justified.Where(pair => pair.Value.Why == Why.Measured && pair.Value.Evidence is null)
                .Select(pair => $"{pair.Key}: a performance exception names the test that measures it."))
            .Concat(Justified.Where(pair => pair.Value.Why == Why.NoSession && pair.Key[..pair.Key.LastIndexOf('.')] is var type
                    && (type.EndsWith("Handler", StringComparison.Ordinal) || type.EndsWith("Consumer", StringComparison.Ordinal)))
                .Select(pair => $"{pair.Key}: a message handler always has a session."))
            .ToArray();
        Assert.True(problems.Length == 0, string.Join("\n", problems));
    }

    /// <summary>
    /// The totals only fall: a conversion lowers its ceiling in the same commit, and raising one is the owner's explicit decision. A
    /// justified site cannot gain a statement, nor can a new method of SQL literals or HQL slip in with a bare count.
    /// </summary>
    [Fact]
    public void The_ratchets_stay_at_their_ceilings_and_every_debt_has_its_batch()
    {
        AssertCeiling("The debt", Debt.Values.Sum(owed => owed.Calls), DebtCeiling);
        AssertCeiling("The justified calls", Justified.Values.Sum(native => native.Calls), JustifiedCeiling);
        AssertCeiling("The SQL literals", SqlLiterals.Values.Sum(), SqlLiteralCeiling);
        AssertCeiling("HQL", ServerIl.Calls.Count(call => IsHql(call.Callee)), HqlCeiling);
        var orphans = Debt.Where(pair => pair.Value.Batch is < 1 or > 13).Select(pair => pair.Key).ToArray();
        Assert.True(orphans.Length == 0, "Debt without a batch of docs/persistence-queryover-plan.md § 6: " + string.Join(", ", orphans));
    }

    /// <summary>
    /// SQL that reaches the database other than by the calls above is caught by its literals, per method, exact both ways. Constants are
    /// compiled into the methods that use them. Out of scope: the migrations and code the compiler generates (regular expressions).
    /// </summary>
    [Fact]
    public void SQL_text_literals_only_shrink()
    {
        var found = ServerIl.Literals
            .Where(literal => literal.Type.Namespace is { } ns && ns.StartsWith("Atlas.Server", StringComparison.Ordinal)
                && !ns.StartsWith("Atlas.Server.Persistence.Migrations", StringComparison.Ordinal) && SqlText().IsMatch(literal.Text))
            .GroupBy(literal => literal.Site, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.Count(), StringComparer.Ordinal);

        var problems = new List<string>();
        foreach (var (site, literals) in found.OrderBy(pair => pair.Key, StringComparer.Ordinal))
        {
            if (!SqlLiterals.TryGetValue(site, out var listed))
            {
                problems.Add($"{site}: {literals} literal(s) of SQL text. Use QueryOver or LINQ; SQL text belongs only to a justified exception.");
            }
            else if (listed != literals)
            {
                problems.Add($"{site}: listed with {listed} literal(s) of SQL text, but has {literals}.");
            }
        }
        problems.AddRange(SqlLiterals.Keys.Where(site => !found.ContainsKey(site)).Select(site => $"{site}: listed, but holds no SQL text any more."));
        Assert.True(problems.Count == 0, string.Join("\n", problems));
    }

    /// <summary>
    /// LINQ DML (Update, Delete, InsertInto) writes without the entity, so it bypasses ContentRowEffects and IntegrityRules exactly as
    /// SQL does. On the tables whose rows bring derived rows along it is allowed only where the list says why nothing derives from it.
    /// </summary>
    [Fact]
    public void Rows_of_pages_boards_tree_nodes_and_spaces_are_written_by_LINQ_DML_only_where_the_list_says()
    {
        var found = ServerIl.Calls.Where(call => WritesDerivedRows(call.Callee)).Select(call => call.Site).ToHashSet(StringComparer.Ordinal);
        // The scan sees DML on these tables: an update of Page, an insert into Space (the target of Into), not an insert read from Page.
        var dml = typeof(NHibernate.Linq.DmlExtensionMethods).GetMethods();
        Assert.True(WritesDerivedRows(dml.First(method => method.Name == nameof(NHibernate.Linq.DmlExtensionMethods.UpdateAsync)).MakeGenericMethod(typeof(Page))));
        Assert.True(WritesDerivedRows(typeof(NHibernate.Linq.InsertBuilder<Board>).GetMethod(nameof(NHibernate.Linq.InsertBuilder<Board>.Into))!.MakeGenericMethod(typeof(Space))));
        Assert.False(WritesDerivedRows(dml.First(method => method.Name == nameof(NHibernate.Linq.DmlExtensionMethods.InsertBuilder)).MakeGenericMethod(typeof(Page))));

        var problems = found.Where(site => !DmlOnDerivedRows.ContainsKey(site))
            .Select(site => $"{site}: writes Page, PageRevision, Board, TreeReference or Space by LINQ DML. Write the entity (ContentRowEffects) or list it here with its reason.")
            .Concat(DmlOnDerivedRows.Keys.Where(site => !found.Contains(site)).Select(site => $"{site}: listed, but writes none of them by LINQ DML any more."))
            .ToArray();
        Assert.True(problems.Length == 0, string.Join("\n", problems));
    }

    /// <summary>LINQ DML on a derived-row table: the only type argument of Update and Delete is the written table, the last of InsertInto and Into.</summary>
    private static bool WritesDerivedRows(MethodBase callee)
    {
        Type[] derived = [typeof(Page), typeof(PageRevision), typeof(Board), typeof(TreeReference), typeof(Space)];
        return callee.IsGenericMethod && derived.Contains(callee.GetGenericArguments()[^1])
            && (callee.DeclaringType == typeof(NHibernate.Linq.DmlExtensionMethods) && callee.Name != nameof(NHibernate.Linq.DmlExtensionMethods.InsertBuilder)
                || callee.DeclaringType is { IsGenericType: true } builder && builder.GetGenericTypeDefinition() == typeof(NHibernate.Linq.InsertBuilder<>));
    }

    /// <summary>
    /// GuidList (one text parameter read by string_to_array) is obsolete: one uuid[] parameter replaced it (Uuids). It stays only in the
    /// Collaboration and Boards files that F2 of 5.4 rewrites, until their batch deletes it; the calls are exact and may only go down.
    /// </summary>
    [Fact]
    public void GuidList_is_called_only_where_the_list_says()
    {
        const string guidList = "Atlas.Server.Platform.Persistence.GuidList";
        var found = ServerIl.Calls.Where(call => call.Callee.DeclaringType?.FullName == guidList && !call.Site.StartsWith(guidList + ".", StringComparison.Ordinal))
            .GroupBy(call => call.Site).ToDictionary(group => group.Key, group => group.Count());
        var problems = found.Where(x => GuidListCalls.GetValueOrDefault(x.Key) != x.Value).Select(x => $"{x.Key}: calls GuidList {x.Value} time(s), listed {GuidListCalls.GetValueOrDefault(x.Key)}.")
            .Concat(GuidListCalls.Keys.Where(key => !found.ContainsKey(key)).Select(key => $"{key}: listed, but calls GuidList no more; remove it."));
        Assert.True(!problems.Any(), string.Join("\n", problems));
    }

    /// <summary>
    /// An own criterion or projection writes SQL text the way Expression.Sql does; an own dialect, driver or interceptor can rewrite every
    /// statement (a lock string, a prepared statement); an own SQL function or HQL generator, or a [LinqExtensionMethod], calls a database
    /// function by name past the dialect. Only the types and methods listed here, each with its reason.
    /// </summary>
    [Fact]
    public void The_server_extends_NHibernate_only_where_the_list_says()
    {
        Type[] bases = [typeof(NHibernate.Criterion.ICriterion), typeof(NHibernate.Criterion.IProjection), typeof(NHibernate.Dialect.Dialect),
            typeof(NHibernate.Driver.IDriver), typeof(NHibernate.IInterceptor), typeof(NHibernate.Dialect.Function.ISQLFunction),
            typeof(NHibernate.Linq.Functions.IHqlGeneratorForMethod), typeof(NHibernate.Linq.Functions.IHqlGeneratorForProperty)];
        var types = typeof(PlatformServiceCollectionExtensions).Assembly.GetTypes();
        var own = types.Where(type => bases.Any(extended => extended.IsAssignableFrom(type))).Select(type => type.FullName!)
            .Concat(types.SelectMany(type => type.GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance | BindingFlags.DeclaredOnly))
                .Where(method => method.IsDefined(typeof(NHibernate.Linq.LinqExtensionMethodAttribute), false))
                .Select(method => method.DeclaringType!.FullName + "." + method.Name))
            .Order(StringComparer.Ordinal).ToArray();
        Assert.Equal(OwnNHibernateExtensions.Keys.Order(StringComparer.Ordinal), own);
    }

    /// <summary>
    /// Since 2026110930 what a row of these tables brings along (envelope, tree history and token, metadata history, contribution, live
    /// notification) is written by ContentRowEffects when NHibernate writes the entity; bare SQL bypasses it. So a file of the server that
    /// writes one of them in SQL text is listed here with what it writes and why nothing more is needed (or that it writes it itself).
    /// Exact both ways, per file; the embedded migration scripts are not C# and not scanned.
    /// </summary>
    private static readonly Dictionary<string, string> BareRowWriters = new(StringComparer.Ordinal)
    {
        ["Features/Boards/BoardContent.cs"] = "trash, restore and move of a page subtree's boards: envelope and tree token in the same statement",
        ["Features/TreeReferences/TreeReferenceContent.cs"] = "trash, restore, purge and move of a subtree's nodes: tree token in the same statement",
        ["Features/Boards/Domain/BoardPurge.cs"] = "deletes boards and their envelopes in one statement",
        ["Platform/Objects/ObjectPurge.cs"] = "deletes the nodes pointing at purged objects and moves their spaces' tree token",
        ["Features/PageOrganization/Domain/PagePurge.cs"] = "PurgedAt of a page and its emptied revisions: no column anything derives from",
        ["Features/Contacts/Commands/ContactCommands.cs"] = "a merged contact's nodes point at the survivor (TargetId): not a tree column",
        ["Features/PageHistory/Commands/NameVersionHandler.cs"] = "the label of an immutable revision: nothing derives from it",
        ["Features/Contacts/ContactLinkMigration.cs"] = "rewrites a revision's ContentJson in place: no insert, nothing derived here",
        ["Features/Pages/Domain/RequirementPageConversion.cs"] = "rewrites a revision's ContentJson in place: no insert, nothing derived here",
        ["Features/Backups/Installation/InstallationModules.cs"] = "the restore's touches of unchanged columns and version groups of an old dump; the "
            + "restored tables carry the derived rows",
    };

    private static readonly Regex BareRowWrite = new("""(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+\\?"(Page|PageRevision|Board|TreeReference|Space)\\?"[\s(]""",
        RegexOptions.IgnoreCase);

    [Fact]
    public void Rows_of_pages_boards_tree_nodes_and_spaces_are_written_in_SQL_only_where_the_list_says()
    {
        var root = Path.Combine(RepositoryRoot(), "src", "Atlas.Server");
        var writers = Directory.EnumerateFiles(root, "*.cs", SearchOption.AllDirectories)
            .Where(path => !path.Contains($"{Path.DirectorySeparatorChar}obj{Path.DirectorySeparatorChar}")
                && !path.Contains($"{Path.DirectorySeparatorChar}bin{Path.DirectorySeparatorChar}"))
            .Where(path => BareRowWrite.IsMatch(File.ReadAllText(path)))
            .Select(path => Path.GetRelativePath(root, path).Replace(Path.DirectorySeparatorChar, '/')).ToHashSet(StringComparer.Ordinal);
        Assert.Contains("Features/Boards/BoardContent.cs", writers);

        var problems = writers.Where(name => !BareRowWriters.ContainsKey(name))
            .Select(name => $"{name}: writes Page, PageRevision, Board, TreeReference or Space in SQL. Write the entity (ContentRowEffects) or list it here with its reason.")
            .Concat(BareRowWriters.Keys.Where(name => !writers.Contains(name)).Select(name => $"{name}: listed, but writes none of them in SQL any more."))
            .ToArray();
        Assert.True(problems.Length == 0, string.Join("\n", problems));
    }

    /// <summary>Forms of SQL text the server does not use today are recognised too, so the first one fails the ratchet; LINQ's CreateQuery is not SQL text.</summary>
    [Fact]
    public void The_scan_recognises_forms_of_SQL_text_the_server_does_not_use_yet()
    {
        MethodBase[] sql =
        [
            typeof(NHibernate.ISession).GetMethod(nameof(NHibernate.ISession.CreateQuery), [typeof(string)])!,
            typeof(NHibernate.Criterion.Expression).GetMethod(nameof(NHibernate.Criterion.Expression.Sql), [typeof(string)])!,
            typeof(NHibernate.Criterion.SQLCriterion).GetConstructors()[0],
            typeof(NHibernate.Mapping.ByCode.IPropertyMapper).GetMethod(nameof(NHibernate.Mapping.ByCode.IPropertyMapper.Formula))!,
            typeof(NHibernate.Mapping.ByCode.IClassAttributesMapper).GetMethod(nameof(NHibernate.Mapping.ByCode.IClassAttributesMapper.Where))!,
            typeof(NHibernate.Mapping.ByCode.IFilterMapper).GetMethod(nameof(NHibernate.Mapping.ByCode.IFilterMapper.Condition))!,
            typeof(NHibernate.Engine.FilterDefinition).GetConstructors()[0],
            typeof(NHibernate.Dialect.Function.SQLFunctionTemplate).GetConstructors()[0],
            typeof(NHibernate.Dialect.Function.VarArgsSQLFunction).GetConstructors()[0],
            typeof(NHibernate.SqlCommand.SqlString).GetMethod(nameof(NHibernate.SqlCommand.SqlString.Parse))!,
            typeof(System.Data.Common.DbCommand).GetProperty(nameof(System.Data.Common.DbCommand.CommandText))!.SetMethod!,
            typeof(Npgsql.NpgsqlConnection).GetMethod(nameof(Npgsql.NpgsqlConnection.BeginBinaryImport), [typeof(string)])!,
        ];
        Assert.All(sql, method => Assert.True(RunsSqlText(method), method.DeclaringType + "." + method.Name));
        Assert.All(typeof(IQueryProvider).GetMethods().Where(method => method.Name == nameof(IQueryProvider.CreateQuery)),
            method => Assert.False(RunsSqlText(method)));
    }

    private static string RepositoryRoot([System.Runtime.CompilerServices.CallerFilePath] string path = "")
        => Path.GetDirectoryName(Path.GetDirectoryName(Path.GetDirectoryName(Path.GetDirectoryName(path))))!;

    private static void AssertCeiling(string what, int total, int ceiling) => Assert.True(total == ceiling, total > ceiling
        ? $"{what}: {total}, over the ceiling of {ceiling}. Convert instead of adding; only the owner raises a ceiling."
        : $"{what} fell to {total}: lower the ceiling of {ceiling} to it in the same commit.");

    /// <summary>
    /// The calls of SQL text per site, and the text parameters of the server methods that run it. Such a method may take SQL from its
    /// caller under any name (sql, where, tail, insert…), so each of its string parameters makes it a sink unless NotSqlParameters says the
    /// parameter carries no SQL: a call of a sink counts at its caller as well, until no new sink appears.
    /// </summary>
    private static (Dictionary<string, int> Calls, HashSet<string> TextParameters) Scan()
    {
        var server = typeof(PlatformServiceCollectionExtensions).Assembly;
        var sinks = new HashSet<string>(StringComparer.Ordinal);
        var parameters = new HashSet<string>(StringComparer.Ordinal);
        while (true)
        {
            var calls = ServerIl.Calls.Where(call => RunsSqlText(call.Callee) || sinks.Contains(Key(call.Callee))).ToArray();
            var sites = calls.Select(call => call.Site).ToHashSet(StringComparer.Ordinal);
            var added = 0;
            foreach (var callee in ServerIl.Calls.Select(call => call.Callee).Where(callee => callee.DeclaringType?.Assembly == server && sites.Contains(Key(callee))))
            {
                foreach (var parameter in callee.GetParameters().Where(parameter => parameter.ParameterType == typeof(string)))
                {
                    var name = Key(callee) + "(" + parameter.Name + ")";
                    if (parameters.Add(name) && !NotSqlParameters.Contains(name) && sinks.Add(Key(callee)))
                    {
                        added++;
                    }
                }
            }
            if (added == 0)
            {
                return (calls.GroupBy(call => call.Site, StringComparer.Ordinal).ToDictionary(group => group.Key, group => group.Count(), StringComparer.Ordinal), parameters);
            }
        }
    }

    /// <summary>A method as ServerIl names a site: the open type of a generic class.</summary>
    private static string Key(MethodBase method)
        => (method.DeclaringType is { IsGenericType: true } generic ? generic.GetGenericTypeDefinition() : method.DeclaringType)?.FullName + "." + method.Name;

    /// <summary>HQL on ISession and IStatelessSession (not IQueryProvider.CreateQuery of LINQ).</summary>
    private static bool IsHql(MethodBase callee) => callee.DeclaringType?.Namespace == "NHibernate" && callee.Name is "CreateQuery" or "GetNamedQuery" or "CreateFilter";

    /// <summary>A call that runs SQL text, or hands it to NHibernate, the driver, Weasel or the migration processor.</summary>
    private static bool RunsSqlText(MethodBase callee)
    {
        var type = callee.DeclaringType;
        var ns = type?.Namespace ?? "";
        var takesText = callee.GetParameters() is [{ ParameterType: var first }, ..] && (first == typeof(string) || first == typeof(string[]));
        return callee.Name is "CreateSQLQuery" or "ReadRowsAsync" || IsHql(callee)
            // SQL fragments in criteria: Expression.Sql, Projections.SqlProjection and SqlGroupProjection, SQLCriterion, SQLProjection
            || ns == "NHibernate.Criterion" && (callee.Name is "Sql" or "SqlProjection" or "SqlGroupProjection"
                || callee.IsConstructor && type!.Name.StartsWith("SQL", StringComparison.Ordinal))
            // SQL in mappings: Subselect, Formula(s), a Where or OrderBy clause, a filter condition, custom loader and write statements
            || ns.StartsWith("NHibernate.Mapping.ByCode", StringComparison.Ordinal) && takesText && callee.Name is "Subselect" or "Formula" or "Formulas"
                or "Where" or "OrderBy" or "Condition" or "Loader" or "SqlInsert" or "SqlUpdate" or "SqlDelete" or "SqlDeleteAll"
            || ns == "NHibernate.Engine" && callee.IsConstructor && type!.Name == "FilterDefinition"
            // function templates and SQL strings outside the dialect
            || ns == "NHibernate.Dialect.Function" && callee.IsConstructor && (type!.Name.Contains("Template", StringComparison.Ordinal) || type.Name == "VarArgsSQLFunction")
            || ns == "NHibernate.SqlCommand" && type!.Name is "SqlString" or "SqlStringBuilder"
                && (callee.IsConstructor || callee.GetParameters().Any(parameter => parameter.ParameterType == typeof(string)))
            // the driver's commands, COPY included; CreateCommand of System.Data covers session.Connection.CreateCommand()
            || ns is "Npgsql" or "System.Data" or "System.Data.Common" && callee.Name is "CreateCommand" or "CreateBatch" or "set_CommandText"
                or "BeginBinaryImport" or "BeginTextImport" or "BeginBinaryExport" or "BeginTextExport" or "BeginRawBinaryCopy"
            || ns == "Npgsql" && callee.IsConstructor && type!.Name is "NpgsqlCommand" or "NpgsqlBatch" or "NpgsqlBatchCommand"
            // Weasel (brought by Wolverine) runs SQL text by its CreateCommand, RunSql and CommandBuilder
            || type?.Assembly.GetName().Name?.StartsWith("Weasel", StringComparison.Ordinal) == true
            // the migration processor run outside a migration
            || ns.StartsWith("FluentMigrator", StringComparison.Ordinal) && type!.Name.EndsWith("Processor", StringComparison.Ordinal)
                && callee.Name is "Execute" or "Read" or "Exists";
    }

    /// <summary>
    /// A literal that reads as SQL: a statement, a transaction or session command, a fragment for criteria ({alias}), or HQL (lower case,
    /// over a PascalCase entity). Upper-case keywords, as the server writes SQL.
    /// </summary>
    [GeneratedRegex("""\bSELECT\b|\bINSERT\s+INTO\b|\bUPDATE\s+\S+\s+SET\b|\bDELETE\s+FROM\b|\bWITH\s+(RECURSIVE\s+)?"?\w+"?\s+AS\b|\bSET\s+\w+|\bRESET\s+\w|\bSAVEPOINT\b|\bROLLBACK\s+TO\b|\bDECLARE\s+\w+|\bFETCH\s+\w|\bCLOSE\s+\w|\b(ALTER|CREATE|DROP)\s+(TABLE|INDEX|VIEW|ROLE|DATABASE|SCHEMA|EXTENSION|SEQUENCE|COLLATION)\b|\b(GRANT|REVOKE|TRUNCATE|NOTIFY|LISTEN|ANALYZE|CALL|COPY)\s+\S|\bLOCK\s+TABLE\b|\{alias\}|\bselect\s+[\w.(),* ]+\s+from\s+[A-Z]\w*|\bupdate\s+[A-Z]\w*\s+set\b|\bdelete\s+(from\s+)?[A-Z]\w*(\s|$)""")]
    private static partial Regex SqlText();
}
