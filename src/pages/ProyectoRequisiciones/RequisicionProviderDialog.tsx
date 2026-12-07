import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMutation, useQuery } from "convex/react";
import {
  Building2,
  ChevronLeft,
  Edit2,
  Eye,
  Loader2,
  Plus,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import ProviderFormDialog, {
  type ProviderWithMeta,
} from "@/components/providers/ProviderFormDialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { RESPONSIVE_DIALOG_CLASS_NAME } from "./requisicionesTypes";

type ProviderFormFields = {
  razon_social: string;
  rfc: string;
  direccion: string;
  nombre_contacto: string;
  telefono_contacto: string;
  cuenta: string;
  clabe: string;
  banco: string;
};

const EMPTY_PROVIDER_FIELDS: ProviderFormFields = {
  razon_social: "",
  rfc: "",
  direccion: "",
  nombre_contacto: "",
  telefono_contacto: "",
  cuenta: "",
  clabe: "",
  banco: "",
};

const ProviderListRow = memo(function ProviderListRow({
  proveedor,
  isSelected,
  canEdit,
  onSelect,
  onView,
  onEdit,
}: {
  proveedor: ProviderWithMeta;
  isSelected: boolean;
  canEdit: boolean;
  onSelect: (id: string) => void;
  onView: (id: string) => void;
  onEdit: (provider: ProviderWithMeta) => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={isSelected}
      className={cn(
        "p-3 hover: cursor-pointer flex items-center justify-between border-b border-border last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        isSelected && "bg-info-muted border-l-2 border-l-info",
      )}
      onClick={() => onSelect(proveedor._id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(proveedor._id);
        }
      }}
    >
      <div className="flex-1 min-w-0">
        <p className="text-foreground truncate">{proveedor.razon_social}</p>
        <p className="text-sm text-muted-foreground">{proveedor.rfc}</p>
        {proveedor.nombre_contacto && (
          <p className="text-xs text-muted-foreground">
            {proveedor.nombre_contacto}
          </p>
        )}
      </div>
      <div className="flex items-center gap-1 ml-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onView(proveedor._id);
          }}
          className="flex h-11 w-11 items-center justify-center hover:bg-disabled rounded"
          title="Ver detalles"
          aria-label={`Ver detalles de ${proveedor.razon_social}`}
        >
          <Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        </button>
        {canEdit && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEdit(proveedor);
            }}
            className="flex h-11 w-11 items-center justify-center hover:bg-disabled rounded"
            title="Editar"
            aria-label={`Editar ${proveedor.razon_social}`}
          >
            <Edit2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
});

export function RequisicionProviderDialog({
  open,
  onOpenChange,
  selectedRequisicionId,
  canManageProviders,
  currentUser,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedRequisicionId: Id<"requisiciones"> | null;
  canManageProviders: boolean;
  currentUser: { _id: Id<"users">; name: string } | null | undefined;
}) {
  const proveedores = useQuery(api.proveedores.getAll, open ? {} : "skip");
  const updateRequisicionProveedor = useMutation(api.requisiciones.update);
  const createProveedor = useMutation(api.proveedores.create);
  const updateProveedor = useMutation(api.proveedores.update);

  const [commonProviderFormOpen, setCommonProviderFormOpen] = useState(false);
  const [commonProviderForEdit, setCommonProviderForEdit] =
    useState<ProviderWithMeta | null>(null);
  const [providerMode, setProviderMode] = useState<"select" | "create">(
    "select",
  );
  const [selectedProviderId, setSelectedProviderId] = useState("");
  const [isSubmittingProvider, setIsSubmittingProvider] = useState(false);
  const [newProviderData, setNewProviderData] =
    useState<ProviderFormFields>(EMPTY_PROVIDER_FIELDS);
  const [providerSearchTerm, setProviderSearchTerm] = useState("");
  const [selectedProviderForView, setSelectedProviderForView] = useState<
    string | null
  >(null);
  const [isEditingProvider, setIsEditingProvider] = useState(false);
  const [editProviderData, setEditProviderData] =
    useState<ProviderFormFields>(EMPTY_PROVIDER_FIELDS);
  const [providerScrollElement, setProviderScrollElement] =
    useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setProviderMode("select");
      setSelectedProviderId("");
      setNewProviderData(EMPTY_PROVIDER_FIELDS);
    } else {
      setSelectedProviderForView(null);
      setIsEditingProvider(false);
      setProviderSearchTerm("");
    }
  }, [open, selectedRequisicionId]);

  const filteredProviders = useMemo(() => {
    if (!proveedores) return [];
    if (!providerSearchTerm) return proveedores;
    const searchLower = providerSearchTerm.toLowerCase();
    return proveedores.filter(
      (p) =>
        p.razon_social.toLowerCase().includes(searchLower) ||
        p.rfc?.toLowerCase().includes(searchLower) ||
        p.nombre_contacto?.toLowerCase().includes(searchLower),
    );
  }, [proveedores, providerSearchTerm]);

  const viewingProvider = useMemo(() => {
    if (!selectedProviderForView || !proveedores) return null;
    return proveedores.find((p) => p._id === selectedProviderForView) ?? null;
  }, [selectedProviderForView, proveedores]);

  const providerVirtualizer = useVirtualizer({
    count: filteredProviders.length,
    getScrollElement: () => providerScrollElement,
    estimateSize: () => 84,
    overscan: 6,
    initialRect: { width: 560, height: 300 },
  });

  const virtualProviders = providerVirtualizer.getVirtualItems();
  const useFallbackProviders =
    virtualProviders.length === 0 && filteredProviders.length > 0;
  const renderedProviderIndexes = useFallbackProviders
    ? filteredProviders.slice(0, 15).map((_, index) => index)
    : virtualProviders.map((item) => item.index);
  const paddingTop =
    !useFallbackProviders && virtualProviders.length > 0
      ? virtualProviders[0].start
      : 0;
  const paddingBottom =
    !useFallbackProviders && virtualProviders.length > 0
      ? providerVirtualizer.getTotalSize() -
        virtualProviders[virtualProviders.length - 1].end
      : 0;

  const assignProviderById = async (providerId: Id<"proveedores">) => {
    if (!selectedRequisicionId || !currentUser) return;
    await updateRequisicionProveedor({
      id: selectedRequisicionId,
      proveedor_id: providerId,
      changed_by_id: currentUser._id,
      changed_by_name: currentUser.name,
    });
  };

  const handleAssignProvider = async (overrideId?: string) => {
    const targetId = overrideId ?? selectedProviderId;
    if (!selectedRequisicionId || !targetId || !currentUser) return;
    setIsSubmittingProvider(true);
    try {
      await assignProviderById(targetId as Id<"proveedores">);
      toast.success("Proveedor asignado", {
        description: "El proveedor ha sido asignado a la requisición.",
      });
      onOpenChange(false);
    } catch (error) {
      console.error("Error assigning provider:", error);
      toast.error("Error al asignar proveedor");
    } finally {
      setIsSubmittingProvider(false);
    }
  };

  const handleCreateProvider = async () => {
    if (
      !canManageProviders ||
      !selectedRequisicionId ||
      !newProviderData.razon_social ||
      !currentUser
    ) {
      return;
    }
    setIsSubmittingProvider(true);
    try {
      const newProviderId = await createProveedor(newProviderData);
      await assignProviderById(newProviderId);
      toast.success("Proveedor creado y asignado", {
        description:
          "El nuevo proveedor ha sido creado y asignado a la requisición.",
      });
      onOpenChange(false);
    } catch (error) {
      console.error("Error creating provider:", error);
      toast.error("Error al crear proveedor");
    } finally {
      setIsSubmittingProvider(false);
    }
  };

  const openProviderView = useCallback(
    (providerId: string) => {
      const provider = proveedores?.find((p) => p._id === providerId);
      if (!provider) return;
      setSelectedProviderForView(providerId);
      setIsEditingProvider(false);
      setEditProviderData({
        razon_social: provider.razon_social,
        rfc: provider.rfc || "",
        direccion: provider.direccion || "",
        nombre_contacto: provider.nombre_contacto || "",
        telefono_contacto: provider.telefono_contacto || "",
        cuenta: provider.cuenta || "",
        clabe: provider.clabe || "",
        banco: provider.banco || "",
      });
    },
    [proveedores],
  );

  const handleCommonProviderSaved = async (providerId: Id<"proveedores">) => {
    if (commonProviderForEdit || !selectedRequisicionId || !currentUser) return;
    try {
      await assignProviderById(providerId);
      toast.success("Proveedor asignado a la requisición");
      onOpenChange(false);
    } catch (error) {
      toast.error("El proveedor se creó, pero no pudo asignarse", {
        description:
          error instanceof Error ? error.message : "Error inesperado",
      });
    }
  };

  const handleSaveProviderEdit = async () => {
    if (!selectedProviderForView || !canManageProviders) return;
    setIsSubmittingProvider(true);
    try {
      await updateProveedor({
        id: selectedProviderForView as Id<"proveedores">,
        ...editProviderData,
      });
      toast.success("Proveedor actualizado", {
        description: "Los datos del proveedor han sido actualizados.",
      });
      setIsEditingProvider(false);
    } catch (error) {
      console.error("Error updating provider:", error);
      toast.error("Error al actualizar proveedor");
    } finally {
      setIsSubmittingProvider(false);
    }
  };

  const handleOpenEditFromList = useCallback((provider: ProviderWithMeta) => {
    setCommonProviderForEdit(provider);
    setCommonProviderFormOpen(true);
  }, []);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className={cn(
            RESPONSIVE_DIALOG_CLASS_NAME,
            "max-w-2xl flex flex-col",
          )}
        >
          {selectedProviderForView && viewingProvider ? (
            <>
              <DialogHeader className="min-w-0 pr-10 text-left">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setSelectedProviderForView(null);
                      setIsEditingProvider(false);
                    }}
                    className="flex h-11 w-11 shrink-0 items-center justify-center hover:bg-muted rounded"
                    aria-label="Volver a proveedores"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <div>
                    <DialogTitle>
                      {isEditingProvider
                        ? "Editar Proveedor"
                        : "Detalles del Proveedor"}
                    </DialogTitle>
                    <DialogDescription>
                      {isEditingProvider
                        ? "Modifica los datos del proveedor"
                        : viewingProvider.razon_social}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              {isEditingProvider && canManageProviders ? (
                <div className="min-w-0 shrink-0 space-y-4">
                  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="edit-provider-razon-social">Razón Social *</Label>
                      <Input
                        id="edit-provider-razon-social"
                        value={editProviderData.razon_social}
                        onChange={(e) =>
                          setEditProviderData((prev) => ({
                            ...prev,
                            razon_social: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-provider-rfc">RFC</Label>
                      <Input
                        id="edit-provider-rfc"
                        value={editProviderData.rfc}
                        onChange={(e) =>
                          setEditProviderData((prev) => ({
                            ...prev,
                            rfc: e.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-provider-direccion">Dirección</Label>
                    <Input
                      id="edit-provider-direccion"
                      value={editProviderData.direccion}
                      onChange={(e) =>
                        setEditProviderData((prev) => ({
                          ...prev,
                          direccion: e.target.value,
                        }))
                      }
                    />
                  </div>
                  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="edit-provider-contacto">Contacto</Label>
                      <Input
                        id="edit-provider-contacto"
                        value={editProviderData.nombre_contacto}
                        onChange={(e) =>
                          setEditProviderData((prev) => ({
                            ...prev,
                            nombre_contacto: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-provider-telefono">Teléfono</Label>
                      <Input
                        id="edit-provider-telefono"
                        value={editProviderData.telefono_contacto}
                        onChange={(e) =>
                          setEditProviderData((prev) => ({
                            ...prev,
                            telefono_contacto: e.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>
                  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="space-y-2">
                      <Label htmlFor="edit-provider-banco">Banco</Label>
                      <Input
                        id="edit-provider-banco"
                        value={editProviderData.banco}
                        onChange={(e) =>
                          setEditProviderData((prev) => ({
                            ...prev,
                            banco: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-provider-cuenta">Cuenta</Label>
                      <Input
                        id="edit-provider-cuenta"
                        value={editProviderData.cuenta}
                        onChange={(e) =>
                          setEditProviderData((prev) => ({
                            ...prev,
                            cuenta: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-provider-clabe">CLABE</Label>
                      <Input
                        id="edit-provider-clabe"
                        value={editProviderData.clabe}
                        onChange={(e) =>
                          setEditProviderData((prev) => ({
                            ...prev,
                            clabe: e.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>
                  <div className="flex flex-col-reverse gap-2 pt-4 sm:flex-row sm:justify-end">
                    <Button
                      variant="outline"
                      onClick={() => setIsEditingProvider(false)}
                    >
                      Cancelar
                    </Button>
                    <Button
                      onClick={handleSaveProviderEdit}
                      disabled={
                        !editProviderData.razon_social || isSubmittingProvider
                      }
                    >
                      {isSubmittingProvider && (
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      )}
                      Guardar Cambios
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="min-w-0 shrink-0 space-y-4">
                  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <p className="text-xs font-medium leading-none text-muted-foreground">
                        Razón Social
                      </p>
                      <p>{viewingProvider.razon_social}</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-medium leading-none text-muted-foreground">
                        RFC
                      </p>
                      <p>{viewingProvider.rfc}</p>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-medium leading-none text-muted-foreground">
                      Dirección
                    </p>
                    <p>{viewingProvider.direccion || "No especificada"}</p>
                  </div>
                  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <p className="text-xs font-medium leading-none text-muted-foreground">
                        Contacto
                      </p>
                      <p>
                        {viewingProvider.nombre_contacto || "No especificado"}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-medium leading-none text-muted-foreground">
                        Teléfono
                      </p>
                      <p>
                        {viewingProvider.telefono_contacto || "No especificado"}
                      </p>
                    </div>
                  </div>
                  <div className="border-t pt-4">
                    <p className="text-xs font-medium leading-none text-muted-foreground block mb-2">
                      Información Bancaria
                    </p>
                    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-3">
                      <div className="space-y-1">
                        <p className="text-xs font-medium leading-none text-muted-foreground">
                          Banco
                        </p>
                        <p className="text-sm">
                          {viewingProvider.banco || "-"}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-medium leading-none text-muted-foreground">
                          Cuenta
                        </p>
                        <p className="text-sm">
                          {viewingProvider.cuenta || "-"}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-medium leading-none text-muted-foreground">
                          CLABE
                        </p>
                        <p className="text-sm">
                          {viewingProvider.clabe || "-"}
                        </p>
                      </div>
                    </div>
                  </div>
                  {viewingProvider.creator_name && (
                    <div className="border-t pt-4">
                      <p className="text-xs text-muted-foreground">
                        Creado por: {viewingProvider.creator_name}
                      </p>
                    </div>
                  )}
                  <div className="flex flex-col gap-2 pt-4 sm:flex-row sm:justify-between">
                    <div>
                      {canManageProviders && (
                        <Button
                          variant="outline"
                          onClick={() => {
                            setCommonProviderForEdit(viewingProvider);
                            setCommonProviderFormOpen(true);
                          }}
                        >
                          <Edit2 className="h-4 w-4 mr-2" />
                          Editar
                        </Button>
                      )}
                    </div>
                    <div className="flex flex-col-reverse gap-2 sm:flex-row">
                      <Button
                        variant="outline"
                        onClick={() => {
                          setSelectedProviderForView(null);
                          setIsEditingProvider(false);
                        }}
                      >
                        Volver
                      </Button>
                      <Button
                        onClick={() => {
                          setSelectedProviderId(viewingProvider._id);
                          void handleAssignProvider(viewingProvider._id);
                        }}
                        disabled={isSubmittingProvider}
                      >
                        {isSubmittingProvider && (
                          <Loader2 className="h-4 w-4 animate-spin mr-2" />
                        )}
                        Asignar este Proveedor
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <DialogHeader className="min-w-0 pr-10 text-left">
                <DialogTitle>Asignar Proveedor</DialogTitle>
                <DialogDescription>
                  {canManageProviders
                    ? "Selecciona un proveedor existente o crea uno nuevo."
                    : "Selecciona un proveedor existente."}
                </DialogDescription>
              </DialogHeader>

              <div className="flex flex-col gap-2 border-b border-border pb-4 sm:flex-row">
                <Button
                  variant={providerMode === "select" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setProviderMode("select")}
                  className="flex-1 rounded-none"
                >
                  <Building2 className="h-4 w-4 mr-2" />
                  Seleccionar existente
                </Button>
                {canManageProviders && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setCommonProviderForEdit(null);
                      setCommonProviderFormOpen(true);
                    }}
                    className="flex-1 rounded-none"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Crear nuevo
                  </Button>
                )}
              </div>

              {providerMode === "select" ? (
                <div className="min-w-0 shrink-0 space-y-4 flex flex-col">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Buscar por nombre, RFC o contacto..."
                      value={providerSearchTerm}
                      onChange={(e) => setProviderSearchTerm(e.target.value)}
                      className="pl-10"
                    />
                  </div>

                  <div
                    ref={setProviderScrollElement}
                    className="flex-1 overflow-y-auto border rounded-lg max-h-[300px]"
                  >
                    {filteredProviders.length === 0 ? (
                      <div className="p-8 text-center text-muted-foreground">
                        {providerSearchTerm
                          ? "No se encontraron proveedores"
                          : "No hay proveedores registrados"}
                      </div>
                    ) : (
                      <div
                        style={{
                          paddingTop: paddingTop > 0 ? paddingTop : undefined,
                          paddingBottom:
                            paddingBottom > 0 ? paddingBottom : undefined,
                        }}
                      >
                        {renderedProviderIndexes.map((index) => {
                          const proveedor = filteredProviders[index];
                          return (
                            <div
                              key={proveedor._id}
                              data-index={index}
                              ref={providerVirtualizer.measureElement}
                            >
                              <ProviderListRow
                                proveedor={proveedor}
                                isSelected={
                                  selectedProviderId === proveedor._id
                                }
                                canEdit={canManageProviders}
                                onSelect={setSelectedProviderId}
                                onView={openProviderView}
                                onEdit={handleOpenEditFromList}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col-reverse gap-2 pt-4 sm:flex-row sm:justify-end">
                    <Button
                      variant="outline"
                      onClick={() => onOpenChange(false)}
                    >
                      Cancelar
                    </Button>
                    <Button
                      onClick={() => void handleAssignProvider()}
                      disabled={!selectedProviderId || isSubmittingProvider}
                    >
                      {isSubmittingProvider && (
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      )}
                      Asignar
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="new-provider-razon-social">Razón Social *</Label>
                      <Input
                        id="new-provider-razon-social"
                        value={newProviderData.razon_social}
                        onChange={(e) =>
                          setNewProviderData((prev) => ({
                            ...prev,
                            razon_social: e.target.value,
                          }))
                        }
                        placeholder="Nombre de la empresa"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="new-provider-rfc">RFC</Label>
                      <Input
                        id="new-provider-rfc"
                        value={newProviderData.rfc}
                        onChange={(e) =>
                          setNewProviderData((prev) => ({
                            ...prev,
                            rfc: e.target.value,
                          }))
                        }
                        placeholder="RFC"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="new-provider-direccion">Dirección</Label>
                    <Input
                      id="new-provider-direccion"
                      value={newProviderData.direccion}
                      onChange={(e) =>
                        setNewProviderData((prev) => ({
                          ...prev,
                          direccion: e.target.value,
                        }))
                      }
                      placeholder="Dirección"
                    />
                  </div>
                  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="new-provider-contacto">Contacto</Label>
                      <Input
                        id="new-provider-contacto"
                        value={newProviderData.nombre_contacto}
                        onChange={(e) =>
                          setNewProviderData((prev) => ({
                            ...prev,
                            nombre_contacto: e.target.value,
                          }))
                        }
                        placeholder="Nombre del contacto"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="new-provider-telefono">Teléfono</Label>
                      <Input
                        id="new-provider-telefono"
                        value={newProviderData.telefono_contacto}
                        onChange={(e) =>
                          setNewProviderData((prev) => ({
                            ...prev,
                            telefono_contacto: e.target.value,
                          }))
                        }
                        placeholder="Teléfono"
                      />
                    </div>
                  </div>
                  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="space-y-2">
                      <Label htmlFor="new-provider-banco">Banco</Label>
                      <Input
                        id="new-provider-banco"
                        value={newProviderData.banco}
                        onChange={(e) =>
                          setNewProviderData((prev) => ({
                            ...prev,
                            banco: e.target.value,
                          }))
                        }
                        placeholder="Banco"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="new-provider-cuenta">Cuenta</Label>
                      <Input
                        id="new-provider-cuenta"
                        value={newProviderData.cuenta}
                        onChange={(e) =>
                          setNewProviderData((prev) => ({
                            ...prev,
                            cuenta: e.target.value,
                          }))
                        }
                        placeholder="No. Cuenta"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="new-provider-clabe">CLABE</Label>
                      <Input
                        id="new-provider-clabe"
                        value={newProviderData.clabe}
                        onChange={(e) =>
                          setNewProviderData((prev) => ({
                            ...prev,
                            clabe: e.target.value,
                          }))
                        }
                        placeholder="CLABE"
                      />
                    </div>
                  </div>
                  <div className="flex flex-col-reverse gap-2 pt-4 sm:flex-row sm:justify-end">
                    <Button
                      variant="outline"
                      onClick={() => onOpenChange(false)}
                    >
                      Cancelar
                    </Button>
                    <Button
                      onClick={() => void handleCreateProvider()}
                      disabled={
                        !newProviderData.razon_social || isSubmittingProvider
                      }
                    >
                      {isSubmittingProvider && (
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      )}
                      Crear y Asignar
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      <ProviderFormDialog
        open={commonProviderFormOpen}
        onOpenChange={(nextOpen) => {
          setCommonProviderFormOpen(nextOpen);
          if (!nextOpen) setCommonProviderForEdit(null);
        }}
        provider={commonProviderForEdit}
        onSaved={handleCommonProviderSaved}
      />
    </>
  );
}
