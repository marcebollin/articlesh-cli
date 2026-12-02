import { defineConfig } from "tsup";

export default defineConfig({
	entry: ["src/index.ts", "src/cli.ts"],
	format: ["esm"],
	dts: {
		// The published CLI includes these types without the private workspace package.
		compilerOptions: { paths: { "@articlesh/contracts": ["../contracts/src/index.ts"] } },
	},
	clean: true,
	sourcemap: true,
	splitting: false,
	noExternal: ["@articlesh/contracts"],
});
