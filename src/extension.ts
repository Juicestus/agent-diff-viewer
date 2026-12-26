import * as path from "node:path";
import * as vscode from "vscode";
import { Activity } from "./activity";
import { registerSnapshots } from "./diffView";
import { FileList } from "./fileList";
import { ChangedFile, Recorder } from "./recorder";
import { Reviewer } from "./reviewer";
import { StatusBar } from "./statusBar";

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!folder) return;

    const recorder = new Recorder(context.asAbsolutePath("bin/recorder"), folder);
    const files = new FileList();
    const status = new StatusBar();
    const activity = new Activity();
    const reviewer = new Reviewer(recorder, files, status, activity, context.workspaceState);

    context.subscriptions.push(
        status,
        activity.register(),
        reviewer.register(),
        registerSnapshots(recorder),
        vscode.window.registerTreeDataProvider("agentDiff.files", files),
        vscode.commands.registerCommand("agentDiff.toggle", () => reviewer.toggle()),
        vscode.commands.registerCommand("agentDiff.toggleLastPrompt", () => reviewer.toggleLastPrompt()),
        vscode.commands.registerCommand("agentDiff.clear", () => reviewer.clear()),
        vscode.commands.registerCommand("agentDiff.undoClear", () => reviewer.undoClear()),
        vscode.commands.registerCommand("agentDiff.toggleActive", () => reviewer.toggleActive()),
        vscode.commands.registerCommand("agentDiff.showAll", () => reviewer.showAll()),
        vscode.commands.registerCommand("agentDiff.openFile", (file: ChangedFile) => reviewer.openFile(file)),
    );

    const { root, storeDir } = await reviewer.start();
    context.subscriptions.push(
        watch(storeDir, "state.json", () => reviewer.refreshSoon()),
        watch(root, "**/*", (file) => {
            if (!isInGitFolder(root, file)) reviewer.refreshSoon();
        }),
    );
}

function watch(folder: string, pattern: string, onChange: (file: vscode.Uri) => void): vscode.Disposable {
    const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(folder), pattern),
    );
    watcher.onDidCreate(onChange);
    watcher.onDidChange(onChange);
    watcher.onDidDelete(onChange);
    return watcher;
}

function isInGitFolder(root: string, file: vscode.Uri): boolean {
    return path.relative(root, file.fsPath).split(path.sep)[0] === ".git";
}
