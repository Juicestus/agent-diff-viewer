import * as vscode from "vscode";

const BUSY_MS = 5_000;
const OPENING_MS = 500;

// Tracks where the user is working, so the diff doesn't get in the way
export class Activity {
    private readonly stoppedEditing = new vscode.EventEmitter<void>();
    readonly onDidStopEditing = this.stoppedEditing.event;
    private editingTimer?: NodeJS.Timeout;
    private ignoreUntil = 0;
    private agentTerminal?: vscode.Terminal;

    register(): vscode.Disposable {
        return vscode.Disposable.from(
            this.stoppedEditing,
            { dispose: () => clearTimeout(this.editingTimer) },
            vscode.window.onDidChangeTextEditorSelection((event) => {
                // Ignores the cursor moving because the agent edited the file
                if (event.kind === undefined || Date.now() < this.ignoreUntil) return;
                this.startEditing();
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
        return this.editingTimer !== undefined;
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

    private startEditing(): void {
        clearTimeout(this.editingTimer);
        this.editingTimer = setTimeout(() => {
            this.editingTimer = undefined;
            this.stoppedEditing.fire();
        }, BUSY_MS);
    }

    private get isAgentTerminalActive(): boolean {
        return this.agentTerminal !== undefined && this.agentTerminal === vscode.window.activeTerminal;
    }
}
