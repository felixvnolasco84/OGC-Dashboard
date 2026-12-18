import { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  children: ReactNode;
  modalName?: string;
  onClose?: () => void;
  active?: boolean;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * ErrorBoundary intended to wrap modal components so that a rendering
 * error inside a single modal does NOT crash the entire application
 * (which would otherwise leave the user with a black screen).
 *
 * It also logs diagnostic information to the console so the underlying
 * issue can be identified.
 */
export class ModalErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(
      `[ModalErrorBoundary] Error in ${this.props.modalName || "modal"}:`,
      error,
      errorInfo
    );
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.active === false && this.props.active === true) {
      this.setState({ hasError: false, error: null });
    }
  }

  handleDismiss = () => {
    this.setState({ hasError: false, error: null });
    this.props.onClose?.();
  };

  render() {
    if (this.state.hasError) {
      if (this.props.active === false) return null;
      return (
        <div
          data-square-modal=""
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="modal-error-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/50 p-4"
        >
          <div className="w-full max-w-md border border-border bg-card p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="shrink-0">
                <AlertTriangle className="h-6 w-6 text-destructive" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 id="modal-error-title" className="text-lg font-semibold text-foreground">
                  Ocurrió un error inesperado
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  No fue posible mostrar este formulario. Por favor cierra esta
                  ventana e inténtalo de nuevo. Si el problema persiste,
                  contacta al equipo de soporte con los siguientes detalles:
                </p>
                <pre className="mt-3 max-h-48 overflow-auto border border-border bg-background p-3 text-xs text-destructive whitespace-pre-wrap break-words">
                  {this.state.error?.message || "Error desconocido"}
                </pre>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="iconSm"
                onClick={this.handleDismiss}
                aria-label="Cerrar"
              >
                <X className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              </Button>
            </div>
            <div className="mt-6 flex justify-end">
              <Button
                type="button"
                variant="inverse"
                onClick={this.handleDismiss}
              >
                Cerrar
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ModalErrorBoundary;
