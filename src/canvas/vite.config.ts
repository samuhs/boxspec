import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "../../dist/canvas",
    emptyOutDir: true,
    // Every file apart, so that the page works under a policy that forbids inline content.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    // React Flow brings a file with a directive that means nothing here.
    rolldownOptions: { checks: { moduleLevelDirective: false } },
    // The server is on the same computer, so the size of the file does not matter.
    chunkSizeWarningLimit: 2000,
  },
});
