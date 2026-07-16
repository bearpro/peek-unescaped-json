import * as vscode from 'vscode';
import {
	findNodeAtOffset,
	parseTree,
	type Node as JsonNode,
} from 'jsonc-parser';

const virtualDocumentScheme = 'peek-unescaped-json';

class UnescapedJsonContentProvider
	implements vscode.TextDocumentContentProvider
{
	private readonly contents = new Map<string, string>();
	private nextDocumentId = 0;

	createDocument(content: string): vscode.Uri {
		const uri = vscode.Uri.from({
			scheme: virtualDocumentScheme,

			// Расширение .json нужно для JSON syntax highlighting.
			path: `/unescaped-${Date.now()}-${this.nextDocumentId++}.json`,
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

export function activate(context: vscode.ExtensionContext) {
	const contentProvider = new UnescapedJsonContentProvider();

	context.subscriptions.push(
		vscode.workspace.registerTextDocumentContentProvider(
			virtualDocumentScheme,
			contentProvider,
		),
	);

	context.subscriptions.push(
		vscode.workspace.onDidCloseTextDocument(document => {
			if (document.uri.scheme === virtualDocumentScheme) {
				contentProvider.deleteDocument(document.uri);
			}
		}),
	);



	const disposable = vscode.commands.registerCommand(
		'peek-unescaped-json.peek', 
		() => peekUnescapedJson(contentProvider));

	context.subscriptions.push(disposable);
}

async function peekUnescapedJson(contentProvider: UnescapedJsonContentProvider) {
	const editor = vscode.window.activeTextEditor!;
	if (!editor) {
		void vscode.window.showInformationMessage("No active editor");
	}

	const document = editor!.document;
	if (!document) {
		void vscode.window.showWarningMessage("No document in editor");
	}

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


	const virtualUri =
		contentProvider.createDocument(formatted);

	await vscode.workspace.openTextDocument(virtualUri);
	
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


export function deactivate() {}
