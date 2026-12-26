import * as path from "node:path";
import * as vscode from "vscode";
import { ActionQueue } from "./actionQueue";
import { Activity } from "./activity";
import { FileList } from "./fileList";
import { ChangedFile, Recorder } from "./recorder";
import { Reviewer } from "./reviewer";
import { registerSnapshots } from "./snapshots";
import { StatusBar } from "./statusBar";
import { Viewer } from "./viewer";

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!folder) return;

    const recorder = new Recorder(context.asAbsolutePath("bin/recorder"), folder);
    const list = new FileList();
    const status = new StatusBar();
    const activity = new Activity();
    const viewer = new Viewer(list, context.workspaceState);
    const reviewer = new Reviewer(recorder, viewer, list, status, activity, context.workspaceState);

    const queue = new ActionQueue();
    const command = <T extends unknown[]>(name: string, action: (...args: T) => Promise<void>) =>
        vscode.commands.registerCommand(`agentDiff.${name}`, (...args: T) => queue.run(() => action(...args)));

    context.subscriptions.push(
        list,
        status,
        activity.register(),
        viewer.register(),
        registerSnapshots(recorder),
        command("toggle", (sidebar?: string) => reviewer.toggle(sidebar)),
        command("switchView", (sidebar?: string) => reviewer.switchView(sidebar)),
        command("switchScope", () => reviewer.switchScope()),
        command("show", () => reviewer.show()),
        command("openFile", (file: ChangedFile) => reviewer.openFile(file)),
        command("clear", () => reviewer.clear()),
        command("undoClear", () => reviewer.undoClear()),
        command("toggleActive", () => reviewer.toggleActive()),
    );

    const changes = await queue.run(() => reviewer.start()).catch((error) => console.error(error));
    if (!changes) return status.say("Agent Diff needs a git project");

    const { root, storeDir } = changes;
    const refreshSoon = () => queue.runSoon(() => reviewer.refresh());
    context.subscriptions.push(
        watch(storeDir, "state.json", refreshSoon),
        watch(root, "**/*", (file) => {
            if (!isInGitFolder(root, file)) refreshSoon();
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
