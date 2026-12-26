import * as path from "node:path";
import * as vscode from "vscode";
import { ChangedFile, Changes } from "./recorder";

const STATUS_NAMES = { A: "added", M: "modified", D: "deleted" };

export class FileList implements vscode.TreeDataProvider<ChangedFile> {
    private readonly updated = new vscode.EventEmitter<void>();
    readonly onDidChangeTreeData = this.updated.event;
    private changes?: Changes;

    update(changes: Changes): void {
        this.changes = changes;
        this.updated.fire();
    }

    getChildren(parent?: ChangedFile): ChangedFile[] {
        return parent ? [] : (this.changes?.files ?? []);
    }

    getTreeItem(file: ChangedFile): vscode.TreeItem {
        const item = new vscode.TreeItem(vscode.Uri.file(path.join(this.changes!.root, file.path)));
        const folder = path.dirname(file.path);
        item.description = folder === "." ? STATUS_NAMES[file.status] : `${folder}  ${STATUS_NAMES[file.status]}`;
        item.command = { command: "agentDiff.openFile", title: "Open in Diff", arguments: [file] };
        return item;
    }
}
