import * as path from "node:path";
import * as vscode from "vscode";
import { ChangedFile, Changes } from "./recorder";
import { currentUri, emptyUri, SNAPSHOT_SCHEME, snapshotUri } from "./snapshots";
import { openTabs, ShowOptions, View } from "./view";

// Shows one whole file at a time
export class FileView implements View {
    private since?: string;
    private shown?: ChangedFile;

    get tabs(): vscode.Tab[] {
        return openTabs().filter(
            ({ input }) => input instanceof vscode.TabInputTextDiff && input.original.scheme === SNAPSHOT_SCHEME,
        );
    }

    async show(changes: Changes, { place, keepCursor }: ShowOptions): Promise<void> {
        const file = changes.files.find((file) => file.path === place?.path) ?? changes.files[0];
        this.since = changes.since;
        this.shown = file;

        const line = file.path === place?.path ? place.line : undefined;
        await vscode.commands.executeCommand(
            "vscode.diff",
            file.status === "A" ? emptyUri(changes, file) : snapshotUri(changes, file),
            file.status === "D" ? emptyUri(changes, file) : currentUri(changes, file),
            `${path.basename(file.path)} (Agent Changes)`,
            {
                preserveFocus: keepCursor,
                selection: line === undefined ? undefined : new vscode.Range(line, 0, line, 0),
            },
        );
    }

    missing(changes: Changes): ChangedFile[] {
        const file = changes.files.find((file) => file.path === this.shown?.path);
        const isCurrent = changes.since === this.since && file?.status === this.shown?.status;
        return isCurrent ? [] : changes.files;
    }
}
