import * as path from "node:path";
import * as vscode from "vscode";
import { ChangedFile, Changes, Recorder } from "./recorder";

const SCHEME = "agent-diff";
const SETTLE_MS = 150;

interface Place {
    file: string;
    line: number;
}

// Loads snapshots for the left side of a diff
export function registerSnapshots(recorder: Recorder): vscode.Disposable {
    return vscode.workspace.registerTextDocumentContentProvider(SCHEME, {
        provideTextDocumentContent(uri) {
            const { snapshot, file } = JSON.parse(uri.query);
            return snapshot ? recorder.show(snapshot, file) : "";
        },
    });
}

// Opens one file, like clicking it in Source Control
export async function showFile(changes: Changes, file: ChangedFile): Promise<void> {
    const { original, modified } = sides(changes, file);
    const empty = snapshotUri(changes, file, "");
    const title = `${path.basename(file.path)} (Agent Changes)`;
    await vscode.commands.executeCommand("vscode.diff", original ?? empty, modified ?? empty, title);
}

function sides(changes: Changes, file: ChangedFile): { original?: vscode.Uri; modified?: vscode.Uri } {
    return {
        original: file.status === "A" ? undefined : snapshotUri(changes, file, changes.since),
        modified: file.status === "D" ? undefined : vscode.Uri.file(path.join(changes.root, file.path)),
    };
}

function snapshotUri(changes: Changes, file: ChangedFile, snapshot: string): vscode.Uri {
    const query = JSON.stringify({ snapshot, file: file.path });
    return vscode.Uri.file(path.join(changes.root, file.path)).with({ scheme: SCHEME, query });
}

// One multi-file diff, with snapshots on the left and real files on the right
export class DiffView {
    private shown?: Changes;
    private source?: vscode.Uri;
    private opened = 0;
    private lastScrolled?: Place;

    constructor(private readonly title: string) {}

    trackScrolling(): vscode.Disposable {
        return vscode.window.onDidChangeTextEditorVisibleRanges(({ textEditor, visibleRanges }) => {
            const { scheme, fsPath } = textEditor.document.uri;
            if (scheme === "file" && visibleRanges.length > 0 && this.tabs().some((tab) => tab.isActive)) {
                this.lastScrolled = { file: fsPath, line: visibleRanges[0].start.line };
            }
        });
    }

    get isOpen(): boolean {
        return this.tabs().length > 0;
    }

    // Keeps the reader's place if the diff is already open
    async show(changes: Changes): Promise<void> {
        const place = this.currentPlace(changes);
        const oldTabs = this.tabs();

        this.shown = changes;
        this.source = vscode.Uri.from({ scheme: `${SCHEME}-list`, path: `/${this.title}/${++this.opened}` });
        await this.open();
        await vscode.window.tabGroups.close(this.tabs().filter((tab) => oldTabs.includes(tab)));

        if (place) await this.scrollTo(place);
    }

    async hide(): Promise<void> {
        await vscode.window.tabGroups.close(this.tabs());
    }

    private async scrollTo(place: Place): Promise<void> {
        // Waits for file heights, or it scrolls to the wrong spot
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
        await this.open(place);

        const range = new vscode.Range(place.line, 0, place.line, 0);
        const editor = vscode.window.visibleTextEditors.find((editor) => editor.document.uri.fsPath === place.file);
        editor?.revealRange(range, vscode.TextEditorRevealType.AtTop);
    }

    // Files that need the diff to be reopened
    missing(changes: Changes): ChangedFile[] {
        const key = (file: ChangedFile) => `${file.status} ${file.path}`;
        const shown = new Set(this.shown?.files.map(key));
        return changes.files.filter((file) => !shown.has(key(file)));
    }

    private async open(place?: Place): Promise<void> {
        const changes = this.shown!;
        const resources = changes.files.map((file) => {
            const { original, modified } = sides(changes, file);
            return { originalUri: original, modifiedUri: modified };
        });

        // Unlike the public command, this one can scroll to a file
        const line = place && place.line + 1;
        await vscode.commands.executeCommand("_workbench.openMultiDiffEditor", {
            title: this.title,
            multiDiffSourceUri: this.source,
            resources,
            reveal: place && {
                modifiedUri: vscode.Uri.file(place.file),
                range: { startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 },
            },
        });
    }

    private currentPlace(next: Changes): Place | undefined {
        const place = this.lastScrolled;
        const isStillThere = next.files.some(
            (file) => file.status !== "D" && path.join(next.root, file.path) === place?.file,
        );
        return this.isOpen && isStillThere ? place : undefined;
    }

    private tabs(): vscode.Tab[] {
        // VS Code adds the number of files to the title
        return vscode.window.tabGroups.all
            .flatMap((group) => group.tabs)
            .filter((tab) => tab.label.startsWith(`${this.title} (`));
    }
}
