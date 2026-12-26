import * as vscode from "vscode";
import { ChangedFile, Changes } from "./recorder";
import { currentUri, SNAPSHOT_SCHEME, snapshotUri } from "./snapshots";
import { openTabs, Place, ShowOptions, View } from "./view";

const TITLE = "Agent Changes";
const SETTLE_MS = 150;

// Shows every changed file in one scrolling diff
export class Overview implements View {
    private shown?: Changes;
    private source?: vscode.Uri;
    private opened = 0;

    get tabs(): vscode.Tab[] {
        // Matches the start, since VS Code adds the number of files
        return openTabs().filter((tab) => tab.label.startsWith(`${TITLE} (`));
    }

    async show(changes: Changes, { place }: ShowOptions): Promise<void> {
        this.shown = changes;
        this.source = vscode.Uri.from({ scheme: `${SNAPSHOT_SCHEME}-list`, path: `/${++this.opened}` });
        await this.open(changes);

        const file = changes.files.find((file) => file.path === place?.path);
        if (place && file && file.status !== "D") await this.scrollTo(changes, file, place);
    }

    missing(changes: Changes): ChangedFile[] {
        if (changes.since !== this.shown?.since) return changes.files;

        const key = (file: ChangedFile) => `${file.status} ${file.path}`;
        const shown = new Set(this.shown.files.map(key));
        return changes.files.filter((file) => !shown.has(key(file)));
    }

    private async scrollTo(changes: Changes, file: ChangedFile, { line = 0 }: Place): Promise<void> {
        // Waits for file heights, or it scrolls to the wrong spot
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

        const uri = currentUri(changes, file);
        const range = { startLineNumber: line + 1, startColumn: 1, endLineNumber: line + 1, endColumn: 1 };
        await this.open(changes, { modifiedUri: uri, range });

        const editor = vscode.window.visibleTextEditors.find(({ document }) => document.uri.fsPath === uri.fsPath);
        if (line > 0) editor?.revealRange(new vscode.Range(line, 0, line, 0), vscode.TextEditorRevealType.AtTop);
    }

    private async open(changes: Changes, reveal?: object): Promise<void> {
        // Uses an internal command, since the public one can't scroll to a file
        await vscode.commands.executeCommand("_workbench.openMultiDiffEditor", {
            title: TITLE,
            multiDiffSourceUri: this.source,
            resources: changes.files.map((file) => ({
                originalUri: file.status === "A" ? undefined : snapshotUri(changes, file),
                modifiedUri: file.status === "D" ? undefined : currentUri(changes, file),
            })),
            reveal,
        });
    }
}
