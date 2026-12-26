import * as path from "node:path";
import * as vscode from "vscode";
import { ChangedFile, Changes } from "./recorder";

const STATUS_NAMES = { A: "added", M: "modified", D: "deleted" };

export class FileList implements vscode.TreeDataProvider<ChangedFile>, vscode.Disposable {
    private readonly updated = new vscode.EventEmitter<void>();
    readonly onDidChangeTreeData = this.updated.event;
    private readonly tree = vscode.window.createTreeView("agentDiff.files", { treeDataProvider: this });
    private changes?: Changes;
    private previousSidebar = "workbench.view.explorer";

    update(changes: Changes, description: string): void {
        this.changes = changes;
        this.tree.description = description;
        this.updated.fire();
    }

    clear(): void {
        this.changes = undefined;
        this.tree.description = undefined;
        this.updated.fire();
    }

    // Opens the sidebar without taking the cursor
    async select(file: string, previousSidebar?: string): Promise<void> {
        const item = this.changes?.files.find(({ path }) => path === file);
        if (!item) return;
        if (previousSidebar && !this.tree.visible) this.previousSidebar = previousSidebar;
        await this.tree.reveal(item, { select: true, focus: false });
    }

    // Goes back to the previous sidebar, unless the user already left
    async leave(): Promise<void> {
        if (!this.tree.visible) return;
        await vscode.commands.executeCommand(this.previousSidebar);
        await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
    }

    getChildren(parent?: ChangedFile): ChangedFile[] {
        return parent ? [] : (this.changes?.files ?? []);
    }

    getParent(): undefined {
        return undefined;
    }

    getTreeItem(file: ChangedFile): vscode.TreeItem {
        const item = new vscode.TreeItem(vscode.Uri.file(path.join(this.changes!.root, file.path)));
        const folder = path.dirname(file.path);
        item.id = file.path;
        item.description = folder === "." ? STATUS_NAMES[file.status] : `${folder}  ${STATUS_NAMES[file.status]}`;
        item.command = { command: "agentDiff.openFile", title: "Open in Diff", arguments: [file] };
        return item;
    }

    dispose(): void {
        this.tree.dispose();
    }
}
