import type { ReactNode } from "react";

export const ClerkProvider = ({ children }: { children: ReactNode }) => children;
export const SignInButton = ({ children }: { children: ReactNode }) => children;
export const SignUpButton = SignInButton;
export const UserButton = () => null;
export const useClerk = () => ({ signOut: async () => {} });

export function useAuth() {
  const isSignedIn = !/^\/(sign-in|sign-up|accept-invitation)(\/|$)/.test(location.pathname);
  return { isLoaded: true, isSignedIn, userId: isSignedIn ? "fixture-clerk" : null, getToken: async () => null };
}

export function useUser() {
  const { isSignedIn } = useAuth();
  return { isLoaded: true, isSignedIn, user: isSignedIn ? {
    id: "fixture-clerk", firstName: "Verónica", fullName: "Verónica de prueba",
    primaryEmailAddress: { emailAddress: "veronica@example.test" },
  } : null };
}

export const useSignIn = () => ({ isLoaded: true });
const signUp = {
  create: async () => ({ status: "missing_requirements", missingFields: ["first_name", "last_name", "password"] }),
};
export const useSignUp = () => ({ isLoaded: true, signUp });

function ClerkPlaceholder({ title }: { title: string }) {
  return <div className="w-full border border-border bg-card p-4">
    <h2>{title}</h2>
    <p>Componente de Clerk simulado</p>
  </div>;
}

export const SignIn = () => <ClerkPlaceholder title="Inicio de sesión" />;
export const SignUp = () => <ClerkPlaceholder title="Registro" />;
