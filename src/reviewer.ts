import * as vscode from "vscode";
import { Activity } from "./activity";
import { FileList } from "./fileList";
import { ChangedFile, Changes, Recorder } from "./recorder";
import { StatusBar } from "./statusBar";
import { OpenOptions, Viewer } from "./viewer";

// Decides which changes to show, and when
export class Reviewer {
    private promptCount?: number; // missing means everything since the last clear
    private lastSeen?: string;
    private isPostponed = false; // until the user stops editing

    constructor(
        private readonly recorder: Recorder,
        private readonly viewer: Viewer,
        private readonly list: FileList,
        private readonly status: StatusBar,
        private readonly activity: Activity,
        private readonly settings: vscode.Memento,
    ) {}

    async start(): Promise<Changes> {
        const changes = await this.load();
        this.lastSeen = changes.lastPrompt;
        return changes;
    }

    async stop(): Promise<void> {
        this.promptCount = undefined;
        this.isPostponed = false;
        await this.viewer.hide();
        this.list.clear();
        this.status.hideWaiting();
    }

    // Shows or hides the viewer, or reopens it if only its tab was closed
    async toggle(sidebar?: string): Promise<void> {
        const { files } = await this.load();
        if (!this.isHidden && (this.viewer.isOpen || files.length === 0)) {
            await this.settings.update("hidden", true);
            await this.hide();
            this.status.hideWaiting();
        } else if (files.length > 0) {
            await this.show({ sidebar });
        } else {
            await this.stopHiding();
            await this.refresh();
        }
    }

    async switchView(sidebar?: string): Promise<void> {
        if (!this.viewer.isOpen) return this.show({ sidebar });

        const changes = await this.load();
        if (changes.files.length === 0) return this.hide();
        await this.stopHiding();
        await this.activity.whileOpening(() => this.viewer.switchView(changes, { sidebar }));
        await this.refresh();
    }

    async switchScope(): Promise<void> {
        await this.changeScope(this.viewer.isOpen && this.promptCount ? undefined : 1);
    }

    async showLastPrompts(): Promise<void> {
        const { prompts } = await this.load();
        if (prompts === 0) return this.sayNoChanges("Last Prompt");

        const answer = await vscode.window.showInputBox({
            title: "See Last N Prompts",
            prompt: `How many prompts? Up to ${prompts} can be shown.`,
            validateInput: (text) => {
                const isValid = /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= prompts;
                return isValid ? undefined : `Enter a number from 1 to ${prompts}`;
            },
        });
        if (answer) await this.changeScope(Number(answer));
    }

    async show(options?: OpenOptions): Promise<void> {
        const changes = await this.load();
        if (changes.files.length === 0) return this.sayNoChanges(this.scopeName);
        await this.stopHiding();
        await this.activity.whileOpening(() => this.viewer.show(changes, options));
        await this.refresh();
    }

    async openFile(file: ChangedFile): Promise<void> {
        const changes = await this.load();
        await this.stopHiding();
        await this.activity.whileOpening(() => this.viewer.showFile(changes, file));
        await this.refresh();
    }

    async showNeighbor(step: 1 | -1): Promise<void> {
        if (!this.viewer.isOpen) return;

        const changes = await this.load();
        if (changes.files.length === 0) return this.hide();
        await this.activity.whileOpening(() => this.viewer.showNeighbor(changes, step));
        await this.refresh();
    }

    async clear(): Promise<void> {
        await this.recorder.clear();
        this.promptCount = undefined;
        await this.hide();
        this.status.say("Cleared");
    }

    async undoClear(): Promise<void> {
        await this.recorder.undoClear();
        await this.show();
    }

    async refresh(): Promise<void> {
        const changes = await this.load();
        const isFinished = changes.lastPrompt !== this.lastSeen;
        this.lastSeen = changes.lastPrompt;

        const { isOpen, isOverview } = this.viewer;
        const missing = isOpen ? this.viewer.missing(changes).length : changes.files.length;
        const shouldShow = (isFinished || this.isPostponed) && !this.isHidden && missing > 0;
        const isInterrupting = this.activity.isEditing || (isOverview && this.activity.mayBeTypingToAgent);
        this.isPostponed = shouldShow && this.activity.isEditing;

        if (shouldShow && !isInterrupting) {
            await this.activity.whileOpening(() => this.viewer.show(changes, { keepCursor: true }));
            if (isOverview) this.activity.returnToAgent();
            this.status.hideWaiting();
        } else if (isOpen && isOverview && missing > 0) {
            this.status.showWaiting(`${missing} more ${missing === 1 ? "file" : "files"}`);
        } else if (shouldShow) {
            this.status.showWaiting("New changes");
        } else if (isOpen || changes.files.length === 0) {
            this.status.hideWaiting();
        }
    }

    // Shows the changes that had to wait
    async stopWaiting(): Promise<void> {
        if (this.isPostponed) await this.refresh();
    }

    private get isHidden(): boolean {
        return this.settings.get("hidden", false);
    }

    private get scopeName(): string {
        if (!this.promptCount) return "Since Clear";
        return this.promptCount === 1 ? "Last Prompt" : `Last ${this.promptCount} Prompts`;
    }

    private sayNoChanges(scopeName: string): void {
        this.status.say(`No changes (${scopeName.toLowerCase()})`);
    }

    private async stopHiding(): Promise<void> {
        await this.settings.update("hidden", false);
    }

    // Goes back to the previous scope if there is nothing to show
    private async changeScope(promptCount?: number): Promise<void> {
        const previous = this.promptCount;
        this.promptCount = promptCount;

        const changes = await this.load();
        if (changes.files.length === 0) {
            this.sayNoChanges(this.scopeName);
            this.promptCount = previous;
            await this.load();
        } else {
            await this.show();
        }
    }

    private async hide(): Promise<void> {
        await this.viewer.hide();
        this.activity.returnToAgent();
        await this.refresh();
    }

    // Keeps the file list and status bar matching the changes in view
    private async load(): Promise<Changes> {
        const count = this.promptCount;
        const changes = await (count ? this.recorder.lastPromptChanges(count) : this.recorder.changes());
        this.list.update(changes, this.scopeName);
        this.status.update(this.isHidden, this.scopeName);
        return changes;
    }
}
