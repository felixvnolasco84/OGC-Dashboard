import { createHash, randomUUID } from "node:crypto";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import { budgetStorageType } from "./budgetImportRules";
import { workspaceFileUrl } from "./workspaceFileLinks";
import * as workspaceFiles from "./workspaceFiles";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);

beforeEach(() => {
  vi.stubEnv("OGC_WORKSPACES_ENABLED", "true");
  vi.stubEnv("OGC_WORKSPACE_CREATION_ENABLED", "true");
  vi.useFakeTimers();
});
afterEach(() => { vi.restoreAllMocks(); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const email = "felix@polygonag.com";
const identity = (org_id, roleEmail = email, subject = "felix") => ({ subject, email: roleEmail, emailVerified: true, org_id });

async function fixture() {
  const t = convexTest(schema, modules);
  const records = await t.run(async ctx => {
    const add = async (orgId, role, subject = "felix", address = email) => {
      await ctx.db.insert("workspaces", { name: orgId, slug: orgId, clerk_org_id: orgId, legacy: false, status: "active" });
      return ctx.db.insert("users", {
        workspace_id: orgId, organization_id: orgId, clerkId: subject, email: address, name: subject,
        role, allowed_desarrollos: [], allowed_sales_projects: [], created_at: Date.now(), invitation_status: "accepted",
      });
    };
    return { admin: await add("org_a", "admin"), viewer: await add("org_b", "viewer"), other: await add("org_c", "admin", "other", "other@example.test") };
  });
  return { t, records, a: t.withIdentity(identity("org_a")), b: t.withIdentity(identity("org_b")), other: t.withIdentity(identity("org_c", "other@example.test", "other")) };
}

describe("company boundaries", () => {
  it("rejects malformed, deleted and cross-company project links before loading a module", async () => {
    const { t, a, other } = await fixture();
    const [project, sale] = await t.run(ctx => Promise.all([
      ctx.db.insert("desarrollos", { workspace_id: "org_a", organization_id: "org_a", nombre: "Obra", descripcion: "", image: "" }),
      ctx.db.insert("sales_projects", { workspace_id: "org_a", organization_id: "org_a", nombre: "Venta", descripcion: "", image: "" }),
    ]));
    expect(await a.query(api.users.hasAccessToDesarrollo, { desarrolloId: project })).toBe(true);
    expect(await a.query(api.users.hasAccessToSalesProject, { salesProyectoId: sale })).toBe(true);
    expect(await a.query(api.users.hasAccessToDesarrollo, { desarrolloId: "invalid" })).toBe(false);
    expect(await a.query(api.users.hasAccessToSalesProject, { salesProyectoId: project })).toBe(false);
    expect(await other.query(api.users.hasAccessToDesarrollo, { desarrolloId: project })).toBe(false);
    expect(await other.query(api.users.hasAccessToSalesProject, { salesProyectoId: sale })).toBe(false);
    await t.run(async ctx => { await ctx.db.delete(project); await ctx.db.delete(sale); });
    expect(await a.query(api.users.hasAccessToDesarrollo, { desarrolloId: project })).toBe(false);
    expect(await a.query(api.users.hasAccessToSalesProject, { salesProyectoId: sale })).toBe(false);
  });

  it("resolves one Clerk account to different company roles and rejects stale tokens after revocation", async () => {
    const { t, a, b, records } = await fixture();
    expect(await a.query(api.users.getCurrentUser)).toMatchObject({ _id: records.admin, role: "admin" });
    expect(await b.query(api.users.getCurrentUser)).toMatchObject({ _id: records.viewer, role: "viewer", is_super_admin: false });
    await expect(b.mutation(api.project_locations.create, { name: "Sur" })).rejects.toThrow();
    const missingOrg = t.withIdentity({ subject: "felix", email });
    await expect(missingOrg.query(api.desarrollos.getAll)).rejects.toThrow(/empresa/);
    await t.run(ctx => ctx.db.patch(records.admin, { invitation_status: "revoked" }));
    expect(await a.query(api.workspaces.session)).toMatchObject({ accessible: false });
    await expect(a.query(api.desarrollos.getAll)).rejects.toThrow(/empresa/);
    expect((await b.query(api.users.getCurrentUser)).role).toBe("viewer");
  });

  it("keeps record IDs and catalog defaults separate across companies", async () => {
    const { t, a, other } = await fixture();
    const first = await a.mutation(api.project_locations.create, { name: "Sitio Alfa" });
    expect((await a.query(api.project_locations.list)).some(row => row.name === "Sitio Alfa")).toBe(true);
    expect((await other.query(api.project_locations.list)).some(row => row.name === "Sitio Alfa")).toBe(false);
    await expect(other.mutation(api.project_locations.rename, { key: first.key, name: "Otro nombre" })).rejects.toThrow();
    expect(await t.run(ctx => ctx.db.get(first.key))).toMatchObject({ workspace_id: "org_a", name: "Sitio Alfa" });
  });

  it("stores independent Excel attempts, projects and originals for one account using two companies", async () => {
    const { t, a, b, other, records } = await fixture();
    await t.run(ctx => ctx.db.patch(records.viewer, { role: "admin" }));
    const original = "excel bytes";
    const args = {
      request_id: randomUUID(), form: { nombre: "Obra", descripcion: "Importación", honorarios_porcentaje: 0 },
      file_name: "Obra.xlsx", file_hash: createHash("sha256").update(original).digest("hex"),
      size: original.length, content_type: "application/octet-stream",
    };
    const attemptA = await a.mutation(api.budgetCreationHistory.start, args);
    const attemptB = await b.mutation(api.budgetCreationHistory.start, args);
    expect(attemptA).not.toBe(attemptB);
    expect(await a.mutation(api.budgetCreationHistory.start, args)).toBe(attemptA);
    await expect(b.query(api.budgetCreationHistory.get, { attempt_id: attemptA })).rejects.toThrow();
    async function attach(actor, id, kind, bytes, counts = {}) {
      const type = budgetStorageType(id, kind);
      const storageId = await t.run(async ctx => {
        const file = await ctx.storage.store(new Blob([bytes], { type }));
        await ctx.db.patch(file, { contentType: type, sha256: createHash("sha256").update(bytes).digest("hex") });
        return file;
      });
      await actor.mutation(internal.workspaceFiles.registerBudgetFile, { attemptId: id, storageId });
      await actor.mutation(internal.budgetCreationHistory.attachStored, { attempt_id: id, kind, storage_id: storageId, ...counts });
    }
    const register = workspaceFiles.registerBudgetFile._handler;
    vi.spyOn(workspaceFiles.registerBudgetFile, "_handler").mockImplementation(async (ctx, args) => {
      // The test storage adapter omits the HTTP content type for blobs stored by an action.
      const file = await ctx.db.system.get(args.storageId);
      if (!file.contentType) await ctx.db.patch(args.storageId, { contentType: budgetStorageType(args.attemptId, "manifest") });
      return register(ctx, args);
    });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true, data: [
      { nivel: 1, nombre: "OBRA", familia: "", sub_partida: "", unidad: "", cantidad: 1, precio_unitario: 100, presupuesto_original: 100, presupuesto_aprobado: 100, pagado: 0 },
    ] })));
    for (const [actor, attempt_id] of [[a, attemptA], [b, attemptB]]) {
      await attach(actor, attempt_id, "original", original);
      expect(await actor.action(api.budgetCreation.continueCreation, { attempt_id })).toMatchObject({ completed: true });
    }
    const [projectA] = await a.query(api.desarrollos.getAll);
    const [projectB] = await b.query(api.desarrollos.getAll);
    expect(projectA.workspace_id).toBe("org_a");
    expect(projectB.workspace_id).toBe("org_b");
    expect(projectA._id).not.toBe(projectB._id);
    expect(await b.query(api.users.hasAccessToDesarrollo, { desarrolloId: projectA._id })).toBe(false);
    expect(await b.query(api.workspaces.companyForProject, { projectId: projectA._id, sales: false })).toBe("org_a");
    expect(await other.query(api.workspaces.companyForProject, { projectId: projectA._id, sales: false })).toBeNull();
  });

  it("links an invited existing account only in the company named in its Clerk session", async () => {
    vi.stubEnv("CLERK_SECRET_KEY", "test-only");
    const { t, a, records } = await fixture();
    await a.mutation(internal.workspaces.reserveInvitation, {
      email: "other@example.test", name: "Otro", role: "admin", allowed_desarrollos: [],
    });
    const invitee = t.withIdentity(identity("org_a", "other@example.test", "other"));
    expect(await invitee.query(api.workspaces.session)).toMatchObject({ accessible: false });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [{ public_user_data: { user_id: "other" } }] })));
    expect(await invitee.action(api.workspaces.claim, {})).toBe(true);
    expect(await invitee.query(api.users.getCurrentUser)).toMatchObject({ role: "admin", workspace_id: "org_a" });
    expect(await t.run(ctx => ctx.db.get(records.other))).toMatchObject({ clerkId: "other", workspace_id: "org_c" });
  });

  it("lets an invited user see multiple assigned projects without exposing other projects", async () => {
    vi.stubEnv("CLERK_SECRET_KEY", "test-only");
    const { t, a } = await fixture();
    const [first, second, unassigned, otherCompany] = await t.run(ctx => Promise.all([
      ["org_a", "Alfa"], ["org_a", "Beta"], ["org_a", "Gamma"], ["org_c", "Delta"],
    ].map(([orgId, name]) => ctx.db.insert("desarrollos", {
      workspace_id: orgId, organization_id: orgId, nombre: name, descripcion: "", image: "",
    }))));
    const args = { email: "other@example.test", name: "Invitado", role: "viewer", allowed_desarrollos: [first, second] };
    await expect(a.mutation(internal.workspaces.reserveInvitation, { ...args, allowed_desarrollos: [otherCompany] })).rejects.toThrow(/otra empresa/);
    await a.mutation(internal.workspaces.reserveInvitation, args);

    const invitee = t.withIdentity(identity("org_a", args.email, "other"));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [{ public_user_data: { user_id: "other" } }] })));
    await expect(invitee.action(api.workspaces.claim, {})).resolves.toBe(true);
    const membership = await invitee.query(api.users.getCurrentUser);
    expect(membership).toMatchObject({ role: "viewer", allowed_desarrollos: [first, second] });
    expect((await invitee.query(api.desarrollos.getAll)).map(project => project._id).sort()).toEqual([first, second].sort());
    for (const desarrolloId of [unassigned, otherCompany]) {
      expect(await invitee.query(api.users.hasAccessToDesarrollo, { desarrolloId })).toBe(false);
    }

    await a.mutation(api.users.updateUserPermissions, { userId: membership._id, allowed_desarrollos: [second, unassigned] });
    expect((await invitee.query(api.desarrollos.getAll)).map(project => project._id).sort()).toEqual([second, unassigned].sort());
  });

  it("invalidates previously issued file downloads when the membership is revoked", async () => {
    vi.stubEnv("OGC_WORKSPACE_FILE_SECRET", "test-only-do-not-use-outside-tests-123");
    vi.stubEnv("CONVEX_SITE_URL", "https://example.test");
    const { t, records } = await fixture();
    const href = await t.run(async ctx => {
      const id = await ctx.storage.store(new Blob(["contenido"], { type: "text/plain" }));
      await ctx.db.insert("workspace_files", { storage_id: id, workspace_id: "org_a" });
      return await workspaceFileUrl(id, "org_a", await ctx.db.get(records.admin));
    });
    const url = new URL(href);
    expect(await (await t.fetch(url.pathname + url.search)).text()).toBe("contenido");
    await t.run(ctx => ctx.db.patch(records.admin, { invitation_status: "revoked" }));
    expect((await t.fetch(url.pathname + url.search)).status).toBe(403);
  });

  it("restricts MCP reads to the authorized company and its current membership", async () => {
    vi.stubEnv("OGC_MCP_ENABLED", "true");
    const { t, records } = await fixture();
    await t.run(async ctx => {
      for (const workspaceId of ["org_a", "org_b"]) {
        const workspace = await ctx.db.query("workspaces").withIndex("by_clerk_org", q => q.eq("clerk_org_id", workspaceId)).unique();
        await ctx.db.patch(workspace._id, { mcp_enabled: true });
        const project = await ctx.db.insert("desarrollos", { workspace_id: workspaceId, organization_id: workspaceId, nombre: workspaceId, descripcion: "", image: "" });
        if (workspaceId === "org_b") await ctx.db.patch(records.viewer, { allowed_desarrollos: [project] });
      }
    });
    const args = { actor: "felix", consulta: { herramienta: "listar_obras" }, appOrigin: "https://example.test", fechaConsulta: new Date().toISOString() };
    expect(await t.query(internal.mcpQueries.read, args)).toMatchObject({ estado: "sin_acceso" });
    for (const orgId of ["org_a", "org_b"]) {
      const result = await t.query(internal.mcpQueries.read, { ...args, orgId });
      expect(result.items.map(row => row.nombre)).toEqual([orgId]);
    }
    await t.run(ctx => ctx.db.patch(records.viewer, { invitation_status: "revoked" }));
    expect(await t.query(internal.mcpQueries.read, { ...args, orgId: "org_b" })).toMatchObject({ estado: "sin_acceso" });
  });

  it("applies a WhatsApp opt-out only to the company configured for the sender", async () => {
    const { t, records } = await fixture();
    const phone = "+525512345678";
    await t.run(async ctx => {
      await ctx.db.insert("workspace_channels", { whatsapp_sender_id: "22222", workspace_id: "org_a" });
      for (const id of [records.admin, records.viewer]) await ctx.db.patch(id, { whatsapp_phone: phone, whatsapp_enabled: true, whatsapp_consent_at: Date.now() });
    });
    await t.mutation(internal.whatsapp.receiveEvent, { event: { kind: "inbound", sender_id: "22222", phone: "+5215512345678", text: "BAJA", occurred_at: Date.now() } });
    expect(await t.run(ctx => ctx.db.get(records.admin))).toMatchObject({ whatsapp_enabled: false });
    expect(await t.run(ctx => ctx.db.get(records.viewer))).toMatchObject({ whatsapp_enabled: true });
  });

  it("restricts creation to the two verified addresses and uses a single provisioned organization on retry", async () => {
    vi.stubEnv("CLERK_SECRET_KEY", "test-only");
    const { t, a, other } = await fixture();
    const fetch = vi.fn(async () => Response.json({ id: "org_new" }));
    vi.stubGlobal("fetch", fetch);
    const args = { name: "Empresa Nueva", requestId: randomUUID() };
    await expect(other.action(api.workspaces.create, args)).rejects.toThrow(/permiso/);
    await expect(t.withIdentity({ ...identity("org_a"), emailVerified: false }).action(api.workspaces.create, args)).rejects.toThrow(/permiso/);
    expect(await a.action(api.workspaces.create, args)).toEqual({ clerkOrganizationId: "org_new" });
    expect(await a.action(api.workspaces.create, args)).toEqual({ clerkOrganizationId: "org_new" });
    expect(fetch).toHaveBeenCalledTimes(1);
    const profile = await t.withIdentity(identity("org_new")).query(api.users.getCurrentUser);
    expect(profile).toMatchObject({ role: "admin", workspace_id: "org_new" });
    const rodrigo = t.withIdentity(identity("org_new", "rodrigo@ogc.mx", "rodrigo"));
    expect(await rodrigo.query(api.workspaces.session)).toMatchObject({ accessible: false, canCreate: true });
  });
});
