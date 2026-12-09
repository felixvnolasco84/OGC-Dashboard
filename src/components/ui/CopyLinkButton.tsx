import { useEffect, useState } from "react";
import { Check, Link2 } from "lucide-react";
import { toast } from "sonner";
import { Button, type ButtonProps } from "@/components/ui/button";
import { toAbsoluteAppUrl } from "@/lib/deepLinks";
import { cn } from "@/lib/utils";

type CopyLinkButtonProps = {
  path?: string;
  label?: string;
  toastMessage?: string;
  iconOnly?: boolean;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  className?: string;
  disabled?: boolean;
};

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }

  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "true");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);
  textarea.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return copied;
}

export function CopyLinkButton({
  path,
  label = "Copiar enlace",
  toastMessage = "Enlace copiado",
  iconOnly = false,
  variant = "outline",
  size = iconOnly ? "actionIcon" : "action",
  className,
  disabled,
}: CopyLinkButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  const handleCopy = async () => {
    const targetUrl = path
      ? toAbsoluteAppUrl(path)
      : typeof window !== "undefined"
        ? window.location.href
        : "";
    if (!targetUrl) {
      toast.error("No se pudo construir el enlace");
      return;
    }

    const ok = await copyTextToClipboard(targetUrl);
    if (!ok) {
      toast.error("No se pudo copiar el enlace");
      return;
    }

    setCopied(true);
    toast.success(toastMessage);
  };

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={disabled}
      onClick={() => void handleCopy()}
      data-viewer-readonly-allow="true"
      aria-label={label}
      title={label}
      className={cn(className)}
    >
      {copied ? (
        <Check className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Link2 className="h-4 w-4" aria-hidden="true" />
      )}
      {!iconOnly && <span>{copied ? "Copiado" : label}</span>}
    </Button>
  );
}
