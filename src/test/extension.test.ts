import * as assert from 'assert';

// You can import and use all API from the 'vscode' module
// as well as import your extension to test it
import * as vscode from 'vscode';
import { createUnescapeCodeLenses } from '../extension';
// import * as myExtension from '../../extension';

suite('Extension Test Suite', () => {
	test('provides Peek unescaped only for embedded JSON objects and arrays', async () => {
		const document = await vscode.workspace.openTextDocument({
			content: '{"payload":"{\\"value\\":true}","items":"[1,2]","text":"plain","number":"1","broken":"{"}',
			language: 'json',
		});
		const lenses = createUnescapeCodeLenses(document);

		assert.deepStrictEqual(lenses.map(lens => lens.command?.title), ['Peek unescaped', 'Peek unescaped']);
		assert.deepStrictEqual(lenses.map(lens => lens.command?.command), [
			'peek-unescaped-json.peek',
			'peek-unescaped-json.peek',
		]);
	});

	test('hides Peek unescaped CodeLens when the setting is disabled', async () => {
		const document = await vscode.workspace.openTextDocument({
			content: '{"payload":"{}"}',
			language: 'json',
		});
		const configuration = vscode.workspace.getConfiguration('peek-unescaped-json', document.uri);
		await configuration.update('showUnescapeButton', false, vscode.ConfigurationTarget.Global);

		try {
			assert.deepStrictEqual(createUnescapeCodeLenses(document), []);
		} finally {
			await configuration.update('showUnescapeButton', undefined, vscode.ConfigurationTarget.Global);
		}
	});

	test('uses the property name and JSON language for the Peek document', async () => {
		const source = '{"payload":"{\\"value\\":true}"}';
		const document = await vscode.workspace.openTextDocument({
			content: source,
			language: 'json',
		});
		const editor = await vscode.window.showTextDocument(document);
		const position = document.positionAt(source.indexOf('{\\"value'));
		editor.selection = new vscode.Selection(position, position);

		await vscode.commands.executeCommand('peek-unescaped-json.peek');

		const virtualDocument = vscode.workspace.textDocuments.find(
			candidate => candidate.uri.scheme === 'peek-unescaped-json',
		);
		assert.ok(virtualDocument);
		assert.strictEqual(virtualDocument.uri.path, '/payload');
		assert.strictEqual(virtualDocument.languageId, 'json');
		assert.strictEqual(virtualDocument.getText(), '{\n  "value": true\n}');
	});
});
