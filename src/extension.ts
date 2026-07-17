import * as vscode from 'vscode';
import {
	findNodeAtOffset,
	parseTree,
	type Node as JsonNode,
} from 'jsonc-parser';

const virtualDocumentScheme = 'peek-unescaped-json';

const commandId = 'peek-unescaped-json.peek';
const showUnescapeButtonSetting = 'peek-unescaped-json.showUnescapeButton';
const jsonLanguages = ['json', 'jsonc', 'jsonl'];

type JsonStringValueNode = JsonNode & {
	type: 'string';
	value: string;
};


class UnescapedJsonContentProvider
	implements vscode.TextDocumentContentProvider
{
	private readonly contents = new Map<string, string>();
	private nextDocumentId = 0;

	createDocument(content: string, name: string): vscode.Uri {
		const documentId = this.nextDocumentId++;
		const uri = vscode.Uri.from({
			scheme: virtualDocumentScheme,

			// The query keeps documents for identically named properties distinct.
			path: `/${name}`,
			query: `id=${documentId}`,
		});

		this.contents.set(uri.toString(), content);

		return uri;
	}
	

	deleteDocument(uri: vscode.Uri) {
		this.contents.delete(uri.toString());
	}

	provideTextDocumentContent(uri: vscode.Uri, token: vscode.CancellationToken): vscode.ProviderResult<string> {
		return this.contents.get(uri.toString()) ?? '';	
	}
	
}

class UnescapeCodeLensProvider implements vscode.CodeLensProvider, vscode.Disposable {
	private readonly onDidChangeCodeLensesEmitter = new vscode.EventEmitter<void>();
	readonly onDidChangeCodeLenses = this.onDidChangeCodeLensesEmitter.event;

	provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
		return createUnescapeCodeLenses(document);
	}

	refresh(): void {
		this.onDidChangeCodeLensesEmitter.fire();
	}

	dispose(): void {
		this.onDidChangeCodeLensesEmitter.dispose();
	}
}
export function activate(context: vscode.ExtensionContext) {
	const contentProvider = new UnescapedJsonContentProvider();
	const codeLensProvider = new UnescapeCodeLensProvider();

	context.subscriptions.push(
		vscode.workspace.registerTextDocumentContentProvider(
			virtualDocumentScheme,
			contentProvider,
		),
	);
	context.subscriptions.push(
		codeLensProvider,
		vscode.languages.registerCodeLensProvider(
			jsonLanguages,
			codeLensProvider,
		),
		vscode.workspace.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration(showUnescapeButtonSetting)) {
				codeLensProvider.refresh();
			}
		}),
	);

	context.subscriptions.push(
		vscode.workspace.onDidCloseTextDocument(document => {
			if (document.uri.scheme === virtualDocumentScheme) {
				contentProvider.deleteDocument(document.uri);
			}
		}),
	);



	const disposable = vscode.commands.registerCommand(
		commandId,
		async (documentUri?: vscode.Uri, position?: vscode.Position) => {
			if (documentUri && position) {
				const document = await vscode.workspace.openTextDocument(documentUri);
				const editor = await vscode.window.showTextDocument(document);
				editor.selection = new vscode.Selection(position, position);
			}
			await peekUnescapedJson(contentProvider);
		});


	context.subscriptions.push(disposable);
}

async function peekUnescapedJson(contentProvider: UnescapedJsonContentProvider) {
	const editor = vscode.window.activeTextEditor;
	if (!editor) {
		void vscode.window.showInformationMessage('No active editor');
		return;
	}

	const document = editor.document;

	if (
		document.languageId !== 'json' &&
		document.languageId !== 'jsonc' &&
		document.languageId !== 'jsonl'
	) {
		void vscode.window.showWarningMessage(
			'Current document is not JSON.',
		);
		return;
	}

	const source = document.getText();

	const root = parseTree(source, undefined, {
		disallowComments: false,
		allowTrailingComma: true
	});

	if (!root) {
		void vscode.window.showWarningMessage(
			'Could not parse JSON document.',
		);
		return;
	}

	const activeOffset = document.offsetAt(
		editor.selection.active
	);

	const node = findNodeAtOffset(root, activeOffset, true);

	if (!isStringValueNode(node)) {
		void vscode.window.showInformationMessage(
			'Cursor is not inside a JSON string value.',
		);
		return;
	}

	const unescaped = node.value;
	
	let embeddedValue: unknown;

	try {
		embeddedValue = JSON.parse(unescaped);
	} catch {
		void vscode.window.showInformationMessage(
			'String does not contain valid JSON.',
		);
		return;
	}

	if (
		embeddedValue === null ||
		typeof embeddedValue !== 'object'
	) {
		void vscode.window.showInformationMessage(
			'Embedded JSON is not an object or array.',
		);
		return;
	}

	const formatted = JSON.stringify(
		embeddedValue,
		null,
		2,
	);


	const propertyName = getPropertyName(node);
	const virtualUri = contentProvider.createDocument(
		formatted,
		propertyName ?? `unescaped-${Date.now()}`,
	);

	const virtualDocument = await vscode.workspace.openTextDocument(virtualUri);
	await vscode.languages.setTextDocumentLanguage(virtualDocument, 'json');
	
	const targetLocation = new vscode.Location(
		virtualUri,
		new vscode.Position(0, 0),
	);


	void vscode.window.showInformationMessage(formatted);
	
	await vscode.commands.executeCommand(
		'editor.action.peekLocations',
		document.uri,
		editor.selection.active,
		[targetLocation],
		'peek',
	);
}

// Checks if this node is value, not a property key.
function isStringValueNode(
	node: JsonNode | undefined,
): node is JsonNode & {
	type: 'string';
	value: string;
} {
	if (
		node?.type !== 'string' ||
		typeof node.value !== 'string'
	) {
		return false;
	}

	const isPropertyKey =
		node.parent?.type === 'property' &&
		node.parent.children?.[0] === node;

	return !isPropertyKey;
}
function isJsonDocument(document: vscode.TextDocument): boolean {
	return jsonLanguages.includes(document.languageId);
}

function showUnescapeButton(document: vscode.TextDocument): boolean {
	return vscode.workspace.getConfiguration(
		'peek-unescaped-json',
		document.uri,
	).get<boolean>('showUnescapeButton', true);
}
function getPropertyName(node: JsonStringValueNode): string | undefined {
	const propertyNameNode = node.parent?.type === 'property'
		? node.parent.children?.[0]
		: undefined;

	return propertyNameNode?.type === 'string' &&
		typeof propertyNameNode.value === 'string'
		? propertyNameNode.value
		: undefined;
}
function containsUnescapedJsonContainer(node: JsonStringValueNode): boolean {
	try {
		const embeddedValue = JSON.parse(node.value);
		return embeddedValue !== null && typeof embeddedValue === 'object';
	} catch {
		return false;
	}
}

function visitJsonNodes(node: JsonNode, visit: (node: JsonNode) => void): void {
	visit(node);
	node.children?.forEach(child => visitJsonNodes(child, visit));
}
export function createUnescapeCodeLenses(
	document: vscode.TextDocument,
): vscode.CodeLens[] {
	if (!isJsonDocument(document) || !showUnescapeButton(document)) {
		return [];
	}

	const root = parseTree(document.getText(), undefined, {
		disallowComments: false,
		allowTrailingComma: true,
	});

	if (!root) {
		return [];
	}

	const lenses: vscode.CodeLens[] = [];
	visitJsonNodes(root, node => {
		if (!isStringValueNode(node) || !containsUnescapedJsonContainer(node)) {
			return;
		}

		if (getPropertyName(node) === undefined) {
			return;
		}

		const position = document.positionAt(node.parent!.offset);
		lenses.push(new vscode.CodeLens(
			new vscode.Range(position, position),
			{
				title: 'Peek unescaped',
				command: commandId,
				arguments: [document.uri, document.positionAt(node.offset)],
			},
		));
	});
	return lenses;
}



export function deactivate() {}
