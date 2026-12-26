import * as vscode from "vscode";

const MESSAGE_MS = 3_000;

export class StatusBar implements vscode.Disposable {
    private readonly mode = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
    private readonly waiting = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);

    constructor() {
        this.waiting.command = "agentDiff.show";
        this.waiting.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
    }

    showSetup(isInstalled: boolean): void {
        this.mode.command = "agentDiff.setUp";
        this.mode.text = `$(circle-slash) Agent Diff: ${isInstalled ? "off" : "not set up"}`;
        this.mode.tooltip = "Click to choose which projects to record";
        this.mode.show();
    }

    hide(): void {
        this.mode.hide();
    }

    update(isActive: boolean, fileCount: number): void {
        this.mode.command = "agentDiff.toggleActive";
        this.mode.text = `${isActive ? "$(eye)" : "$(eye-closed)"} Agent Diff${fileCount ? ` ${fileCount}` : ""}`;
        this.mode.tooltip = isActive
            ? "Active: opens when a prompt finishes. Click to turn off."
            : "Inactive: only opens when you ask. Click to turn on.";
        this.mode.show();
    }

    showWaiting(text: string): void {
        this.waiting.text = `$(diff-multiple) ${text}`;
        this.waiting.show();
    }

    hideWaiting(): void {
        this.waiting.hide();
    }

    say(message: string): void {
        vscode.window.setStatusBarMessage(message, MESSAGE_MS);
    }

    dispose(): void {
        this.mode.dispose();
        this.waiting.dispose();
    }
}
