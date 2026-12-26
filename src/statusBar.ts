import * as vscode from "vscode";

const MESSAGE_MS = 3_000;

export class StatusBar implements vscode.Disposable {
    // Higher numbers are further left
    private readonly mode = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, -1);
    private readonly waiting = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, -2);
    private readonly message = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, -3);
    private messageTimer?: NodeJS.Timeout;

    constructor(private readonly settings: vscode.Memento) {
        this.waiting.command = "agentDiff.show";
        this.waiting.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
    }

    showSetup(isInstalled: boolean): void {
        this.mode.command = "agentDiff.setUp";
        this.mode.text = `$(circle-slash) Agent Diff: ${isInstalled ? "Off" : "Not Set Up"}`;
        this.mode.tooltip = "Click to choose which projects to record";
        this.mode.show();
    }

    hide(): void {
        this.mode.hide();
    }

    update(isHidden: boolean, scopeName: string): void {
        this.mode.command = "agentDiff.toggle";
        this.mode.text = isHidden ? "$(eye-closed) Agent Diff: Hidden" : `$(eye) Agent Diff: ${scopeName}`;
        this.mode.tooltip = isHidden
            ? "Stays closed, but still records changes. Click to show."
            : "Opens when a prompt finishes. Click to hide.";
        this.mode.show();
    }

    showWaiting(text: string): void {
        this.waiting.text = `$(diff-multiple) ${text}`;
        this.waiting.show();
    }

    hideWaiting(): void {
        this.waiting.hide();
    }

    // Confirms the change even when turning messages off
    async toggleMessages(): Promise<void> {
        const isHidden = !this.areMessagesHidden;
        await this.settings.update("messageHidden", isHidden);
        this.showMessage(isHidden ? "Messages off" : "Messages on");
    }

    say(message: string): void {
        if (!this.areMessagesHidden) this.showMessage(message);
    }

    dispose(): void {
        clearTimeout(this.messageTimer);
        this.mode.dispose();
        this.waiting.dispose();
        this.message.dispose();
    }

    private get areMessagesHidden(): boolean {
        return this.settings.get("messageHidden", false);
    }

    private showMessage(message: string): void {
        clearTimeout(this.messageTimer);
        this.message.text = message;
        this.message.show();
        this.messageTimer = setTimeout(() => this.message.hide(), MESSAGE_MS);
    }
}
