import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

const moduleLoadError = /^(failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload CSS for)/i;

interface RouteErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  onNavigateHome?: () => void;
  fallback?: ReactNode;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * ErrorBoundary para rutas de la aplicación que evita pantallas en blanco ante
 * fallos de renderizado o carga de chunks y permite reintentar o volver al inicio.
 */
export class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  constructor(props: RouteErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("[RouteErrorBoundary] Error de ruta:", error, errorInfo);
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  handleReload = () => {
    window.location.reload();
  };

  handleGoHome = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onNavigateHome) {
      this.props.onNavigateHome();
    } else {
      window.location.assign("/");
    }
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback !== undefined) return this.props.fallback;
      const errorMessage = this.state.error?.message;
      const needsReload = moduleLoadError.test(errorMessage ?? "");

      return (
        <div
          role="alert"
          className="flex min-h-[70vh] flex-col items-center justify-center bg-card px-6 py-12 text-center"
        >
          <div className="w-full max-w-md border border-border bg-background p-6 text-left">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-destructive" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h1 className="text-lg font-medium text-foreground">
                  No se pudo mostrar esta vista
                </h1>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  {needsReload
                    ? "No se pudieron descargar los archivos de esta vista. Recarga la página para volver a intentarlo."
                    : "Ocurrió un error inesperado al cargar esta ruta. Puedes reintentar o volver al inicio."}
                </p>
                {errorMessage && (
                  <pre className="mt-3 max-h-32 overflow-auto border border-border bg-card p-3 text-xs text-destructive whitespace-pre-wrap break-words">
                    {errorMessage}
                  </pre>
                )}
              </div>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={this.handleGoHome}>
                Ir al inicio
              </Button>
              <Button type="button" onClick={needsReload ? this.handleReload : this.handleRetry}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                {needsReload ? "Recargar página" : "Reintentar"}
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default RouteErrorBoundary;
