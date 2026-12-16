import { defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "signet",
		compatibilityDate: "2026-12-01",
		compatibilityFlags: [
			"nodejs_compat",
		],
		entrypoint: "@tanstack/react-start/server-entry",
	},
});
