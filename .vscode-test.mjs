import { defineConfig } from '@vscode/test-cli';

const vscodeExecutablePath = process.env.VSCODE_TEST_EXECUTABLE;

if (!vscodeExecutablePath) {
	throw new Error('Run tests with `nix develop -c npm test`.');
}

export default defineConfig({
	files: 'out/test/**/*.test.js',
	useInstallation: {
		fromPath: vscodeExecutablePath,
	},
});
