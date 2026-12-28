import * as path from "node:path";
import * as vscode from "vscode";
import { ActionQueue } from "./actionQueue";
import { Activity } from "./activity";
import { FileList } from "./fileList";
import { ChangedFile, Changes, Recorder } from "./recorder";
import { Reviewer } from "./reviewer";
import { Setup } from "./setup";
import { registerSnapshots } from "./snapshots";
import { StatusBar } from "./statusBar";
import { Viewer } from "./viewer";

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!folder) return;

    const program = process.platform === "win32" ? "bin/recorder.exe" : "bin/recorder";
    const recorder = new Recorder(context.asAbsolutePath(program), folder);
    const list = new FileList();
    const status = new StatusBar(context.globalState);
    const activity = new Activity();
    const viewer = new Viewer(list, context.workspaceState);
    const reviewer = new Reviewer(recorder, viewer, list, status, activity, context.workspaceState);

    const setup = new Setup(recorder);
    const queue = new ActionQueue();
    let watchers: vscode.Disposable | undefined;

    const refreshSoon = () =>
        queue.runSoon(async () => {
            if (watchers) await reviewer.refresh();
        });

    // Starts or stops when the setup changes, including from another window
    const checkSetup = async () => {
        const state = await setup.state();
        if (state === "on") {
            watchers ??= watchChanges(await reviewer.start(), refreshSoon);
            return;
        }
        if (watchers) {
            watchers.dispose();
            watchers = undefined;
            await reviewer.stop();
        }
        if (state === "noProject") status.hide();
        else status.showSetup(state === "off");
    };

    const setupCommand = (name: string, action: () => Promise<void>) =>
        vscode.commands.registerCommand(`agentDiff.${name}`, () => queue.run(() => action().finally(checkSetup)));

    // Offers to set up first if this project isn't being recorded
    const reviewCommand = <T extends unknown[]>(name: string, action: (...args: T) => Promise<void>) =>
        vscode.commands.registerCommand(`agentDiff.${name}`, (...args: T) =>
            queue.run(() => (watchers ? action(...args) : setup.offer().finally(checkSetup))),
        );

    context.subscriptions.push(
        list,
        status,
        activity.register(),
        activity.onDidStopEditing(() => {
            queue.run(() => reviewer.stopWaiting()).catch((error) => console.error(error));
        }),
        viewer.register(),
        registerSnapshots(recorder),
        setupCommand("setUp", () => setup.offer()),
        setupCommand("setUpAll", () => setup.useAllProjects()),
        setupCommand("setUpProject", () => setup.useThisProject()),
        setupCommand("turnOff", () => setup.turnOff()),
        setupCommand("removeSetup", () => setup.remove()),
        reviewCommand("toggle", (sidebar?: string) => reviewer.toggle(sidebar)),
        reviewCommand("switchView", (sidebar?: string) => reviewer.switchView(sidebar)),
        reviewCommand("switchScope", () => reviewer.switchScope()),
        reviewCommand("showLastPrompts", () => reviewer.showLastPrompts()),
        reviewCommand("show", () => reviewer.show()),
        reviewCommand("openFile", (file: ChangedFile) => reviewer.openFile(file)),
        reviewCommand("nextFile", () => reviewer.showNeighbor(1)),
        reviewCommand("previousFile", () => reviewer.showNeighbor(-1)),
        reviewCommand("clear", () => reviewer.clear()),
        reviewCommand("undoClear", () => reviewer.undoClear()),
        reviewCommand("toggleMessages", () => status.toggleMessages()),
        vscode.window.onDidChangeWindowState(({ focused }) => {
            if (focused) queue.run(checkSetup).catch((error) => console.error(error));
        }),
        { dispose: () => watchers?.dispose() },
    );

    await queue.run(checkSetup);
    if (watchers) await setup.updateRecorder();
}

function watchChanges({ root, storeDir }: Changes, onChange: () => void): vscode.Disposable {
    return vscode.Disposable.from(
        watch(storeDir, "state.json", onChange),
        watch(root, "**/*", (file) => {
            if (!isInGitFolder(root, file)) onChange();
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
