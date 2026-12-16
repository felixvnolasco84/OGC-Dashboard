import type { GenericId, ValidatorJSON } from "convex/values";
import type { Doc, TableNames } from "./_generated/dataModel";
import type { DatabaseReader, DatabaseWriter, MutationCtx, QueryCtx } from "./_generated/server";
import schema from "./schema";
import type { WorkspaceContext } from "./workspaceContext";
import { workspaceFileUrl } from "./workspaceFileLinks";

type Fields = Record<string, unknown>;
type RecordWithId = Fields & { _id: GenericId<string>; workspace_id?: string };
type WorkspaceDb = DatabaseReader | DatabaseWriter;

let tableValidators: Map<string, ValidatorJSON> | undefined;
function validators() {
  return tableValidators ??= new Map(Object.entries(schema.tables).map(([table, definition]) =>
    [table, (definition.validator as unknown as { json: ValidatorJSON }).json],
  ));
}
const controlTables = new Set(["workspaces", "workspace_files", "workspace_uploads", "workspace_invitations"]);
const validTable = (table: string) => validators().has(table) && !controlTables.has(table);
const denied = () => new Error("El registro no está disponible en esta empresa.");
type ProjectKind = "desarrollos" | "sales_projects";
const projectFields = new Map<string, { field: string; kind: ProjectKind }[]>();

function projectLinks(table: string) {
  const cached = projectFields.get(table);
  if (cached) return cached;
  const validator = validators().get(table);
  const links: { field: string; kind: ProjectKind }[] = [];
  if (table === "desarrollos" || table === "sales_projects") links.push({ field: "_id", kind: table });
  if (validator?.type === "object") for (const [field, { fieldType }] of Object.entries(validator.value)) {
    if (fieldType.type === "id" && (fieldType.tableName === "desarrollos" || fieldType.tableName === "sales_projects")) {
      links.push({ field, kind: fieldType.tableName });
    }
  }
  projectFields.set(table, links);
  return links;
}

function projectIds(user: Doc<"users">, kind: ProjectKind): readonly string[] {
  return kind === "desarrollos" ? user.allowed_desarrollos : user.allowed_sales_projects ?? [];
}

function references(validator: ValidatorJSON, value: unknown): GenericId<string>[] {
  if (value === undefined || value === null) return [];
  switch (validator.type) {
    case "id": return typeof value === "string" ? [value as GenericId<string>] : [];
    case "array": return Array.isArray(value) ? value.flatMap(item => references(validator.value, item)) : [];
    case "object": return Object.entries(validator.value).flatMap(([key, field]) =>
      references(field.fieldType, (value as Fields)[key]),
    );
    case "union": return validator.value.flatMap(member => references(member, value));
    case "record": return typeof value === "object"
      ? Object.values(value).flatMap(item => references(validator.values.fieldType, item)) : [];
    default: return [];
  }
}

export async function workspaceOwnsFile(db: DatabaseReader, id: GenericId<"_storage">, workspaceId?: string) {
  const file = await db.query("workspace_files").withIndex("by_storage", q => q.eq("storage_id", id)).unique();
  return file?.workspace_id === workspaceId;
}

function filterProjectAccess(table: string, row: RecordWithId, user: Doc<"users"> | undefined) {
  if (!user || user.role === "admin") return true;
  return projectLinks(table).every(({ field, kind }) => row[field] === undefined || projectIds(user, kind).includes(String(row[field])));
}

// All scoped callers get the same physical partition. Historical records live
// in the undefined partition and retain their existing organization permissions.
export function workspaceDatabase<Db extends WorkspaceDb>(db: Db, workspaceId?: string, user?: Doc<"users">): Db {
  const rawWriter = db as DatabaseWriter;
  const tableOf = (id: GenericId<string>) => {
    for (const table of validators().keys()) {
      if (validTable(table) && db.normalizeId(table as TableNames, id)) return table;
    }
    return undefined;
  };

  const ownsRow = (row: RecordWithId | null | undefined) => Boolean(row && row.workspace_id === workspaceId);

  const checkedRow = async (id: GenericId<string>) => {
    const table = tableOf(id);
    const row = table && await db.get(id as GenericId<TableNames>) as RecordWithId | null;
    if (!table || !row || !ownsRow(row) || !filterProjectAccess(table, row, user)) throw denied();
    return { table, row };
  };

  const checkedValue = async (table: string, value: Fields, stamp: boolean) => {
    if (!validTable(table)) throw denied();
    const validator = validators().get(table)!;
    if (value.workspace_id !== undefined && value.workspace_id !== workspaceId) throw denied();
    const fields = { ...value };
    delete fields.workspace_id;
    if (workspaceId && validator.type === "object" && "organization_id" in validator.value) {
      if (fields.organization_id !== undefined && fields.organization_id !== workspaceId) throw denied();
      if (stamp || "organization_id" in fields) fields.organization_id = workspaceId;
    }
    if (workspaceId) {
      const ids = [...new Set(references(validator, fields))];
      for (const id of ids) {
        const storageId = db.system.normalizeId("_storage", id);
        if (storageId ? !await workspaceOwnsFile(db, storageId, workspaceId) : !await checkedRow(id)) throw denied();
      }
    }
    return stamp && workspaceId ? { ...fields, workspace_id: workspaceId } : fields;
  };

  const scopedQuery = (table: TableNames) => {
    if (!validTable(table)) throw denied();
    const initializer = db.query(table as "users");
    const scopedIndex = () => initializer.withIndex("by_workspace", q => q.eq("workspace_id", workspaceId));
    const scopeFilter = (query: ReturnType<typeof scopedIndex>) => query.filter(q => {
      const tenant = q.eq(q.field("workspace_id"), workspaceId);
      if (!user || user.role === "admin") return tenant;
      return q.and(tenant, ...projectLinks(table).map(({ field, kind }) => {
        // The initializer is typed using users only to share the field and index methods across tables.
        const value = q.field(field as "_id");
        return q.or(q.eq(value, undefined), ...projectIds(user, kind).map(id => q.eq<string>(value, id)));
      }));
    });
    return new Proxy(initializer, {
      get(target, key) {
        if (key === "withIndex") {
          return (...args: Parameters<typeof target.withIndex>) => scopeFilter(target.withIndex(...args));
        }
        if (key === "withSearchIndex") {
          return (index: string, search: (q: unknown) => { eq: (field: string, value: unknown) => unknown }) => {
            const initialize = target.withSearchIndex.bind(target) as unknown as (index: string, filter: (q: unknown) => unknown) => unknown;
            return initialize(`${index}_workspace`, q => search(q).eq("workspace_id", workspaceId));
          };
        }
        if (key === "fullTableScan") return () => scopeFilter(scopedIndex());
        const query = scopeFilter(scopedIndex());
        const member: unknown = Reflect.get(query, key);
        return typeof member === "function" ? member.bind(query) : member;
      },
    });
  };

  return new Proxy(db, {
    get(target, key) {
      switch (key) {
        case "query": return scopedQuery;
        case "get": return async (id: GenericId<string>) => {
          const table = tableOf(id);
          if (!table) return null;
          const row = await target.get(id as GenericId<TableNames>) as RecordWithId | null;
          return row && ownsRow(row) && filterProjectAccess(table, row, user) ? row : null;
        };
        case "insert": return async (table: TableNames, value: Fields) =>
          rawWriter.insert(table, await checkedValue(table, value, true) as never);
        case "patch": return async (id: GenericId<TableNames>, value: Fields) => {
          const { table } = await checkedRow(id);
          await rawWriter.patch(id, await checkedValue(table, value, false) as never);
        };
        case "replace": return async (id: GenericId<TableNames>, value: Fields) => {
          const { table } = await checkedRow(id);
          await rawWriter.replace(id, await checkedValue(table, value, true) as never);
        };
        case "delete": return async (id: GenericId<TableNames>) => {
          await checkedRow(id);
          await rawWriter.delete(id);
        };
        case "system": return new Proxy(target.system, {
          get(system, field) {
            if (field === "get") return async (id: GenericId<"_storage">) =>
              target.system.normalizeId("_storage", id) && await workspaceOwnsFile(target, id, workspaceId)
                ? system.get(id) : null;
            if (field === "query") return () => { throw denied(); };
            const member: unknown = Reflect.get(system, field);
            return typeof member === "function" ? member.bind(system) : member;
          },
        });
        default: {
          const member: unknown = Reflect.get(target, key);
          return typeof member === "function" ? member.bind(target) : member;
        }
      }
    },
  });
}

// A scheduled internal job has no Clerk session. New rows inherit their
// partition from the saved records that the job is already processing.
export function workspaceJobWriter(db: DatabaseWriter): DatabaseWriter {
  return new Proxy(db, {
    get(target, key) {
      if (key === "insert") return async (table: TableNames, value: Fields) => {
        if (!validTable(table)) return await target.insert(table, value as never);
        const validator = validators().get(table)!;
        const scopes = new Set<string>();
        for (const id of new Set(references(validator, value))) {
          const storageId = target.system.normalizeId("_storage", id);
          if (storageId) continue;
          const parent = await target.get(id as GenericId<TableNames>);
          if (parent && "workspace_id" in parent && parent.workspace_id) scopes.add(parent.workspace_id);
        }
        if (typeof value.organization_id === "string") {
          const orgId = value.organization_id;
          const company = await target.query("workspaces").withIndex("by_clerk_org", q => q.eq("clerk_org_id", orgId)).unique();
          if (company && !company.legacy) scopes.add(orgId);
        }
        if (typeof value.workspace_id === "string") scopes.add(value.workspace_id);
        if (scopes.size > 1) throw denied();
        const scope = scopes.values().next().value;
        return await target.insert(table, (scope ? { ...value, workspace_id: scope } : value) as never);
      };
      const member: unknown = Reflect.get(target, key);
      return typeof member === "function" ? member.bind(target) : member;
    },
  });
}

export function workspaceServices<Context extends QueryCtx | MutationCtx>(ctx: Context, workspace: WorkspaceContext): Context {
  const { workspaceId, user } = workspace;
  return {
    ...ctx,
    db: workspaceDatabase(ctx.db, workspaceId, workspaceId ? user : undefined),
    storage: new Proxy(ctx.storage, {
      get(target, key) {
        if (key === "getUrl" || key === "getMetadata" || key === "delete") {
          return async (id: GenericId<"_storage">) => {
            if (!await workspaceOwnsFile(ctx.db, id, workspaceId)) {
              if (key === "delete") throw denied();
              return null;
            }
            if (key === "getUrl" && workspaceId) return await workspaceFileUrl(id, workspaceId, user);
            const method = Reflect.get(target, key) as (value: GenericId<"_storage">) => Promise<unknown>;
            return await method.call(target, id);
          };
        }
        if (key === "generateUploadUrl" && workspaceId) return async () => {
          const token = crypto.randomUUID();
          await (ctx.db as DatabaseWriter).insert("workspace_uploads", {
            token, workspace_id: workspaceId, actor: user.clerkId, expires_at: Date.now() + 15 * 60_000,
          });
          return `${process.env.CONVEX_SITE_URL}/workspace-files/upload?ticket=${encodeURIComponent(token)}`;
        };
        const member: unknown = Reflect.get(target, key);
        return typeof member === "function" ? member.bind(target) : member;
      },
    }),
  };
}
