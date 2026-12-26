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

    get isEditing(): boolean {
        return Date.now() - this.lastInput < BUSY_MS;
    }

    // Prevents letters typed to the agent from landing in the code
    get mayBeTypingToAgent(): boolean {
        return vscode.window.state.focused && this.isAgentTerminalActive;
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

    returnToAgent(): void {
        if (this.isAgentTerminalActive) this.agentTerminal?.show();
    }

    private get isAgentTerminalActive(): boolean {
        return this.agentTerminal !== undefined && this.agentTerminal === vscode.window.activeTerminal;
    }
}
