import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";

const local = (name) => fileURLToPath(new URL(name, import.meta.url));

export default {
  root: local("../../"),
  plugins: [react()],
  define: {
    "import.meta.env.VITE_CONVEX_URL": JSON.stringify("http://127.0.0.1"),
    "import.meta.env.VITE_CLERK_PUBLISHABLE_KEY": JSON.stringify("fixture"),
    "import.meta.env.VITE_BITACORA_OFFLINE_ENABLED": JSON.stringify("false"),
    "import.meta.env.VITE_OGC_WORKSPACES_ENABLED": JSON.stringify("true"),
  },
  resolve: {
    alias: {
      "@": local("../../src"),
      "@clerk/clerk-react": local("./clerk-stub.tsx"),
      "convex/react": local("./convex-stub.ts"),
      "convex/react-clerk": local("./provider-stub.ts"),
      "virtual:pwa-register/react": local("./pwa-stub.ts"),
    },
  },
};
