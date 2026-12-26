import * as path from "node:path";
import * as vscode from "vscode";
import { ChangedFile, Changes, Recorder } from "./recorder";

export const SNAPSHOT_SCHEME = "agent-diff";

// Loads the left side of each diff
export function registerSnapshots(recorder: Recorder): vscode.Disposable {
    return vscode.workspace.registerTextDocumentContentProvider(SNAPSHOT_SCHEME, {
        provideTextDocumentContent(uri) {
            const { snapshot, file } = JSON.parse(uri.query);
            return snapshot ? recorder.show(snapshot, file) : "";
        },
    });
}

export function currentUri(changes: Changes, file: ChangedFile): vscode.Uri {
    return vscode.Uri.file(path.join(changes.root, file.path));
}

export function snapshotUri(changes: Changes, file: ChangedFile): vscode.Uri {
    return withSnapshot(changes, file, changes.since);
}

// Stands in for the missing side of an added or deleted file
export function emptyUri(changes: Changes, file: ChangedFile): vscode.Uri {
    return withSnapshot(changes, file, "");
}

function withSnapshot(changes: Changes, file: ChangedFile, snapshot: string): vscode.Uri {
    const query = JSON.stringify({ snapshot, file: file.path });
    return currentUri(changes, file).with({ scheme: SNAPSHOT_SCHEME, query });
}
