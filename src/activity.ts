import * as vscode from "vscode";

const BUSY_MS = 5_000;
const OPENING_MS = 500;

// Tracks where the user is working, so the diff doesn't get in the way
export class Activity {
    private lastInput = 0;
    private ignoreUntil = 0;
    private agentTerminal?: vscode.Terminal;

    register(): vscode.Disposable {
        return vscode.Disposable.from(
            vscode.window.onDidChangeTextEditorSelection((event) => {
                // Ignores the cursor moving because the agent edited the file
                if (event.kind === undefined || Date.now() < this.ignoreUntil) return;
                this.lastInput = Date.now();
            }),
            vscode.window.onDidStartTerminalShellExecution(({ terminal, execution }) => {
                if (/\bclaude\b/.test(execution.commandLine.value)) this.agentTerminal = terminal;
            }),
            vscode.window.onDidEndTerminalShellExecution(({ terminal }) => {
                if (terminal === this.agentTerminal) this.agentTerminal = undefined;
            }),
        );
    }

    get isBusy(): boolean {
        return Date.now() - this.lastInput < BUSY_MS;
    }

    // Prevents our own diff from counting as user input
    async whileOpening(open: () => Promise<void>): Promise<void> {
        this.ignoreUntil = Infinity;
        try {
            await open();
        } finally {
            this.ignoreUntil = Date.now() + OPENING_MS;
        }
    }

    // Opening a diff takes the cursor, even from a prompt being typed
    returnToAgent(): void {
        if (this.agentTerminal && this.agentTerminal === vscode.window.activeTerminal) this.agentTerminal.show();
    }
}
