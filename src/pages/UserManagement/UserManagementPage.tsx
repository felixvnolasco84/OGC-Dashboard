import { useQuery, useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Loader2, Shield, User, Eye, DollarSign, UserPlus, Trash2, Package } from "lucide-react";
import { Id } from "../../../convex/_generated/dataModel";
import WhatsappContactSettings from "@/components/Whatsapp/WhatsappContactSettings";
import { PageHeader } from "@/components/ui/page-header";
import { PageSkeleton } from "@/components/ui/page-skeleton";

export default function UserManagementPage() {
  const users = useQuery(api.users.getAllUsers);
  const adminUser = useQuery(api.users.getCurrentUser);
  const desarrollos = useQuery(api.desarrollos.getAll);
  const updatePermissions = useMutation(api.users.updateUserPermissions);
  const removeUser = useMutation(api.users.removeUser);

  const [selectedUser, setSelectedUser] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState<string>("viewer");
  const [canUploadControlDocuments, setCanUploadControlDocuments] = useState(false);
  const [selectedDesarrollos, setSelectedDesarrollos] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const selectedUserRecord = users?.find((u) => u._id === selectedUser);
  const isSelectedAdminUser = adminUser?._id === selectedUser;
  const canConfigureControlUpload = selectedRole === "user" || selectedRole === "viewer";

  // Update form when user selection changes
  const handleUserSelect = (userId: string) => {
    setSelectedUser(userId);
    const user = users?.find((u) => u._id === userId);
    if (user) {
      setSelectedRole(user.role);
      setCanUploadControlDocuments(user.can_upload_control_documents === true);
      setSelectedDesarrollos(new Set(user.allowed_desarrollos));
    }
  };

  const handleDesarrolloToggle = (desarrolloId: string) => {
    const newSet = new Set(selectedDesarrollos);
    if (newSet.has(desarrolloId)) {
      newSet.delete(desarrolloId);
    } else {
      newSet.add(desarrolloId);
    }
    setSelectedDesarrollos(newSet);
  };

  const handleSave = async () => {
    if (!selectedUser) {
      toast.error("Por favor selecciona un usuario");
      return;
    }

    setIsSaving(true);
    try {
      await updatePermissions({
        userId: selectedUser as Id<"users">,
        role: selectedRole,
        allowed_desarrollos: Array.from(selectedDesarrollos) as Id<"desarrollos">[],
        can_upload_control_documents: canConfigureControlUpload && canUploadControlDocuments,
      });

      toast.success("Permisos actualizados correctamente");
    } catch (error) {
      console.error("Error updating permissions:", error);
      toast.error("Error al actualizar permisos");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveUser = async () => {
    if (!selectedUser) {
      toast.error("Por favor selecciona un usuario");
      return;
    }

    setIsDeleting(true);
    try {
      await removeUser({
        userId: selectedUser as Id<"users">,
      });

      setSelectedUser(null);
      setSelectedRole("viewer");
      setSelectedDesarrollos(new Set());
      toast.success("Usuario quitado correctamente");
    } catch (error) {
      console.error("Error removing user:", error);
      toast.error(
        error instanceof Error ? error.message : "Error al quitar usuario"
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const getRoleIcon = (role: string) => {
    switch (role) {
      case "admin":
        return <Shield className="h-4 w-4 text-primary" aria-hidden="true" />;
      case "user":
        return <User className="h-4 w-4 text-info" aria-hidden="true" />;
      case "viewer":
        return <Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
      case "contratista":
        return <User className="h-4 w-4 text-warning" aria-hidden="true" />;
      case "finance":
        return <DollarSign className="h-4 w-4 text-success" aria-hidden="true" />;
      case "almacenista":
        return <Package className="h-4 w-4 text-warning" aria-hidden="true" />;
      default:
        return null;
    }
  };

  if (!users || !desarrollos) {
    return <PageSkeleton variant="cards" label="Cargando usuarios..." className="max-w-7xl mx-auto" />;
  }

  return (
    <div className="bg-card min-h-screen">
      <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
        <PageHeader
          className="mb-8"
          title="Gestión de Usuarios"
          description="Administra roles y permisos de acceso a proyectos"
          actions={
            <Button asChild size="action">
              <Link to="/usuarios/nuevo">
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Agregar Usuario
              </Link>
            </Button>
          }
        />

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* User List */}
          <Card className="lg:col-span-1">
            <CardHeader>
              <CardTitle>Usuarios ({users.length})</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {users.map((user) => (
                  <button
                    key={user._id}
                    type="button"
                    onClick={() => handleUserSelect(user._id)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      selectedUser === user._id
                        ? "border-info bg-info-muted"
                        : "border-border hover:border-border-strong"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">
                          {user.name}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {user.email}
                        </p>
                      </div>
                      <div className="ml-2">{getRoleIcon(user.role)}</div>
                    </div>
                    <div className="mt-1">
                      <span className="text-xs text-muted-foreground">
                        {user.invitation_status === "pending" && "Invitación pendiente · "}
                        {user.invitation_status === "revoked" ? "Acceso revocado"
                          : user.role === "admin" ? "Acceso de administrador"
                          : user.allowed_desarrollos.length === 0 ? "Sin proyectos asignados"
                          : `${user.allowed_desarrollos.length} proyecto(s)`}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Permission Editor */}
          <Card className="lg:col-span-2">
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <CardTitle>
                  {selectedUserRecord ? `Editar: ${selectedUserRecord.name}` : "Selecciona un usuario"}
                </CardTitle>
                {selectedUserRecord && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={isDeleting || isSelectedAdminUser}
                        className="gap-2"
                      >
                        {isDeleting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                        Quitar usuario
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Quitar usuario</AlertDialogTitle>
                        <AlertDialogDescription>
                          Esta acción quitará a {selectedUserRecord.name} de la lista de usuarios y revocará sus permisos guardados en el dashboard. No se puede deshacer.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel disabled={isDeleting}>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={handleRemoveUser}
                          disabled={isDeleting}
                          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                          {isDeleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                          Quitar
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
              {isSelectedAdminUser && (
                <p className="text-xs font-normal text-muted-foreground">
                  No puedes quitar tu propio usuario desde esta pantalla.
                </p>
              )}
            </CardHeader>
            <CardContent>
              {!selectedUserRecord ? (
                <div className="text-center py-12 text-muted-foreground">
                  Selecciona un usuario de la lista para editar sus permisos
                </div>
              ) : (
                <div className="space-y-6">
                  <WhatsappContactSettings key={selectedUserRecord._id} user={selectedUserRecord} />
                  {/* Role Selection */}
                  <div className="space-y-2">
                    <Label htmlFor="role">Rol</Label>
                    <Select value={selectedRole} onValueChange={setSelectedRole}>
                      <SelectTrigger id="role">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="admin">
                          <div className="flex items-center gap-2">
                            <Shield className="h-4 w-4 text-primary" aria-hidden="true" />
                            Administrador (acceso completo)
                          </div>
                        </SelectItem>
                        <SelectItem value="user">
                          <div className="flex items-center gap-2">
                            <User className="h-4 w-4 text-info" aria-hidden="true" />
                            Usuario (proyectos asignados)
                          </div>
                        </SelectItem>
                        <SelectItem value="contratista">
                          <div className="flex items-center gap-2">
                            <User className="h-4 w-4 text-warning" aria-hidden="true" />
                            Contratista (bitácora, requisiciones y programa de obra)
                          </div>
                        </SelectItem>
                        <SelectItem value="finance">
                          <div className="flex items-center gap-2">
                            <DollarSign className="h-4 w-4 text-success" aria-hidden="true" />
                            Finanzas (solo requisiciones)
                          </div>
                        </SelectItem>
                        <SelectItem value="almacenista">
                          <div className="flex items-center gap-2">
                            <Package className="h-4 w-4 text-warning" aria-hidden="true" />
                            Almacenista (requisiciones y notas de remisión)
                          </div>
                        </SelectItem>
                        <SelectItem value="viewer">
                          <div className="flex items-center gap-2">
                            <Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            Visualizador (solo lectura)
                          </div>
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    {selectedRole === "admin" && (
                      <p className="text-xs text-muted-foreground">
                        Los administradores gestionan usuarios y proyectos dentro de su organización
                      </p>
                    )}
                    {selectedRole === "contratista" && (
                      <p className="text-xs text-muted-foreground">
                        Los contratistas tienen acceso a la bitácora y requisiciones en los proyectos asignados
                      </p>
                    )}
                    {selectedRole === "finance" && (
                      <p className="text-xs text-muted-foreground">
                        El rol de finanzas solo puede ver requisiciones y cambiar estados a Pagado o Cancelado
                      </p>
                    )}
                    {selectedRole === "almacenista" && (
                      <p className="text-xs text-muted-foreground">
                        Recibe avisos de pago y puede agregar fotos de notas de remisión a requisiciones pagadas de sus proyectos.
                      </p>
                    )}
                  </div>

                  {canConfigureControlUpload && (
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="upload-control-documents"
                        checked={canUploadControlDocuments}
                        onCheckedChange={(checked) => setCanUploadControlDocuments(checked === true)}
                      />
                      <Label htmlFor="upload-control-documents">Subir documentos en Control</Label>
                    </div>
                  )}

                  {/* Project Access - Show for user, contratista, and viewer roles */}
                  {selectedRole !== "admin" && (
                    <div className="space-y-2">
                      <p className="text-sm font-medium leading-none">Proyectos con acceso</p>
                      <div className="border rounded-lg p-4 max-h-80 overflow-y-auto space-y-3">
                        {desarrollos.length === 0 ? (
                          <p className="text-sm text-muted-foreground">No hay proyectos disponibles</p>
                        ) : (
                          desarrollos.map((desarrollo) => (
                            <div key={desarrollo._id} className="flex items-center space-x-2">
                              <Checkbox
                                id={desarrollo._id}
                                checked={selectedDesarrollos.has(desarrollo._id)}
                                onCheckedChange={() => handleDesarrolloToggle(desarrollo._id)}
                              />
                              <label
                                htmlFor={desarrollo._id}
                                className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 cursor-pointer"
                              >
                                {desarrollo.nombre}
                              </label>
                            </div>
                          ))
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Selecciona los proyectos a los que este usuario puede acceder
                      </p>
                    </div>
                  )}

                  {/* Save Button */}
                  <div className="flex justify-end pt-4 border-t">
                    <Button onClick={handleSave} disabled={isSaving}>
                      {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      Guardar Cambios
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
